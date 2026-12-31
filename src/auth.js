import crypto from 'node:crypto';
import { sendError } from './http.js';

const SESSION_COOKIE_NAME = 'furvice_sid';
const VISITOR_COOKIE_NAME = 'furvice_vid';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(String(plain), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, expiresAt, now.toISOString());

  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const cookieHeader = `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
  return { token, cookieHeader };
}

export function destroySession(db, req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  return clearSessionCookieHeader();
}

// Which of the owner's own accounts this sign-in is using (null = the main one)
export function setSessionAccount(db, req, subAccountId) {
  db.prepare('UPDATE sessions SET sub_account_id = ? WHERE token_hash = ?')
    .run(subAccountId, hashToken(parseCookies(req)[SESSION_COOKIE_NAME]));
}

export function clearSessionCookieHeader() {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function getSessionUser(db, req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db.prepare(`
    SELECT
      u.id, u.username, u.display_name, u.cattery_name, u.role, u.is_active,
      u.rehoming_min_days, u.strict_rehoming_age, u.food_refill_days, u.litter_refill_days,
      u.pickup_area_note, u.contact_messenger, u.contact_phone, u.created_at,
      a.id AS account_id, COALESCE(a.name, u.display_name) AS account_name, a.photo_path AS account_photo,
      s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN sub_accounts a ON a.id = s.sub_account_id AND a.owner_id = u.id
    WHERE s.token_hash = ?
  `).get(tokenHash);

  if (!row) return null;
  if (row.expires_at <= new Date().toISOString() || row.is_active !== 1) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  const { expires_at: _exp, ...user } = row;
  return user;
}

export function requireAuth(ctx) {
  if (!ctx.user) {
    sendError(ctx.res, 401, 'Authentication required.');
    return false;
  }
  return true;
}

export function requireOwner(ctx) {
  if (!requireAuth(ctx)) return false;
  if (ctx.user.role !== 'owner') {
    sendError(ctx.res, 403, 'Owner access only. Superusers cannot access private owner records or finances.');
    return false;
  }
  return true;
}

export function requireSuperuser(ctx) {
  if (!requireAuth(ctx)) return false;
  if (ctx.user.role !== 'superuser') {
    sendError(ctx.res, 403, 'Superuser access required.');
    return false;
  }
  return true;
}

export function createVisitorSession(db, visitorId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(`
    INSERT INTO visitor_sessions (token_hash, visitor_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, visitorId, expiresAt, now.toISOString());

  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const cookieHeader = `${VISITOR_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
  return { token, cookieHeader };
}

export function destroyVisitorSession(db, req) {
  const cookies = parseCookies(req);
  const token = cookies[VISITOR_COOKIE_NAME];
  if (token) {
    db.prepare('DELETE FROM visitor_sessions WHERE token_hash = ?').run(hashToken(token));
  }
  return `${VISITOR_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function getVisitorUser(db, req) {
  const cookies = parseCookies(req);
  const token = cookies[VISITOR_COOKIE_NAME];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db.prepare(`
    SELECT v.id, v.username, v.display_name, v.created_at, s.expires_at
    FROM visitor_sessions s
    JOIN visitors v ON v.id = s.visitor_id
    WHERE s.token_hash = ?
  `).get(tokenHash);
  if (!row) return null;
  if (row.expires_at <= new Date().toISOString()) {
    db.prepare('DELETE FROM visitor_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return { id: row.id, username: row.username, display_name: row.display_name, role: 'visitor', created_at: row.created_at };
}
