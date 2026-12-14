import { requireOwner } from '../auth.js';
import { logAudit } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText, isValidIsoDate, todayIso } from '../validators.js';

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
      JOIN breeds b ON b.id = c.breed_id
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
      }))
    });
  });

  router.add('POST', '/api/owner/litters', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const litterName = cleanText(body.litter_name, 100);
    const litterDate = cleanText(body.litter_date, 20);
    const parentBreeds = cleanText(body.parent_breeds, 160);
    const notes = cleanText(body.notes, 500);
    const motherId = body.mother_id ? Number(body.mother_id) : null;
    const fatherId = body.father_id ? Number(body.father_id) : null;

    if (!litterName || !litterDate || !parentBreeds) {
      return sendError(ctx.res, 400, 'Litter name, litter date, and breed of parents are required.');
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
    const res = ctx.db.prepare(`
      INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, mother_id, father_id, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(ctx.user.id, litterName, litterDate, parentBreeds, motherId, fatherId, notes, now);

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
    const motherId = body.mother_id !== undefined ? (body.mother_id ? Number(body.mother_id) : null) : existing.mother_id;
    const fatherId = body.father_id !== undefined ? (body.father_id ? Number(body.father_id) : null) : existing.father_id;

    if (!litterName || !litterDate || !parentBreeds) {
      return sendError(ctx.res, 400, 'Litter name, litter date, and breed of parents are required.');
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
      SET litter_name = ?, litter_date = ?, parent_breeds = ?, mother_id = ?, father_id = ?, notes = ?
      WHERE id = ? AND owner_id = ?
    `).run(litterName, litterDate, parentBreeds, motherId, fatherId, notes, id, ctx.user.id);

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
}
