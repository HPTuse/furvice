import { apiFetch, esc, getSavedViewMode, renderPhotoBox, renderViewToggleHtml, saveViewMode } from '../api.js';
import { openShareCardModal } from './shareModal.js';

const STATUS_FILTERS = [
  { key: 'active', label: 'Available & Reserved' },
  { key: 'Available', label: 'Available Only' },
  { key: 'Reserved', label: 'Reserved' },
  { key: 'Rehomed', label: 'Rehomed' },
  { key: 'Adult', label: 'Adult Cats' },
  { key: 'all', label: 'All' }
];

export function renderPrivateLanding({ root }) {
  root.innerHTML = `
    <section class="editorial-hero">
      <div class="container">
        <h1>Hannya Cattery</h1>
        <p class="hero-lead">
          Individual kitten profiles are shared privately by link when you inquire with our co-owners.
          No buyer account is needed to open a shared kitten card or review our handover policies.
        </p>
        <div class="hero-actions">
          <a href="/terms" data-link="/terms" class="btn btn-primary">Meetup &amp; Delivery Terms</a>
          <a href="/login" data-link="/login" class="btn btn-outline">Owner Sign-In</a>
        </div>
      </div>
    </section>
  `;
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
            const statusClass = `status-${k.status.toLowerCase()}`;
            return `
              <article class="catalog-grid-card">
                ${renderPhotoBox(k)}
                <div class="catalog-grid-body">
                  <div class="catalog-row-meta" style="margin-bottom:0;">
                    <span class="status-label ${statusClass}">${esc(k.status)}</span>
                    <span class="flair-tag">${esc(k.breed_name)}</span>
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
            const statusClass = `status-${k.status.toLowerCase()}`;
            return `
              <article class="catalog-row">
                <div>
                  ${renderPhotoBox(k)}
                </div>
                <div>
                  <div class="catalog-row-meta">
                    <span class="status-label ${statusClass}">${esc(k.status)}</span>
                    <span class="flair-tag">${esc(k.breed_name)}</span>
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
  const statusClass = `status-${k.status.toLowerCase()}`;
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
              <span class="status-label ${statusClass}">${esc(k.status)}</span>
              <span class="flair-tag">${esc(k.breed_name)}</span>
              <span class="muted tabular">${esc(k.cat_code)}</span>
            </div>
            <h1 style="font-size:44px; margin-bottom:14px;">${esc(k.name)}</h1>
            <p style="font-size:16px; color:var(--ink-muted); margin-bottom:24px;">
              ${esc(k.personality || 'Raised indoors under Hannya Cattery home care.')}
            </p>

            <div class="table-wrap">
              <table>
                <tr><th>Breed</th><td>${esc(k.breed_name)}</td></tr>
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
