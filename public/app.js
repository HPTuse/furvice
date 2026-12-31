import { apiFetch, esc } from './api.js';
import { renderAbout } from './views/about.js';
import { accountPicture, fillAccountMenu } from './views/accountMenu.js';
import { renderAdminConsole } from './views/adminConsole.js';
import { renderLoginView } from './views/login.js';
import { renderOwnerCats } from './views/ownerCats.js';
import { renderOwnerFinances } from './views/ownerFinances.js';
import { renderOwnerReminders } from './views/ownerReminders.js';
import { renderOwnerReservations } from './views/ownerReservations.js';
import { renderPrivateLanding, renderPublicCatalog, renderPublicKittenDetail } from './views/publicCatalog.js';
import { renderPublicTerms } from './views/publicTerms.js';
import { renderSharedCatCard } from './views/sharedCard.js';
import { renderVisitorVault } from './views/visitorVault.js';

const PAW_PATHS = '<g transform="rotate(30 12 12)"><ellipse cx="4.9" cy="11.2" rx="2.1" ry="2.8" transform="rotate(-24 4.9 11.2)"/><ellipse cx="9.2" cy="6" rx="2.2" ry="3.1" transform="rotate(-6 9.2 6)"/><ellipse cx="14.8" cy="6" rx="2.2" ry="3.1" transform="rotate(6 14.8 6)"/><ellipse cx="19.1" cy="11.2" rx="2.1" ry="2.8" transform="rotate(24 19.1 11.2)"/><path d="M12 11c-3.2 0-6.4 3.6-6.4 6.6 0 2 1.4 3.2 3.2 3.2 1.2 0 2.1-.6 3.2-.6s2 .6 3.2.6c1.8 0 3.2-1.2 3.2-3.2 0-3-3.2-6.6-6.4-6.6Z"/></g>';

const state = {
  user: null,
  visitor: null,
  reminderCount: 0,
  sidebarCollapsed: window.localStorage.getItem('furvice_sb_collapsed') === '1'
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
  state.visitor = res.visitor || null;
  if (state.user && state.user.role === 'owner') {
    try {
      const rem = await apiFetch('/api/owner/reminders');
      state.reminderCount = rem.total_count || 0;
    } catch {
      state.reminderCount = 0;
    }
    showReminderCount();
  } else {
    state.reminderCount = 0;
  }
}

const reminderBadge = () => (state.reminderCount > 0 ? `<span class="nav-count-badge">${state.reminderCount}</span>` : '');

// Updates the number beside Reminders without redrawing the page
function showReminderCount() {
  const link = document.querySelector('.sb-nav [data-link="/owner/reminders"]');
  if (!link) return;
  link.querySelector('.nav-count-badge')?.remove();
  link.insertAdjacentHTML('beforeend', reminderBadge());
}

