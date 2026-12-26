import crypto from 'node:crypto';

const DEFAULT_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const VALID_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export function googleConfigFromEnv(env = process.env) {
  return {
    clientId: env.GOOGLE_CLIENT_ID || '',
    clientSecret: env.GOOGLE_CLIENT_SECRET || '',
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').replace(/\/+$/, '')
  };
}

export function isGoogleConfigured(google) {
  return Boolean(google && google.clientId && google.clientSecret);
}

export function googleRedirectUri(google, req) {
  const base = google.publicBaseUrl || `http://${req.headers.host}`;
  return `${base}/api/auth/google/callback`;
}

const randomToken = () => crypto.randomBytes(24).toString('base64url');

export function createAuthRequest(google, redirectUri) {
  const state = randomToken();
  const nonce = randomToken();
  const verifier = crypto.randomBytes(48).toString('base64url');
  const url = new URL(google.authUrl || DEFAULT_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: google.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account'
  }).toString();
  return { url: url.toString(), state, nonce, verifier };
}

/**
 * Swaps the one-time code for the person's Google identity. The ID token comes straight
 * from Google's token endpoint over TLS, so its claims are checked without a separate
 * signature lookup (OpenID Connect Core, section 3.1.3.7).
 */
export async function fetchGoogleIdentity(google, { code, verifier, nonce, redirectUri }) {
  const res = await fetch(google.tokenUrl || DEFAULT_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      client_id: google.clientId,
      client_secret: google.clientSecret,
      redirect_uri: redirectUri
    }),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status}).`);

  const { id_token: idToken } = await res.json();
  const claims = JSON.parse(Buffer.from(String(idToken).split('.')[1] || '', 'base64url').toString('utf8'));

  if (!VALID_ISSUERS.includes(claims.iss)) throw new Error('Unexpected Google token issuer.');
  if (claims.aud !== google.clientId) throw new Error('Google token was issued for another app.');
  if (!claims.exp || claims.exp * 1000 < Date.now()) throw new Error('Google token has expired.');
  if (claims.nonce !== nonce) throw new Error('Google token does not match this sign-in.');
  if (!claims.sub || claims.email_verified !== true) throw new Error('Google account has no verified email.');

  return { sub: String(claims.sub), email: String(claims.email), name: String(claims.name || '') };
}
