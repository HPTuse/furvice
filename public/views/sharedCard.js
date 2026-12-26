import { apiFetch, esc, formatDate, renderPhotoBox } from '../api.js';
import { rememberCard, takeRememberedCard } from '../pendingSave.js';

// Only details the owner filled in are printed; unknown or blank ones are left off
function renderDetails(rows) {
  const known = rows.filter(([, value]) => value);
  return known.length === 0 ? '' : `
    <dl class="cc-dl">
      ${known.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join('')}
    </dl>
  `;
}

export async function renderSharedCatCard({ root, state, navigate }, token) {
  let data;
  try {
    data = await apiFetch(`/api/shared/card/${encodeURIComponent(token)}`);
  } catch (err) {
    root.innerHTML = `
      <section class="section-block">
        <div class="container" style="max-width:600px;">
          <h1 class="section-heading" style="margin-bottom:14px;">Cat Card Unavailable</h1>
          <p class="muted" style="margin-bottom:24px;">
            ${esc(err.message || 'This shared cat card link is unavailable or has been revoked by the owner.')}
          </p>
        </div>
      </section>
    `;
    return;
  }

  const c = data.card;
  const statusClass = `status-${c.status.toLowerCase()}`;
  const timeline = (c.public_health_timeline || []).slice(0, 4);
  const known = (value) => (value && value !== 'Unknown' ? value : '');
  const parents = [known(c.mother_label), known(c.father_label)];
  const parentRow = parents[0] && parents[1]
    ? ['Dam &times; Sire', `${parents[0]} × ${parents[1]}`]
    : [parents[0] ? 'Dam' : 'Sire', parents[0] || parents[1]];
  const health = renderDetails([
    ['Vaccination', c.vaccination_summary],
    ['Deworming', c.deworming_summary],
    ['Diet', c.diet]
  ]);
  const lineage = renderDetails([parentRow, ['Pedigree', c.pedigree_info], ['Papers', c.registration_papers]]);
  const contactLine = [c.contact_messenger, c.contact_phone].filter(Boolean).join(' · ') || c.fallback_contact || 'Contact assigned co-owner';

  root.innerHTML = `
    <section class="card-stage-section">
      <div class="container">
        <article class="collectible-card" aria-label="Collectible profile card for ${esc(c.name)}">
          <div class="collectible-card-inner">
            <header class="cc-header">
              <div class="cc-title-group">
                <span class="status-label ${statusClass}">${esc(c.status)}</span>
                <h1 class="cc-name">${esc(c.name)}</h1>
              </div>
              <div class="cc-stat-group">
                ${c.breed_name ? `<span class="flair-tag">${esc(c.breed_name)}</span>` : ''}
                <span class="cc-age-stat tabular">AGE ${esc(c.age_label.toUpperCase())}</span>
              </div>
            </header>

            <div class="cc-art-frame">
              ${renderPhotoBox(c)}
            </div>

            <div class="cc-caption-ribbon tabular">
              ${c.sex ? `<span>${esc(c.sex)}</span>` : ''}
              ${c.color ? `<span>${esc(c.color)}</span>` : ''}
              <span>Born ${esc(formatDate(c.birth_date))}</span>
            </div>

            <div class="cc-moves">
              ${c.personality ? `
                <div class="cc-block">
                  <div class="cc-block-head"><span class="cc-block-title">Temperament</span></div>
                  <p class="cc-block-copy">${esc(c.personality)}</p>
                </div>` : ''}

              ${health || timeline.length > 0 ? `
                <div class="cc-block">
                  <div class="cc-block-head">
                    <span class="cc-block-title">Health &amp; Diet</span>
                    <span class="cc-block-tag tabular">${c.release_ready ? 'Old enough to go home' : `Goes home after ${c.rehoming_min_days} days`}</span>
                  </div>
                  ${health}
                  ${timeline.length > 0 ? `
                    <div class="cc-timeline">
                      ${timeline.map((t) => `
                        <span class="cc-timeline-item tabular">${esc(t.log_type)}: ${esc(t.title)} (${esc(formatDate(t.administered_date))})</span>
                      `).join('')}
                    </div>` : ''}
                </div>` : ''}

              ${lineage ? `
                <div class="cc-block">
                  <div class="cc-block-head"><span class="cc-block-title">Lineage &amp; Papers</span></div>
                  ${lineage}
                </div>` : ''}
            </div>

            <footer class="cc-footer">
              <div class="cc-footer-brand">
                <img src="/assets/logo.jpg" alt="" class="cc-footer-logo" />
                <div>
                  <div class="cc-footer-cattery">${esc(c.cattery_name)} &middot; ${esc(c.owner_display_name)}</div>
                  <div class="cc-footer-contact">${esc(c.pickup_area_note ? `${c.pickup_area_note} — ` : '')}${esc(contactLine)}</div>
                </div>
              </div>
            </footer>
          </div>
        </article>

        <div class="cc-below-actions" id="card-actions"></div>
      </div>
    </section>
  `;

  const actions = document.getElementById('card-actions');
  const isVisitor = state.user?.role === 'visitor';
  let savedId = null;
  let message = '';

  async function save() {
    try {
      const res = await apiFetch('/api/visitor/cards', { method: 'POST', body: { token } });
      savedId = res.id;
      message = '';
    } catch (err) {
      message = err.message;
    }
    renderActions();
  }

  function renderActions() {
    const saveHtml = !state.user || isVisitor
      ? savedId
        ? '<a href="/collection" data-link="/collection" class="btn btn-outline">Saved. View My Cards</a>'
        : '<button type="button" class="btn btn-primary" id="save-card">Save to My Cards</button>'
      : '';
    actions.innerHTML = `
      ${message ? `<div class="notice notice-error" role="alert">${esc(message)}</div>` : ''}
      ${saveHtml}
      <a href="/terms?card=${esc(token)}" data-link="/terms?card=${esc(token)}" class="text-link">Meetup &amp; Delivery Terms</a>
      <p class="muted">${!state.user ? 'Saving needs a free visitor account. ' : ''}Ask the cattery about the price in chat.</p>
    `;
    document.getElementById('save-card')?.addEventListener('click', () => {
      if (isVisitor) {
        save();
        return;
      }
      rememberCard(token);
      navigate(`/login/visitor?next=${encodeURIComponent(`/card/${token}`)}`);
    });
  }

  if (isVisitor) {
    const { cards } = await apiFetch('/api/visitor/cards');
    savedId = cards.find((x) => x.share_token === token)?.id || null;
    if (!savedId && takeRememberedCard(token)) {
      await save();
      return;
    }
  }
  renderActions();
}
