import { apiFetch, esc } from '../api.js';

const GOOGLE_MARK = `
  <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/>
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/>
    <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"/>
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/>
  </svg>
`;

export const GOOGLE_MESSAGES = {
  google_setup: 'Google sign-in has not been set up on this server yet. Use a username and password for now.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_failed: 'Google sign-in did not go through. Please try again.',
  google_in_use: 'That Google account already belongs to another cattery.',
  inactive: 'This account is inactive.'
};

export async function renderLoginView({ root, navigate, refreshAuth }, { visitor }) {
  const params = new URLSearchParams(window.location.search);
  const next = /^\/card\/[a-f0-9]+$/.test(params.get('next') || '') ? params.get('next') : '';
  const nextQuery = next ? `&next=${encodeURIComponent(next)}` : '';
  let creating = false;
  let error = GOOGLE_MESSAGES[params.get('error')] || '';

  function render() {
    root.innerHTML = `
      <div class="login">
        <div class="login-brand">
          <img src="/assets/logo.jpg" alt="Furvice" />
        </div>
        <div class="login-main">
          <div class="login-form">
            <h1>${visitor ? 'Visitor Sign-In' : 'Cattery Sign-In'}</h1>
            ${error ? `<div class="notice notice-error" role="alert">${esc(error)}</div>` : ''}

            <a class="btn btn-google" href="/api/auth/google/start?intent=${visitor ? 'visitor' : 'owner'}${nextQuery}">
              ${GOOGLE_MARK} Continue with Google
            </a>
            <div class="login-or"><span>or</span></div>

            <form id="login-form">
              <div class="field">
                <label for="login-username">Username</label>
                <input type="text" id="login-username" required autocomplete="username" autocapitalize="none" spellcheck="false" />
              </div>
              <div class="field">
                <label for="login-password">Password</label>
                <input type="password" id="login-password" required ${creating ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'} />
                ${creating ? '<span class="field-hint">At least 8 characters.</span>' : ''}
              </div>
              <button type="submit" class="btn btn-primary">${creating ? 'Create Visitor Account' : 'Sign In'}</button>
            </form>
            ${visitor ? `
              <button type="button" class="text-link" id="toggle-create">${creating ? 'I already have a visitor account' : 'Create a visitor account'}</button>
            ` : ''}

            <div class="login-switch">
              ${visitor
                ? '<a class="btn btn-outline" href="/login" data-link="/login">Cattery Sign-In</a>'
                : '<a class="btn btn-outline" href="/login/visitor" data-link="/login/visitor">Visitor Sign-In</a>'}
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('toggle-create')?.addEventListener('click', () => {
      creating = !creating;
      error = '';
      render();
      document.getElementById('login-username').focus();
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value;
      try {
        const { user } = await apiFetch(creating ? '/api/auth/visitor/register' : '/api/auth/login', {
          method: 'POST',
          body: { username, password }
        });
        await refreshAuth();
        navigate(user.role === 'visitor' && next ? next : '/');
      } catch (err) {
        error = err.message;
        render();
        document.getElementById('login-username').value = username;
        document.getElementById('login-password').focus();
      }
    });
  }

  render();
}