function renderShell(pathname, contentHtml) {
  const isOwner = state.user && state.user.role === 'owner';
  const isAdmin = state.user && state.user.role === 'superuser';
  const inOwnerArea = pathname.startsWith('/owner');
  const inAdminArea = pathname.startsWith('/admin');
  const isCardView = pathname.startsWith('/card/');
  const isFullbleedLanding = ['/', '', '/login', '/about'].includes(pathname);

  if (isFullbleedLanding) {
    return `<main id="view-root" class="landing-root">${contentHtml}</main>`;
  }

  const useSidebar = (isOwner && (inOwnerArea || pathname.startsWith('/kitten/') || pathname === '/terms'))
    || (isAdmin && inAdminArea);

  if (useSidebar) {
    const ownerNavItems = `
      <div class="sb-section-label">Workspace</div>
      <button type="button" data-link="/owner/finances" class="sb-nav-item ${pathname === '/owner/finances' || pathname === '/owner' ? 'active' : ''}">
        <span class="sb-nav-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg></span>
        <span class="sb-nav-txt">Finances</span>
      </button>
      <button type="button" data-link="/owner/catalog" class="sb-nav-item ${pathname === '/owner/catalog' || pathname === '/owner/cats' || pathname.startsWith('/kitten/') ? 'active' : ''}">
        <span class="sb-nav-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/></svg></span>
        <span class="sb-nav-txt">Catalog</span>
      </button>
      <button type="button" data-link="/owner/reservations" class="sb-nav-item ${pathname === '/owner/reservations' ? 'active' : ''}">
        <span class="sb-nav-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><g transform="translate(6.9 10.6) scale(.42)" fill="currentColor" stroke="none">${PAW_PATHS}</g></svg></span>
        <span class="sb-nav-txt">Reservations</span>
      </button>
      <button type="button" data-link="/owner/reminders" class="sb-nav-item ${pathname === '/owner/reminders' ? 'active' : ''}">
        <span class="sb-nav-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></span>
        <span class="sb-nav-txt">Reminders</span>
        ${reminderBadge()}
      </button>

      <div class="sb-section-label sb-section-gap">Cattery &amp; Public</div>
      <button type="button" data-link="/terms" class="sb-nav-item ${pathname === '/terms' ? 'active' : ''}">
        <span class="sb-nav-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/></svg></span>
        <span class="sb-nav-txt">Meetup Terms</span>
      </button>
      <button type="button" data-link="/" class="sb-nav-item">
        <span class="sb-nav-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg></span>
        <span class="sb-nav-txt">Home Showcase</span>
      </button>
    `;

    const adminNavItems = `
      <div class="sb-section-label">Administration</div>
      <button type="button" data-link="/admin" class="sb-nav-item active">
        <span class="sb-nav-ico"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
        <span class="sb-nav-txt">Co-Owner Provisioning</span>
      </button>
    `;

    const accountFooter = isOwner ? `
      <div class="acct-switch-wrap sb-acct-wrap">
        <button type="button" id="btn-acct-switcher" class="sb-acct-btn" title="My accounts">
          <span class="sb-acct-avatar">
            ${accountPicture({ name: state.user.account_name, photo_path: state.user.account_photo, is_main: state.user.account_id === null })}
            <span class="acct-switch-dot"></span>
          </span>
          <span class="sb-acct-info">
            <strong class="sb-acct-name">${esc(state.user.account_name)}</strong>
            <span class="sb-acct-cattery">${esc(state.user.cattery_name)}</span>
          </span>
          <span class="sb-acct-chev" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>
        </button>
        <div class="acct-switch-menu sb-acct-menu" id="acct-switch-menu" hidden></div>
      </div>
    ` : `
      <div class="sb-admin-id">
        <strong>${esc(state.user.display_name)}</strong>
        <span>Superuser · Zero Financial Access</span>
      </div>
    `;

    return `
      <div class="app-sidebar-layout ${state.sidebarCollapsed ? 'is-sb-collapsed' : ''}" id="app-sidebar-layout">
        <button type="button" id="btn-sb-reopen" class="sb-reopen-btn" title="Open sidebar" aria-label="Open sidebar">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/></svg>
        </button>
        <header class="sb-mobile-bar">
          <button type="button" id="btn-sb-toggle" class="sb-mobile-toggle" aria-label="Toggle navigation">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          <a href="/" data-link="/" class="brand-link">
            <img src="/assets/logo.jpg" alt="Furvice logo" class="brand-logo" style="width:28px; height:28px;" />
            <span class="brand-title" style="font-size:18px;">Furvice</span>
          </a>
        </header>
        <div class="sb-backdrop" id="sb-backdrop"></div>
        <aside class="app-sidebar" id="app-sidebar" aria-label="Workspace Navigation">
          <div class="sb-top">
            <a href="/" data-link="/" class="brand-link sb-brand">
              <img src="/assets/logo.jpg" alt="Furvice Hannya Cattery logo" class="brand-logo" />
              <span class="brand-wordmark">
                <span class="brand-title">Furvice</span>
                <span class="brand-sub">${esc(state.user.cattery_name || 'Hannya Cattery')}</span>
              </span>
            </a>
            <button type="button" id="btn-sb-collapse" class="sb-collapse-btn" title="Close sidebar" aria-label="Close sidebar">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/></svg>
            </button>
          </div>

          <nav class="sb-nav">
            ${isOwner ? ownerNavItems : adminNavItems}
          </nav>

          <div class="sb-bottom">
            ${accountFooter}
            <button type="button" id="btn-logout" class="sb-logout-btn">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        <div class="app-main-col">
          <main id="view-root">${contentHtml}</main>
          <footer class="site-footer app-footer">
            <div class="container">
              <div class="app-footer-rule" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor">${PAW_PATHS}</svg></div>
              <span>Furvice Platform — Hosting ${esc(state.user.cattery_name || 'Hannya Cattery')}</span>
            </div>
          </footer>
        </div>
      </div>
    `;
  }

  // A visitor account does not belong to a cattery
  const isVisitor = state.visitor && !state.user;
  const headerHtml = `
    <header class="site-header">
      <div class="container header-inner">
        <a href="/" data-link="/" class="brand-link">
          <img src="/assets/logo.jpg" alt="Furvice${isVisitor ? '' : ' Hannya Cattery'} logo" class="brand-logo" />
          <span class="brand-wordmark">
            <span class="brand-title">Furvice</span>
            ${isVisitor ? '' : '<span class="brand-sub">Hannya Cattery</span>'}
          </span>
        </a>
        <nav class="main-nav">
          ${isVisitor
            ? `<a href="/visitor" data-link="/visitor" class="nav-link ${pathname === '/visitor' ? 'active' : ''}">My Saved Cards</a>`
            : `<a href="/terms" data-link="/terms" class="nav-link ${pathname === '/terms' ? 'active' : ''}">Meetup &amp; Delivery Terms</a>`}
          ${isCardView && !state.user && !state.visitor
            ? `<a href="/login?mode=visitor" data-link="/login?mode=visitor" class="nav-link">Visitor Sign-In</a>`
            : (state.user || state.visitor)
              ? `<button type="button" id="btn-logout" class="btn btn-quiet btn-sm">Sign Out</button>`
              : `<a href="/login" data-link="/login" class="nav-link ${pathname === '/login' ? 'active' : ''}">Sign In</a>`}
        </nav>
      </div>
    </header>
  `;

  const footerHtml = `
    <footer class="site-footer">
      <div class="container footer-inner">
        <span>Furvice Platform${isVisitor ? '' : ' — Hosting Hannya Cattery'}</span>
      </div>
    </footer>
  `;

  return `${headerHtml}<main id="view-root">${contentHtml}</main>${footerHtml}`;
}

