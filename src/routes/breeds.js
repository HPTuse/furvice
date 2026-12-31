import { requireOwner } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText } from '../validators.js';

export function registerBreedRoutes(router) {
  router.add('GET', '/api/owner/breeds', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const rows = ctx.db.prepare(`
      SELECT b.id, b.name, b.created_at, COUNT(c.id) AS cat_count
      FROM breeds b
      LEFT JOIN cats c ON c.breed_id = b.id
      WHERE b.owner_id = ?
      GROUP BY b.id
      ORDER BY LOWER(b.name) ASC
    `).all(ctx.user.id);
    sendJson(ctx.res, 200, { breeds: rows });
  });

  router.add('POST', '/api/owner/breeds', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const name = cleanText(body.name, 64);
    if (!name) {
      return sendError(ctx.res, 400, 'Breed name is required.');
    }
    if (name.toLowerCase() === 'unassigned') {
      return sendError(ctx.res, 400, '"Unassigned" already means no breed. Please use another name.');
    }

    const dup = ctx.db.prepare(`
      SELECT id FROM breeds WHERE owner_id = ? AND LOWER(name) = LOWER(?)
    `).get(ctx.user.id, name);
    if (dup) {
      return sendError(ctx.res, 409, `Breed "${name}" already exists.`);
    }

    const now = new Date().toISOString();
    const res = ctx.db.prepare(`
      INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)
    `).run(ctx.user.id, name, now);

    const breed = ctx.db.prepare('SELECT id, name, created_at FROM breeds WHERE id = ?').get(res.lastInsertRowid);
    sendJson(ctx.res, 201, { breed });
  });

  router.add('DELETE', '/api/owner/breeds/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid breed ID.');

    const breed = ctx.db.prepare('SELECT id, name FROM breeds WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!breed) return sendError(ctx.res, 404, 'Breed not found.');

    const inUse = ctx.db.prepare('SELECT COUNT(*) AS cnt FROM cats WHERE breed_id = ?').get(id);
    if (inUse.cnt > 0) {
      return sendError(ctx.res, 409, `Cannot delete "${breed.name}" because ${inUse.cnt} cat(s) use it.`);
    }

    ctx.db.prepare('DELETE FROM breeds WHERE id = ? AND owner_id = ?').run(id, ctx.user.id);
    sendJson(ctx.res, 200, { ok: true });
  });
}
