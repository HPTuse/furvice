import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { isCatIcon } from '../../public/catIcons.js';
import { cleanText, isValidIsoDate, todayIso } from '../validators.js';

const LITTERS_NOW = 'SELECT id FROM litters WHERE owner_id = ? ORDER BY sort_order, litter_date DESC, id DESC';

function savePlaces(db, table, ids) {
  const stmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
  ids.forEach((id, i) => stmt.run(i + 1, id));
}

// The place of a new litter: above the others, which first get the place they have now
export function topLitterPlace(db, ownerId) {
  savePlaces(db, 'litters', db.prepare(LITTERS_NOW).all(ownerId).map((l) => l.id));
  return 0;
}

// A list of different whole numbers, or null
function cleanIds(list) {
  if (!Array.isArray(list) || !list.every((id) => Number.isInteger(id)) || new Set(list).size !== list.length) return null;
  return list;
}

const sameIds = (a, b) => a.length === b.length && a.every((id) => b.includes(id));

export function registerLitterRoutes(router) {
  router.add('GET', '/api/owner/litters', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const litters = ctx.db.prepare(`
      SELECT
        l.*,
        m.name AS mother_name,
        f.name AS father_name
      FROM litters l
      LEFT JOIN cats m ON m.id = l.mother_id
      LEFT JOIN cats f ON f.id = l.father_id
      WHERE l.owner_id = ?
      ORDER BY l.litter_date DESC, l.id DESC
    `).all(ctx.user.id);

    const cats = ctx.db.prepare(`
      SELECT c.id, c.cat_code, c.name, c.litter_id, c.status, b.name AS breed_name
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE c.owner_id = ? AND c.litter_id IS NOT NULL
      ORDER BY c.id ASC
    `).all(ctx.user.id);

    const catsByLitter = new Map();
    for (const c of cats) {
      if (!catsByLitter.has(c.litter_id)) catsByLitter.set(c.litter_id, []);
      catsByLitter.get(c.litter_id).push(c);
    }

    sendJson(ctx.res, 200, {
      litters: litters.map((l) => ({
        ...l,
        cats: catsByLitter.get(l.id) || []
      })),
      adults_color: ctx.db.prepare('SELECT adults_color FROM users WHERE id = ?').get(ctx.user.id).adults_color
    });
  });

  router.add('POST', '/api/owner/litters', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const litterName = cleanText(body.litter_name, 100);
    const litterDate = cleanText(body.litter_date, 20);
    const parentBreeds = cleanText(body.parent_breeds, 160);
    const notes = cleanText(body.notes, 500);
    const icon = cleanText(body.icon, 40);
    const motherId = body.mother_id ? Number(body.mother_id) : null;
    const fatherId = body.father_id ? Number(body.father_id) : null;

    if (!litterName || !litterDate) {
      return sendError(ctx.res, 400, 'Litter name and litter date are required.');
    }
    if (icon && !isCatIcon(icon)) {
      return sendError(ctx.res, 400, 'Choose an icon from the list, or no icon.');
    }
    if (!isValidIsoDate(litterDate)) {
      return sendError(ctx.res, 400, 'Invalid litter date (expected YYYY-MM-DD).');
    }
    if (litterDate > todayIso()) {
      return sendError(ctx.res, 400, 'Litter date cannot be in the future.');
    }
    if (motherId && fatherId && motherId === fatherId) {
      return sendError(ctx.res, 400, 'Mother and father cannot be the same cat.');
    }

    for (const pid of [motherId, fatherId]) {
      if (pid !== null) {
        if (!Number.isInteger(pid)) return sendError(ctx.res, 400, 'Invalid parent cat ID.');
        const p = ctx.db.prepare('SELECT id, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(pid, ctx.user.id);
        if (!p) return sendError(ctx.res, 404, 'Parent cat not found in your records.');
        if (p.birth_date >= litterDate) {
          return sendError(ctx.res, 400, 'Parent cat must be older than the litter date.');
        }
      }
    }

    const now = new Date().toISOString();
    const res = withTransaction(ctx.db, () => ctx.db.prepare(`
      INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, mother_id, father_id, notes, icon, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ctx.user.id, litterName, litterDate, parentBreeds, motherId, fatherId, notes, icon, topLitterPlace(ctx.db, ctx.user.id), now));

    const created = ctx.db.prepare('SELECT * FROM litters WHERE id = ?').get(res.lastInsertRowid);
    sendJson(ctx.res, 201, { litter: { ...created, cats: [] } });
  });

  router.add('PATCH', '/api/owner/litters/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid litter ID.');

    const existing = ctx.db.prepare('SELECT * FROM litters WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Litter not found.');

    const body = await readJsonBody(ctx.req);
    const litterName = body.litter_name !== undefined ? cleanText(body.litter_name, 100) : existing.litter_name;
    const litterDate = body.litter_date !== undefined ? cleanText(body.litter_date, 20) : existing.litter_date;
    const parentBreeds = body.parent_breeds !== undefined ? cleanText(body.parent_breeds, 160) : existing.parent_breeds;
    const notes = body.notes !== undefined ? cleanText(body.notes, 500) : existing.notes;
    const icon = body.icon !== undefined ? cleanText(body.icon, 40) : existing.icon;
    const motherId = body.mother_id !== undefined ? (body.mother_id ? Number(body.mother_id) : null) : existing.mother_id;
    const fatherId = body.father_id !== undefined ? (body.father_id ? Number(body.father_id) : null) : existing.father_id;

    if (!litterName || !litterDate) {
      return sendError(ctx.res, 400, 'Litter name and litter date are required.');
    }
    if (icon && !isCatIcon(icon)) {
      return sendError(ctx.res, 400, 'Choose an icon from the list, or no icon.');
    }
    if (!isValidIsoDate(litterDate) || litterDate > todayIso()) {
      return sendError(ctx.res, 400, 'Litter date must be a valid date on or before today.');
    }
    if (motherId && fatherId && motherId === fatherId) {
      return sendError(ctx.res, 400, 'Mother and father cannot be the same cat.');
    }

    for (const pid of [motherId, fatherId]) {
      if (pid !== null) {
        const p = ctx.db.prepare('SELECT id, birth_date FROM cats WHERE id = ? AND owner_id = ?').get(pid, ctx.user.id);
        if (!p) return sendError(ctx.res, 404, 'Parent cat not found in your records.');
        if (p.birth_date >= litterDate) {
          return sendError(ctx.res, 400, 'Parent cat must be older than the litter date.');
        }
      }
    }

    ctx.db.prepare(`
      UPDATE litters
      SET litter_name = ?, litter_date = ?, parent_breeds = ?, mother_id = ?, father_id = ?, notes = ?, icon = ?
      WHERE id = ? AND owner_id = ?
    `).run(litterName, litterDate, parentBreeds, motherId, fatherId, notes, icon, id, ctx.user.id);

    const updated = ctx.db.prepare('SELECT * FROM litters WHERE id = ?').get(id);
    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'litter',
      entityId: id,
      action: 'UPDATE',
      beforeObj: existing,
      afterObj: updated
    });
    sendJson(ctx.res, 200, { litter: updated });
  });

  router.add('DELETE', '/api/owner/litters/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid litter ID.');

    const existing = ctx.db.prepare('SELECT * FROM litters WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Litter not found.');

    const catCount = ctx.db.prepare('SELECT COUNT(*) AS cnt FROM cats WHERE litter_id = ?').get(id).cnt;
    if (catCount > 0) {
      return sendError(ctx.res, 409, `Cannot delete "${existing.litter_name}" while ${catCount} cat(s) are assigned to it.`);
    }

    ctx.db.prepare('DELETE FROM litters WHERE id = ? AND owner_id = ?').run(id, ctx.user.id);
    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'litter',
      entityId: id,
      action: 'DELETE',
      beforeObj: existing
    });

    sendJson(ctx.res, 200, { ok: true });
  });

  // --- Catalog > By Litter: colors and places ---

  // The color of one bar. No litter: the bar of cats without a litter. No color: the normal one.
  router.add('PUT', '/api/owner/catalog/color', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { litter_id: litterId = null, color } = await readJsonBody(ctx.req);
    if (typeof color !== 'string' || !/^(#[0-9a-f]{6})?$/i.test(color)) {
      return sendError(ctx.res, 400, 'Choose a color from the list or your own color.');
    }
    const res = litterId === null
      ? ctx.db.prepare('UPDATE users SET adults_color = ? WHERE id = ?').run(color, ctx.user.id)
      : ctx.db.prepare('UPDATE litters SET color = ? WHERE id = ? AND owner_id = ?').run(color, Number(litterId), ctx.user.id);
    if (!res.changes) return sendError(ctx.res, 404, 'Litter not found.');
    sendJson(ctx.res, 200, { color });
  });

  // All litters of the owner, from top to bottom
  router.add('PUT', '/api/owner/catalog/litters', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const ids = cleanIds((await readJsonBody(ctx.req)).litter_ids);
    if (!ids) return sendError(ctx.res, 400, 'Invalid list of litters.');
    if (!sameIds(ids, ctx.db.prepare(LITTERS_NOW).all(ctx.user.id).map((l) => l.id))) {
      return sendError(ctx.res, 409, 'Your litters changed in another window. Please try again.');
    }
    withTransaction(ctx.db, () => savePlaces(ctx.db, 'litters', ids));
    sendJson(ctx.res, 200, { ok: true });
  });

  // The cats of one or more litters, in order. A cat that was in another litter moves; only
  // its litter and its place change. Every cat that is in these litters now must be in a list.
  router.add('PUT', '/api/owner/catalog/cats', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { groups } = await readJsonBody(ctx.req);
    const isGroup = (g) => g && (g.litter_id === null || Number.isInteger(g.litter_id)) && cleanIds(g.cat_ids);
    if (!Array.isArray(groups) || !groups.length || !groups.every(isGroup)
      || new Set(groups.map((g) => g.litter_id)).size !== groups.length || !cleanIds(groups.flatMap((g) => g.cat_ids))) {
      return sendError(ctx.res, 400, 'Invalid list of cats.');
    }

    const litters = new Map(ctx.db.prepare('SELECT id, litter_name FROM litters WHERE owner_id = ?').all(ctx.user.id).map((l) => [l.id, l.litter_name]));
    const cats = new Map(ctx.db.prepare('SELECT id, name, litter_id FROM cats WHERE owner_id = ?').all(ctx.user.id).map((c) => [c.id, c]));
    if (groups.some((g) => g.litter_id !== null && !litters.has(g.litter_id))) return sendError(ctx.res, 404, 'Litter not found.');
    const listed = groups.flatMap((g) => g.cat_ids);
    if (listed.some((id) => !cats.has(id))) return sendError(ctx.res, 404, 'Cat profile not found.');
    if ([...cats.values()].some((c) => groups.some((g) => g.litter_id === c.litter_id) && !listed.includes(c.id))) {
      return sendError(ctx.res, 409, 'Your cats changed in another window. Please try again.');
    }

    withTransaction(ctx.db, () => {
      const moveCat = ctx.db.prepare('UPDATE cats SET litter_id = ? WHERE id = ?');
      for (const g of groups) {
        for (const cat of g.cat_ids.map((id) => cats.get(id)).filter((c) => c.litter_id !== g.litter_id)) {
          moveCat.run(g.litter_id, cat.id);
          logAudit(ctx.db, {
            ownerId: ctx.user.id,
            entityType: 'cat',
            entityId: cat.id,
            action: 'UPDATE',
            beforeObj: { name: cat.name, litter: litters.get(cat.litter_id) || 'No litter' },
            afterObj: { name: cat.name, litter: litters.get(g.litter_id) || 'No litter' }
          });
        }
        savePlaces(ctx.db, 'cats', g.cat_ids);
      }
    });
    sendJson(ctx.res, 200, { ok: true });
  });
}
