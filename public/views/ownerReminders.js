import { apiFetch, esc, formatDate, formatPhp } from '../api.js';
import { GOOGLE_MESSAGES } from './login.js';

export async function renderOwnerReminders({ root, refreshAuth }) {
  const params = new URLSearchParams(window.location.search);
  let feedback = null;
  if (params.get('linked') === 'google') feedback = { ok: true, msg: 'Google account linked. You can now sign in with it.' };
  else if (GOOGLE_MESSAGES[params.get('error')]) feedback = { ok: false, msg: GOOGLE_MESSAGES[params.get('error')] };
  if (params.size > 0) window.history.replaceState({}, '', window.location.pathname);

  async function loadAndRender() {
    const [rem, settingsRes, termsRes] = await Promise.all([
      apiFetch('/api/owner/reminders'),
      apiFetch('/api/owner/settings'),
      apiFetch('/api/public/terms')
    ]);

    const s = settingsRes.settings;
    const t = termsRes.terms;

    root.innerHTML = `
      <div class="container section-compact">
        ${feedback ? `<div class="notice ${feedback.ok ? 'notice-success' : 'notice-error'}">${esc(feedback.msg)}</div>` : ''}

        <div style="padding-bottom:24px; border-bottom:1px solid var(--border-hairline);">
          <h1 style="font-size:32px;">Reminders &amp; Settings</h1>
          <p class="muted" style="margin:4px 0 0 0;">
            Vaccinations coming up, unpaid reservations, supplies to refill and handovers this week.
          </p>
        </div>

        <section style="padding:28px 0; border-bottom:1px solid var(--border-hairline);">
          <div class="split-50-50">
            <div>
              <h2 style="font-size:22px; margin-bottom:12px;">Health &amp; Vaccination Schedules</h2>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Cat</th><th>Treatment</th><th>Due Date</th><th>Status</th></tr></thead>
                  <tbody>
                    ${(rem.health || []).map((h) => `
                      <tr>
                        <td><strong>${esc(h.cat_name)}</strong></td>
                        <td>${esc(h.log_type)}: ${esc(h.title)}</td>
                        <td class="tabular">${esc(formatDate(h.next_due_date))}</td>
                        <td class="${h.urgency === 'Overdue' ? 'negative' : ''}"><strong>${esc(h.urgency)}</strong></td>
                      </tr>
                    `).join('') || '<tr><td colspan="4" class="muted">No vaccinations or dewormings due within 7 days.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 style="font-size:22px; margin-bottom:12px;">Weekly Unpaid Reservations (Day 7+)</h2>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Kitten &amp; Buyer</th><th>Reserved</th><th>Age</th><th class="num-col">Unpaid Balance</th></tr></thead>
                  <tbody>
                    ${(rem.unpaid_reservations || []).map((u) => `
                      <tr>
                        <td><strong>${esc(u.cat_name)}</strong> &rarr; ${esc(u.buyer_name)}</td>
                        <td class="tabular">${esc(formatDate(u.reserved_at))}</td>
                        <td class="negative">Week ${u.week_number} (${u.days_elapsed}d)</td>
                        <td class="num-col negative"><strong>${esc(formatPhp(u.remaining_balance_php))}</strong></td>
                      </tr>
                    `).join('') || '<tr><td colspan="4" class="muted">No unpaid reservations aged 7+ days.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="split-50-50" style="margin-top:32px;">
            <div>
              <h2 style="font-size:22px; margin-bottom:12px;">Food &amp; Potty Litter Refill Alerts</h2>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Supply</th><th>Interval</th><th>Details</th></tr></thead>
                  <tbody>
                    ${(rem.supply_refills || []).map((sr) => `
                      <tr>
                        <td><strong>${esc(sr.supply)}</strong></td>
                        <td class="tabular">${sr.interval_days}d</td>
                        <td class="${sr.urgency === 'Overdue' ? 'negative' : ''}">${esc(sr.message)}${sr.last_purchase_date ? ` (${esc(formatDate(sr.last_purchase_date))})` : ''}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="3" class="muted">Food and potty litter refills are within schedule.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 style="font-size:22px; margin-bottom:12px;">Upcoming Meetup &amp; Release Dates</h2>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Kitten &amp; Buyer</th><th>Release Date</th><th>Location</th></tr></thead>
                  <tbody>
                    ${(rem.upcoming_releases || []).map((rel) => `
                      <tr>
                        <td><strong>${esc(rel.cat_name)}</strong> &rarr; ${esc(rel.buyer_name)}</td>
                        <td class="tabular ${rel.urgency === 'Overdue' ? 'negative' : ''}">${esc(formatDate(rel.release_date))} ${esc(rel.release_time)}</td>
                        <td>${esc(rel.meetup_location || '—')}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="3" class="muted">No handovers scheduled within the next 7 days.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        <section style="padding:32px 0;">
          <div class="split-50-50">
            <form id="owner-settings-form" class="form-panel">
              <h2 style="font-size:22px; margin-bottom:14px;">Your Cattery</h2>
              <div class="form-grid">
                <div class="field">
                  <label for="set-cattery">Cattery Name</label>
                  <input type="text" id="set-cattery" required maxlength="100" value="${esc(s.cattery_name)}" />
                </div>
                <div class="field">
                  <label>Display Name</label>
                  <input type="text" id="set-display" required value="${esc(s.display_name)}" />
                </div>
                <div class="field">
                  <label>Pickup Area Note</label>
                  <input type="text" id="set-area" value="${esc(s.pickup_area_note)}" />
                </div>
                <div class="field">
                  <label>Messenger Contact</label>
                  <input type="text" id="set-msg" value="${esc(s.contact_messenger)}" />
                </div>
                <div class="field">
                  <label>Phone Contact</label>
                  <input type="text" id="set-phone" value="${esc(s.contact_phone)}" />
                </div>
                <div class="field">
                  <label>Min Rehoming Age (Days)</label>
                  <input type="number" min="30" max="365" id="set-rehome" value="${s.rehoming_min_days}" />
                </div>
                <div class="field">
                  <label>Food / Litter Refill Alert (Days)</label>
                  <div style="display:flex; gap:8px;">
                    <input type="number" min="1" max="180" id="set-food" value="${s.food_refill_days}" title="Food interval" />
                    <input type="number" min="1" max="180" id="set-litter" value="${s.litter_refill_days}" title="Potty litter interval" />
                  </div>
                </div>
                <div class="field full">
                  <label style="display:inline-flex; align-items:center; gap:8px; font-weight:500;">
                    <input type="checkbox" id="set-strict" style="width:auto;" ${s.strict_rehoming_age ? 'checked' : ''} />
                    Strictly block scheduling/completing handovers before minimum rehoming age
                  </label>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm" style="margin-top:14px;">Save Settings</button>
              <div class="google-link">
                <h3>Google Sign-In</h3>
                ${s.google_email
                  ? `<p class="muted">Linked to ${esc(s.google_email)}. You can sign in with that account.</p>`
                  : '<p class="muted">Link your Google account to sign in without a password.</p><a class="btn btn-outline btn-sm" href="/api/auth/google/start?intent=link">Link Google Account</a>'}
              </div>
            </form>

            <form id="terms-form" class="form-panel">
              <h2 style="font-size:22px; margin-bottom:14px;">Meetup &amp; Delivery Terms</h2>
              <div class="form-grid">
                <div class="field full">
                  <label>Meetup Hours</label>
                  <input type="text" id="trm-hours" required value="${esc(t.meetup_hours)}" />
                </div>
                <div class="field full">
                  <label>Meetup Days</label>
                  <input type="text" id="trm-days" required value="${esc(t.meetup_days)}" />
                </div>
                <div class="field full">
                  <label>Service Areas</label>
                  <input type="text" id="trm-areas" required value="${esc(t.service_areas)}" />
                </div>
                <div class="field full">
                  <label>Delivery Fee Notes</label>
                  <textarea id="trm-fees" required>${esc(t.delivery_fee_notes)}</textarea>
                </div>
                <div class="field full">
                  <label>Rescheduling &amp; Third-Party Pickup</label>
                  <textarea id="trm-resched" required>${esc(t.rescheduling_policy)}</textarea>
                </div>
                <div class="field full">
                  <label>Handover Checklist</label>
                  <textarea id="trm-check" required>${esc(t.handover_checklist)}</textarea>
                </div>
              </div>
              <button type="submit" class="btn btn-outline btn-sm" style="margin-top:14px;">Save Terms</button>
            </form>
          </div>
        </section>
      </div>
    `;

    document.getElementById('owner-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/owner/settings', {
          method: 'PATCH',
          body: {
            cattery_name: document.getElementById('set-cattery').value.trim(),
            display_name: document.getElementById('set-display').value.trim(),
            pickup_area_note: document.getElementById('set-area').value.trim(),
            contact_messenger: document.getElementById('set-msg').value.trim(),
            contact_phone: document.getElementById('set-phone').value.trim(),
            rehoming_min_days: Number(document.getElementById('set-rehome').value),
            food_refill_days: Number(document.getElementById('set-food').value),
            litter_refill_days: Number(document.getElementById('set-litter').value),
            strict_rehoming_age: document.getElementById('set-strict').checked
          }
        });
        await refreshAuth();
        feedback = { ok: true, msg: 'Settings saved.' };
      } catch (err) {
        feedback = { ok: false, msg: err.message };
      }
      await loadAndRender();
    });

    document.getElementById('terms-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/terms', {
          method: 'PATCH',
          body: {
            meetup_hours: document.getElementById('trm-hours').value.trim(),
            meetup_days: document.getElementById('trm-days').value.trim(),
            service_areas: document.getElementById('trm-areas').value.trim(),
            delivery_fee_notes: document.getElementById('trm-fees').value.trim(),
            rescheduling_policy: document.getElementById('trm-resched').value.trim(),
            handover_checklist: document.getElementById('trm-check').value.trim()
          }
        });
        feedback = { ok: true, msg: 'Meetup and delivery terms updated.' };
      } catch (err) {
        feedback = { ok: false, msg: err.message };
      }
      await loadAndRender();
    });
  }

  await loadAndRender();
}
