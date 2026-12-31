import { apiFetch, breedLabel, esc, getSavedViewMode, renderPhotoBox, renderViewToggleHtml, saveViewMode, statusKey } from '../api.js';
import { openShareCardModal } from './shareModal.js';

const STATUS_FILTERS = [
  { key: 'active', label: 'Available & Reserved' },
  { key: 'Available', label: 'Available Only' },
  { key: 'Reserved', label: 'Reserved' },
  { key: 'Rehomed', label: 'Rehomed' },
  { key: 'Adult', label: 'Adult Cats' },
  { key: 'all', label: 'All' }
];

// "Passed Away" is hidden for now: such a cat stays in the list without a label
const statusLabel = (k) => (k.status === 'Passed Away' ? '' : `<span class="status-label status-${statusKey(k.status)}">${esc(k.status)}</span>`);

const HERO_CATS = [
  { src: '/assets/hero-cats/whimsy-wave.jpg', breed: 'Domestic Shorthair', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/maine-coon.jpg', breed: 'Maine Coon', ratio: 'square', cutout: true },
  { src: '/assets/hero-cats/whimsy-basket.jpg', breed: 'Himalayan', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/tuxedo.jpg', breed: 'Tuxedo', ratio: 'tall', cutout: true },
  { src: '/assets/hero-cats/whimsy-reach.jpg', breed: 'Lynx Point Siamese', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/sphynx.jpg', breed: 'Sphynx', ratio: 'square', cutout: true },
  { src: '/assets/hero-cats/scottish-fold.jpg', breed: 'Scottish Fold', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/munchkin.jpg', breed: 'Munchkin', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/russian-blue.jpg', breed: 'Russian Blue', ratio: 'tall', cutout: true },
  { src: '/assets/hero-cats/tabby.jpg', breed: 'Orange Tabby', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/british-shorthair.jpg', breed: 'British Shorthair', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/ragdoll.jpg', breed: 'Ragdoll', ratio: 'square', cutout: false },
  { src: '/assets/hero-cats/bengal.jpg', breed: 'Bengal', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/persian.jpg', breed: 'Persian', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/siamese.jpg', breed: 'Siamese', ratio: 'tall', cutout: false },
  { src: '/assets/hero-cats/abyssinian.jpg', breed: 'Abyssinian', ratio: 'wide', cutout: false },
  { src: '/assets/hero-cats/calico.jpg', breed: 'Calico', ratio: 'square', cutout: false },
  { src: '/assets/hero-cats/whimsy-box.jpg', breed: 'Tabby Kitten', ratio: 'wide', cutout: false }
];

// 18 unique real cat photos distributed across 8 thinner columns (zero adjacent repeats)
const HERO_COLUMNS = [
  { dir: -1, speed: 24, items: [0, 1, 9, 13] },
  { dir: 1, speed: 20, items: [2, 3, 11, 16] },
  { dir: -1, speed: 26, items: [4, 5, 17, 14] },
  { dir: 1, speed: 22, items: [6, 8, 7, 15] },
  { dir: -1, speed: 25, items: [10, 12, 0, 1] },
  { dir: 1, speed: 21, items: [13, 17, 4, 9] },
  { dir: -1, speed: 23, items: [14, 7, 3, 11] },
  { dir: 1, speed: 19, items: [15, 2, 5, 6] }
];

const HERO_FEATURES = [
  { id: 'expenses', label: 'Track expenses', prompt: 'Log shared food, litter, and vet bills in 1 click', sub: 'Split wet food, litter, and vet costs across active cats automatically — no spreadsheets.' },
  { id: 'roi', label: 'Per-litter profit', prompt: 'See exact net profit & ROI for every litter', sub: 'Combine direct rearing costs and shared splits to know your true margin per kitten.' },
  { id: 'roster', label: 'Kitten roster', prompt: 'Manage breeds, litters, and release readiness', sub: 'Track birth dates, 90-day handover holds, private pricing, and lineage in one clean roster.' },
  { id: 'health', label: 'Health schedules', prompt: 'Stay ahead of vaccines, deworming & vet visits', sub: 'Log every 4-in-1 booster and deworming dose with automatic next-due reminders.' },
  { id: 'cards', label: 'Shareable cards', prompt: 'Send branded private kitten cards on Messenger', sub: 'Share a clean digital kitten passport by link — zero buyer login, zero private prices exposed.' }
];

let activeWallRaf = null;
let activeWallCleanup = null;

export function renderPrivateLanding({ root, state }) {
  const isOwner = state?.user?.role === 'owner';
  const isAdmin = state?.user?.role === 'superuser';
  const primaryHref = isOwner ? '/owner/finances' : isAdmin ? '/admin' : '/login';
  const primaryLabel = isOwner ? 'Open Workspace' : isAdmin ? 'Admin Console' : 'Owner Sign-In';
  const visitorHref = state?.visitor ? '/visitor' : '/login?mode=visitor';
  const isVisitor = state?.visitor && !state?.user; // a visitor account does not belong to a cattery
  if (activeWallRaf) {
    window.cancelAnimationFrame(activeWallRaf);
    activeWallRaf = null;
  }
  if (activeWallCleanup) {
    activeWallCleanup();
    activeWallCleanup = null;
  }

  const renderCard = (idx) => {
    const c = HERO_CATS[idx];
    return `
      <figure class="cat-wall-tile cat-tile-${c.ratio} ${c.cutout ? 'cat-tile-cutout' : ''}">
        <img src="${c.src}" alt="${esc(c.breed)} cat" loading="eager" />
        <figcaption class="cat-tile-caption">${esc(c.breed)}</figcaption>
      </figure>
    `;
  };

  root.innerHTML = `
    <section class="cat-wall-stage" id="cat-wall-stage">
      <div class="cat-wall-viewport">
        <div class="cat-wall-grid" id="cat-wall-grid" aria-hidden="true">
          ${HERO_COLUMNS.map((col, colIdx) => {
            const cardsHtml = col.items.map(renderCard).join('');
            return `
              <div class="cat-wall-col cat-col-${colIdx}">
                <div class="cat-wall-track" data-dir="${col.dir}" data-speed="${col.speed}">
                  <div class="cat-wall-set">${cardsHtml}</div>
                  <div class="cat-wall-set" aria-hidden="true">${cardsHtml}</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="cat-wall-frost-halo" aria-hidden="true"></div>

      <header class="cat-wall-header">
        <div class="cat-wall-header-inner">
          <a href="/" data-link="/" class="cat-wall-brand" aria-label="Furvice Home">
            <img src="/assets/logo-mark.png" alt="Furvice logo" class="cat-wall-brand-mark" />
            <span class="cat-wall-brand-word">Furvice</span>
          </a>
          <nav class="cat-wall-header-nav">
            <a href="/about" data-link="/about" class="btn btn-primary btn-sm">About Us</a>
          </nav>
        </div>
      </header>

      <div class="cat-wall-center">
        <div class="cat-hero-card">
          <div class="cat-hero-roof" aria-hidden="true">
            <svg viewBox="0 0 420 74" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 64 L194 12 Q210 7 226 12 L408 64" stroke="#AE5932" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M306 34 V14 H322 V39" stroke="#AE5932" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
          <h1 class="cat-hero-title">Run your cattery<br/>with peace of mind.</h1>
          <p class="cat-hero-sub">
            Manage kitten profiles, health schedules, shared expenses, and per-litter profit — all in one platform built for boutique breeders.
          </p>

          <div class="cat-hero-cta-row">
            <a href="${primaryHref}" data-link="${primaryHref}" class="btn btn-primary cat-hero-btn-primary">${primaryLabel} &rarr;</a>
            <a href="${visitorHref}" data-link="${visitorHref}" class="btn btn-outline cat-hero-btn-secondary">${state?.visitor ? 'My Saved Cards' : 'Visitor Sign-In'}</a>
          </div>

          <div class="cat-hero-highlights">
            <span>Shared Expense Splits</span>
            <span class="cat-hero-dot">&middot;</span>
            <span>Per-Litter Profit</span>
            <span class="cat-hero-dot">&middot;</span>
            <span>Private Kitten Cards</span>
          </div>
        </div>
      </div>

      <div class="cat-wall-bottom-left">
        <button type="button" id="btn-toggle-wall-motion" class="cat-wall-mini-pill" aria-pressed="false">
          <span id="wall-motion-icon" aria-hidden="true">&#10074;&#10074;</span>
          <span id="wall-motion-label">Pause motion</span>
        </button>
      </div>

      <button type="button" id="btn-scroll-features" class="cat-wall-scroll-cue">
        <span>Explore features</span>
        <span aria-hidden="true">&darr;</span>
      </button>
    </section>

    <!-- CHAPTER 1: Full-Bleed Warm Alabaster + Giant Sitting Maine Coon on the Seam -->
    <section class="fold-ch1" id="landing-features">
      <div class="container">
        <div class="fold-ch1-grid">
          <div class="fold-ch1-copy" data-reveal>
            <div class="fold-app-badge">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><polyline points="17 7 21 7 21 11"/></svg>
            </div>
            <h2 class="fold-big-title">Every peso,<br/>accounted for.</h2>
            <p class="fold-big-lead">
              Log wet food, litter, and vet care in seconds. Split shared costs across active kittens automatically and see real net profit per litter without touching a formula.
            </p>
            <div class="fold-ch1-highlights">
              <span>1-Click Expense Splits</span>
              <span class="fold-ch1-dot">&middot;</span>
              <span>Per-Litter Net Profit</span>
              <span class="fold-ch1-dot">&middot;</span>
              <span>Live Cash Flow</span>
            </div>
          </div>

          <div class="fold-giant-cat-col" data-reveal>
            <img src="/assets/hero-cats/maine-coon-cutout.png" alt="Maine Coon sitting calmly" class="fold-giant-cat" />
          </div>
        </div>
      </div>
    </section>

    <!-- CHAPTER 2: Full-Bleed Deep Forest Pine + Bold Headline + Overlapping Desktop Workspace Window -->
    <section class="fold-ch2">
      <div class="container">
        <div class="fold-ch2-top" data-reveal>
          <div class="fold-app-badge terracotta" style="margin-bottom:22px;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7 1.39-.58 4.72.23 6.5 2.23A9.04 9.04 0 0 1 12 5Z"/></svg>
          </div>
          <h2 class="fold-ch2-headline">One calm home<br/>for every litter.</h2>
        </div>

        <div class="fold-ch2-overlap-row">
          <p class="fold-ch2-side-note" data-reveal>
            Group kittens into collectible litter shelves, share private cards on Messenger with pricing hidden, and schedule age-ready handovers on a visual calendar.
          </p>

          <div class="fold-overlap-window" data-reveal>
            <div class="fold-ow-left">
              <div class="spec-label" style="margin-bottom:12px;">Catalog &amp; Litters</div>
              <div class="fold-ow-item">
                <div>
                  <strong style="font-size:14px;">Spring Fold Litter</strong>
                  <div class="muted" style="font-size:11.5px;">Scottish Fold &times; Munchkin</div>
                </div>
                <span class="fold-ow-badge" style="background:#E8F1EC; color:#244637;">2/3 placed</span>
              </div>
              <div class="fold-ow-item">
                <div>
                  <strong style="font-size:14px;">Matcha (CAT-2004)</strong>
                  <div class="muted" style="font-size:11.5px;">Pickup Dec 31 &middot; 2:00 PM</div>
                </div>
                <span class="fold-ow-badge" style="background:#F8ECE5; color:#AE5932;">Reserved</span>
              </div>
              <div class="fold-ow-item">
                <div>
                  <strong style="font-size:14px;">Waffles (CAT-2007)</strong>
                  <div class="muted" style="font-size:11.5px;">68/90d &middot; Private Card Ready</div>
                </div>
                <span class="fold-ow-badge" style="background:#244637; color:#FAF9F6;">Available</span>
              </div>
            </div>

            <div class="fold-ow-right">
              <div>
                <div class="spec-label" style="margin-bottom:4px;">Hannya Cattery · Net Margin</div>
                <div style="font-family:var(--font-serif); font-size:38px; font-weight:600; color:#141413; line-height:1.08; font-variant-numeric:tabular-nums;">₱14,000.00</div>
                <div style="font-size:12.5px; font-weight:600; color:#244637; margin-top:4px;">&#8593; 62% margin across active litters</div>
              </div>
              <svg viewBox="0 0 280 90" style="width:100%; height:90px; margin-top:16px;" aria-hidden="true">
                <defs>
                  <linearGradient id="foldWaveFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#244637" stop-opacity="0.22"/>
                    <stop offset="100%" stop-color="#244637" stop-opacity="0"/>
                  </linearGradient>
                </defs>
                <path d="M0 72 C45 64, 75 50, 120 44 C165 38, 210 20, 280 12 L280 90 L0 90 Z" fill="url(#foldWaveFill)"/>
                <path class="fold-wave-line" d="M0 72 C45 64, 75 50, 120 44 C165 38, 210 20, 280 12" fill="none" stroke="#244637" stroke-width="3" stroke-linecap="round"/>
              </svg>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- CHAPTER 3: Airy Warm Alabaster Closing Stage with Giant Sleeping Kitten -->
    <section class="fold-ch3">
      <div class="container">
        <div class="fold-ch3-grid">
          <div class="fold-sleep-cat-col" data-reveal>
            <img src="/assets/hero-cats/sleeping-cat-cutout.png" alt="Ginger kitten peacefully sleeping in a terracotta bowl" class="fold-sleep-cat" />
          </div>
          <div class="fold-ch3-copy" data-reveal>
            <div class="fold-ch3-metrics">
              <div class="fold-ch3-metric">
                <strong>Zero Spreadsheets</strong>
                <span>Costs &amp; profits synced live</span>
              </div>
              <div class="fold-ch3-metric">
                <strong>90-Day Safeguards</strong>
                <span>Rehoming age checks</span>
              </div>
              <div class="fold-ch3-metric">
                <strong>Private Pricing</strong>
                <span>Hidden on buyer cards</span>
              </div>
            </div>
            <h2 class="fold-ch3-title">Built for boutique catteries.</h2>
            <p class="fold-ch3-sub">Open Hannya Cattery's live workspace to manage finances, collectible litter shelves, and handover bookings.</p>
            <div style="display:flex; gap:12px; flex-wrap:wrap;">
              <a href="${primaryHref}" data-link="${primaryHref}" class="btn btn-primary">${primaryLabel} &rarr;</a>
              ${isVisitor ? '' : '<a href="/terms" data-link="/terms" class="btn btn-outline">Meetup &amp; Delivery Terms</a>'}
            </div>
          </div>
        </div>
      </div>
    </section>

    <footer class="landing-footer-strip">
      Furvice Platform${isVisitor ? '' : ' &mdash; Hosting Hannya Cattery'}
    </footer>
  `;

  const stageEl = document.getElementById('cat-wall-stage');
  const gridEl = document.getElementById('cat-wall-grid');
  const toggleBtn = document.getElementById('btn-toggle-wall-motion');
  const iconEl = document.getElementById('wall-motion-icon');
  const labelEl = document.getElementById('wall-motion-label');

  const tracks = [...stageEl.querySelectorAll('.cat-wall-track')].map((el) => ({
    el,
    firstSet: el.querySelector('.cat-wall-set'),
    dir: Number(el.dataset.dir) || -1,
    speed: Number(el.dataset.speed) || 24,
    offset: 0,
    initialized: false
  }));

  let isPaused = false;
  let lastTs = 0;

  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;

  const onMouseMove = (e) => {
    targetX = (e.clientX / window.innerWidth - 0.5) * 2;
    targetY = (e.clientY / window.innerHeight - 0.5) * 2;
  };
  const onMouseLeave = () => {
    targetX = 0;
    targetY = 0;
  };

  window.addEventListener('mousemove', onMouseMove, { passive: true });
  document.addEventListener('mouseleave', onMouseLeave);
  activeWallCleanup = () => {
    window.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseleave', onMouseLeave);
  };

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      isPaused = !isPaused;
      toggleBtn.setAttribute('aria-pressed', isPaused ? 'true' : 'false');
      if (iconEl) iconEl.innerHTML = isPaused ? '&#9654;' : '&#10074;&#10074;';
      if (labelEl) labelEl.textContent = isPaused ? 'Play motion' : 'Pause motion';
    });
  }

  function step(ts) {
    if (!document.body.contains(stageEl)) {
      if (activeWallCleanup) {
        activeWallCleanup();
        activeWallCleanup = null;
      }
      activeWallRaf = null;
      return;
    }

    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0;
    lastTs = ts;

    curX += (targetX - curX) * 0.05;
    curY += (targetY - curY) * 0.05;
    if (gridEl) {
      const panX = (-curX * 32).toFixed(2);
      const panY = (-curY * 20).toFixed(2);
      gridEl.style.transform = `translate3d(${panX}px, ${panY}px, 0)`;
    }

    if (!isPaused) {
      for (const t of tracks) {
        const setH = t.firstSet ? t.firstSet.offsetHeight : 0;
        if (setH <= 0) continue;
        if (!t.initialized) {
          t.offset = t.dir > 0 ? -setH * 0.5 : 0;
          t.initialized = true;
        }
        t.offset += t.dir * t.speed * dt;
        if (t.dir < 0 && t.offset <= -setH) {
          t.offset += setH;
        } else if (t.dir > 0 && t.offset >= 0) {
          t.offset -= setH;
        }
        t.el.style.transform = `translate3d(0, ${t.offset.toFixed(2)}px, 0)`;
      }
    }

    activeWallRaf = window.requestAnimationFrame(step);
  }

  activeWallRaf = window.requestAnimationFrame(step);

  const scrollCueBtn = document.getElementById('btn-scroll-features');
  if (scrollCueBtn) {
    scrollCueBtn.addEventListener('click', () => {
      const target = document.getElementById('landing-features');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    if (typeof scrollCueBtn.animate === 'function') {
      scrollCueBtn.animate(
        [
          { transform: 'translateX(-50%) translateY(0px)' },
          { transform: 'translateX(-50%) translateY(-5px)' },
          { transform: 'translateX(-50%) translateY(0px)' }
        ],
        { duration: 2400, iterations: Infinity, easing: 'ease-in-out' }
      );
    }
  }

  // Scroll-triggered WAAPI reveal for bold chapters
  const revealEls = [...root.querySelectorAll('[data-reveal]')];
  if (revealEls.length > 0 && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const el = entry.target;
          io.unobserve(el);
          if (typeof el.animate === 'function') {
            el.animate(
              [
                { opacity: 0, transform: 'translateY(22px)' },
                { opacity: 1, transform: 'translateY(0px)' }
              ],
              { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
            );
          } else {
            el.style.opacity = '1';
            el.style.transform = 'none';
          }
          el.querySelectorAll('[data-grow-bar]').forEach((bar, i) => {
            if (typeof bar.animate === 'function') {
              bar.animate(
                [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }],
                { duration: 520, delay: 140 + i * 100, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' }
              );
            }
          });
        });
      },
      { threshold: 0.16 }
    );
    revealEls.forEach((el) => io.observe(el));
    const prevCleanup = activeWallCleanup;
    activeWallCleanup = () => {
      if (prevCleanup) prevCleanup();
      io.disconnect();
    };
  } else {
    revealEls.forEach((el) => {
      el.style.opacity = '1';
      el.style.transform = 'none';
    });
  }
}

export async function renderPublicCatalog({ root, navigate }) {
  const urlParams = new URLSearchParams(window.location.search);
  let statusFilter = urlParams.get('status') || 'active';
  let breedFilter = urlParams.get('breed') || 'all';
  let searchFilter = urlParams.get('q') || '';
  let viewMode = getSavedViewMode('furvice_view_catalog');
  let cachedKittens = [];

  const [breedsData] = await Promise.all([
    apiFetch('/api/public/breeds')
  ]);

  const breeds = breedsData.breeds || [];

  function renderResults(kittens) {
    const listEl = document.getElementById('catalog-results');
    if (!listEl) return;

    if (kittens.length === 0) {
      listEl.innerHTML = `
        <div class="section-compact">
          <p class="muted">No cats match the selected status or breed filter.</p>
        </div>
      `;
      return;
    }

    if (viewMode === 'grid') {
      listEl.innerHTML = `
        <div class="catalog-grid">
          ${kittens.map((k) => {
            return `
              <article class="catalog-grid-card">
                ${renderPhotoBox(k)}
                <div class="catalog-grid-body">
                  <div class="catalog-row-meta" style="margin-bottom:0;">
                    ${statusLabel(k)}
                    <span class="flair-tag">${esc(breedLabel(k.breed_name))}</span>
                    <span class="muted tabular" style="font-size:12px;">${esc(k.cat_code)}</span>
                    ${k.share_enabled ? '<span class="flair-tag positive">Shared</span>' : ''}
                  </div>
                  <h2>${esc(k.name)}</h2>
                  <p class="muted" style="font-size:13px; margin:0;">${esc(k.personality || 'Standard cattery profile available below.')}</p>
                  <div class="catalog-grid-specs">
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Color / Sex</span>
                      <span class="spec-value">${esc(k.color || '—')} / ${esc(k.sex || '—')}</span>
                    </div>
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Age</span>
                      <span class="spec-value tabular">${esc(k.age_label)}</span>
                    </div>
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Vaccination</span>
                      <span class="spec-value">${esc(k.vaccination_summary || '—')}</span>
                    </div>
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Release</span>
                      <span class="spec-value">${k.release_ready ? 'Age Ready' : `Min ${k.rehoming_min_days}d`}</span>
                    </div>
                  </div>
                  <div class="catalog-grid-actions">
                    <button type="button" class="btn btn-primary btn-sm share-card-btn" data-id="${k.id}">Share Card</button>
                    <button type="button" class="btn btn-outline btn-sm view-kitten-btn" data-id="${k.id}">View Profile</button>
                  </div>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `;
    } else {
      listEl.innerHTML = `
        <div class="catalog-list">
          ${kittens.map((k) => {
            return `
              <article class="catalog-row">
                <div>
                  ${renderPhotoBox(k)}
                </div>
                <div>
                  <div class="catalog-row-meta">
                    ${statusLabel(k)}
                    <span class="flair-tag">${esc(breedLabel(k.breed_name))}</span>
                    <span class="muted tabular">${esc(k.cat_code)}</span>
                    ${k.share_enabled ? '<span class="flair-tag positive">Shared</span>' : ''}
                  </div>
                  <h2>${esc(k.name)}</h2>
                  <p class="muted">${esc(k.personality || 'Standard cattery profile available below.')}</p>
                  <div class="spec-grid">
                    <div class="spec-item">
                      <span class="spec-label">Color &amp; Sex</span>
                      <span class="spec-value">${esc(k.color || '—')} / ${esc(k.sex || '—')}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Age &amp; Birth Date</span>
                      <span class="spec-value tabular">${esc(k.age_label)} (${esc(k.birth_date)})</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Vaccination &amp; Deworming</span>
                      <span class="spec-value">${esc(k.vaccination_summary || '—')}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Diet</span>
                      <span class="spec-value">${esc(k.diet || '—')}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Parents</span>
                      <span class="spec-value">${esc(k.mother_label)} &times; ${esc(k.father_label)}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Papers &amp; Release</span>
                      <span class="spec-value">${esc(k.registration_papers || '—')} — ${k.release_ready ? 'Age Ready' : `Min ${k.rehoming_min_days}d`}</span>
                    </div>
                  </div>
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap;">
                    <span class="muted" style="font-size:13px;">Managed by ${esc(k.owner_display_name)}${k.pickup_area_note ? ` (${esc(k.pickup_area_note)})` : ''} — Price excluded</span>
                    <div class="tx-actions">
                      <button type="button" class="btn btn-primary btn-sm share-card-btn" data-id="${k.id}">Share Card</button>
                      <button type="button" class="btn btn-outline btn-sm view-kitten-btn" data-id="${k.id}">View Profile</button>
                    </div>
                  </div>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `;
    }

    listEl.querySelectorAll('.view-kitten-btn').forEach((btn) => {
      btn.addEventListener('click', () => navigate(`/kitten/${btn.dataset.id}`));
    });
    listEl.querySelectorAll('.share-card-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = cachedKittens.find((x) => x.id === Number(btn.dataset.id));
        const slot = document.getElementById('catalog-share-slot');
        if (!cat || !slot) return;
        openShareCardModal({
          slotEl: slot,
          cat,
          onUpdated: () => loadAndRenderList()
        });
      });
    });
  }

  async function loadAndRenderList() {
    const q = new URLSearchParams();
    q.set('status', statusFilter);
    if (breedFilter !== 'all') q.set('breed', breedFilter);
    if (searchFilter.trim()) q.set('q', searchFilter.trim());

    const data = await apiFetch(`/api/public/kittens?${q.toString()}`);
    cachedKittens = data.kittens || [];
    renderResults(cachedKittens);
  }

  root.innerHTML = `
    <section class="editorial-hero" style="padding-top:56px; padding-bottom:44px;">
      <div class="container">
        <h1>Your Owner Catalog</h1>
        <p class="hero-lead">
          Private owner-only catalog of your cats and kittens. Click <strong>Share Card</strong> on any cat to generate a buyer link for that single cat (prices stay hidden).
        </p>
        <div class="hero-actions">
          <a href="#catalog" id="jump-catalog" class="btn btn-primary">Filter Cats</a>
          <a href="/owner/cats" data-link="/owner/cats" class="btn btn-outline">Manage Cats &amp; Litters</a>
        </div>
      </div>
    </section>

    <section id="catalog" class="section-compact">
      <div class="container">
        <div class="filter-bar">
          <div class="filter-row">
            <div class="chip-group" id="status-chips">
              ${STATUS_FILTERS.map((f) => `
                <button type="button" class="chip ${statusFilter === f.key ? 'active' : ''}" data-status="${esc(f.key)}">${esc(f.label)}</button>
              `).join('')}
            </div>
            <div style="display:flex; align-items:center; gap:12px; flex:1 1 260px; justify-content:flex-end; flex-wrap:wrap;">
              <div style="flex:1 1 180px; max-width:280px;">
                <input type="search" id="catalog-search" placeholder="Search name, breed, color..." value="${esc(searchFilter)}" />
              </div>
              <div id="catalog-view-toggle">${renderViewToggleHtml(viewMode)}</div>
            </div>
          </div>
          <div class="chip-group" id="breed-chips">
            <button type="button" class="chip ${breedFilter === 'all' ? 'active' : ''}" data-breed="all">All Breeds</button>
            ${breeds.map((b) => `
              <button type="button" class="chip ${breedFilter.toLowerCase() === b.toLowerCase() ? 'active' : ''}" data-breed="${esc(b)}">${esc(b)}</button>
            `).join('')}
          </div>
        </div>

        <div id="catalog-results"></div>
        <div id="catalog-share-slot"></div>
      </div>
    </section>
  `;

  document.getElementById('jump-catalog').addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('catalog').scrollIntoView({ behavior: 'smooth' });
  });

  root.querySelectorAll('#status-chips .chip').forEach((btn) => {
    btn.addEventListener('click', async () => {
      statusFilter = btn.dataset.status;
      root.querySelectorAll('#status-chips .chip').forEach((c) => c.classList.toggle('active', c === btn));
      await loadAndRenderList();
    });
  });

  root.querySelectorAll('#breed-chips .chip').forEach((btn) => {
    btn.addEventListener('click', async () => {
      breedFilter = btn.dataset.breed;
      root.querySelectorAll('#breed-chips .chip').forEach((c) => c.classList.toggle('active', c === btn));
      await loadAndRenderList();
    });
  });

  let searchTimer = null;
  document.getElementById('catalog-search').addEventListener('input', (e) => {
    searchFilter = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadAndRenderList(), 180);
  });

  root.querySelectorAll('#catalog-view-toggle .view-toggle-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.viewMode;
      if (next === viewMode) return;
      viewMode = next;
      saveViewMode(viewMode, 'furvice_view_catalog');
      root.querySelectorAll('#catalog-view-toggle .view-toggle-btn').forEach((b) => {
        const active = b.dataset.viewMode === viewMode;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderResults(cachedKittens);
    });
  });

  await loadAndRenderList();
}

export async function renderPublicKittenDetail({ root, navigate }, kittenId) {
  let data;
  try {
    data = await apiFetch(`/api/public/kittens/${encodeURIComponent(kittenId)}`);
  } catch (err) {
    root.innerHTML = `
      <div class="container section-block">
        <h1 class="section-heading">Kitten Profile Not Found</h1>
        <p class="muted">${esc(err.message)}</p>
        <button type="button" class="btn btn-outline" id="back-catalog">Back to Catalog</button>
      </div>
    `;
    document.getElementById('back-catalog').addEventListener('click', () => navigate('/'));
    return;
  }

  const k = data.kitten;
  const timeline = k.public_health_timeline || [];

  root.innerHTML = `
    <section class="section-compact" style="padding-top:40px; padding-bottom:80px;">
      <div class="container">
        <div style="margin-bottom:28px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <button type="button" class="btn btn-quiet btn-sm" id="back-catalog">&larr; Back to Your Catalog</button>
          <button type="button" class="btn btn-primary btn-sm" id="detail-share-btn">Share Collectible Card</button>
        </div>
        <div id="detail-share-slot"></div>

        <div class="split-40-60">
          <div>
            ${renderPhotoBox(k)}
            <div class="form-panel" style="margin-top:20px;">
              <h3 style="font-size:20px; margin-bottom:10px;">Inquire Off-Platform</h3>
              <p class="muted" style="font-size:14px;">
                Prices are discussed directly in chat. No buyer website account is needed.
              </p>
              <div class="table-wrap">
                <table style="margin-top:8px;">
                  <tr><th>Co-Owner</th><td>${esc(k.owner_display_name)} (${esc(k.cattery_name)})</td></tr>
                  <tr><th>Pickup Hub</th><td>${esc(k.pickup_area_note || 'See Meetup Terms')}</td></tr>
                  <tr><th>Messenger</th><td>${esc(k.contact_messenger || k.fallback_contact || '—')}</td></tr>
                  <tr><th>Phone</th><td class="tabular">${esc(k.contact_phone || '—')}</td></tr>
                </table>
              </div>
            </div>
          </div>

          <div>
            <div class="catalog-row-meta">
              ${statusLabel(k)}
              <span class="flair-tag">${esc(breedLabel(k.breed_name))}</span>
              <span class="muted tabular">${esc(k.cat_code)}</span>
            </div>
            <h1 style="font-size:44px; margin-bottom:14px;">${esc(k.name)}</h1>
            <p style="font-size:16px; color:var(--ink-muted); margin-bottom:24px;">
              ${esc(k.personality || 'Raised indoors under Hannya Cattery home care.')}
            </p>

            <div class="table-wrap">
              <table>
                <tr><th>Breed</th><td>${esc(breedLabel(k.breed_name))}</td></tr>
                <tr><th>Color</th><td>${esc(k.color || '—')}</td></tr>
                <tr><th>Sex</th><td>${esc(k.sex || '—')}</td></tr>
                <tr><th>Birth Date &amp; Age</th><td class="tabular">${esc(k.birth_date)} — ${esc(k.age_label)}</td></tr>
                <tr><th>Litter Group</th><td>${esc(k.litter_name || '—')}</td></tr>
                <tr><th>Parents</th><td>Dam: ${esc(k.mother_label)} &nbsp;|&nbsp; Sire: ${esc(k.father_label)}</td></tr>
                <tr><th>Pedigree Notes</th><td>${esc(k.pedigree_info || '—')}</td></tr>
                <tr><th>Vaccination Status</th><td>${esc(k.vaccination_summary || '—')}</td></tr>
                <tr><th>Deworming Status</th><td>${esc(k.deworming_summary || '—')}</td></tr>
                <tr><th>Current Diet</th><td>${esc(k.diet || '—')}</td></tr>
                <tr><th>Registration Papers</th><td>${esc(k.registration_papers || '—')}</td></tr>
                <tr><th>Release Readiness</th><td>${k.release_ready ? `Age ready (>= ${k.rehoming_min_days} days)` : `Completing ${k.rehoming_min_days}-day minimum rearing period`}</td></tr>
              </table>
            </div>

            <div style="margin-top:36px;">
              <h2 style="font-size:24px; margin-bottom:12px;">Logged Vaccinations &amp; Deworming</h2>
              ${timeline.length === 0
                ? '<p class="muted">Summary shown above; detailed clinic dates will be posted as administered.</p>'
                : `<div class="table-wrap"><table>
                    <thead><tr><th>Type</th><th>Treatment</th><th>Date</th></tr></thead>
                    <tbody>
                      ${timeline.map((t) => `
                        <tr>
                          <td>${esc(t.log_type)}</td>
                          <td>${esc(t.title)}</td>
                          <td class="tabular">${esc(t.administered_date)}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table></div>`}
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  document.getElementById('back-catalog').addEventListener('click', () => navigate('/owner/catalog'));
  document.getElementById('detail-share-btn').addEventListener('click', () => {
    const slot = document.getElementById('detail-share-slot');
    if (!slot) return;
    openShareCardModal({ slotEl: slot, cat: k });
  });
}
