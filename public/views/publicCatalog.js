import { apiFetch, esc, formatDate, getFlag, getSavedViewMode, renderPhotoBox, renderSwitch, renderViewToggleHtml, saveFlag, saveViewMode } from '../api.js';
import { bindCatActions, renderRecordButtons } from '../catActions.js';
import { describeFilter, matchesFilter, toggleFilterPanel } from '../filterPanel.js';
import { icon } from '../icons.js';
import { openShareCard } from './shareModal.js';

const UNKNOWN_COLUMNS = {
  breed: 'breed_name',
  color: 'color',
  vaccination: 'vaccination_summary',
  deworming: 'deworming_summary',
  diet: 'diet',
  pedigree: 'pedigree_info',
  papers: 'registration_papers'
};
const STATUS_ORDER = ['Available', 'Reserved', 'Rehomed', 'Adult'];
const INFO_KEY = 'furvice_catalog_info';
const VIEW_KEY = 'furvice_view_catalog';

/** Filter button, switches and the list/grid choice. Stays in reach at the top while scrolling. */
export function renderToolbar({ filter, count, switchHtml, viewMode, extra = '' }) {
  return `
    <button type="button" class="btn btn-outline btn-sm" data-filter aria-expanded="${document.querySelector('.filter-panel') ? 'true' : 'false'}">${icon('filter')} Filter</button>
    <span class="toolbar-status muted">${count === 1 ? '1 cat' : `${count} cats`}, ${esc(describeFilter(filter))}</span>
    ${extra}
    <span class="toolbar-end">${switchHtml}${renderViewToggleHtml(viewMode)}</span>
  `;
}

