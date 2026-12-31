import {
  createSession,
  createVisitorSession,
  destroySession,
  destroyVisitorSession,
  getVisitorUser,
  hashPassword,
  verifyPassword
} from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText } from '../validators.js';

const MAX_WRONG_PASSWORDS = 5;
const LOCK_MS = 5 * 60 * 1000;
const FORGET_MS = 60 * 60 * 1000;
// Checked when the username does not exist, so both cases take the same time
const NO_ACCOUNT_HASH = hashPassword('no such account');

// Counts wrong passwords in a row for one username from one place
function createLoginGuard() {
  const tries = new Map();
  const keyOf = (ctx, kind, username) => `${kind}|${ctx.req.socket.remoteAddress}|${username}`;
  return {
    // Sends the "wait" message and returns true while this username is blocked
    isBlocked(ctx, kind, username) {
      const left = (tries.get(keyOf(ctx, kind, username))?.lockedUntil || 0) - Date.now();
      if (left <= 0) return false;
      const minutes = Math.ceil(left / 60000);
      sendError(ctx.res, 429, `Too many wrong passwords. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`);
      return true;
    },
    wrong(ctx, kind, username, message) {
      const now = Date.now();
      for (const [key, t] of tries) if (now - t.last > FORGET_MS) tries.delete(key);
      const key = keyOf(ctx, kind, username);
      const seen = tries.get(key);
      const count = (seen && !seen.lockedUntil ? seen.count : 0) + 1;
      tries.set(key, { count, last: now, lockedUntil: count >= MAX_WRONG_PASSWORDS ? now + LOCK_MS : 0 });
      if (!this.isBlocked(ctx, kind, username)) sendError(ctx.res, 401, message);
    },
    correct(ctx, kind, username) {
      tries.delete(keyOf(ctx, kind, username));
    }
  };
}

