import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import {
  UNKNOWN_FIELD_COLUMNS,
  VALID_CAT_STATUSES,
  VALID_HEALTH_LOG_TYPES,
  cleanText,
  computeAge,
  decodeBase64Image,
  detectImageType,
  isAllowedExtension,
  isValidIsoDate,
  parseUnknownFields,
  roundMoney,
  todayIso
} from '../validators.js';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

// Placeholder scheme. The code is kept for internal use only and is never sent to the browser.
function generateUniqueCatCode(db) {
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM cats').get();
  let seq = 1001 + row.max_id;
  while (db.prepare('SELECT 1 FROM cats WHERE cat_code = ?').get(`CAT-${seq}`)) {
    seq += 1;
  }
  return `CAT-${seq}`;
}

const OWNER_CAT_SELECT = `
  SELECT
    c.*,
    (SELECT r.id FROM reservations r WHERE r.cat_id = c.id AND r.status = 'Confirmed' LIMIT 1) AS active_reservation_id,
    (SELECT COUNT(*) FROM health_logs h WHERE h.cat_id = c.id) AS health_log_count,
    (SELECT json_group_array(m.group_id) FROM cat_group_members m WHERE m.cat_id = c.id) AS group_ids
  FROM cats c
`;

function enrichOwnerCat(row, minDays, refToday) {
  const age = computeAge(row.birth_date, refToday);
  const { cat_code: _hidden, ...cat } = row;
  return {
    ...cat,
    unknown_fields: parseUnknownFields(row.unknown_fields),
    group_ids: JSON.parse(row.group_ids),
    age_days: age.days,
    age_weeks: age.weeks,
    age_months: age.months,
    age_label: age.label,
    release_ready: age.days >= minDays
  };
}

function loadOwnerCat(ctx, id) {
  const row = ctx.db.prepare(`${OWNER_CAT_SELECT} WHERE c.id = ?`).get(id);
  return enrichOwnerCat(row, ctx.user.rehoming_min_days, todayIso());
}

// "munchkin" and "Munchkin" are the same breed: reuse the spelling the owner already has
function canonicalBreedName(db, ownerId, raw, exceptCatId = 0) {
  const name = cleanText(raw, 64);
  if (!name) return '';
  const match = db.prepare(`
    SELECT breed_name FROM cats WHERE owner_id = ? AND id != ? AND LOWER(breed_name) = LOWER(?) LIMIT 1
  `).get(ownerId, exceptCatId, name);
  return match ? match.breed_name : name;
}

/**
 * Validates the profile fields shared by create and edit. `existing` is null on create.
 * Returns { value } or { error, status }.
 */
