import { apiFetch, esc } from '../api.js';
import { bindNotice, renderNotice } from '../notice.js';

export async function openShareCardModal({ slotEl, cat, onUpdated, onClose }) {
  let shareToken = cat.share_token || null;
  let shareEnabled = cat.share_enabled === 1;
  let feedback = null;

  async function ensureShared() {
    if (!shareEnabled || !shareToken) {
      const res = await apiFetch(`/api/owner/cats/${cat.id}/share`, { method: 'POST', body: {} });
      shareToken = res.share_token;
      shareEnabled = true;
      if (onUpdated) await onUpdated({ share_token: shareToken, share_enabled: 1 });
    }
  }

  function closeModal() {
    slotEl.innerHTML = '';
    if (onClose) onClose();
  }

  function render() {
    if (!slotEl || !slotEl.isConnected) return;
    const shareUrl = shareToken && shareEnabled ? `${window.location.origin}/card/${shareToken}` : '';

    slotEl.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box" style="max-width:560px;">
          <div class="modal-header">
            <div>
              <h2 style="font-size:24px;">Share Collectible Card — ${esc(cat.name)}</h2>
              <p class="muted" style="margin:4px 0 0 0; font-size:13px;">
                Buyers with this link can view only ${esc(cat.name)}'s collectible card (without price or private medical notes). No account required.
              </p>
            </div>
            <button type="button" id="close-share-modal" class="btn btn-quiet btn-sm">Close</button>
          </div>

          ${renderNotice(feedback)}

          ${shareEnabled && shareUrl ? `
            <div class="field" style="margin-bottom:16px;">
              <label for="share-url-input">Shareable Card Link</label>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <input type="text" id="share-url-input" readonly value="${esc(shareUrl)}" style="flex:1 1 240px;" />
                <button type="button" id="copy-share-url" class="btn btn-primary btn-sm">Copy Link</button>
              </div>
            </div>

            <div style="display:flex; gap:10px; flex-wrap:wrap; padding-top:12px; border-top:1px solid var(--border-hairline);">
              <a href="/card/${esc(shareToken)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Open Card Preview</a>
              <button type="button" id="regen-share-url" class="btn btn-quiet btn-sm">Regenerate Link</button>
              <button type="button" id="revoke-share-url" class="btn btn-danger btn-sm">Revoke Link</button>
            </div>
          ` : `
            <p class="muted" style="margin-bottom:16px;">Sharing is currently disabled for ${esc(cat.name)}.</p>
            <button type="button" id="enable-share-url" class="btn btn-primary btn-sm">Generate Share Link</button>
          `}
        </div>
      </div>
    `;
    bindNotice(slotEl, () => { feedback = null; });

    document.getElementById('close-share-modal')?.addEventListener('click', closeModal);

    const copyBtn = document.getElementById('copy-share-url');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const input = document.getElementById('share-url-input');
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(shareUrl);
          } else {
            input.select();
            document.execCommand('copy');
          }
          feedback = { ok: true, msg: 'Share link copied to clipboard.' };
        } catch {
          input.select();
          feedback = { ok: true, msg: 'Link selected — press Ctrl+C to copy.' };
        }
        render();
      });
    }

    const regenBtn = document.getElementById('regen-share-url');
    if (regenBtn) {
      regenBtn.addEventListener('click', async () => {
        try {
          const res = await apiFetch(`/api/owner/cats/${cat.id}/share`, {
            method: 'POST',
            body: { regenerate: true }
          });
          shareToken = res.share_token;
          shareEnabled = true;
          feedback = { ok: true, msg: 'Generated a fresh link. Previous links are now invalid.' };
          if (onUpdated) await onUpdated({ share_token: shareToken, share_enabled: 1 });
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        render();
      });
    }

    const revokeBtn = document.getElementById('revoke-share-url');
    if (revokeBtn) {
      revokeBtn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/cats/${cat.id}/share`, { method: 'DELETE' });
          shareToken = null;
          shareEnabled = false;
          feedback = { ok: true, msg: 'Share link revoked. Buyers can no longer view this card.' };
          if (onUpdated) await onUpdated({ share_token: null, share_enabled: 0 });
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        render();
      });
    }

    const enableBtn = document.getElementById('enable-share-url');
    if (enableBtn) {
      enableBtn.addEventListener('click', async () => {
        try {
          await ensureShared();
          feedback = { ok: true, msg: 'Share link generated.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        render();
      });
    }
  }

  try {
    await ensureShared();
  } catch (err) {
    feedback = { ok: false, msg: err.message };
  }
  render();
}
