import { requireVisitor } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText, computeAge, parseUnknownFields, todayIso } from '../validators.js';

export function registerVisitorRoutes(router) {
  // A card stays in the collection, but its details disappear if the owner revokes the link.
  router.add('GET', '/api/visitor/cards', async (ctx) => {
    if (!requireVisitor(ctx)) return;
    const rows = ctx.db.prepare(`
      SELECT
        s.id, s.share_token, s.cat_name, s.saved_at,
        c.id AS cat_id, c.name, c.breed_name, c.birth_date, c.status, c.photo_path, c.placeholder_label,
        c.unknown_fields, u.cattery_name
      FROM saved_cards s
      LEFT JOIN cats c ON c.share_token = s.share_token AND c.share_enabled = 1
        AND EXISTS (SELECT 1 FROM users o WHERE o.id = c.owner_id AND o.is_active = 1)
      LEFT JOIN users u ON u.id = c.owner_id
      WHERE s.user_id = ?
      ORDER BY s.id DESC
    `).all(ctx.user.id);

    const today = todayIso();
    sendJson(ctx.res, 200, {
      cards: rows.map((r) => {
        const base = { id: r.id, share_token: r.share_token, saved_at: r.saved_at, name: r.cat_name, available: r.cat_id !== null };
        if (!base.available) return base;
        return {
          ...base,
          name: r.name,
          breed_name: parseUnknownFields(r.unknown_fields).includes('breed') ? '' : r.breed_name,
          age_label: computeAge(r.birth_date, today).label,
          status: r.status,
          photo_path: r.photo_path,
          placeholder_label: r.placeholder_label,
          cattery_name: r.cattery_name
        };
      })
    });
  });

  router.add('POST', '/api/visitor/cards', async (ctx) => {
    if (!requireVisitor(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const token = cleanText(body.token, 80).toLowerCase();
    const cat = ctx.db.prepare(`
      SELECT c.name FROM cats c JOIN users u ON u.id = c.owner_id
      WHERE c.share_token = ? AND c.share_enabled = 1 AND u.is_active = 1
    `).get(token);
    if (!cat) return sendError(ctx.res, 404, 'This cat card link is unavailable or has been revoked.');

    ctx.db.prepare(`
      INSERT INTO saved_cards (user_id, share_token, cat_name, saved_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, share_token) DO NOTHING
    `).run(ctx.user.id, token, cat.name, new Date().toISOString());
    const saved = ctx.db.prepare('SELECT id FROM saved_cards WHERE user_id = ? AND share_token = ?').get(ctx.user.id, token);
    sendJson(ctx.res, 201, { id: saved.id });
  });

  router.add('DELETE', '/api/visitor/cards/:id', async (ctx) => {
    if (!requireVisitor(ctx)) return;
    const res = ctx.db.prepare('DELETE FROM saved_cards WHERE id = ? AND user_id = ?').run(Number(ctx.params.id), ctx.user.id);
    if (res.changes === 0) return sendError(ctx.res, 404, 'Saved card not found.');
    sendJson(ctx.res, 200, { ok: true });
  });
}
