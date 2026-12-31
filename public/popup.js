import { esc } from './api.js';
import { showErrorNotice } from './notice.js';

// Pop-up window. Returns a function that finds things inside it.
export function openPopup(slotEl, title, body) {
  slotEl.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-box bal-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-header">
          <h2 style="font-size:23px; margin:0;">${esc(title)}</h2>
          <button type="button" class="btn btn-quiet btn-sm bal-close">Close</button>
        </div>
        ${body}
      </div>
    </div>
  `;
  slotEl.querySelector('.bal-close').addEventListener('click', () => { slotEl.innerHTML = ''; });
  return (sel) => slotEl.querySelector(sel);
}

// Sends one change, then closes the pop-up and redraws the page.
// Shows the reason in the pop-up's .bal-error if it fails.
export async function savePopup({ slotEl, button, request, msg, onChanged }) {
  button.disabled = true;
  let result;
  try {
    result = await request();
  } catch (err) {
    button.disabled = false;
    showErrorNotice(slotEl.querySelector('.bal-error'), err.message);
    return;
  }
  slotEl.innerHTML = '';
  await onChanged({ ok: true, msg, result });
}
