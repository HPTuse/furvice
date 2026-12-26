import { hashPassword, requireSuperuser } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { copyDefaultTerms } from '../terms.js';
import { cleanText } from '../validators.js';

export function registerAdminRoutes(router) {
  router.add('GET', '/api/admin/owners', async (ctx) => {
    if (!requireSuperuser(ctx)) return;
    const rows = ctx.db.prepare(`
      SELECT id, username, display_name, cattery_name, google_email, role, is_active, pickup_area_note, created_at
      FROM users
      WHERE role != 'visitor'
      ORDER BY role DESC, id ASC
    `).all();
    sendJson(ctx.res, 200, { accounts: rows });
  });

  router.add('POST', '/api/admin/owners', async (ctx) => {
    if (!requireSuperuser(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const username = cleanText(body.username, 64).toLowerCase();
    const displayName = cleanText(body.display_name, 100);
    const catteryName = cleanText(body.cattery_name, 100) || `${displayName}'s Cattery`;
    const password = typeof body.password === 'string' ? body.password : '';
    const pickupAreaNote = cleanText(body.pickup_area_note, 160);
    const contactMessenger = cleanText(body.contact_messenger, 160);
    const contactPhone = cleanText(body.contact_phone, 64);

    if (!username || !/^[a-z0-9._-]{3,32}$/.test(username)) {
      return sendError(ctx.res, 400, 'Username must be 3-32 characters (letters, numbers, dot, underscore, hyphen).');
    }
    if (!displayName) {
      return sendError(ctx.res, 400, 'Display name is required.');
    }
    if (password.length < 6) {
      return sendError(ctx.res, 400, 'Password must be at least 6 characters.');
    }

    const existing = ctx.db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username);
    if (existing) {
      return sendError(ctx.res, 409, 'Username already exists.');
    }

    const now = new Date().toISOString();
    const res = ctx.db.prepare(`
      INSERT INTO users (
        username, display_name, cattery_name, password_hash, role, is_active,
        pickup_area_note, contact_messenger, contact_phone, created_at
      ) VALUES (?, ?, ?, ?, 'owner', 1, ?, ?, ?, ?)
    `).run(username, displayName, catteryName, hashPassword(password), pickupAreaNote, contactMessenger, contactPhone, now);
    copyDefaultTerms(ctx.db, Number(res.lastInsertRowid));

    const created = ctx.db.prepare(`
      SELECT id, username, display_name, cattery_name, role, is_active, pickup_area_note, created_at
      FROM users WHERE id = ?
    `).get(res.lastInsertRowid);

    sendJson(ctx.res, 201, { account: created });
  });

  router.add('PATCH', '/api/admin/owners/:id', async (ctx) => {
    if (!requireSuperuser(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid account ID.');

    const target = ctx.db.prepare('SELECT id, role, is_active, display_name, cattery_name FROM users WHERE id = ?').get(id);
    if (!target) return sendError(ctx.res, 404, 'Account not found.');

    const body = await readJsonBody(ctx.req);
    if (body.role !== undefined && body.role !== target.role) {
      return sendError(ctx.res, 403, 'Account roles cannot be modified.');
    }

    const nextActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : target.is_active;
    if (target.id === ctx.user.id && nextActive === 0) {
      return sendError(ctx.res, 400, 'You cannot deactivate your own active superuser session.');
    }

    const nextDisplay = body.display_name !== undefined ? cleanText(body.display_name, 100) : target.display_name;
    const nextCattery = body.cattery_name !== undefined ? cleanText(body.cattery_name, 100) : target.cattery_name;
    if (!nextDisplay) return sendError(ctx.res, 400, 'Display name cannot be blank.');

    ctx.db.prepare(`
      UPDATE users SET is_active = ?, display_name = ?, cattery_name = ? WHERE id = ?
    `).run(nextActive, nextDisplay, nextCattery || target.cattery_name, id);

    const updated = ctx.db.prepare(`
      SELECT id, username, display_name, cattery_name, role, is_active, pickup_area_note, created_at
      FROM users WHERE id = ?
    `).get(id);

    sendJson(ctx.res, 200, { account: updated });
  });
}
