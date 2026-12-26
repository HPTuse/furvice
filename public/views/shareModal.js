import { apiFetch, esc } from '../api.js';
import { openLayer } from '../layers.js';

/** Creates the card link if there is none yet, then lets the owner copy, replace or turn it off. */
export async function openShareCard({ cat, onUpdated }) {
  const layer = openLayer({ title: `Share ${cat.name}`, body: '<p class="muted">Preparing the link...</p>' });
  const endpoint = `/api/owner/cats/${cat.id}/share`;
  let token = cat.share_enabled === 1 ? cat.share_token : null;
  let feedback = null;

  async function run(request, message) {
    try {
      const res = await request();
      token = res.share_token || null;
      feedback = message ? { ok: true, msg: message } : null;
      onUpdated({ share_token: token, share_enabled: token ? 1 : 0 });
    } catch (err) {
      feedback = { ok: false, msg: err.message };
    }
    render();
  }
  const create = (message, regenerate = false) => run(() => apiFetch(endpoint, { method: 'POST', body: { regenerate } }), message);

  function render() {
    if (!layer.isOpen) return;
    const url = token ? `${window.location.origin}/card/${token}` : '';
    layer.body.innerHTML = `
      ${feedback ? `<div class="notice ${feedback.ok ? 'notice-success' : 'notice-error'}" role="status">${esc(feedback.msg)}</div>` : ''}
      ${token ? `
        <p class="muted">Anyone with this link can see ${esc(cat.name)}'s card. The price, private notes and anything marked Unknown are left out.</p>
        <div class="field">
          <label for="share-url">Card link</label>
          <div class="share-link">
            <input type="text" id="share-url" readonly value="${esc(url)}" />
            <button type="button" class="btn btn-primary" data-copy>Copy Link</button>
          </div>
        </div>
        <div class="layer-buttons">
          <a href="${esc(url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Open Card</a>
          <button type="button" class="btn btn-quiet btn-sm" data-renew>Replace Link</button>
          <button type="button" class="btn btn-danger btn-sm" data-revoke>Stop Sharing</button>
        </div>
      ` : `
        <p class="muted">${esc(cat.name)}'s card is not shared.</p>
        <div class="layer-buttons"><button type="button" class="btn btn-primary" data-create>Create Link</button></div>
      `}
    `;
    const on = (name, handler) => layer.body.querySelector(`[data-${name}]`)?.addEventListener('click', handler);
    on('create', () => create('Link created.'));
    on('renew', () => create('New link created. The old one no longer works.', true));
    on('revoke', () => run(() => apiFetch(endpoint, { method: 'DELETE' }), 'Sharing is off. The old link no longer works.'));
    on('copy', async () => {
      const input = layer.body.querySelector('#share-url');
      input.select();
      try {
        await navigator.clipboard.writeText(url);
        feedback = { ok: true, msg: 'Link copied.' };
      } catch {
        feedback = { ok: true, msg: 'Link selected. Press Ctrl+C to copy it.' };
      }
      render();
      layer.body.querySelector('#share-url').select();
    });
  }

  if (token) render();
  else await create('');
}
