import { apiFetch, esc, renderPhotoBox } from '../api.js';
import { askConfirm } from '../layers.js';

export async function renderVisitorCollection({ root, state }) {
  const { cards } = await apiFetch('/api/visitor/cards');

  root.innerHTML = `
    <div class="container section-compact">
      <header class="page-head">
        <h1>My Cards</h1>
        <span class="muted">${cards.length === 1 ? '1 card' : `${cards.length} cards`} saved by ${esc(state.user.display_name)}</span>
      </header>
      ${cards.length === 0 ? `
        <p class="empty-note">No cards saved yet. Open a card link from a cattery and choose Save to My Cards.</p>
      ` : `
        <div class="mini-card-grid">
          ${cards.map((c) => (c.available ? `
            <article class="mini-card">
              <a href="/card/${esc(c.share_token)}" data-link="/card/${esc(c.share_token)}">
                ${renderPhotoBox(c)}
                <h2>${esc(c.name)}</h2>
                <p>${[c.breed_name, c.age_label].filter(Boolean).map(esc).join(', ')}</p>
                <p class="muted">${esc(c.cattery_name)}</p>
              </a>
              <button type="button" class="text-link" data-remove="${c.id}" data-name="${esc(c.name)}">Remove</button>
            </article>
          ` : `
            <article class="mini-card">
              <div class="photo-frame"><div class="photo-placeholder">This card is no longer shared by its cattery</div></div>
              <h2>${esc(c.name)}</h2>
              <button type="button" class="text-link" data-remove="${c.id}" data-name="${esc(c.name)}">Remove</button>
            </article>
          `)).join('')}
        </div>
      `}
    </div>
  `;

  root.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await askConfirm({
        title: `Remove ${btn.dataset.name}?`,
        message: 'The card leaves your collection. You will need its link to save it again.',
        confirmLabel: 'Remove Card',
        danger: true
      });
      if (!ok) return;
      await apiFetch(`/api/visitor/cards/${btn.dataset.remove}`, { method: 'DELETE' });
      await renderVisitorCollection({ root, state });
    });
  });
}
