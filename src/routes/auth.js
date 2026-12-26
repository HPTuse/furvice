import { createSession, destroySession, getUserById, hashPassword, parseCookies, renewSession, verifyPassword } from '../auth.js';
import { createAuthRequest, fetchGoogleIdentity, googleRedirectUri, isGoogleConfigured } from '../google.js';
import { readJsonBody, sendError, sendJson, sendRedirect } from '../http.js';
import { cleanText } from '../validators.js';

const OAUTH_COOKIE = 'furvice_oauth';
const OAUTH_COOKIE_PATH = '/api/auth/google';
const CLEAR_OAUTH_COOKIE = `${OAUTH_COOKIE}=; Path=${OAUTH_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=0`;

// The only place a sign-in may send someone back to is a card they were looking at
function safeNextPath(raw) {
  return typeof raw === 'string' && /^\/card\/[a-f0-9]{16,64}$/.test(raw) ? raw : '';
}

function createGoogleUser(db, role, identity) {
  const now = new Date().toISOString();
  const displayName = cleanText(identity.name, 100) || identity.email.split('@')[0];
  const res = db.prepare(`
    INSERT INTO users (username, display_name, cattery_name, google_sub, google_email, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    `google:${role}:${identity.sub}`,
    displayName,
    role === 'owner' ? `${displayName}'s Cattery` : '',
    identity.sub,
    identity.email,
    role,
    now
  );
  const id = Number(res.lastInsertRowid);
  if (role === 'owner') {
    db.prepare('INSERT INTO cattery_terms (owner_id, updated_by, updated_at) VALUES (?, ?, ?)').run(id, id, now);
  }
  return id;
}

export function registerAuthRoutes(router) {
  router.add('POST', '/api/auth/login', async (ctx) => {
    const body = await readJsonBody(ctx.req);
    const username = cleanText(body.username, 64).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return sendError(ctx.res, 400, 'Username and password are required.');
    }

    const row = ctx.db.prepare('SELECT id, password_hash, is_active FROM users WHERE LOWER(username) = ?').get(username);
    if (!row || !verifyPassword(password, row.password_hash)) {
      return sendError(ctx.res, 401, 'Invalid username or password.');
    }
    if (row.is_active !== 1) {
      return sendError(ctx.res, 403, 'This account is inactive.');
    }

    const { cookieHeader } = createSession(ctx.db, row.id);
    sendJson(ctx.res, 200, { user: getUserById(ctx.db, row.id) }, { 'Set-Cookie': cookieHeader });
  });

  router.add('POST', '/api/auth/visitor/register', async (ctx) => {
    const body = await readJsonBody(ctx.req);
    const username = cleanText(body.username, 64).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      return sendError(ctx.res, 400, 'Username must be 3-32 characters (letters, numbers, dot, underscore, hyphen).');
    }
    if (password.length < 8) {
      return sendError(ctx.res, 400, 'Password must be at least 8 characters.');
    }
    if (ctx.db.prepare('SELECT 1 FROM users WHERE LOWER(username) = ?').get(username)) {
      return sendError(ctx.res, 409, 'That username is taken. Please choose another.');
    }

    const res = ctx.db.prepare(`
      INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, 'visitor', ?)
    `).run(username, username, hashPassword(password), new Date().toISOString());

    const id = Number(res.lastInsertRowid);
    const { cookieHeader } = createSession(ctx.db, id);
    sendJson(ctx.res, 201, { user: getUserById(ctx.db, id) }, { 'Set-Cookie': cookieHeader });
  });

  router.add('POST', '/api/auth/logout', async (ctx) => {
    const cookieHeader = destroySession(ctx.db, ctx.req);
    sendJson(ctx.res, 200, { ok: true }, { 'Set-Cookie': cookieHeader });
  });

  router.add('GET', '/api/auth/me', async (ctx) => {
    const headers = ctx.user ? { 'Set-Cookie': renewSession(ctx.db, ctx.req) } : {};
    sendJson(ctx.res, 200, { user: ctx.user || null }, headers);
  });

  router.add('GET', '/api/auth/providers', async (ctx) => {
    sendJson(ctx.res, 200, { google: isGoogleConfigured(ctx.google) });
  });

  // intent: "owner" and "visitor" sign in; "link" attaches Google to the signed-in owner
  router.add('GET', '/api/auth/google/start', async (ctx) => {
    const requested = ctx.query.get('intent');
    const intent = ['owner', 'visitor', 'link'].includes(requested) ? requested : 'owner';
    if (!isGoogleConfigured(ctx.google)) {
      return sendRedirect(ctx.res, intent === 'visitor' ? '/login/visitor?error=google_setup' : '/login?error=google_setup');
    }

    const request = createAuthRequest(ctx.google, googleRedirectUri(ctx.google, ctx.req));
    const pending = Buffer.from(JSON.stringify({
      state: request.state,
      nonce: request.nonce,
      verifier: request.verifier,
      intent,
      next: safeNextPath(ctx.query.get('next'))
    })).toString('base64url');
    sendRedirect(ctx.res, request.url, [
      `${OAUTH_COOKIE}=${pending}; Path=${OAUTH_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=600`
    ]);
  });

  router.add('GET', '/api/auth/google/callback', async (ctx) => {
    let pending = {};
    try {
      pending = JSON.parse(Buffer.from(parseCookies(ctx.req)[OAUTH_COOKIE] || '', 'base64url').toString('utf8'));
    } catch {
      // handled by the state check below
    }
    const fail = (code) => {
      const page = { visitor: '/login/visitor', link: '/owner/reminders' }[pending.intent] || '/login';
      sendRedirect(ctx.res, `${page}?error=${code}`, [CLEAR_OAUTH_COOKIE]);
    };

    const code = ctx.query.get('code');
    if (ctx.query.get('error')) return fail('google_cancelled');
    if (!isGoogleConfigured(ctx.google) || !code || !pending.state || ctx.query.get('state') !== pending.state) {
      return fail('google_failed');
    }

    let identity;
    try {
      identity = await fetchGoogleIdentity(ctx.google, {
        code,
        verifier: pending.verifier,
        nonce: pending.nonce,
        redirectUri: googleRedirectUri(ctx.google, ctx.req)
      });
    } catch (err) {
      console.error('[Furvice Google sign-in]', err.message);
      return fail('google_failed');
    }

    const role = pending.intent === 'visitor' ? 'visitor' : 'owner';
    const linked = ctx.db.prepare('SELECT id, is_active FROM users WHERE google_sub = ? AND role = ?').get(identity.sub, role);

    if (pending.intent === 'link') {
      if (!ctx.user || ctx.user.role !== 'owner') return fail('google_failed');
      if (linked && linked.id !== ctx.user.id) return fail('google_in_use');
      ctx.db.prepare('UPDATE users SET google_sub = ?, google_email = ? WHERE id = ?')
        .run(identity.sub, identity.email, ctx.user.id);
      return sendRedirect(ctx.res, '/owner/reminders?linked=google', [CLEAR_OAUTH_COOKIE]);
    }

    if (linked && linked.is_active !== 1) return fail('inactive');
    const userId = linked ? linked.id : createGoogleUser(ctx.db, role, identity);
    const { cookieHeader } = createSession(ctx.db, userId);
    const home = role === 'visitor' ? safeNextPath(pending.next) || '/collection' : '/owner/finances';
    sendRedirect(ctx.res, home, [cookieHeader, CLEAR_OAUTH_COOKIE]);
  });
}
