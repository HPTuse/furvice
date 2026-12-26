import { esc } from './api.js';
import { icon } from './icons.js';

export const STATUS_FILTERS = [
  { key: 'active', label: 'Available & Reserved' },
  { key: 'Available', label: 'Available' },
  { key: 'Reserved', label: 'Reserved' },
  { key: 'Rehomed', label: 'Rehomed' },
  { key: 'Adult', label: 'Adult' },
  { key: 'all', label: 'All' }
];

let openPanel = null;

export function closeFilterPanel() {
  if (openPanel) openPanel();
}

export function describeFilter({ status, breed, q }) {
  const parts = [STATUS_FILTERS.find((f) => f.key === status)?.label || 'All'];
  if (breed !== 'all') parts.push(breed);
  if (q.trim()) parts.push(`“${q.trim()}”`);
  return parts.join(', ');
}

export function matchesFilter(cat, { status, breed, q }) {
  if (status === 'active' && !['Available', 'Reserved'].includes(cat.status)) return false;
  if (!['active', 'all'].includes(status) && cat.status !== status) return false;
  if (breed !== 'all' && cat.breed_name.toLowerCase() !== breed.toLowerCase()) return false;
  const needle = q.trim().toLowerCase();
  return !needle || [cat.name, cat.breed_name, cat.color].some((v) => v.toLowerCase().includes(needle));
}

/** A slim panel pinned to the top of the screen. The page behind it stays usable. */
export function toggleFilterPanel({ filter, breeds, trigger, onChange }) {
  if (openPanel) {
    openPanel();
    return;
  }

  const panel = document.createElement('div');
  panel.className = 'filter-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Filter cats');
  const chips = (key, options) => options.map((o) => `
    <button type="button" class="chip ${String(filter[key]).toLowerCase() === o.key.toLowerCase() ? 'active' : ''}" data-key="${key}" data-value="${esc(o.key)}">${esc(o.label)}</button>
  `).join('');

  panel.innerHTML = `
    <div class="container filter-panel-inner">
      <button type="button" class="icon-btn" data-close aria-label="Close filters">${icon('close')}</button>
      <div class="filter-panel-rows">
        <div class="filter-panel-row">
          <span class="filter-label">Status</span>
          <div class="chip-group">${chips('status', STATUS_FILTERS)}</div>
        </div>
        <div class="filter-panel-row">
          <span class="filter-label">Breed</span>
          <div class="chip-group">${chips('breed', [{ key: 'all', label: 'All breeds' }, ...breeds.map((b) => ({ key: b, label: b }))])}</div>
        </div>
      </div>
      <input type="search" aria-label="Search name, breed or color" placeholder="Name, breed or color" value="${esc(filter.q)}" />
    </div>
  `;
  document.body.append(panel);
  trigger.setAttribute('aria-expanded', 'true');

  const onEscape = (e) => {
    if (e.key === 'Escape' && !document.querySelector('.layer')) closeFilterPanel();
  };
  document.addEventListener('keydown', onEscape);
  openPanel = () => {
    openPanel = null;
    panel.remove();
    document.removeEventListener('keydown', onEscape);
    if (trigger.isConnected) {
      trigger.setAttribute('aria-expanded', 'false');
      trigger.focus({ preventScroll: true });
    }
  };

  panel.querySelector('[data-close]').addEventListener('click', closeFilterPanel);
  panel.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      filter[chip.dataset.key] = chip.dataset.value;
      panel.querySelectorAll(`[data-key="${chip.dataset.key}"]`).forEach((c) => c.classList.toggle('active', c === chip));
      onChange();
    });
  });
  let timer = null;
  const search = panel.querySelector('input');
  search.addEventListener('input', () => {
    filter.q = search.value;
    clearTimeout(timer);
    timer = setTimeout(onChange, 180);
  });
  panel.querySelector('.chip.active, .chip').focus({ preventScroll: true });
}
