import { apiFetch, esc } from '../api.js';

export async function renderLoginView({ root, navigate, refreshAuth }) {
  root.innerHTML = `
    <div class="login-wrap">
      <div class="login-brand">
        <img src="/assets/logo.jpg" alt="Furvice logo" />
        <div>
          <h1 style="font-size:32px;">Owner Sign-In</h1>
          <p class="muted" style="margin:0; font-size:14px;">Furvice — Hannya Cattery Private Workspace</p>
        </div>
      </div>

      <div id="login-error"></div>

      <form id="login-form" class="form-panel">
        <div class="field" style="margin-bottom:16px;">
          <label for="login-username">Username</label>
          <input type="text" id="login-username" required autocomplete="username" placeholder="hannah" />
        </div>
        <div class="field" style="margin-bottom:20px;">
          <label for="login-password">Password</label>
          <input type="password" id="login-password" required autocomplete="current-password" />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Sign In</button>
      </form>

      <div style="border-top:1px solid var(--border-hairline); padding-top:20px;">
        <h2 style="font-size:18px; margin-bottom:8px;">Demo Accounts</h2>
        <p class="muted" style="font-size:13px; margin-bottom:12px;">
          Co-owners manage their own cats and finances independently. The superuser can manage accounts and shared terms but is blocked from all financial data.
        </p>
        <div class="table-wrap">
          <table style="font-size:13px;">
            <thead><tr><th>Role</th><th>Username</th><th>Password</th><th>Action</th></tr></thead>
            <tbody>
              <tr>
                <td>Co-Owner 1 (Hannah)</td>
                <td class="tabular">hannah</td>
                <td class="tabular">hannya2026</td>
                <td><button type="button" class="btn btn-quiet btn-sm fill-demo" data-u="hannah" data-p="hannya2026">Use</button></td>
              </tr>
              <tr>
                <td>Co-Owner 2 (Claire)</td>
                <td class="tabular">claire</td>
                <td class="tabular">hannya2026</td>
                <td><button type="button" class="btn btn-quiet btn-sm fill-demo" data-u="claire" data-p="hannya2026">Use</button></td>
              </tr>
              <tr>
                <td>Superuser (Admin)</td>
                <td class="tabular">admin</td>
                <td class="tabular">admin2026</td>
                <td><button type="button" class="btn btn-quiet btn-sm fill-demo" data-u="admin" data-p="admin2026">Use</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('.fill-demo').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('login-username').value = btn.dataset.u;
      document.getElementById('login-password').value = btn.dataset.p;
    });
  });

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    errEl.innerHTML = '';
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;

    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: { username, password }
      });
      await refreshAuth();
      if (data.user.role === 'superuser') {
        navigate('/admin');
      } else {
        navigate('/owner/finances');
      }
    } catch (err) {
      errEl.innerHTML = `<div class="notice notice-error">${esc(err.message)}</div>`;
    }
  });
}
