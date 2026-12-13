import { createSession, destroySession, verifyPassword } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText } from '../validators.js';

export function registerAuthRoutes(router) {
  router.add('POST', '/api/auth/login', async (ctx) => {
    const body = await readJsonBody(ctx.req);
    const username = cleanText(body.username, 64).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return sendError(ctx.res, 400, 'Username and password are required.');
    }

    const row = ctx.db.prepare(`
      SELECT
        id, username, display_name, cattery_name, password_hash, role, is_active,
        rehoming_min_days, strict_rehoming_age, food_refill_days, litter_refill_days,
        pickup_area_note, contact_messenger, contact_phone, created_at
      FROM users
      WHERE LOWER(username) = ?
    `).get(username);

    if (!row || !verifyPassword(password, row.password_hash)) {
      return sendError(ctx.res, 401, 'Invalid username or password.');
    }
    if (row.is_active !== 1) {
      return sendError(ctx.res, 403, 'This account is inactive.');
    }

    const { cookieHeader } = createSession(ctx.db, row.id);
    const { password_hash: _pw, ...user } = row;
    sendJson(ctx.res, 200, { user }, { 'Set-Cookie': cookieHeader });
  });

  router.add('POST', '/api/auth/logout', async (ctx) => {
    const cookieHeader = destroySession(ctx.db, ctx.req);
    sendJson(ctx.res, 200, { ok: true }, { 'Set-Cookie': cookieHeader });
  });

  router.add('GET', '/api/auth/me', async (ctx) => {
    sendJson(ctx.res, 200, { user: ctx.user || null });
  });
}
