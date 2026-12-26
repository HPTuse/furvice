import { esc } from './api.js';
import { icon } from './icons.js';

// Pop-ups can sit on top of each other. The last one opened is the active one:
// Escape and the x at its top left close it and reveal the one underneath.
const stack = [];

// Stops the page behind from scrolling, and keeps it from jumping when its scrollbar goes away
function lockPage(locked) {
  const page = document.documentElement;
  if (locked === page.classList.contains('has-layer')) return;
  page.style.paddingRight = locked ? `${window.innerWidth - page.clientWidth}px` : '';
  page.classList.toggle('has-layer', locked);
}

function onKeydown(e) {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    top.close();
    return;
  }
  if (e.key === 'Tab') {
    const items = [...top.root.querySelectorAll('a[href], button, input, select, textarea')]
      .filter((el) => !el.disabled && el.offsetParent !== null);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
}
document.addEventListener('keydown', onKeydown);

/**
 * kind: "screen" covers the whole screen, "dialog" is a centred box.
 * action: optional HTML for the top right corner.
 */
export function openLayer({ title, kind = 'dialog', className = '', body = '', action = '', onClose = null }) {
  const returnFocusTo = document.activeElement;
  const root = document.createElement('div');
  root.className = `layer layer-${kind} ${className}`;
  root.innerHTML = `
    <div class="layer-panel" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
      <header class="layer-head">
        <button type="button" class="icon-btn" data-close aria-label="Close">${icon('close')}</button>
        <h2>${esc(title)}</h2>
        <div class="layer-action">${action}</div>
      </header>
      <div class="layer-body">${body}</div>
    </div>
  `;

  const layer = {
    root,
    body: root.querySelector('.layer-body'),
    isOpen: true,
    isTop: () => stack[stack.length - 1] === layer,
    close() {
      if (!layer.isOpen) return;
      layer.isOpen = false;
      stack.splice(stack.indexOf(layer), 1);
      root.remove();
      lockPage(stack.length > 0);
      if (returnFocusTo && returnFocusTo.isConnected) returnFocusTo.focus({ preventScroll: true });
      if (onClose) onClose();
    }
  };
  root.querySelector('[data-close]').addEventListener('click', layer.close);

  document.body.append(root);
  stack.push(layer);
  lockPage(true);
  root.querySelector('.layer-panel').focus({ preventScroll: true });
  return layer;
}

export function closeAllLayers() {
  while (stack.length > 0) stack[stack.length - 1].close();
}

export function showLayerError(layer, message) {
  let box = layer.root.querySelector('.layer-error');
  if (!box) {
    box = document.createElement('div');
    box.className = 'notice notice-error layer-error';
    box.setAttribute('role', 'alert');
    layer.body.prepend(box);
  }
  box.textContent = message;
  box.scrollIntoView({ block: 'nearest' });
}

export function clearLayerError(layer) {
  layer.root.querySelector('.layer-error')?.remove();
}

/** Resolves to false when dismissed, otherwise true (or the typed text when `input` is given). */
export function askConfirm({ title, message, confirmLabel, danger = false, input = null }) {
  return new Promise((resolve) => {
    let answer = false;
    const layer = openLayer({
      title,
      className: 'layer-narrow',
      onClose: () => resolve(answer),
      body: `
        <form>
          <p>${esc(message)}</p>
          ${input ? `
            <div class="field">
              <label for="confirm-input">${esc(input.label)}</label>
              <input type="text" id="confirm-input" value="${esc(input.value || '')}" />
            </div>` : ''}
          <div class="layer-buttons">
            <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(confirmLabel)}</button>
            <button type="button" class="btn btn-quiet" data-cancel>Cancel</button>
          </div>
        </form>
      `
    });
    layer.body.querySelector('[data-cancel]').addEventListener('click', layer.close);
    layer.body.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      answer = input ? layer.body.querySelector('#confirm-input').value.trim() || input.value : true;
      layer.close();
    });
    layer.body.querySelector(input ? '#confirm-input' : '[type="submit"]').focus();
  });
}

/** A short message at the bottom of the screen that goes away by itself. */
export function toast(message, isError = false) {
  document.querySelector('.toast')?.remove();
  const box = document.createElement('div');
  box.className = `toast ${isError ? 'toast-error' : ''}`;
  box.setAttribute('role', isError ? 'alert' : 'status');
  box.textContent = message;
  document.body.append(box);
  setTimeout(() => box.remove(), isError ? 8000 : 4000);
}
