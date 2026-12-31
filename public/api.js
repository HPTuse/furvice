export async function apiFetch(url, options = {}) {
  const opts = {
    credentials: 'same-origin',
    headers: { ...(options.headers || {}) },
    ...options
  };
  if (opts.body !== undefined && typeof opts.body !== 'string') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, opts);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function esc(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatPhp(amount) {
  const num = Number(amount || 0);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  return `${sign}₱${abs.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function todayLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// For the owner's own pages. Pages for visitors leave a missing breed out.
export const breedLabel = (name) => name || 'Unassigned';

// "Passed Away" -> "passed-away", for class names
export const statusKey = (status) => status.toLowerCase().replaceAll(' ', '-');

export function renderPhotoBox(cat) {
  if (cat.photo_path) {
    return `<div class="photo-frame"><img src="${esc(cat.photo_path)}" alt="${esc(cat.name)}" /></div>`;
  }
  const label = cat.placeholder_label || `Photo Placeholder — ${cat.name}${cat.breed_name ? ` (${cat.breed_name})` : ''}`;
  return `<div class="photo-frame"><div class="photo-placeholder">${esc(label)}</div></div>`;
}

export function getSavedViewMode(key = 'furvice_view_mode') {
  try {
    return window.localStorage.getItem(key) === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

export function saveViewMode(mode, key = 'furvice_view_mode') {
  try {
    window.localStorage.setItem(key, mode === 'grid' ? 'grid' : 'list');
  } catch {
    // ignore storage restrictions
  }
}

export function renderViewToggleHtml(currentMode = 'list') {
  const isList = currentMode !== 'grid';
  return `
    <div class="view-toggle" role="group" aria-label="Layout view">
      <button type="button" class="view-toggle-btn ${isList ? 'active' : ''}" data-view-mode="list" aria-pressed="${isList ? 'true' : 'false'}" title="List view">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <line x1="3" y1="6" x2="3.01" y2="6" />
          <line x1="3" y1="12" x2="3.01" y2="12" />
          <line x1="3" y1="18" x2="3.01" y2="18" />
        </svg>
        <span>List</span>
      </button>
      <button type="button" class="view-toggle-btn ${!isList ? 'active' : ''}" data-view-mode="grid" aria-pressed="${!isList ? 'true' : 'false'}" title="Grid view">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="14" y="14" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
        </svg>
        <span>Grid</span>
      </button>
    </div>
  `;
}
