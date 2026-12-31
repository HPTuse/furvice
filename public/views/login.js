import { apiFetch } from '../api.js';
import { renderCatWall, renderMotionButton, startCatWall } from '../catWall.js';
import { showErrorNotice } from '../notice.js';

export async function renderLoginView({ root, navigate, refreshAuth }) {
  const params = new URLSearchParams(window.location.search);
  let mode = params.get('mode') === 'visitor' ? 'visitor' : 'owner';
  let visitorRegister = false;
  const nextPath = params.get('next') || '';

  function render({ animateCard = false } = {}) {
    root.innerHTML = `
      <section class="cat-wall-stage login-wall-stage" id="login-wall-stage">
        ${renderCatWall()}

        <div class="cat-wall-frost-halo login-frost-halo" aria-hidden="true"></div>

        <header class="cat-wall-header">
          <div class="cat-wall-header-inner">
            <a href="/" data-link="/" class="cat-wall-brand" aria-label="Furvice Home">
              <img src="/assets/logo-mark.png" alt="Furvice logo" class="cat-wall-brand-mark" />
              <span class="cat-wall-brand-word">Furvice</span>
            </a>
            <nav class="cat-wall-header-nav">
              <a href="/" data-link="/" class="nav-link">&larr; Back to Home</a>
              <a href="/terms" data-link="/terms" class="nav-link">Meetup &amp; Delivery Terms</a>
            </nav>
          </div>
        </header>

        <div class="login-stage-center">
          <div class="login-editorial-card" id="login-editorial-card">
            <div class="login-card-roof" aria-hidden="true">
              <svg viewBox="0 0 280 42" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 36 L128 8 Q140 5 152 8 L268 36" stroke="#AE5932" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M202 20 V9 H212 V23" stroke="#AE5932" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>

            <div class="login-card-head">
              <h1 class="login-card-title">${mode === 'visitor' ? 'Visitor Sign-In' : 'Welcome back.'}</h1>
              <p class="login-card-sub">
                ${mode === 'visitor'
                  ? 'Save and revisit shared collectible kitten cards anytime.'
                  : 'Sign in to Hannya Cattery’s private workspace.'}
              </p>
            </div>

            <div class="login-mode-pills" role="tablist">
              <button type="button" class="login-mode-pill ${mode === 'owner' ? 'active' : ''}" data-login-mode="owner">Breeder / Owner</button>
              <button type="button" class="login-mode-pill ${mode === 'visitor' ? 'active' : ''}" data-login-mode="visitor">Visitor</button>
            </div>

            <div id="login-error"></div>

            ${mode === 'owner' ? `
              <form id="login-form" class="login-editorial-form">
                <div class="field">
                  <label for="login-username">Username</label>
                  <input type="text" id="login-username" required autocomplete="username" placeholder="hannah" />
                </div>
                <div class="field">
                  <label for="login-password">Password</label>
                  <input type="password" id="login-password" required autocomplete="current-password" placeholder="Enter your password" />
                </div>
                <button type="submit" class="btn btn-primary login-submit-btn">Sign In to Workspace &rarr;</button>
              </form>

              <div class="login-demo-strip">
                <div class="login-demo-label">Quick-fill demo account</div>
                <div class="login-demo-pills">
                  <button type="button" class="login-demo-chip fill-demo" data-u="hannah" data-p="hannya2026">
                    <strong>Hannah</strong><span>Co-Owner 1</span>
                  </button>
                  <button type="button" class="login-demo-chip fill-demo" data-u="claire" data-p="hannya2026">
                    <strong>Claire</strong><span>Co-Owner 2</span>
                  </button>
                  <button type="button" class="login-demo-chip fill-demo" data-u="admin" data-p="admin2026">
                    <strong>Admin</strong><span>Superuser</span>
                  </button>
                </div>
              </div>
            ` : `
              <form id="visitor-form" class="login-editorial-form">
                ${visitorRegister ? `
                  <div class="field">
                    <label for="vis-display">Display Name</label>
                    <input type="text" id="vis-display" required placeholder="e.g., Alex" />
                  </div>
                ` : ''}
                <div class="field">
                  <label for="vis-username">Visitor Username</label>
                  <input type="text" id="vis-username" required autocomplete="username" placeholder="visitor" />
                </div>
                <div class="field">
                  <label for="vis-password">Password</label>
                  <input type="password" id="vis-password" required autocomplete="${visitorRegister ? 'new-password' : 'current-password'}" placeholder="Enter your password" />
                </div>
                <button type="submit" class="btn btn-primary login-submit-btn">
                  ${visitorRegister ? 'Create Collector Account' : 'Sign In as Visitor'} &rarr;
                </button>
                <div style="text-align:center; font-size:13px; margin-top:4px;">
                  <button type="button" id="toggle-vis-reg" class="btn-text-link">
                    ${visitorRegister ? 'Already have a visitor account? Sign in' : 'New visitor? Create a free collector account'}
                  </button>
                </div>
              </form>

              <div class="login-demo-strip">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                  <span class="muted" style="font-size:12.5px;">Demo Visitor: <strong class="tabular">visitor</strong> / <strong class="tabular">visitor2026</strong></span>
                  <button type="button" class="login-demo-chip" id="fill-vis-demo" style="padding:5px 11px;"><strong>Use Demo</strong></button>
                </div>
              </div>
            `}
          </div>
        </div>

        ${renderMotionButton()}
      </section>
    `;

    startCatWall(document.getElementById('login-wall-stage'));

    if (animateCard) {
      const card = document.getElementById('login-editorial-card');
      if (card && typeof card.animate === 'function') {
        card.animate(
          [{ opacity: 0, transform: 'translateY(14px) scale(0.98)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
          { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    }

    root.querySelectorAll('[data-login-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.loginMode;
        visitorRegister = false;
        render({ animateCard: false });
      });
    });

    if (mode === 'owner') {
      root.querySelectorAll('.fill-demo').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.getElementById('login-username').value = btn.dataset.u;
          document.getElementById('login-password').value = btn.dataset.p;
          document.getElementById('login-username').focus();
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
          showErrorNotice(errEl, err.message);
        }
      });
    } else {
      document.getElementById('toggle-vis-reg').addEventListener('click', () => {
        visitorRegister = !visitorRegister;
        render({ animateCard: false });
      });
      const fillVis = document.getElementById('fill-vis-demo');
      if (fillVis) {
        fillVis.addEventListener('click', () => {
          visitorRegister = false;
          render({ animateCard: false });
          document.getElementById('vis-username').value = 'visitor';
          document.getElementById('vis-password').value = 'visitor2026';
        });
      }
      document.getElementById('visitor-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('login-error');
        errEl.innerHTML = '';
        const username = document.getElementById('vis-username').value.trim();
        const password = document.getElementById('vis-password').value;
        const display_name = visitorRegister ? document.getElementById('vis-display').value.trim() : undefined;
        try {
          await apiFetch(visitorRegister ? '/api/visitor/register' : '/api/visitor/login', {
            method: 'POST',
            body: visitorRegister ? { username, password, display_name } : { username, password }
          });
          await refreshAuth();
          navigate(nextPath || '/visitor');
        } catch (err) {
          showErrorNotice(errEl, err.message);
        }
      });
    }
  }

  render({ animateCard: true });
}