function bindDelegatedEventsOnce() {
  document.addEventListener('click', async (e) => {
    if (e.target.closest('#btn-sb-collapse')) {
      e.preventDefault();
      state.sidebarCollapsed = true;
      window.localStorage.setItem('furvice_sb_collapsed', '1');
      document.getElementById('app-sidebar-layout')?.classList.add('is-sb-collapsed');
      return;
    }

    if (e.target.closest('#btn-sb-reopen')) {
      e.preventDefault();
      state.sidebarCollapsed = false;
      window.localStorage.setItem('furvice_sb_collapsed', '0');
      document.getElementById('app-sidebar-layout')?.classList.remove('is-sb-collapsed');
      return;
    }

    const sbToggle = e.target.closest('#btn-sb-toggle');
    if (sbToggle) {
      e.preventDefault();
      document.getElementById('app-sidebar')?.classList.toggle('is-open');
      document.getElementById('sb-backdrop')?.classList.toggle('is-open');
      return;
    }

    if (e.target.closest('#sb-backdrop')) {
      document.getElementById('app-sidebar')?.classList.remove('is-open');
      document.getElementById('sb-backdrop')?.classList.remove('is-open');
      return;
    }

    const linkEl = e.target.closest('[data-link]');
    if (linkEl) {
      e.preventDefault();
      document.getElementById('app-sidebar')?.classList.remove('is-open');
      document.getElementById('sb-backdrop')?.classList.remove('is-open');
      navigate(linkEl.getAttribute('data-link'));
      return;
    }

    const logoutBtn = e.target.closest('#btn-logout');
    if (logoutBtn) {
      e.preventDefault();
      await apiFetch('/api/auth/logout', { method: 'POST', body: {} });
      state.user = null;
      state.visitor = null;
      state.reminderCount = 0;
      navigate('/');
      return;
    }

    const acctBtn = e.target.closest('#btn-acct-switcher');
    if (acctBtn) {
      e.preventDefault();
      e.stopPropagation();
      const menu = document.getElementById('acct-switch-menu');
      if (!menu) return;
      if (!menu.hidden) {
        menu.hidden = true;
        return;
      }
      menu.hidden = false;
      if (typeof menu.animate === 'function') {
        menu.animate(
          [{ opacity: 0, transform: 'translateY(-6px) scale(0.97)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
          { duration: 170, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
      menu.innerHTML = '<div class="muted" style="padding:12px; font-size:12.5px;">Loading accounts...</div>';
      try {
        await fillAccountMenu({
          menu,
          onUse: async () => {
            await refreshAuth();
            await renderApp();
          },
          onEdited: async () => {
            // Show the new list: open the menu (and the sidebar on phones) again
            const wasOpen = document.getElementById('app-sidebar').classList.contains('is-open');
            await refreshAuth();
            await renderApp();
            document.getElementById('app-sidebar').classList.toggle('is-open', wasOpen);
            document.getElementById('sb-backdrop').classList.toggle('is-open', wasOpen);
            document.getElementById('btn-acct-switcher').click();
          }
        });
      } catch (err) {
        menu.innerHTML = `<div class="muted" style="padding:12px; font-size:12.5px;">${esc(err.message)}</div>`;
      }
      return;
    }

    const openMenu = document.getElementById('acct-switch-menu');
    if (openMenu && !openMenu.hidden && !e.target.closest('.acct-switch-wrap')) {
      openMenu.hidden = true;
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
    renderPrivateLanding(ctx);
  } else if (pathname.startsWith('/card/')) {
    const token = pathname.slice('/card/'.length);
    await renderSharedCatCard(ctx, token);
  } else if (pathname.startsWith('/kitten/')) {
    const id = pathname.slice('/kitten/'.length);
    await renderPublicKittenDetail(ctx, id);
  } else if (pathname === '/terms') {
    await renderPublicTerms(ctx);
  } else if (pathname === '/about') {
    renderAbout(ctx);
  } else if (pathname === '/login') {
    await renderLoginView(ctx);
  } else if (pathname === '/visitor') {
    await renderVisitorVault(ctx);
  } else if (pathname === '/owner' || pathname === '/owner/finances') {
    await renderOwnerFinances(ctx);
  } else if (pathname === '/owner/catalog' || pathname === '/owner/cats') {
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
