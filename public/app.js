import { apiFetch, esc } from './api.js';
import { renderAdminConsole } from './views/adminConsole.js';
import { renderLoginView } from './views/login.js';
import { renderOwnerCats } from './views/ownerCats.js';
import { renderOwnerFinances } from './views/ownerFinances.js';
import { renderOwnerReminders } from './views/ownerReminders.js';
import { renderOwnerReservations } from './views/ownerReservations.js';
import { renderPrivateLanding, renderPublicCatalog, renderPublicKittenDetail } from './views/publicCatalog.js';
import { renderPublicTerms } from './views/publicTerms.js';
import { renderSharedCatCard } from './views/sharedCard.js';

const state = {
  user: null,
  reminderCount: 0
};
let currentRenderSeq = 0;

export function navigate(toPath) {
  if (window.location.pathname + window.location.search !== toPath) {
    window.history.pushState({}, '', toPath);
  }
  renderApp();
}

export async function refreshAuth() {
  const res = await apiFetch('/api/auth/me');
  state.user = res.user || null;
  if (state.user && state.user.role === 'owner') {
    try {
      const rem = await apiFetch('/api/owner/reminders');
      state.reminderCount = rem.total_count || 0;
    } catch {
      state.reminderCount = 0;
    }
  } else {
    state.reminderCount = 0;
  }
}

function renderShell(pathname, contentHtml) {
  const isOwner = state.user && state.user.role === 'owner';
  const isAdmin = state.user && state.user.role === 'superuser';
  const inOwnerArea = pathname.startsWith('/owner');
  const inAdminArea = pathname.startsWith('/admin');
  const isCardView = pathname.startsWith('/card/');

  const headerHtml = `
    <header class="site-header">
      <div class="container header-inner">
        <a href="${isOwner ? '/owner/catalog' : '/'}" data-link="${isOwner ? '/owner/catalog' : '/'}" class="brand-link">
          <img src="/assets/logo.jpg" alt="Furvice Hannya Cattery logo" class="brand-logo" />
          <span class="brand-wordmark">
            <span class="brand-title">Furvice</span>
            <span class="brand-sub">Hannya Cattery</span>
          </span>
        </a>
        <nav class="main-nav">
          ${isOwner ? `<a href="/owner/catalog" data-link="/owner/catalog" class="nav-link ${pathname === '/' || pathname === '/owner/catalog' || pathname.startsWith('/kitten/') ? 'active' : ''}">Cat Catalog</a>` : ''}
          <a href="/terms" data-link="/terms" class="nav-link ${pathname === '/terms' ? 'active' : ''}">Meetup &amp; Delivery Terms</a>
          ${isOwner ? `<a href="/owner/finances" data-link="/owner/finances" class="nav-link ${inOwnerArea && pathname !== '/owner/catalog' ? 'active' : ''}">Owner Workspace</a>` : ''}
          ${isAdmin ? `<a href="/admin" data-link="/admin" class="nav-link ${inAdminArea ? 'active' : ''}">Admin Console</a>` : ''}
          ${isCardView && !state.user
            ? ''
            : state.user
              ? `<button type="button" id="btn-logout" class="btn btn-quiet btn-sm">Sign Out</button>`
              : `<a href="/login" data-link="/login" class="nav-link ${pathname === '/login' ? 'active' : ''}">Owner Sign-In</a>`}
        </nav>
      </div>
    </header>
  `;

  let workspaceBarHtml = '';
  if (isOwner && (inOwnerArea || pathname === '/' || pathname.startsWith('/kitten/'))) {
    const remSuffix = state.reminderCount > 0 ? ` (${state.reminderCount})` : '';
    workspaceBarHtml = `
      <div class="workspace-bar">
        <div class="container workspace-bar-inner">
          <div class="workspace-tabs">
            <button type="button" data-link="/owner/finances" class="workspace-tab ${pathname === '/owner/finances' || pathname === '/owner' ? 'active' : ''}">Finances</button>
            <button type="button" data-link="/owner/catalog" class="workspace-tab ${pathname === '/owner/catalog' || pathname === '/' || pathname.startsWith('/kitten/') ? 'active' : ''}">Catalog</button>
            <button type="button" data-link="/owner/cats" class="workspace-tab ${pathname === '/owner/cats' ? 'active' : ''}">Cats &amp; Litters</button>
            <button type="button" data-link="/owner/reservations" class="workspace-tab ${pathname === '/owner/reservations' ? 'active' : ''}">Reservations</button>
            <button type="button" data-link="/owner/reminders" class="workspace-tab ${pathname === '/owner/reminders' ? 'active' : ''}">Reminders &amp; Settings${remSuffix}</button>
          </div>
          <div class="owner-identity">
            ${esc(state.user.display_name)} — ${esc(state.user.cattery_name)}
          </div>
        </div>
      </div>
    `;
  } else if (isAdmin && inAdminArea) {
    workspaceBarHtml = `
      <div class="workspace-bar">
        <div class="container workspace-bar-inner">
          <div class="workspace-tabs">
            <button type="button" data-link="/admin" class="workspace-tab active">Co-Owner Provisioning &amp; Terms</button>
          </div>
          <div class="owner-identity">
            ${esc(state.user.display_name)} (Superuser — Zero Financial Access)
          </div>
        </div>
      </div>
    `;
  }

  const footerHtml = `
    <footer class="site-footer">
      <div class="container footer-inner">
        <span>Furvice Platform — Hosting Hannya Cattery</span>
      </div>
    </footer>
  `;

  return `${headerHtml}${workspaceBarHtml}<main id="view-root">${contentHtml}</main>${footerHtml}`;
}