export function breedsOf(cats) {
  const names = new Map(cats.filter((c) => c.breed_name).map((c) => [c.breed_name.toLowerCase(), c.breed_name]));
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export async function renderPublicCatalog({ root, isStale }) {
  const params = new URLSearchParams(window.location.search);
  const filter = { status: params.get('status') || 'active', breed: params.get('breed') || 'all', q: params.get('q') || '' };
  let viewMode = getSavedViewMode(VIEW_KEY);
  let showInfo = getFlag(INFO_KEY);
  let cats = [];
  let groups = [];
  const opened = new Set(); // cats whose extra buttons are showing

  root.innerHTML = `
    <div class="container catalog-page">
      <h1>Your Catalog</h1>
      <div class="toolbar" id="catalog-toolbar"></div>
      <div id="catalog-results"></div>
    </div>
  `;
  const toolbar = document.getElementById('catalog-toolbar');
  const results = document.getElementById('catalog-results');

  function renderInfo(c) {
    const papers = [c.registration_papers, c.release_ready ? 'Old enough to go home' : 'Too young to go home'].filter(Boolean).join('. ');
    const rows = [
      ['Color &amp; Sex', [c.color, c.sex].filter(Boolean).join(', ')],
      ['Age &amp; Birth Date', `${c.age_label}, born ${formatDate(c.birth_date)}`],
      ['Vaccination &amp; Deworming', [c.vaccination_summary, c.deworming_summary].filter(Boolean).join('. ')],
      ['Diet', c.diet],
      ['Parents', `${c.mother_label} × ${c.father_label}`],
      ['Papers &amp; Release', papers]
    ];
    return `
      <dl class="info-list">
        ${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value || 'Unknown')}</dd></div>`).join('')}
      </dl>`;
  }

  function renderCat(c) {
    const isOpen = opened.has(c.id);
    const tag = viewMode === 'grid' ? 'tile' : 'row';
    return `
      <article class="cat-${tag}">
        ${renderPhotoBox(c)}
        <div class="cat-body">
          <div class="cat-facts">
            <span class="status-label status-${c.status.toLowerCase()}">${esc(c.status)}</span>
            <span>${esc(c.breed_name || 'Breed unknown')}</span>
            <span class="tabular">${esc(c.age_label)}</span>
          </div>
          <h2><a href="/kitten/${c.id}" data-link="/kitten/${c.id}">${esc(c.name)}</a></h2>
          <p class="muted">${esc(c.personality || 'No description yet.')}</p>
          ${showInfo ? renderInfo(c) : ''}
          <div class="cat-buttons">
            <div class="cat-extra" id="extra-${c.id}" ${isOpen ? '' : 'hidden'}>${renderRecordButtons(c)}</div>
            <button type="button" class="btn btn-primary btn-sm" data-act="share" data-id="${c.id}">Share Card</button>
            <button type="button" class="btn btn-outline btn-sm" data-act="edit" data-id="${c.id}">Edit Profile</button>
            <button type="button" class="icon-btn cat-more" data-more="${c.id}" aria-expanded="${isOpen}" aria-controls="extra-${c.id}" aria-label="More actions for ${esc(c.name)}" title="More actions">${icon('up')}</button>
          </div>
        </div>
      </article>
    `;
  }

  function render() {
    const shown = cats.filter((c) => matchesFilter(c, filter));
    toolbar.innerHTML = renderToolbar({ filter, count: shown.length, viewMode, switchHtml: renderSwitch('show-info', 'Show Information', showInfo) });
    results.className = viewMode === 'grid' ? 'cat-tiles' : 'cat-rows';
    results.innerHTML = shown.map(renderCat).join('')
      || `<p class="empty-note">${cats.length === 0 ? 'You have no cats yet. Add the first one under Cats &amp; Litters.' : 'No cats match this filter.'}</p>`;

    toolbar.querySelector('[data-filter]').addEventListener('click', (e) => {
      toggleFilterPanel({ filter, breeds: breedsOf(cats), trigger: e.currentTarget, onChange: render });
    });
    document.getElementById('show-info').addEventListener('click', () => {
      showInfo = !showInfo;
      saveFlag(INFO_KEY, showInfo);
      render();
      document.getElementById('show-info').focus();
    });
    toolbar.querySelectorAll('[data-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewMode = btn.dataset.viewMode;
        saveViewMode(viewMode, VIEW_KEY);
        render();
      });
    });
    results.querySelectorAll('[data-more]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.more);
        const open = !opened.delete(id);
        if (open) opened.add(id);
        btn.setAttribute('aria-expanded', String(open));
        document.getElementById(`extra-${id}`).hidden = !open;
      });
    });
    bindCatActions(results, { cats, groups, reload: load });
  }

  async function load() {
    const [catsRes, groupsRes] = await Promise.all([apiFetch('/api/owner/cats'), apiFetch('/api/owner/groups')]);
    if (isStale()) return;
    cats = catsRes.cats.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
      || b.birth_date.localeCompare(a.birth_date));
    groups = groupsRes.groups;
    render();
  }
  await load();
}

export async function renderPublicKittenDetail({ root, navigate }, kittenId) {
  let data;
  try {
    data = await apiFetch(`/api/public/kittens/${encodeURIComponent(kittenId)}`);
  } catch (err) {
    root.innerHTML = `
      <div class="container section-block">
        <h1 class="section-heading">Cat Not Found</h1>
        <p class="muted">${esc(err.message)}</p>
        <button type="button" class="btn btn-outline" id="back-catalog">Back to Catalog</button>
      </div>
    `;
    document.getElementById('back-catalog').addEventListener('click', () => navigate('/owner/catalog'));
    return;
  }

  const k = data.kitten;
  const detail = (column) => esc(k[column] || (k.unknown_fields.some((key) => UNKNOWN_COLUMNS[key] === column) ? 'Unknown' : '—'));
  const statusClass = `status-${k.status.toLowerCase()}`;
  const timeline = k.public_health_timeline || [];

  root.innerHTML = `
    <section class="section-compact" style="padding-top:40px; padding-bottom:80px;">
      <div class="container">
        <div style="margin-bottom:28px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <button type="button" class="btn btn-quiet btn-sm" id="back-catalog">Back to Catalog</button>
          <button type="button" class="btn btn-primary btn-sm" id="detail-share-btn">Share Card</button>
        </div>

        <div class="split-40-60">
          <div>
            ${renderPhotoBox(k)}
            <div class="form-panel" style="margin-top:20px;">
              <h3 style="font-size:20px; margin-bottom:10px;">Contact on the Card</h3>
              <p class="muted" style="font-size:14px;">
                Buyers see these details on the shared card. Change them in Reminders &amp; Settings.
              </p>
              <div class="table-wrap">
                <table style="margin-top:8px;">
                  <tr><th>Owner</th><td>${esc(k.owner_display_name)} (${esc(k.cattery_name)})</td></tr>
                  <tr><th>Pickup Area</th><td>${esc(k.pickup_area_note || 'See Meetup Terms')}</td></tr>
                  <tr><th>Messenger</th><td>${esc(k.contact_messenger || k.fallback_contact || '—')}</td></tr>
                  <tr><th>Phone</th><td class="tabular">${esc(k.contact_phone || '—')}</td></tr>
                </table>
              </div>
            </div>
          </div>

          <div>
            <div class="catalog-row-meta">
              <span class="status-label ${statusClass}">${esc(k.status)}</span>
              ${k.breed_name ? `<span class="flair-tag">${esc(k.breed_name)}</span>` : ''}
            </div>
            <h1 style="font-size:44px; margin-bottom:14px;">${esc(k.name)}</h1>
            <p style="font-size:16px; color:var(--ink-muted); margin-bottom:24px;">
              ${esc(k.personality || 'No description yet.')}
            </p>

            <div class="table-wrap">
              <table>
                <tr><th>Breed</th><td>${detail('breed_name')}</td></tr>
                <tr><th>Color</th><td>${detail('color')}</td></tr>
                <tr><th>Sex</th><td>${esc(k.sex || '—')}</td></tr>
                <tr><th>Birth Date &amp; Age</th><td class="tabular">${esc(formatDate(k.birth_date))}, ${esc(k.age_label)}</td></tr>
                <tr><th>Parents</th><td>Dam: ${esc(k.mother_label)} &nbsp;|&nbsp; Sire: ${esc(k.father_label)}</td></tr>
                <tr><th>Pedigree Notes</th><td>${detail('pedigree_info')}</td></tr>
                <tr><th>Vaccination Status</th><td>${detail('vaccination_summary')}</td></tr>
                <tr><th>Deworming Status</th><td>${detail('deworming_summary')}</td></tr>
                <tr><th>Current Diet</th><td>${detail('diet')}</td></tr>
                <tr><th>Registration Papers</th><td>${detail('registration_papers')}</td></tr>
                <tr><th>Release Readiness</th><td>${k.release_ready ? `Age ready (>= ${k.rehoming_min_days} days)` : `Completing ${k.rehoming_min_days}-day minimum rearing period`}</td></tr>
              </table>
            </div>

            <div style="margin-top:36px;">
              <h2 style="font-size:24px; margin-bottom:12px;">Logged Vaccinations &amp; Deworming</h2>
              ${timeline.length === 0
                ? '<p class="muted">No vaccinations or deworming logged yet.</p>'
                : `<div class="table-wrap"><table>
                    <thead><tr><th>Type</th><th>Treatment</th><th>Date</th></tr></thead>
                    <tbody>
                      ${timeline.map((t) => `
                        <tr>
                          <td>${esc(t.log_type)}</td>
                          <td>${esc(t.title)}</td>
                          <td class="tabular">${esc(formatDate(t.administered_date))}</td>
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
    openShareCard({ cat: k, onUpdated: (patch) => Object.assign(k, patch) });
  });
}
