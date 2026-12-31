import crypto from 'node:crypto';
import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { isCatIcon } from '../../public/catIcons.js';
import { MAX_UPLOAD_BODY_BYTES, deleteUploadedImage, saveUploadedImage } from '../uploads.js';
import {
  VALID_CAT_STATUSES,
  VALID_HEALTH_LOG_TYPES,
  cleanText,
  computeAge,
  isValidIsoDate,
  roundMoney,
  todayIso
} from '../validators.js';

export function generateUniqueCatCode(db) {
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM cats').get();
  let seq = 1001 + row.max_id;
  while (db.prepare('SELECT 1 FROM cats WHERE cat_code = ?').get(`CAT-${seq}`)) {
    seq += 1;
  }
  return `CAT-${seq}`;
}

// Shown where a cat has no photo yet
export const photoLabel = (name, breedName) => `Photo Placeholder — ${name}${breedName ? ` (${breedName})` : ''}`;

// The chosen breed of this owner. No breed is fine; undefined means it is not one of theirs.
function findBreed(ctx, breedId) {
  if (breedId === undefined || breedId === null || breedId === '') return { id: null, name: '' };
  return ctx.db.prepare('SELECT id, name FROM breeds WHERE id = ? AND owner_id = ?').get(Number(breedId), ctx.user.id);
}