function bindDelegatedEventsOnce() {
  document.addEventListener('click', async (e) => {
    const linkEl = e.target.closest('[data-link]');
    if (linkEl) {
      e.preventDefault();
      navigate(linkEl.getAttribute('data-link'));
      return;
    }

    const logoutBtn = e.target.closest('#btn-logout');
    if (logoutBtn) {
      e.preventDefault();
      await apiFetch('/api/auth/logout', { method: 'POST', body: {} });
      state.user = null;
      state.reminderCount = 0;
      navigate('/');
    }
  });
}

export async function renderApp() {
  const seq = ++currentRenderSeq;
  const pathname = window.location.pathname;
  const appEl = document.getElementById('app');

  // Guard private routes (including owner-only catalog and /kitten/:id)
  if (pathname.startsWith('/owner') || pathname.startsWith('/kitten/')) {
    if (!state.user) {
      navigate('/login');
      return;
    }
    if (state.user.role === 'superuser') {
      navigate('/admin');
      return;
    }
  }
  if (pathname.startsWith('/admin')) {
    if (!state.user) {
      navigate('/login');
      return;
    }
    if (state.user.role !== 'superuser') {
      navigate('/owner/finances');
      return;
    }
  }

  appEl.innerHTML = renderShell(pathname, '<div class="container section-compact"><p class="muted">Loading...</p></div>');

  const root = document.getElementById('view-root');
  const ctx = { root, state, navigate, refreshAuth, isStale: () => seq !== currentRenderSeq };

  if (pathname === '/' || pathname === '') {
    if (state.user && state.user.role === 'owner') {
      await renderPublicCatalog(ctx);
    } else {
      renderPrivateLanding(ctx);
    }
  } else if (pathname.startsWith('/card/')) {
    const token = pathname.slice('/card/'.length);
    await renderSharedCatCard(ctx, token);
  } else if (pathname.startsWith('/kitten/')) {
    const id = pathname.slice('/kitten/'.length);
    await renderPublicKittenDetail(ctx, id);
  } else if (pathname === '/terms') {
    await renderPublicTerms(ctx);
  } else if (pathname === '/login') {
    await renderLoginView(ctx);
  } else if (pathname === '/owner' || pathname === '/owner/finances') {
    await renderOwnerFinances(ctx);
  } else if (pathname === '/owner/catalog') {
    await renderPublicCatalog(ctx);
  } else if (pathname === '/owner/cats') {
    await renderOwnerCats(ctx);
  } else if (pathname === '/owner/reservations') {
    await renderOwnerReservations(ctx);
  } else if (pathname === '/owner/reminders') {
    await renderOwnerReminders(ctx);
  } else if (pathname === '/admin') {
    await renderAdminConsole(ctx);
  } else {
    root.innerHTML = `
      <div class="container section-block">
        <h1 class="section-heading">Page not found</h1>
        <p class="section-sub">The page you requested does not exist.</p>
        <a href="/" data-link="/" class="btn btn-primary">Return to Public Catalog</a>
      </div>
    `;
  }
}

window.addEventListener('popstate', () => renderApp());
bindDelegatedEventsOnce();

(async () => {
  await refreshAuth();
  await renderApp();
})();
