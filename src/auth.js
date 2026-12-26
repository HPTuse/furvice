import crypto from 'node:crypto';
import { sendError } from './http.js';

const SESSION_COOKIE_NAME = 'furvice_sid';
// People stay signed in until they press Log Out. 400 days is the longest a browser will
// keep a cookie, and every visit renews it (see renewSession).
const SESSION_TTL_MS = 400 * 24 * 60 * 60 * 1000;

const USER_COLUMNS = [
  'id', 'username', 'display_name', 'cattery_name', 'role', 'is_active', 'google_email',
  'rehoming_min_days', 'strict_rehoming_age', 'food_refill_days', 'litter_refill_days',
  'pickup_area_note', 'contact_messenger', 'contact_phone', 'created_at'
];

export function getUserById(db, id) {
  return db.prepare(`SELECT ${USER_COLUMNS.join(', ')} FROM users WHERE id = ?`).get(id) || null;
}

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
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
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

  return { token, cookieHeader: sessionCookieHeader(token) };
}

function sessionCookieHeader(token) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function renewSession(db, req) {
  const token = parseCookies(req)[SESSION_COOKIE_NAME];
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(expiresAt, hashToken(token));
  return sessionCookieHeader(token);
}

export function destroySession(db, req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
  return clearSessionCookieHeader();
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
    SELECT ${USER_COLUMNS.map((c) => `u.${c}`).join(', ')}, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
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
    sendError(ctx.res, 403, 'Owner access only. Superusers and visitors cannot access private owner records or finances.');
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

export function requireVisitor(ctx) {
  if (!requireAuth(ctx)) return false;
  if (ctx.user.role !== 'visitor') {
    sendError(ctx.res, 403, 'Cards can only be saved to a visitor account.');
    return false;
  }
  return true;
}
