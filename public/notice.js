import { esc } from './api.js';

// Message box with a close button. Pass { ok, msg }, or null for no message.
export function renderNotice(feedback) {
  if (!feedback) return '';
  return `
    <div class="notice ${feedback.ok ? 'notice-success' : 'notice-error'}" role="${feedback.ok ? 'status' : 'alert'}">
      <span class="notice-text">${esc(feedback.msg)}</span>
      <button type="button" class="notice-close" aria-label="Close message" title="Close">&times;</button>
    </div>
  `;
}

// Closes the message without redrawing the page, so nothing typed in a form is lost.
// onClose lets the page forget the message, so it does not come back on the next redraw.
export function bindNotice(scope, onClose) {
  const btn = scope.querySelector('.notice-close');
  if (!btn) return;
  btn.addEventListener('click', () => {
    btn.closest('.notice').remove();
    if (onClose) onClose();
  });
}

export function showErrorNotice(el, msg) {
  el.innerHTML = renderNotice({ ok: false, msg });
  el.style.display = '';
  bindNotice(el);
}
