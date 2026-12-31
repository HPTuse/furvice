import { apiFetch, esc } from '../api.js';
import { bindNotice, renderNotice } from '../notice.js';
import { cardFront, fitPhoto } from './sharedCard.js';

const DOTS = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></svg>';
const TRASH = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

// A click somewhere else, or Escape, closes the open three-dot menu
function closeMenus(except) {
  document.querySelectorAll('.fc-dots[open]').forEach((menu) => {
    if (menu !== except) menu.open = false;
  });
}
document.addEventListener('click', (e) => closeMenus(e.target.closest('.fc-dots')));
document.addEventListener('keydown', (e) => {
  const menu = document.querySelector('.fc-dots[open]');
  if (e.key !== 'Escape' || !menu) return;
  closeMenus();
  menu.querySelector('summary').focus();
});

function savedCardHtml({ cat_id, name, share_token, card }) {
  const href = `/card/${esc(share_token)}`;
  return `
    <article class="fc-saved">
      ${card
        ? `<a href="${href}" data-link="${href}" class="fc-side" aria-label="Open the card of ${esc(name)}, ${esc(card.status)}">${cardFront(card)}</a>`
        : `<div class="fc-side"><div class="fc-paper fc-gone"><h2 class="fc-serif">${esc(name)}</h2><p>This card is not available right now.</p></div></div>`}
      <details class="fc-dots">
        <summary aria-label="Options for ${esc(name)}" title="Options">${DOTS}</summary>
        <button type="button" data-remove="${cat_id}">${TRASH}<span>Remove card</span></button>
      </details>
    </article>
  `;
}

export async function renderVisitorVault({ root, state, navigate }) {
  if (!state.visitor) {
    navigate('/login?mode=visitor');
    return;
  }

  let feedback = null;

  async function loadAndRender() {
    let cards = [];
    try {
      const res = await apiFetch('/api/visitor/cards');
      cards = await Promise.all((res.cards || []).map(async (saved) => {
        try {
          return { ...saved, card: (await apiFetch(`/api/shared/card/${encodeURIComponent(saved.share_token)}`)).card };
        } catch {
          return { ...saved, card: null }; // the link was changed or closed
        }
      }));
    } catch (err) {
      feedback = { ok: false, msg: err.message };
    }

    root.innerHTML = `
      <div class="container section-compact">
        ${renderNotice(feedback)}

        <div class="res-verdict-row">
          <div>
            <div class="spec-label" style="margin-bottom:4px;">Visitor Collection</div>
            <h1 style="font-size:38px; line-height:1.1; margin:0;">${cards.length} Saved Collectible Card${cards.length === 1 ? '' : 's'}</h1>
            <div class="res-verdict-stats">
              <span>Signed in as <strong style="color:#244637;">${esc(state.visitor.display_name)}</strong> (@${esc(state.visitor.username)})</span>
              <span>&middot;</span>
              <span>Visitors can save &amp; revisit shared kitten cards anytime.</span>
            </div>
          </div>
        </div>

        <section style="padding:28px 0;">
          ${cards.length === 0 ? `
            <div style="padding:48px 24px; text-align:center; border-radius:18px; background:#FAF4E8; border:1px solid #EAE0CE;">
              <h2 style="font-family:var(--font-serif); font-size:26px; margin:0 0 8px;">Your collectible vault is empty</h2>
              <p class="muted" style="max-width:460px; margin:0 auto;">
                When a breeder sends you a Furvice collectible kitten card link (<code>/card/...</code>), click <strong>Save to My Collection</strong> and it will appear right here.
              </p>
            </div>
          ` : `
            <div class="fc-collection">${cards.map(savedCardHtml).join('')}</div>
          `}
        </section>
      </div>
    `;
    bindNotice(root, () => { feedback = null; });

    root.querySelectorAll('.fc-saved').forEach((tile, idx) => {
      fitPhoto(tile);
      if (typeof tile.animate === 'function') {
        tile.animate(
          [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 300, delay: idx * 50, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    root.querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/visitor/cards/${btn.dataset.remove}`, { method: 'DELETE' });
          feedback = { ok: true, msg: 'Removed card from your collection.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });
  }

  await loadAndRender();
}
