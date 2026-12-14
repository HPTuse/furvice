import { apiFetch, esc, renderPhotoBox } from '../api.js';

export async function renderSharedCatCard({ root }, token) {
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
          <a href="/terms" data-link="/terms" class="btn btn-outline">View Meetup &amp; Delivery Terms</a>
        </div>
      </section>
    `;
    return;
  }

  const c = data.card;
  const statusClass = `status-${c.status.toLowerCase()}`;
  const timeline = (c.public_health_timeline || []).slice(0, 4);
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
                <span class="flair-tag">${esc(c.breed_name)}</span>
                <span class="cc-age-stat tabular">AGE ${esc(c.age_label.toUpperCase())}</span>
              </div>
            </header>

            <div class="cc-art-frame">
              ${renderPhotoBox(c)}
            </div>

            <div class="cc-caption-ribbon tabular">
              <span>${esc(c.cat_code)}</span>
              <span>${esc(c.sex || 'Sex N/A')}</span>
              <span>${esc(c.color || 'Color N/A')}</span>
              <span>Born ${esc(c.birth_date)}</span>
            </div>

            <div class="cc-moves">
              <div class="cc-block">
                <div class="cc-block-head">
                  <span class="cc-block-title">Temperament &amp; Notes</span>
                  <span class="cc-block-tag">${esc(c.litter_name || 'Cattery Line')}</span>
                </div>
                <p class="cc-block-copy">
                  ${esc(c.personality || 'Raised indoors under home cattery care.')}
                </p>
              </div>

              <div class="cc-block">
                <div class="cc-block-head">
                  <span class="cc-block-title">Health &amp; Diet</span>
                  <span class="cc-block-tag tabular">${c.release_ready ? 'Release Age Ready' : `Min ${c.rehoming_min_days}d`}</span>
                </div>
                <dl class="cc-dl">
                  <div>
                    <dt>Vaccination</dt>
                    <dd>${esc(c.vaccination_summary || '—')}</dd>
                  </div>
                  <div>
                    <dt>Deworming</dt>
                    <dd>${esc(c.deworming_summary || '—')}</dd>
                  </div>
                  <div>
                    <dt>Diet</dt>
                    <dd>${esc(c.diet || '—')}</dd>
                  </div>
                </dl>
                ${timeline.length > 0 ? `
                  <div class="cc-timeline">
                    ${timeline.map((t) => `
                      <span class="cc-timeline-item tabular">${esc(t.log_type)}: ${esc(t.title)} (${esc(t.administered_date)})</span>
                    `).join('')}
                  </div>
                ` : ''}
              </div>

              <div class="cc-block">
                <div class="cc-block-head">
                  <span class="cc-block-title">Lineage &amp; Papers</span>
                  <span class="cc-block-tag">${esc(c.registration_papers || 'Clinic Record')}</span>
                </div>
                <dl class="cc-dl">
                  <div>
                    <dt>Dam &times; Sire</dt>
                    <dd>${esc(c.mother_label)} &times; ${esc(c.father_label)}</dd>
                  </div>
                  <div>
                    <dt>Pedigree</dt>
                    <dd>${esc(c.pedigree_info || '—')}</dd>
                  </div>
                </dl>
              </div>
            </div>

            <footer class="cc-footer">
              <div class="cc-footer-brand">
                <img src="/assets/logo.jpg" alt="" class="cc-footer-logo" />
                <div>
                  <div class="cc-footer-cattery">${esc(c.cattery_name)} &middot; ${esc(c.owner_display_name)}</div>
                  <div class="cc-footer-contact">${esc(c.pickup_area_note ? `${c.pickup_area_note} — ` : '')}${esc(contactLine)}</div>
                </div>
              </div>
              <div class="cc-serial tabular">${esc(c.cat_code)}</div>
            </footer>
          </div>
        </article>

        <div class="cc-below-actions">
          <span class="muted" style="font-size:13px;">Adoption pricing is shared directly in chat with the co-owner.</span>
          <a href="/terms" data-link="/terms" class="btn btn-outline btn-sm">Meetup &amp; Delivery Terms</a>
        </div>
      </div>
    </section>
  `;
}
