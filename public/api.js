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

export function renderPhotoBox(cat) {
  if (cat.photo_path) {
    return `<div class="photo-frame"><img src="${esc(cat.photo_path)}" alt="${esc(cat.name)}" /></div>`;
  }
  const label = cat.placeholder_label || `Photo Placeholder — ${cat.name} (${cat.breed_name || ''})`;
  return `<div class="photo-frame"><div class="photo-placeholder">${esc(label)}</div></div>`;
}