function validateCatProfile(ctx, body, existing) {
  const pick = (field, maxLen) => (body[field] !== undefined ? cleanText(body[field], maxLen) : (existing ? existing[field] : ''));
  const id = existing ? existing.id : 0;

  // A field stays Unknown until it is unticked or given a value
  const unknown = body.unknown_fields !== undefined
    ? parseUnknownFields(body.unknown_fields)
    : parseUnknownFields(existing ? existing.unknown_fields : []).filter((key) => {
      const sent = body[UNKNOWN_FIELD_COLUMNS[key]];
      return sent === undefined || sent === null || sent === '' || sent === 'Unknown';
    });
  const isUnknown = (key) => unknown.includes(key);

  const name = pick('name', 80);
  const birthDate = pick('birth_date', 20);
  const breedName = isUnknown('breed') ? '' : canonicalBreedName(ctx.db, ctx.user.id, pick('breed_name', 64), id);
  const vaccination = isUnknown('vaccination') ? '' : pick('vaccination_summary', 240);

  if (!name || !birthDate) return { error: 'Name and birth date are required.' };
  if (!breedName && !isUnknown('breed')) return { error: 'Type a breed, or tick Unknown.' };
  if (!vaccination && !isUnknown('vaccination')) return { error: 'Add a vaccination summary, or tick Unknown.' };
  if (!isValidIsoDate(birthDate) || birthDate > todayIso()) {
    return { error: 'Birth date must be a valid date on or before today.' };
  }

  const parent = (role) => {
    const label = `${role}_label`;
    const idField = `${role}_id`;
    if (isUnknown(role)) return { id: null, label: 'Unknown' };
    const parentId = body[idField] !== undefined ? (body[idField] ? Number(body[idField]) : null) : (existing ? existing[idField] : null);
    let parentLabel = pick(label, 80) || 'Unknown';
    if (parentId === null) return { id: null, label: parentLabel };
    if (existing && parentId === existing.id) return { error: 'A cat cannot be its own parent.' };
    const row = ctx.db.prepare('SELECT name, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(parentId, ctx.user.id);
    if (!row) return { error: `The ${role} was not found in your records.`, status: 404 };
    if (row.birth_date >= birthDate) return { error: `The ${role} must be older than this cat.` };
    if (!body[label] && (!existing || body[idField] !== undefined)) parentLabel = row.name;
    return { id: parentId, label: parentLabel };
  };
  const mother = parent('mother');
  if (mother.error) return mother;
  const father = parent('father');
  if (father.error) return father;
  if (mother.id !== null && mother.id === father.id) {
    return { error: 'Mother and father cannot be the same cat.' };
  }

  const sex = pick('sex', 16);
  if (sex && !['Male', 'Female'].includes(sex)) return { error: 'Sex must be Male, Female, or blank.' };

  let price = existing ? existing.price_php : null;
  if (isUnknown('price') || body.price_php === null || body.price_php === '') {
    price = null;
  } else if (body.price_php !== undefined) {
    price = roundMoney(body.price_php);
    if (!Number.isFinite(price) || price < 0) return { error: 'Price must be zero or positive.' };
  }

  const dup = ctx.db.prepare(`
    SELECT id FROM cats WHERE owner_id = ? AND LOWER(name) = LOWER(?) AND birth_date = ? AND id != ?
  `).get(ctx.user.id, name, birthDate, id);
  if (dup) return { error: `A cat named "${name}" with birth date ${birthDate} already exists.`, status: 409 };

  let groupIds = null;
  if (body.group_ids !== undefined) {
    if (!Array.isArray(body.group_ids)) return { error: 'Groups must be sent as a list.' };
    groupIds = [...new Set(body.group_ids.map(Number))];
    const ownsGroup = ctx.db.prepare('SELECT 1 FROM cat_groups WHERE id = ? AND owner_id = ?');
    if (groupIds.some((gid) => !Number.isInteger(gid) || !ownsGroup.get(gid, ctx.user.id))) {
      return { error: 'Selected group was not found in your account.', status: 404 };
    }
  }

  return {
    groupIds,
    value: {
      name,
      breed_name: breedName,
      color: isUnknown('color') ? '' : pick('color', 80),
      sex,
      birth_date: birthDate,
      mother_id: mother.id,
      father_id: father.id,
      mother_label: mother.label,
      father_label: father.label,
      pedigree_info: isUnknown('pedigree') ? '' : pick('pedigree_info', 240),
      personality: pick('personality', 300),
      vaccination_summary: vaccination,
      deworming_summary: isUnknown('deworming') ? '' : pick('deworming_summary', 240),
      diet: isUnknown('diet') ? '' : pick('diet', 240),
      registration_papers: isUnknown('papers') ? '' : pick('registration_papers', 160),
      medical_notes: pick('medical_notes', 600),
      price_php: price,
      unknown_fields: JSON.stringify(unknown),
      placeholder_label: cleanText(body.placeholder_label, 140) || `Photo Placeholder — ${breedName ? `${name} (${breedName})` : name}`
    }
  };
}

function replaceCatGroups(db, catId, groupIds) {
  db.prepare('DELETE FROM cat_group_members WHERE cat_id = ?').run(catId);
  const stmt = db.prepare('INSERT INTO cat_group_members (group_id, cat_id) VALUES (?, ?)');
  for (const groupId of groupIds) stmt.run(groupId, catId);
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function registerCatRoutes(router) {
  router.add('GET', '/api/owner/cats', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const rows = ctx.db.prepare(`${OWNER_CAT_SELECT} WHERE c.owner_id = ? ORDER BY c.id DESC`).all(ctx.user.id);
    const refToday = todayIso();
    sendJson(ctx.res, 200, {
      cats: rows.map((r) => enrichOwnerCat(r, ctx.user.rehoming_min_days, refToday))
    });
  });

  router.add('POST', '/api/owner/cats', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);

    const status = body.status ? cleanText(body.status, 24) : 'Available';
    if (!['Available', 'Adult', 'Rehomed'].includes(status)) {
      return sendError(ctx.res, 400, 'New cats can only be created as Available, Adult, or Rehomed (use Reservations for Reserved).');
    }
    const parsed = validateCatProfile(ctx, body, null);
    if (parsed.error) return sendError(ctx.res, parsed.status || 400, parsed.error);

    const now = new Date().toISOString();
    const row = {
      cat_code: generateUniqueCatCode(ctx.db),
      owner_id: ctx.user.id,
      status,
      ...parsed.value,
      created_at: now,
      updated_at: now
    };
    const cols = Object.keys(row);
    const createdId = withTransaction(ctx.db, () => {
      const res = ctx.db.prepare(`
        INSERT INTO cats (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
      `).run(...Object.values(row));
      const id = Number(res.lastInsertRowid);
      if (parsed.groupIds) replaceCatGroups(ctx.db, id, parsed.groupIds);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'cat',
        entityId: id,
        action: 'CREATE',
        afterObj: { name: row.name, status }
      });
      return id;
    });

    sendJson(ctx.res, 201, { cat: loadOwnerCat(ctx, createdId) });
  });

  router.add('PATCH', '/api/owner/cats/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const existing = ctx.db.prepare('SELECT * FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Cat profile not found.');

    const activeRes = ctx.db.prepare(`
      SELECT id FROM reservations WHERE cat_id = ? AND status = 'Confirmed'
    `).get(id);

    const body = await readJsonBody(ctx.req);
    const parsed = validateCatProfile(ctx, body, existing);
    if (parsed.error) return sendError(ctx.res, parsed.status || 400, parsed.error);
    const next = parsed.value;

    // Lock price once a reservation is Confirmed
    if (activeRes && next.price_php !== existing.price_php) {
      return sendError(ctx.res, 409, 'Price cannot be changed while this kitten has an active confirmed reservation.');
    }

    const nextStatus = body.status !== undefined ? cleanText(body.status, 24) : existing.status;
    if (!VALID_CAT_STATUSES.includes(nextStatus)) {
      return sendError(ctx.res, 400, 'Invalid cat status.');
    }
    if (activeRes && nextStatus !== 'Reserved') {
      return sendError(ctx.res, 409, 'Status is locked to Reserved while an active reservation exists. Complete handover or Refund & Cancel in Reservations.');
    }
    if (!activeRes && nextStatus === 'Reserved') {
      return sendError(ctx.res, 409, 'Create a reservation in Reservations to mark a kitten as Reserved.');
    }

    const earliestLog = ctx.db.prepare('SELECT MIN(administered_date) AS min_date FROM health_logs WHERE cat_id = ?').get(id);
    if (earliestLog && earliestLog.min_date && next.birth_date > earliestLog.min_date) {
      return sendError(ctx.res, 400, `Birth date cannot be later than existing health log (${earliestLog.min_date}).`);
    }

    const row = { ...next, status: nextStatus, updated_at: new Date().toISOString() };
    withTransaction(ctx.db, () => {
      ctx.db.prepare(`
        UPDATE cats SET ${Object.keys(row).map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND owner_id = ?
      `).run(...Object.values(row), id, ctx.user.id);
      if (parsed.groupIds) replaceCatGroups(ctx.db, id, parsed.groupIds);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'cat',
        entityId: id,
        action: 'UPDATE',
        beforeObj: { name: existing.name, status: existing.status, price_php: existing.price_php },
        afterObj: { name: row.name, status: row.status, price_php: row.price_php }
      });
    });

    sendJson(ctx.res, 200, { cat: loadOwnerCat(ctx, id) });
  });

  router.add('POST', '/api/owner/cats/:id/photo', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const cat = ctx.db.prepare('SELECT id, photo_path FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!cat) return sendError(ctx.res, 404, 'Cat profile not found.');

    const body = await readJsonBody(ctx.req, 8 * 1024 * 1024);
    const filename = cleanText(body.filename, 140);
    const buf = decodeBase64Image(body.data_base64);
    if (!filename || buf.length === 0) {
      return sendError(ctx.res, 400, 'Image filename and base64 payload are required.');
    }
    if (buf.length > MAX_UPLOAD_BYTES) {
      return sendError(ctx.res, 413, 'Image exceeds the 5 MB file size limit.');
    }

    const detected = detectImageType(buf);
    if (!detected || !isAllowedExtension(filename, detected)) {
      return sendError(ctx.res, 400, 'Invalid image file. Only genuine JPEG, PNG, or WebP files up to 5 MB are allowed.');
    }

    fs.mkdirSync(ctx.uploadsDir, { recursive: true });
    const storedName = `${crypto.randomUUID()}.${detected}`;
    const destPath = path.join(ctx.uploadsDir, storedName);
    fs.writeFileSync(destPath, buf);

    if (cat.photo_path && cat.photo_path.startsWith('/uploads/')) {
      const oldFile = path.basename(cat.photo_path);
      try {
        fs.unlinkSync(path.join(ctx.uploadsDir, oldFile));
      } catch {
        // ignore missing prior file
      }
    }

    const publicUrl = `/uploads/${storedName}`;
    ctx.db.prepare('UPDATE cats SET photo_path = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
      .run(publicUrl, new Date().toISOString(), id, ctx.user.id);

    sendJson(ctx.res, 200, { photo_path: publicUrl });
  });

  router.add('DELETE', '/api/owner/cats/:id/photo', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const cat = ctx.db.prepare('SELECT id, photo_path FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!cat) return sendError(ctx.res, 404, 'Cat profile not found.');

    if (cat.photo_path && cat.photo_path.startsWith('/uploads/')) {
      const oldFile = path.basename(cat.photo_path);
      try {
        fs.unlinkSync(path.join(ctx.uploadsDir, oldFile));
      } catch {
        // ignore missing file
      }
    }

    ctx.db.prepare('UPDATE cats SET photo_path = NULL, updated_at = ? WHERE id = ? AND owner_id = ?')
      .run(new Date().toISOString(), id, ctx.user.id);

    sendJson(ctx.res, 200, { photo_path: null });
  });

  router.add('GET', '/api/owner/cats/:id/health', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const cat = ctx.db.prepare('SELECT id FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!cat) return sendError(ctx.res, 404, 'Cat profile not found.');

    const logs = ctx.db.prepare(`
      SELECT * FROM health_logs WHERE cat_id = ? AND owner_id = ? ORDER BY administered_date DESC, id DESC
    `).all(id, ctx.user.id);

    sendJson(ctx.res, 200, { logs });
  });

  router.add('POST', '/api/owner/cats/:id/health', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const cat = ctx.db.prepare('SELECT id, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!cat) return sendError(ctx.res, 404, 'Cat profile not found.');

    const body = await readJsonBody(ctx.req);
    if (body.weight !== undefined || body.weight_kg !== undefined || body.weight_grams !== undefined) {
      return sendError(ctx.res, 400, 'Weight logs are not supported in Furvice.');
    }

    const logType = cleanText(body.log_type, 32);
    const title = cleanText(body.title, 120);
    const administeredDate = cleanText(body.administered_date, 20);
    const nextDueDate = body.next_due_date ? cleanText(body.next_due_date, 20) : null;
    const notes = cleanText(body.notes, 400);

    if (!VALID_HEALTH_LOG_TYPES.includes(logType)) {
      return sendError(ctx.res, 400, 'Health log type must be Vaccination, Deworming, or Vet Checkup.');
    }
    if (!title) return sendError(ctx.res, 400, 'Health log title is required.');
    if (!isValidIsoDate(administeredDate)) return sendError(ctx.res, 400, 'Invalid administered date.');
    if (administeredDate > todayIso()) return sendError(ctx.res, 400, 'Health log date cannot be in the future.');
    if (administeredDate < cat.birth_date) {
      return sendError(ctx.res, 400, 'Health log date cannot be before the cat birth date.');
    }
    if (nextDueDate !== null) {
      if (!isValidIsoDate(nextDueDate)) return sendError(ctx.res, 400, 'Invalid next due date.');
      if (nextDueDate < administeredDate) {
        return sendError(ctx.res, 400, 'Next due date cannot be earlier than the administered date.');
      }
    }

    const res = ctx.db.prepare(`
      INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, ctx.user.id, logType, title, administeredDate, nextDueDate, notes, new Date().toISOString());

    const created = ctx.db.prepare('SELECT * FROM health_logs WHERE id = ?').get(res.lastInsertRowid);
    sendJson(ctx.res, 201, { log: created });
  });

  router.add('PATCH', '/api/owner/cats/:id/health/:logId', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const logId = Number(ctx.params.logId);
    if (!Number.isInteger(id) || !Number.isInteger(logId)) {
      return sendError(ctx.res, 400, 'Invalid cat or health log ID.');
    }

    const cat = ctx.db.prepare('SELECT id, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!cat) return sendError(ctx.res, 404, 'Cat profile not found.');

    const existing = ctx.db.prepare('SELECT * FROM health_logs WHERE id = ? AND cat_id = ? AND owner_id = ?').get(logId, id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Health log not found.');

    const body = await readJsonBody(ctx.req);
    if (body.weight !== undefined || body.weight_kg !== undefined || body.weight_grams !== undefined) {
      return sendError(ctx.res, 400, 'Weight logs are not supported in Furvice.');
    }

    const logType = body.log_type !== undefined ? cleanText(body.log_type, 32) : existing.log_type;
    const title = body.title !== undefined ? cleanText(body.title, 120) : existing.title;
    const administeredDate = body.administered_date !== undefined ? cleanText(body.administered_date, 20) : existing.administered_date;
    const nextDueDate = body.next_due_date !== undefined ? (body.next_due_date ? cleanText(body.next_due_date, 20) : null) : existing.next_due_date;
    const notes = body.notes !== undefined ? cleanText(body.notes, 400) : existing.notes;

    if (!VALID_HEALTH_LOG_TYPES.includes(logType)) {
      return sendError(ctx.res, 400, 'Health log type must be Vaccination, Deworming, or Vet Checkup.');
    }
    if (!title) return sendError(ctx.res, 400, 'Health log title is required.');
    if (!isValidIsoDate(administeredDate) || administeredDate > todayIso()) {
      return sendError(ctx.res, 400, 'Administered date must be valid and on or before today.');
    }
    if (administeredDate < cat.birth_date) {
      return sendError(ctx.res, 400, 'Health log date cannot be before the cat birth date.');
    }
    if (nextDueDate !== null) {
      if (!isValidIsoDate(nextDueDate)) return sendError(ctx.res, 400, 'Invalid next due date.');
      if (nextDueDate < administeredDate) {
        return sendError(ctx.res, 400, 'Next due date cannot be earlier than the administered date.');
      }
    }

    ctx.db.prepare(`
      UPDATE health_logs SET log_type = ?, title = ?, administered_date = ?, next_due_date = ?, notes = ?
      WHERE id = ? AND cat_id = ? AND owner_id = ?
    `).run(logType, title, administeredDate, nextDueDate, notes, logId, id, ctx.user.id);

    const updated = ctx.db.prepare('SELECT * FROM health_logs WHERE id = ?').get(logId);
    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'health_log',
      entityId: logId,
      action: 'UPDATE',
      beforeObj: existing,
      afterObj: updated
    });

    sendJson(ctx.res, 200, { log: updated });
  });

  router.add('DELETE', '/api/owner/cats/:id/health/:logId', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const logId = Number(ctx.params.logId);
    if (!Number.isInteger(id) || !Number.isInteger(logId)) {
      return sendError(ctx.res, 400, 'Invalid cat or health log ID.');
    }

    const existing = ctx.db.prepare('SELECT * FROM health_logs WHERE id = ? AND cat_id = ? AND owner_id = ?').get(logId, id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Health log not found.');

    ctx.db.prepare('DELETE FROM health_logs WHERE id = ? AND cat_id = ? AND owner_id = ?').run(logId, id, ctx.user.id);
    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'health_log',
      entityId: logId,
      action: 'DELETE',
      beforeObj: existing
    });

    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('DELETE', '/api/owner/cats/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const existing = ctx.db.prepare('SELECT * FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Cat profile not found.');

    const resCount = ctx.db.prepare('SELECT COUNT(*) AS cnt FROM reservations WHERE cat_id = ?').get(id).cnt;
    if (resCount > 0) {
      return sendError(ctx.res, 409, 'Cannot delete a cat that has reservation history. Edit the profile instead.');
    }

    if (existing.photo_path && existing.photo_path.startsWith('/uploads/')) {
      const oldFile = path.basename(existing.photo_path);
      try {
        fs.unlinkSync(path.join(ctx.uploadsDir, oldFile));
      } catch {
        // ignore missing file
      }
    }

    ctx.db.prepare('DELETE FROM cats WHERE id = ? AND owner_id = ?').run(id, ctx.user.id);
    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'cat',
      entityId: id,
      action: 'DELETE',
      beforeObj: { name: existing.name, status: existing.status }
    });

    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/owner/cats/:id/share', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const existing = ctx.db.prepare('SELECT id, name, share_token, share_enabled FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Cat profile not found.');

    const body = await readJsonBody(ctx.req);
    const regenerate = Boolean(body && body.regenerate);
    const token = (!existing.share_token || regenerate)
      ? crypto.randomBytes(16).toString('hex')
      : existing.share_token;
    const now = new Date().toISOString();

    ctx.db.prepare(`
      UPDATE cats SET share_token = ?, share_enabled = 1, shared_at = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(token, now, now, id, ctx.user.id);

    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'cat',
      entityId: id,
      action: 'UPDATE',
      beforeObj: { share_enabled: existing.share_enabled },
      afterObj: { share_enabled: 1 },
      note: regenerate ? 'Regenerated shareable cat card link' : 'Enabled shareable cat card link'
    });

    sendJson(ctx.res, 200, {
      share_token: token,
      share_enabled: 1,
      shared_at: now,
      share_path: `/card/${token}`
    });
  });

  router.add('DELETE', '/api/owner/cats/:id/share', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const existing = ctx.db.prepare('SELECT id, share_enabled FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Cat profile not found.');

    const now = new Date().toISOString();
    ctx.db.prepare(`
      UPDATE cats SET share_token = NULL, share_enabled = 0, shared_at = NULL, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(now, id, ctx.user.id);

    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'cat',
      entityId: id,
      action: 'UPDATE',
      beforeObj: { share_enabled: existing.share_enabled },
      afterObj: { share_enabled: 0 },
      note: 'Revoked shareable cat card link'
    });

    sendJson(ctx.res, 200, { share_token: null, share_enabled: 0 });
  });

  router.add('GET', '/api/owner/cats/:id/export', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const row = ctx.db.prepare(`
      SELECT
        c.name, c.breed_name, c.color, c.sex, c.birth_date, c.status, c.unknown_fields, c.mother_label, c.father_label, c.pedigree_info, c.personality,
        c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers,
        u.display_name AS owner_display_name, u.cattery_name
      FROM cats c
      JOIN users u ON u.id = c.owner_id
      WHERE c.id = ? AND c.owner_id = ?
    `).get(id, ctx.user.id);

    if (!row) return sendError(ctx.res, 404, 'Cat profile not found.');

    const healthLogs = ctx.db.prepare(`
      SELECT log_type, title, administered_date, next_due_date
      FROM health_logs
      WHERE cat_id = ? AND owner_id = ? AND log_type IN ('Vaccination', 'Deworming')
      ORDER BY administered_date DESC
    `).all(id, ctx.user.id);

    for (const key of parseUnknownFields(row.unknown_fields)) {
      if (UNKNOWN_FIELD_COLUMNS[key] in row) row[UNKNOWN_FIELD_COLUMNS[key]] = 'Unknown';
    }

    const age = computeAge(row.birth_date, todayIso());
    // Intentionally excludes price_php and private medical_notes per Restrictions.pdf
    const exportRecord = {
      exported_at: new Date().toISOString(),
      cattery_name: row.cattery_name,
      owner: row.owner_display_name,
      name: row.name,
      breed: row.breed_name,
      color: row.color,
      sex: row.sex,
      birth_date: row.birth_date,
      age_label: age.label,
      status: row.status,
      mother: row.mother_label,
      father: row.father_label,
      pedigree_info: row.pedigree_info,
      personality: row.personality,
      vaccination_summary: row.vaccination_summary,
      deworming_summary: row.deworming_summary,
      diet: row.diet,
      registration_papers: row.registration_papers,
      health_schedule: healthLogs
    };

    if (ctx.query.get('format') === 'html') {
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(exportRecord.name)} — ${escapeHtml(exportRecord.cattery_name)} Record Sheet</title>
<style>
  body { font-family: system-ui, sans-serif; color: #141413; background: #FAF9F6; margin: 40px auto; max-width: 720px; padding: 0 24px; line-height: 1.6; }
  h1 { font-family: Georgia, serif; margin-bottom: 4px; }
  .meta { color: #57534E; font-size: 14px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #E7E5E4; vertical-align: top; }
  th { width: 34%; color: #57534E; font-weight: 600; }
  @media print { body { background: #FFFFFF; margin: 20px; } }
</style>
</head>
<body>
  <h1>${escapeHtml(exportRecord.name)}</h1>
  <p class="meta">${escapeHtml(exportRecord.cattery_name)} — Managed by ${escapeHtml(exportRecord.owner)} | Exported ${escapeHtml(exportRecord.exported_at.slice(0, 10))} (Prices Excluded)</p>
  <table>
    <tr><th>Breed</th><td>${escapeHtml(exportRecord.breed || '—')}</td></tr>
    <tr><th>Color / Sex</th><td>${escapeHtml(exportRecord.color || '—')} / ${escapeHtml(exportRecord.sex || '—')}</td></tr>
    <tr><th>Birth Date / Age</th><td>${escapeHtml(exportRecord.birth_date)} (${escapeHtml(exportRecord.age_label)})</td></tr>
    <tr><th>Parents</th><td>Dam: ${escapeHtml(exportRecord.mother)} | Sire: ${escapeHtml(exportRecord.father)}</td></tr>
    <tr><th>Pedigree</th><td>${escapeHtml(exportRecord.pedigree_info || '—')}</td></tr>
    <tr><th>Personality</th><td>${escapeHtml(exportRecord.personality || '—')}</td></tr>
    <tr><th>Diet</th><td>${escapeHtml(exportRecord.diet || '—')}</td></tr>
    <tr><th>Vaccination</th><td>${escapeHtml(exportRecord.vaccination_summary || '—')}</td></tr>
    <tr><th>Deworming</th><td>${escapeHtml(exportRecord.deworming_summary || '—')}</td></tr>
    <tr><th>Registration Papers</th><td>${escapeHtml(exportRecord.registration_papers || '—')}</td></tr>
  </table>
  <h2>Vaccination &amp; Deworming History</h2>
  <table>
    <tr><th>Type</th><th>Treatment</th><th>Date</th><th>Next Due</th></tr>
    ${healthLogs.map((h) => `<tr><td>${escapeHtml(h.log_type)}</td><td>${escapeHtml(h.title)}</td><td>${escapeHtml(h.administered_date)}</td><td>${escapeHtml(h.next_due_date || '—')}</td></tr>`).join('') || '<tr><td colspan="4">No logged entries yet.</td></tr>'}
  </table>
</body>
</html>`;
      ctx.res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      ctx.res.end(html);
      return;
    }

    sendJson(ctx.res, 200, { export: exportRecord });
  });
}