function enrichOwnerCat(row, minDays, refToday) {
  const age = computeAge(row.birth_date, refToday);
  return {
    ...row,
    age_days: age.days,
    age_weeks: age.weeks,
    age_months: age.months,
    age_label: age.label,
    release_ready: age.days >= minDays
  };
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
    const rows = ctx.db.prepare(`
      SELECT
        c.*,
        b.name AS breed_name,
        l.litter_name AS litter_name,
        (SELECT r.id FROM reservations r WHERE r.cat_id = c.id AND r.status = 'Confirmed' LIMIT 1) AS active_reservation_id,
        (SELECT COUNT(*) FROM health_logs h WHERE h.cat_id = c.id) AS health_log_count,
        c.id IN (
          SELECT cat_id FROM transactions WHERE owner_id = ? AND is_void = 0 AND cat_id IS NOT NULL
          UNION
          SELECT ta.cat_id FROM transaction_allocations ta
          JOIN transactions t ON t.id = ta.transaction_id
          WHERE t.owner_id = ? AND t.is_void = 0
        ) AS has_money
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE c.owner_id = ?
      ORDER BY c.id DESC
    `).all(ctx.user.id, ctx.user.id, ctx.user.id);

    const refToday = todayIso();
    sendJson(ctx.res, 200, {
      cats: rows.map((r) => enrichOwnerCat(r, ctx.user.rehoming_min_days, refToday))
    });
  });

  router.add('POST', '/api/owner/cats', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);

    const name = cleanText(body.name, 80);
    const birthDate = cleanText(body.birth_date, 20);
    const vaccinationSummary = cleanText(body.vaccination_summary, 240);
    const status = body.status ? cleanText(body.status, 24) : 'Available';
    const litterId = body.litter_id ? Number(body.litter_id) : null;
    const motherId = body.mother_id ? Number(body.mother_id) : null;
    const fatherId = body.father_id ? Number(body.father_id) : null;

    if (!name || !birthDate || !vaccinationSummary) {
      return sendError(ctx.res, 400, 'Name, birth date, and vaccination status summary are required.');
    }
    if (!isValidIsoDate(birthDate) || birthDate > todayIso()) {
      return sendError(ctx.res, 400, 'Birth date must be a valid date on or before today.');
    }
    if (!['Available', 'Adult', 'Rehomed', 'Passed Away'].includes(status)) {
      return sendError(ctx.res, 400, 'New cats can only be created as Available, Adult, Rehomed, or Passed Away (use Reservations for Reserved).');
    }

    const breed = findBreed(ctx, body.breed_id);
    if (!breed) return sendError(ctx.res, 404, 'Selected breed does not belong to your account.');

    if (litterId !== null) {
      if (!Number.isInteger(litterId)) return sendError(ctx.res, 400, 'Invalid litter ID.');
      const litter = ctx.db.prepare('SELECT id FROM litters WHERE id = ? AND owner_id = ?').get(litterId, ctx.user.id);
      if (!litter) return sendError(ctx.res, 404, 'Selected litter does not belong to your account.');
    }

    if (motherId && fatherId && motherId === fatherId) {
      return sendError(ctx.res, 400, 'Mother and father cannot be the same cat.');
    }

    let motherLabel = cleanText(body.mother_label, 80) || 'Unknown';
    let fatherLabel = cleanText(body.father_label, 80) || 'Unknown';

    if (motherId !== null) {
      const m = ctx.db.prepare('SELECT id, name, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(motherId, ctx.user.id);
      if (!m) return sendError(ctx.res, 404, 'Mother cat not found in your records.');
      if (m.birth_date >= birthDate) return sendError(ctx.res, 400, 'Mother cat must be strictly older than this cat.');
      if (!body.mother_label) motherLabel = m.name;
    }

    if (fatherId !== null) {
      const f = ctx.db.prepare('SELECT id, name, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(fatherId, ctx.user.id);
      if (!f) return sendError(ctx.res, 404, 'Father cat not found in your records.');
      if (f.birth_date >= birthDate) return sendError(ctx.res, 400, 'Father cat must be strictly older than this cat.');
      if (!body.father_label) fatherLabel = f.name;
    }

    const dup = ctx.db.prepare(`
      SELECT id FROM cats WHERE owner_id = ? AND LOWER(name) = LOWER(?) AND birth_date = ?
    `).get(ctx.user.id, name, birthDate);
    if (dup) {
      return sendError(ctx.res, 409, `A cat profile named "${name}" with birth date ${birthDate} already exists.`);
    }

    let pricePhp = null;
    if (body.price_php !== undefined && body.price_php !== null && body.price_php !== '') {
      pricePhp = roundMoney(body.price_php);
      if (!Number.isFinite(pricePhp) || pricePhp < 0) {
        return sendError(ctx.res, 400, 'Price must be zero or positive.');
      }
    }

    const sex = cleanText(body.sex, 16);
    if (sex && !['Male', 'Female'].includes(sex)) {
      return sendError(ctx.res, 400, 'Sex must be Male, Female, or blank.');
    }

    const icon = cleanText(body.icon, 40);
    if (icon && !isCatIcon(icon)) {
      return sendError(ctx.res, 400, 'Choose an icon from the list, or no icon.');
    }

    const catCode = generateUniqueCatCode(ctx.db);
    const placeholderLabel = cleanText(body.placeholder_label, 140) || photoLabel(name, breed.name);
    const now = new Date().toISOString();

    const res = ctx.db.prepare(`
      INSERT INTO cats (
        cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
        mother_id, father_id, mother_label, father_label, pedigree_info, personality,
        vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
        price_php, photo_path, placeholder_label, icon, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
    `).run(
      catCode,
      ctx.user.id,
      litterId,
      name,
      breed.id,
      cleanText(body.color, 80),
      sex,
      birthDate,
      status,
      motherId,
      fatherId,
      motherLabel,
      fatherLabel,
      cleanText(body.pedigree_info, 240),
      cleanText(body.personality, 300),
      vaccinationSummary,
      cleanText(body.deworming_summary, 240),
      cleanText(body.diet, 240),
      cleanText(body.registration_papers, 160),
      cleanText(body.medical_notes, 600),
      pricePhp,
      placeholderLabel,
      icon,
      now,
      now
    );

    const created = ctx.db.prepare(`
      SELECT c.*, b.name AS breed_name, l.litter_name AS litter_name
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE c.id = ?
    `).get(res.lastInsertRowid);

    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'cat',
      entityId: created.id,
      action: 'CREATE',
      afterObj: { cat_code: created.cat_code, name: created.name, status: created.status }
    });

    sendJson(ctx.res, 201, { cat: enrichOwnerCat(created, ctx.user.rehoming_min_days, todayIso()) });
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

    // Lock price once a reservation is Confirmed
    if (activeRes && body.price_php !== undefined) {
      const nextP = body.price_php === null || body.price_php === '' ? null : roundMoney(body.price_php);
      if (nextP !== existing.price_php) {
        return sendError(ctx.res, 409, 'Price cannot be changed while this kitten has an active confirmed reservation.');
      }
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

    const breed = findBreed(ctx, body.breed_id !== undefined ? body.breed_id : existing.breed_id);
    if (!breed) return sendError(ctx.res, 404, 'Selected breed not found in your account.');

    const nextName = body.name !== undefined ? cleanText(body.name, 80) : existing.name;
    const nextBirthDate = body.birth_date !== undefined ? cleanText(body.birth_date, 20) : existing.birth_date;
    const nextVaccination = body.vaccination_summary !== undefined ? cleanText(body.vaccination_summary, 240) : existing.vaccination_summary;

    if (!nextName || !nextBirthDate || !nextVaccination) {
      return sendError(ctx.res, 400, 'Name, birth date, and vaccination summary cannot be blank.');
    }
    if (!isValidIsoDate(nextBirthDate) || nextBirthDate > todayIso()) {
      return sendError(ctx.res, 400, 'Birth date must be a valid date on or before today.');
    }

    const earliestLog = ctx.db.prepare('SELECT MIN(administered_date) AS min_date FROM health_logs WHERE cat_id = ?').get(id);
    if (earliestLog && earliestLog.min_date && nextBirthDate > earliestLog.min_date) {
      return sendError(ctx.res, 400, `Birth date cannot be later than existing health log (${earliestLog.min_date}).`);
    }

    const nextLitterId = body.litter_id !== undefined ? (body.litter_id ? Number(body.litter_id) : null) : existing.litter_id;
    if (nextLitterId !== null) {
      const litter = ctx.db.prepare('SELECT id FROM litters WHERE id = ? AND owner_id = ?').get(nextLitterId, ctx.user.id);
      if (!litter) return sendError(ctx.res, 404, 'Selected litter not found in your account.');
    }

    const nextMotherId = body.mother_id !== undefined ? (body.mother_id ? Number(body.mother_id) : null) : existing.mother_id;
    const nextFatherId = body.father_id !== undefined ? (body.father_id ? Number(body.father_id) : null) : existing.father_id;
    if (nextMotherId === id || nextFatherId === id) {
      return sendError(ctx.res, 400, 'A cat cannot be its own parent.');
    }
    if (nextMotherId && nextFatherId && nextMotherId === nextFatherId) {
      return sendError(ctx.res, 400, 'Mother and father cannot be the same cat.');
    }

    let motherLabel = body.mother_label !== undefined ? (cleanText(body.mother_label, 80) || 'Unknown') : existing.mother_label;
    let fatherLabel = body.father_label !== undefined ? (cleanText(body.father_label, 80) || 'Unknown') : existing.father_label;

    if (nextMotherId !== null) {
      const m = ctx.db.prepare('SELECT id, name, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(nextMotherId, ctx.user.id);
      if (!m) return sendError(ctx.res, 404, 'Mother cat not found in your records.');
      if (m.birth_date >= nextBirthDate) return sendError(ctx.res, 400, 'Mother must be older than the cat.');
      if (body.mother_label === undefined) motherLabel = m.name;
    }
    if (nextFatherId !== null) {
      const f = ctx.db.prepare('SELECT id, name, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(nextFatherId, ctx.user.id);
      if (!f) return sendError(ctx.res, 404, 'Father cat not found in your records.');
      if (f.birth_date >= nextBirthDate) return sendError(ctx.res, 400, 'Father must be older than the cat.');
      if (body.father_label === undefined) fatherLabel = f.name;
    }

    const nextSex = body.sex !== undefined ? cleanText(body.sex, 16) : existing.sex;
    if (nextSex && !['Male', 'Female'].includes(nextSex)) {
      return sendError(ctx.res, 400, 'Sex must be Male, Female, or blank.');
    }

    const nextIcon = body.icon !== undefined ? cleanText(body.icon, 40) : existing.icon;
    if (nextIcon && !isCatIcon(nextIcon)) {
      return sendError(ctx.res, 400, 'Choose an icon from the list, or no icon.');
    }

    let nextPrice = existing.price_php;
    if (body.price_php !== undefined) {
      if (body.price_php === null || body.price_php === '') {
        nextPrice = null;
      } else {
        const parsed = roundMoney(body.price_php);
        if (!Number.isFinite(parsed) || parsed < 0) return sendError(ctx.res, 400, 'Price must be zero or positive.');
        nextPrice = parsed;
      }
    }

    const dup = ctx.db.prepare(`
      SELECT id FROM cats WHERE owner_id = ? AND LOWER(name) = LOWER(?) AND birth_date = ? AND id != ?
    `).get(ctx.user.id, nextName, nextBirthDate, id);
    if (dup) return sendError(ctx.res, 409, 'Another cat with that name and birth date already exists.');

    // The photo label can name the breed, so it must follow when the breed changes
    const oldBreed = findBreed(ctx, existing.breed_id);
    let nextLabel = existing.placeholder_label;
    if (body.placeholder_label !== undefined) {
      nextLabel = cleanText(body.placeholder_label, 140) || photoLabel(nextName, breed.name);
    } else if (oldBreed?.name && oldBreed.id !== breed.id && nextLabel.includes(oldBreed.name)) {
      nextLabel = photoLabel(nextName, breed.name);
    }

    const now = new Date().toISOString();
    ctx.db.prepare(`
      UPDATE cats SET
        sort_order = CASE WHEN litter_id IS ? THEN sort_order END, -- a new litter: no place chosen yet
        litter_id = ?, name = ?, breed_id = ?, color = ?, sex = ?, birth_date = ?, status = ?,
        mother_id = ?, father_id = ?, mother_label = ?, father_label = ?,
        pedigree_info = ?, personality = ?, vaccination_summary = ?, deworming_summary = ?,
        diet = ?, registration_papers = ?, medical_notes = ?, price_php = ?,
        placeholder_label = ?, icon = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      nextLitterId,
      nextLitterId,
      nextName,
      breed.id,
      body.color !== undefined ? cleanText(body.color, 80) : existing.color,
      nextSex,
      nextBirthDate,
      nextStatus,
      nextMotherId,
      nextFatherId,
      motherLabel,
      fatherLabel,
      body.pedigree_info !== undefined ? cleanText(body.pedigree_info, 240) : existing.pedigree_info,
      body.personality !== undefined ? cleanText(body.personality, 300) : existing.personality,
      nextVaccination,
      body.deworming_summary !== undefined ? cleanText(body.deworming_summary, 240) : existing.deworming_summary,
      body.diet !== undefined ? cleanText(body.diet, 240) : existing.diet,
      body.registration_papers !== undefined ? cleanText(body.registration_papers, 160) : existing.registration_papers,
      body.medical_notes !== undefined ? cleanText(body.medical_notes, 600) : existing.medical_notes,
      nextPrice,
      nextLabel,
      nextIcon,
      now,
      id,
      ctx.user.id
    );

    if (nextStatus === 'Passed Away') {
      ctx.db.prepare('UPDATE cats SET share_token = NULL, share_enabled = 0, shared_at = NULL WHERE id = ?').run(id);
    }

    const updated = ctx.db.prepare(`
      SELECT c.*, b.name AS breed_name, l.litter_name AS litter_name
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE c.id = ?
    `).get(id);

    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'cat',
      entityId: id,
      action: 'UPDATE',
      beforeObj: { name: existing.name, status: existing.status, price_php: existing.price_php },
      afterObj: { name: updated.name, status: updated.status, price_php: updated.price_php }
    });

    sendJson(ctx.res, 200, { cat: enrichOwnerCat(updated, ctx.user.rehoming_min_days, todayIso()) });
  });

  router.add('POST', '/api/owner/cats/:id/photo', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const cat = ctx.db.prepare('SELECT id, photo_path FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!cat) return sendError(ctx.res, 404, 'Cat profile not found.');

    const saved = saveUploadedImage(ctx.uploadsDir, await readJsonBody(ctx.req, MAX_UPLOAD_BODY_BYTES));
    if (saved.error) return sendError(ctx.res, saved.status, saved.error);
    deleteUploadedImage(ctx.uploadsDir, cat.photo_path);

    const publicUrl = saved.url;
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

    deleteUploadedImage(ctx.uploadsDir, cat.photo_path);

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

    // A new due date starts a new alert, even if the old one was done
    const doneAt = nextDueDate === existing.next_due_date ? existing.done_at : null;
    ctx.db.prepare(`
      UPDATE health_logs SET log_type = ?, title = ?, administered_date = ?, next_due_date = ?, notes = ?, done_at = ?
      WHERE id = ? AND cat_id = ? AND owner_id = ?
    `).run(logType, title, administeredDate, nextDueDate, notes, doneAt, logId, id, ctx.user.id);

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

  // The due treatment was given: save it as a new record and end the old alert
  router.add('POST', '/api/owner/cats/:id/health/:logId/done', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { db, user } = ctx;
    const due = db.prepare(`
      SELECT h.*, c.birth_date FROM health_logs h JOIN cats c ON c.id = h.cat_id
      WHERE h.id = ? AND h.cat_id = ? AND h.owner_id = ?
    `).get(Number(ctx.params.logId), Number(ctx.params.id), user.id);
    if (!due) return sendError(ctx.res, 404, 'Health log not found.');
    if (!due.next_due_date || due.done_at) return sendError(ctx.res, 409, 'This alert is already done.');

    const body = await readJsonBody(ctx.req);
    const givenDate = cleanText(body.administered_date, 20) || todayIso();
    const nextDueDate = cleanText(body.next_due_date, 20) || null;
    if (!isValidIsoDate(givenDate) || givenDate > todayIso()) return sendError(ctx.res, 400, 'The date given must be today or earlier.');
    if (givenDate < due.birth_date) return sendError(ctx.res, 400, 'The date given cannot be before the cat was born.');
    if (nextDueDate && (!isValidIsoDate(nextDueDate) || nextDueDate <= givenDate)) {
      return sendError(ctx.res, 400, 'The next due date must be after the date given.');
    }

    const log = withTransaction(db, () => {
      const now = new Date().toISOString();
      const newId = db.prepare(`
        INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, '', ?)
      `).run(due.cat_id, user.id, due.log_type, due.title, givenDate, nextDueDate, now).lastInsertRowid;
      db.prepare('UPDATE health_logs SET done_at = ? WHERE id = ?').run(now, due.id);
      logAudit(db, {
        ownerId: user.id, entityType: 'health_log', entityId: Number(newId), action: 'CREATE',
        afterObj: { title: due.title, administered_date: givenDate, next_due_date: nextDueDate }, note: 'Alert marked as done'
      });
      return db.prepare('SELECT * FROM health_logs WHERE id = ?').get(newId);
    });
    sendJson(ctx.res, 201, { log });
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

    deleteUploadedImage(ctx.uploadsDir, existing.photo_path);

    ctx.db.prepare('DELETE FROM cats WHERE id = ? AND owner_id = ?').run(id, ctx.user.id);
    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'cat',
      entityId: id,
      action: 'DELETE',
      beforeObj: { cat_code: existing.cat_code, name: existing.name }
    });

    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/owner/cats/:id/share', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid cat ID.');

    const existing = ctx.db.prepare('SELECT id, cat_code, name, status, share_token, share_enabled FROM cats WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Cat profile not found.');
    if (existing.status === 'Passed Away') return sendError(ctx.res, 409, 'The card of a cat that has passed away cannot be shared.');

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
        c.cat_code, c.name, b.name AS breed_name, c.color, c.sex, c.birth_date, c.status,
        l.litter_name, c.mother_label, c.father_label, c.pedigree_info, c.personality,
        c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers,
        u.display_name AS owner_display_name, u.cattery_name
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      JOIN users u ON u.id = c.owner_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE c.id = ? AND c.owner_id = ?
    `).get(id, ctx.user.id);

    if (!row) return sendError(ctx.res, 404, 'Cat profile not found.');

    const healthLogs = ctx.db.prepare(`
      SELECT log_type, title, administered_date, next_due_date
      FROM health_logs
      WHERE cat_id = ? AND owner_id = ? AND log_type IN ('Vaccination', 'Deworming')
      ORDER BY administered_date DESC
    `).all(id, ctx.user.id);

    const age = computeAge(row.birth_date, todayIso());
    // Intentionally excludes price_php and private medical_notes per Restrictions.pdf
    const exportRecord = {
      exported_at: new Date().toISOString(),
      cattery_name: row.cattery_name,
      owner: row.owner_display_name,
      cat_code: row.cat_code,
      name: row.name,
      breed: row.breed_name || undefined, // left out when Unassigned
      color: row.color,
      sex: row.sex,
      birth_date: row.birth_date,
      age_label: age.label,
      status: row.status,
      litter_name: row.litter_name || '',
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
  <h1>${escapeHtml(exportRecord.name)} (${escapeHtml(exportRecord.cat_code)})</h1>
  <p class="meta">${escapeHtml(exportRecord.cattery_name)} — Managed by ${escapeHtml(exportRecord.owner)} | Exported ${escapeHtml(exportRecord.exported_at.slice(0, 10))} (Prices Excluded)</p>
  <table>
    ${exportRecord.breed ? `<tr><th>Breed</th><td>${escapeHtml(exportRecord.breed)}</td></tr>
    ` : ''}<tr><th>Color / Sex</th><td>${escapeHtml(exportRecord.color || '—')} / ${escapeHtml(exportRecord.sex || '—')}</td></tr>
    <tr><th>Birth Date / Age</th><td>${escapeHtml(exportRecord.birth_date)} (${escapeHtml(exportRecord.age_label)})</td></tr>
    <tr><th>Litter</th><td>${escapeHtml(exportRecord.litter_name || '—')}</td></tr>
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