export function registerAuthRoutes(router) {
  const guard = createLoginGuard();

  router.add('POST', '/api/auth/login', async (ctx) => {
    const body = await readJsonBody(ctx.req);
    const username = cleanText(body.username, 64).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return sendError(ctx.res, 400, 'Username and password are required.');
    }
    if (guard.isBlocked(ctx, 'owner', username)) return;

    const row = ctx.db.prepare(`
      SELECT
        id, username, display_name, cattery_name, password_hash, role, is_active,
        rehoming_min_days, strict_rehoming_age, food_refill_days, litter_refill_days,
        pickup_area_note, contact_messenger, contact_phone, created_at
      FROM users
      WHERE LOWER(username) = ?
    `).get(username);

    if (!verifyPassword(password, row?.password_hash || NO_ACCOUNT_HASH) || !row) {
      return guard.wrong(ctx, 'owner', username, 'Invalid username or password.');
    }
    guard.correct(ctx, 'owner', username);
    if (row.is_active !== 1) {
      return sendError(ctx.res, 403, 'This account is inactive.');
    }

    const { cookieHeader } = createSession(ctx.db, row.id);
    const { password_hash: _pw, ...user } = row;
    sendJson(ctx.res, 200, { user }, { 'Set-Cookie': cookieHeader });
  });

  router.add('POST', '/api/auth/logout', async (ctx) => {
    const ownerClear = destroySession(ctx.db, ctx.req);
    const visitorClear = destroyVisitorSession(ctx.db, ctx.req);
    sendJson(ctx.res, 200, { ok: true }, { 'Set-Cookie': [ownerClear, visitorClear] });
  });

  router.add('GET', '/api/auth/me', async (ctx) => {
    const visitor = getVisitorUser(ctx.db, ctx.req);
    sendJson(ctx.res, 200, { user: ctx.user || null, visitor: visitor || null });
  });

  // ---- VISITOR AUTH & SAVED COLLECTIBLE CARDS ----
  router.add('POST', '/api/visitor/register', async (ctx) => {
    const body = await readJsonBody(ctx.req);
    const username = cleanText(body.username, 40).toLowerCase().replace(/[^a-z0-9_.-]/g, '');
    const displayName = cleanText(body.display_name, 80) || username;
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || password.length < 4) {
      return sendError(ctx.res, 400, 'Username and a password of at least 4 characters are required.');
    }

    const existing = ctx.db.prepare('SELECT id FROM visitors WHERE LOWER(username) = ?').get(username);
    if (existing) {
      return sendError(ctx.res, 409, 'That visitor username is already registered.');
    }

    const now = new Date().toISOString();
    const res = ctx.db.prepare(`
      INSERT INTO visitors (username, display_name, password_hash, created_at)
      VALUES (?, ?, ?, ?)
    `).run(username, displayName, hashPassword(password), now);

    const visitorId = Number(res.lastInsertRowid);
    const { cookieHeader } = createVisitorSession(ctx.db, visitorId);
    sendJson(ctx.res, 201, {
      visitor: { id: visitorId, username, display_name: displayName, role: 'visitor', created_at: now }
    }, { 'Set-Cookie': cookieHeader });
  });

  router.add('POST', '/api/visitor/login', async (ctx) => {
    const body = await readJsonBody(ctx.req);
    const username = cleanText(body.username, 64).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return sendError(ctx.res, 400, 'Username and password are required.');
    }
    if (guard.isBlocked(ctx, 'visitor', username)) return;

    // Ensure demo visitor account exists for easy pitch demos
    if (username === 'visitor') {
      const demo = ctx.db.prepare('SELECT id FROM visitors WHERE LOWER(username) = ?').get('visitor');
      if (!demo) {
        ctx.db.prepare(`
          INSERT INTO visitors (username, display_name, password_hash, created_at)
          VALUES ('visitor', 'Cat Collector', ?, ?)
        `).run(hashPassword('visitor2026'), new Date().toISOString());
      }
    }

    const row = ctx.db.prepare('SELECT * FROM visitors WHERE LOWER(username) = ?').get(username);
    if (!verifyPassword(password, row?.password_hash || NO_ACCOUNT_HASH) || !row) {
      return guard.wrong(ctx, 'visitor', username, 'Invalid visitor username or password.');
    }
    guard.correct(ctx, 'visitor', username);

    const { cookieHeader } = createVisitorSession(ctx.db, row.id);
    sendJson(ctx.res, 200, {
      visitor: { id: row.id, username: row.username, display_name: row.display_name, role: 'visitor', created_at: row.created_at }
    }, { 'Set-Cookie': cookieHeader });
  });

  router.add('GET', '/api/visitor/cards', async (ctx) => {
    const visitor = getVisitorUser(ctx.db, ctx.req);
    if (!visitor) return sendError(ctx.res, 401, 'Visitor sign-in required.');

    const rows = ctx.db.prepare(`
      SELECT
        sc.id AS saved_id, sc.share_token, sc.saved_at,
        c.id AS cat_id, c.cat_code, c.name, c.color, c.sex, c.birth_date, c.status, c.photo_path,
        b.name AS breed_name, u.cattery_name, u.display_name AS owner_display_name
      FROM visitor_saved_cards sc
      JOIN cats c ON c.id = sc.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      JOIN users u ON u.id = c.owner_id
      WHERE sc.visitor_id = ? AND c.share_enabled = 1
      ORDER BY sc.saved_at DESC
    `).all(visitor.id);

    sendJson(ctx.res, 200, { cards: rows });
  });

  router.add('POST', '/api/visitor/cards', async (ctx) => {
    const visitor = getVisitorUser(ctx.db, ctx.req);
    if (!visitor) return sendError(ctx.res, 401, 'Sign in as a Visitor to save collectible cards.');

    const body = await readJsonBody(ctx.req);
    const shareToken = cleanText(body.share_token, 120);
    if (!shareToken) return sendError(ctx.res, 400, 'Share token is required.');

    const cat = ctx.db.prepare('SELECT id, share_token FROM cats WHERE share_token = ? AND share_enabled = 1').get(shareToken);
    if (!cat) return sendError(ctx.res, 404, 'Shared collectible card not found.');

    ctx.db.prepare(`
      INSERT OR IGNORE INTO visitor_saved_cards (visitor_id, cat_id, share_token, saved_at)
      VALUES (?, ?, ?, ?)
    `).run(visitor.id, cat.id, cat.share_token, new Date().toISOString());

    sendJson(ctx.res, 201, { ok: true, cat_id: cat.id });
  });

  router.add('DELETE', '/api/visitor/cards/:catId', async (ctx) => {
    const visitor = getVisitorUser(ctx.db, ctx.req);
    if (!visitor) return sendError(ctx.res, 401, 'Visitor sign-in required.');
    const catId = Number(ctx.params.catId);
    ctx.db.prepare('DELETE FROM visitor_saved_cards WHERE visitor_id = ? AND cat_id = ?').run(visitor.id, catId);
    sendJson(ctx.res, 200, { ok: true });
  });
}
