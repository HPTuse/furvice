import { esc } from './api.js';

// Cat icons an owner can pick for a cat or a litter.
// The server imports this list too, so the choices and the validation always match.
export const CAT_ICON_CHOICES = [
  { key: 'scottish-fold', label: 'Scottish Fold' },
  { key: 'british-blue', label: 'British Blue' },
  { key: 'calico', label: 'Calico' },
  { key: 'siamese', label: 'Siamese' },
  { key: 'bombay-black', label: 'Bombay Black' },
  { key: 'ginger-tabby', label: 'Ginger Tabby' },
  { key: 'tuxedo', label: 'Tuxedo' },
  { key: 'persian', label: 'Persian' },
  { key: 'ragdoll', label: 'Ragdoll' },
  { key: 'munchkin', label: 'Munchkin' },
  { key: 'maine-coon', label: 'Maine Coon' },
  { key: 'turkish-angora', label: 'Turkish Angora' },
  { key: 'tortoiseshell', label: 'Tortoiseshell' },
  { key: 'abyssinian', label: 'Abyssinian' },
  { key: 'cream-tabby', label: 'Cream Tabby' },
  { key: 'american-curl', label: 'American Curl' },
  { key: 'bicolor', label: 'Bicolor' },
  { key: 'russian-blue', label: 'Russian Blue' },
  { key: 'birman', label: 'Birman' },
  { key: 'brown-tabby', label: 'Brown Tabby' }
];

const ICON_KEYS = new Set(CAT_ICON_CHOICES.map((c) => c.key));

export function isCatIcon(key) {
  return ICON_KEYS.has(key);
}

// Path of the chosen icon, or '' when none is chosen
export function catIconSrc(key) {
  return isCatIcon(key) ? `/assets/icons/cats/${key}.webp` : '';
}

// Small square for pickers: photo first, then the chosen icon, then the first letter
export function catThumb(c) {
  if (c.photo_path) return `<img src="${esc(c.photo_path)}" alt="${esc(c.name)}" />`;
  const icon = catIconSrc(c.icon);
  return icon ? `<img class="is-icon" src="${icon}" alt="" />` : esc(c.name.charAt(0).toUpperCase());
}

export function renderIconPicker(inputId, selected) {
  const current = isCatIcon(selected) ? selected : '';
  const option = (key, label, art) => `
    <button type="button" class="icon-pick ${current === key ? 'active' : ''}" role="radio" aria-checked="${current === key}" data-val="${key}">
      <span class="icon-pick-art">${art}</span>
      <span class="icon-pick-label">${label}</span>
    </button>
  `;
  return `
    <div class="field full">
      <label id="${inputId}-label">Icon (Optional)</label>
      <input type="hidden" id="${inputId}" value="${current}" />
      <div class="icon-pick-grid" role="radiogroup" aria-labelledby="${inputId}-label" data-icon-target="${inputId}">
        ${option('', 'No icon', '&mdash;')}
        ${CAT_ICON_CHOICES.map((c) => option(c.key, c.label, `<img src="${catIconSrc(c.key)}" alt="" />`)).join('')}
      </div>
    </div>
  `;
}

export function bindIconPicker(rootEl) {
  rootEl.querySelectorAll('[data-icon-target]').forEach((grid) => {
    const input = document.getElementById(grid.dataset.iconTarget);
    grid.addEventListener('click', (e) => {
      const picked = e.target.closest('.icon-pick');
      if (!picked) return;
      grid.querySelectorAll('.icon-pick').forEach((btn) => {
        btn.classList.toggle('active', btn === picked);
        btn.setAttribute('aria-checked', String(btn === picked));
      });
      input.value = picked.dataset.val;
    });
  });
}
