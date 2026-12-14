import { apiFetch, esc, formatPhp, todayLocal } from '../api.js';

export async function renderOwnerReservations({ root, state }) {
  let feedback = null;
  let showCreate = false;
  let editingReservation = null;

  async function loadAndRender() {
    const [resData, catsData] = await Promise.all([
      apiFetch('/api/owner/reservations'),
      apiFetch('/api/owner/cats')
    ]);

    const reservations = resData.reservations || [];
    const availableCats = (catsData.cats || []).filter((c) => c.status === 'Available');
    const activeReservations = reservations.filter((r) => r.status === 'Confirmed');
    const pastReservations = reservations.filter((r) => r.status !== 'Confirmed');
    const minDays = state.user.rehoming_min_days || 90;

    root.innerHTML = `
      <div class="container section-compact">
        ${feedback ? `<div class="notice ${feedback.ok ? 'notice-success' : 'notice-error'}">${esc(feedback.msg)}</div>` : ''}

        <div style="display:flex; justify-content:space-between; align-items:flex-end; gap:16px; flex-wrap:wrap; padding-bottom:24px; border-bottom:1px solid var(--border-hairline);">
          <div>
            <h1 style="font-size:32px;">Reservations &amp; Buyer CRM</h1>
            <p class="muted" style="margin:4px 0 0 0;">
              Owner-managed reservations, editable reservation fees, automatic balance deduction, payment verification, and one-click Refund &amp; Cancel.
            </p>
          </div>
          <button type="button" id="toggle-new-res" class="btn btn-primary">New Reservation</button>
        </div>

        ${showCreate ? `
          <form id="new-res-form" class="form-panel" style="margin-top:24px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
              <h3 style="font-size:20px;">Approve &amp; Create Reservation</h3>
              <button type="button" id="cancel-new-res" class="btn btn-quiet btn-sm">Cancel</button>
            </div>
            ${availableCats.length === 0
              ? '<p class="muted">No kittens are currently Available to reserve.</p>'
              : `<div class="form-grid-3">
                  <div class="field">
                    <label for="res-cat">Available Kitten *</label>
                    <select id="res-cat" required>
                      ${availableCats.map((c) => `<option value="${c.id}" data-price="${c.price_php ?? 0}">${esc(c.name)} (${esc(c.cat_code)}) — ${c.price_php !== null ? esc(formatPhp(c.price_php)) : 'Set price'}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field">
                    <label for="res-buyer">Buyer Name *</label>
                    <input type="text" id="res-buyer" required placeholder="Full name or handle" />
                  </div>
                  <div class="field">
                    <label for="res-contact">Buyer Contact / Messenger (Optional)</label>
                    <input type="text" id="res-contact" placeholder="Optional phone or m.me handle" />
                  </div>
                  <div class="field">
                    <label for="res-price">Agreed Price (PHP, Locked After Approval) *</label>
                    <input type="number" step="0.01" min="0" id="res-price" required value="${availableCats[0]?.price_php ?? 0}" />
                  </div>
                  <div class="field">
                    <label for="res-fee">Editable Reservation Fee (PHP)</label>
                    <input type="number" step="0.01" min="0" id="res-fee" required value="3000" />
                  </div>
                  <div class="field">
                    <label for="res-plan">Payment Plan</label>
                    <select id="res-plan">
                      <option value="Installment">Installment</option>
                      <option value="Full">Full Payment</option>
                    </select>
                  </div>
                  <div class="field">
                    <label for="res-release">Target Release Date (Optional if Underage)</label>
                    <input type="date" id="res-release" />
                  </div>
                  <div class="field">
                    <label for="res-time">Meetup Time</label>
                    <input type="text" id="res-time" placeholder="e.g., 1:30 PM" />
                  </div>
                  <div class="field">
                    <label for="res-loc">Meetup / Delivery Location</label>
                    <input type="text" id="res-loc" placeholder="e.g., Gateway Cubao" />
                  </div>
                </div>
                <div style="margin-top:14px; display:flex; gap:18px; align-items:center; flex-wrap:wrap;">
                  <label style="display:inline-flex; align-items:center; gap:8px; font-weight:500;">
                    <input type="checkbox" id="res-log-fee" style="width:auto;" />
                    Also log reservation fee as paid now
                  </label>
                  <label style="display:inline-flex; align-items:center; gap:8px; font-weight:500;">
                    <input type="checkbox" id="res-verify-fee" style="width:auto;" />
                    Verify &amp; auto-record income immediately
                  </label>
                </div>
                <button type="submit" class="btn btn-primary" style="margin-top:16px;">Confirm Reservation</button>`}
          </form>
        ` : ''}

        <section style="padding:28px 0; border-bottom:1px solid var(--border-hairline);">
          <h2 style="font-size:24px; margin-bottom:16px;">Active Confirmed Reservations (${activeReservations.length})</h2>
          ${activeReservations.map((r) => `
            <div class="form-panel" style="margin-bottom:24px;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; padding-bottom:14px; border-bottom:1px solid var(--border-hairline);">
                <div>
                  <div class="catalog-row-meta" style="margin-bottom:6px;">
                    <span class="status-label status-reserved">Confirmed</span>
                    <span class="flair-tag">${esc(r.breed_name)}</span>
                    <span class="muted tabular">${esc(r.cat_code)}</span>
                    ${!r.release_ready ? `<span class="flair-tag negative">Under ${minDays}d (${r.cat_age_days}d old)</span>` : `<span class="flair-tag positive">Age Ready</span>`}
                  </div>
                  <h3 style="font-size:26px;">${esc(r.cat_name)} &rarr; ${esc(r.buyer_name)}</h3>
                  <div class="muted" style="font-size:13px;">
                    Contact: ${esc(r.buyer_contact || 'Not provided')} &middot; Reserved: <span class="tabular">${esc(r.reserved_at)}</span> (${r.days_since_reserved}d ago) &middot; Plan: ${esc(r.payment_plan)}
                  </div>
                </div>
                <div style="text-align:right;">
                  <div class="spec-label">Remaining Balance</div>
                  <div class="period-net ${r.remaining_balance_php === 0 ? 'positive' : ''}" style="font-size:30px;">
                    ${esc(formatPhp(r.remaining_balance_php))}
                  </div>
                  <div class="muted tabular" style="font-size:12px;">
                    Agreed: ${esc(formatPhp(r.agreed_price_php))} &middot; Verified: ${esc(formatPhp(r.verified_paid_php))} &middot; Pending: ${esc(formatPhp(r.pending_paid_php))}
                  </div>
                </div>
              </div>

              <div class="split-50-50" style="margin-top:18px; gap:28px;">
                <div>
                  <h4 style="font-size:16px; margin-bottom:10px;">Meetup / Handover Schedule</h4>
                  <form class="schedule-form" data-id="${r.id}">
                    <div class="form-grid">
                      <div class="field">
                        <label>Release Date</label>
                        <input type="date" name="release_date" value="${esc(r.release_date || '')}" required />
                      </div>
                      <div class="field">
                        <label>Time (9AM–4PM)</label>
                        <input type="text" name="release_time" value="${esc(r.release_time || '')}" placeholder="e.g., 2:00 PM" />
                      </div>
                      <div class="field full">
                        <label>Location / Delivery Details</label>
                        <input type="text" name="meetup_location" value="${esc(r.meetup_location || '')}" placeholder="Meetup point or courier address" />
                      </div>
                    </div>
                    <div style="margin-top:12px; display:flex; gap:10px; flex-wrap:wrap;">
                      <button type="submit" class="btn btn-outline btn-sm">Save Schedule</button>
                      <button type="button" class="btn btn-quiet btn-sm edit-res-btn" data-id="${r.id}">Edit Details</button>
                      <button type="button" class="btn btn-primary btn-sm complete-res-btn" data-id="${r.id}">Complete Handover</button>
                      <button type="button" class="btn btn-danger btn-sm refund-cancel-btn" data-id="${r.id}" data-verified="${r.verified_paid_php}">Refund &amp; Cancel</button>
                    </div>
                  </form>
                </div>

                <div>
                  <h4 style="font-size:16px; margin-bottom:10px;">Payments &amp; Verification</h4>
                  <form class="payment-form" data-id="${r.id}" style="margin-bottom:14px;">
                    <div class="form-grid">
                      <div class="field">
                        <label>Kind</label>
                        <select name="payment_kind">
                          <option value="Reservation Fee">Reservation Fee</option>
                          <option value="Installment">Installment</option>
                          <option value="Full Balance">Full Balance</option>
                        </select>
                      </div>
                      <div class="field">
                        <label>Amount (PHP)</label>
                        <input type="number" step="0.01" min="0.01" name="amount_php" required value="${r.remaining_balance_php > 0 ? esc(Math.min(r.reservation_fee_php || r.remaining_balance_php, r.remaining_balance_php)) : ''}" />
                      </div>
                      <div class="field">
                        <label>Method</label>
                        <select name="payment_method">
                          <option value="GCash">GCash</option>
                          <option value="Bank Transfer">Bank Transfer</option>
                          <option value="Cash">Cash</option>
                        </select>
                      </div>
                      <div class="field">
                        <label>Paid Date</label>
                        <input type="date" name="paid_date" max="${todayLocal()}" value="${todayLocal()}" required />
                      </div>
                    </div>
                    <button type="submit" class="btn btn-outline btn-sm" style="margin-top:10px;" ${r.remaining_balance_php <= 0 ? 'disabled' : ''}>Log Payment</button>
                  </form>

                  <div class="table-wrap">
                    <table style="font-size:13px;">
                      <thead><tr><th>Date</th><th>Kind</th><th class="num-col">Amount</th><th>Status</th><th>Action</th></tr></thead>
                      <tbody>
                        ${(r.payments || []).map((p) => `
                          <tr style="${p.is_void ? 'opacity:0.5;' : ''}">
                            <td class="tabular">${esc(p.paid_date)}</td>
                            <td>${esc(p.payment_kind)} (${esc(p.payment_method)})</td>
                            <td class="num-col">${esc(formatPhp(p.amount_php))}</td>
                            <td>${p.is_void ? 'Voided' : p.verified ? '<span class="positive">Verified</span>' : 'Pending'}</td>
                            <td>
                              ${p.is_void
                                ? '—'
                                : `<div style="display:flex; gap:6px;">
                                     ${!p.verified ? `<button type="button" class="btn btn-primary btn-sm verify-pay-btn" data-res="${r.id}" data-pid="${p.id}">Verify</button>` : ''}
                                     <button type="button" class="btn btn-danger btn-sm void-pay-btn" data-res="${r.id}" data-pid="${p.id}">Void</button>
                                   </div>`}
                            </td>
                          </tr>
                        `).join('') || '<tr><td colspan="5" class="muted">No payments logged yet.</td></tr>'}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          `).join('') || '<p class="muted">No active confirmed reservations.</p>'}
        </section>

        <section style="padding:28px 0;">
          <h2 style="font-size:22px; margin-bottom:14px;">Completed &amp; Cancellation History</h2>
          <div class="mobile-scroll-hint">Swipe horizontally to view all columns.</div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Kitten</th><th>Buyer</th><th>Status</th><th class="num-col">Agreed Price</th><th class="num-col">Verified Collected</th><th class="num-col">Refunded</th><th>Notes / Dates</th><th>Actions</th></tr>
              </thead>
              <tbody>
                ${pastReservations.map((r) => `
                  <tr>
                    <td><strong>${esc(r.cat_name)}</strong> (${esc(r.cat_code)})</td>
                    <td>${esc(r.buyer_name)}</td>
                    <td><strong>${esc(r.status)}</strong></td>
                    <td class="num-col">${esc(formatPhp(r.agreed_price_php))}</td>
                    <td class="num-col">${esc(formatPhp(r.verified_paid_php))}</td>
                    <td class="num-col ${r.refunded_amount_php > 0 ? 'negative' : ''}">${esc(formatPhp(r.refunded_amount_php))}</td>
                    <td class="muted" style="font-size:13px;">
                      ${r.status === 'Completed' ? `Released ${esc(r.release_date || '—')}` : `${esc(r.cancellation_reason || 'Cancelled')}`}
                    </td>
                    <td>
                      ${r.status === 'Completed'
                        ? `<div class="tx-actions">
                             <button type="button" class="btn btn-quiet btn-sm edit-res-btn" data-id="${r.id}">Edit</button>
                             <button type="button" class="btn btn-outline btn-sm reopen-res-btn" data-id="${r.id}">Undo Handover</button>
                           </div>`
                        : '<span class="muted" style="font-size:12px;">—</span>'}
                    </td>
                  </tr>
                `).join('') || '<tr><td colspan="8" class="muted">No completed or cancelled reservations yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </section>

        <div id="res-modal-slot"></div>
      </div>
    `;

    document.getElementById('toggle-new-res').addEventListener('click', async () => {
      showCreate = !showCreate;
      await loadAndRender();
    });

    if (showCreate && availableCats.length > 0) {
      document.getElementById('cancel-new-res').addEventListener('click', async () => {
        showCreate = false;
        await loadAndRender();
      });
      const catSel = document.getElementById('res-cat');
      const priceInput = document.getElementById('res-price');
      catSel.addEventListener('change', () => {
        const opt = catSel.options[catSel.selectedIndex];
        priceInput.value = opt.dataset.price || 0;
      });
      document.getElementById('new-res-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiFetch('/api/owner/reservations', {
            method: 'POST',
            body: {
              cat_id: Number(catSel.value),
              buyer_name: document.getElementById('res-buyer').value.trim(),
              buyer_contact: document.getElementById('res-contact').value.trim(),
              agreed_price_php: Number(priceInput.value),
              reservation_fee_php: Number(document.getElementById('res-fee').value),
              payment_plan: document.getElementById('res-plan').value,
              release_date: document.getElementById('res-release').value || null,
              release_time: document.getElementById('res-time').value.trim(),
              meetup_location: document.getElementById('res-loc').value.trim(),
              log_initial_fee_paid: document.getElementById('res-log-fee').checked,
              verify_initial_fee: document.getElementById('res-verify-fee').checked
            }
          });
          showCreate = false;
          feedback = { ok: true, msg: 'Reservation confirmed.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    }

    root.querySelectorAll('.schedule-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        try {
          await apiFetch(`/api/owner/reservations/${form.dataset.id}/schedule`, {
            method: 'PATCH',
            body: {
              release_date: fd.get('release_date'),
              release_time: fd.get('release_time'),
              meetup_location: fd.get('meetup_location')
            }
          });
          feedback = { ok: true, msg: 'Handover schedule updated.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    root.querySelectorAll('.payment-form').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        try {
          await apiFetch(`/api/owner/reservations/${form.dataset.id}/payments`, {
            method: 'POST',
            body: {
              payment_kind: fd.get('payment_kind'),
              amount_php: Number(fd.get('amount_php')),
              payment_method: fd.get('payment_method'),
              paid_date: fd.get('paid_date')
            }
          });
          feedback = { ok: true, msg: 'Payment logged. Click Verify to record it into Cash Flow.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    root.querySelectorAll('.verify-pay-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/reservations/${btn.dataset.res}/payments/${btn.dataset.pid}/verify`, {
            method: 'POST',
            body: {}
          });
          feedback = { ok: true, msg: 'Payment verified and automatically logged as Income.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    root.querySelectorAll('.void-pay-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const reason = window.prompt('Reason for voiding this payment:', 'Entered by mistake');
        if (reason === null) return;
        try {
          await apiFetch(`/api/owner/reservations/${btn.dataset.res}/payments/${btn.dataset.pid}`, {
            method: 'DELETE',
            body: { reason }
          });
          feedback = { ok: true, msg: 'Payment voided and balance recalculated.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    root.querySelectorAll('.complete-res-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/reservations/${btn.dataset.id}/complete`, {
            method: 'POST',
            body: {}
          });
          feedback = { ok: true, msg: 'Handover completed and kitten marked Rehomed.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    root.querySelectorAll('.refund-cancel-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const verified = Number(btn.dataset.verified || 0);
        const reason = window.prompt(
          `Refund & Cancel reservation? This will record a ${formatPhp(verified)} Refund expense and return the kitten to Available. Reason:`,
          'Reservation cancelled by owner'
        );
        if (reason === null) return;
        try {
          const r = await apiFetch(`/api/owner/reservations/${btn.dataset.id}/refund-cancel`, {
            method: 'POST',
            body: { reason, payment_method: 'GCash' }
          });
          feedback = { ok: true, msg: `Reservation cancelled. Refunded ${formatPhp(r.refunded_amount_php)} and restored kitten to Available.` };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    function renderEditReservationModal() {
      const slot = document.getElementById('res-modal-slot');
      if (!slot) return;
      if (!editingReservation) {
        slot.innerHTML = '';
        return;
      }
      const r = editingReservation;
      slot.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-box">
            <div class="modal-header">
              <h2 style="font-size:24px;">Edit Reservation — ${esc(r.cat_name)}</h2>
              <button type="button" id="close-edit-res" class="btn btn-quiet btn-sm">Close</button>
            </div>
            <form id="edit-res-form">
              <div class="form-grid">
                <div class="field">
                  <label>Buyer Name *</label>
                  <input type="text" id="er-buyer" required value="${esc(r.buyer_name)}" />
                </div>
                <div class="field">
                  <label>Buyer Contact / Messenger</label>
                  <input type="text" id="er-contact" value="${esc(r.buyer_contact || '')}" />
                </div>
                <div class="field">
                  <label>Agreed Price (PHP) *</label>
                  <input type="number" step="0.01" min="${r.total_active_logged_php}" id="er-price" required value="${esc(r.agreed_price_php)}" />
                </div>
                <div class="field">
                  <label>Reservation Fee (PHP)</label>
                  <input type="number" step="0.01" min="0" id="er-fee" required value="${esc(r.reservation_fee_php)}" />
                </div>
                <div class="field">
                  <label>Payment Plan</label>
                  <select id="er-plan">
                    <option value="Installment" ${r.payment_plan === 'Installment' ? 'selected' : ''}>Installment</option>
                    <option value="Full" ${r.payment_plan === 'Full' ? 'selected' : ''}>Full Payment</option>
                  </select>
                </div>
                <div class="field">
                  <label>Release Date ${r.status === 'Completed' ? '*' : '(Optional)'}</label>
                  <input type="date" id="er-release" ${r.status === 'Completed' ? 'required' : ''} value="${esc(r.release_date || '')}" />
                </div>
                <div class="field">
                  <label>Meetup Time</label>
                  <input type="text" id="er-time" value="${esc(r.release_time || '')}" />
                </div>
                <div class="field">
                  <label>Meetup Location</label>
                  <input type="text" id="er-loc" value="${esc(r.meetup_location || '')}" />
                </div>
                <div class="field full">
                  <label>Meetup Notes</label>
                  <textarea id="er-notes">${esc(r.meetup_notes || '')}</textarea>
                </div>
              </div>
              <div style="margin-top:18px; display:flex; gap:10px;">
                <button type="submit" class="btn btn-primary">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      `;

      document.getElementById('close-edit-res').addEventListener('click', () => {
        editingReservation = null;
        renderEditReservationModal();
      });

      document.getElementById('edit-res-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiFetch(`/api/owner/reservations/${r.id}`, {
            method: 'PATCH',
            body: {
              buyer_name: document.getElementById('er-buyer').value.trim(),
              buyer_contact: document.getElementById('er-contact').value.trim(),
              agreed_price_php: Number(document.getElementById('er-price').value),
              reservation_fee_php: Number(document.getElementById('er-fee').value),
              payment_plan: document.getElementById('er-plan').value,
              release_date: document.getElementById('er-release').value || null,
              release_time: document.getElementById('er-time').value.trim(),
              meetup_location: document.getElementById('er-loc').value.trim(),
              meetup_notes: document.getElementById('er-notes').value.trim()
            }
          });
          editingReservation = null;
          feedback = { ok: true, msg: `Updated reservation for ${r.cat_name}.` };
        } catch (err) {
          editingReservation = null;
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    }

    root.querySelectorAll('.edit-res-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingReservation = reservations.find((r) => r.id === Number(btn.dataset.id)) || null;
        renderEditReservationModal();
      });
    });

    root.querySelectorAll('.reopen-res-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/reservations/${btn.dataset.id}/reopen`, { method: 'POST', body: {} });
          feedback = { ok: true, msg: 'Handover undone. Reservation reopened as Confirmed and kitten marked Reserved.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });
  }

  await loadAndRender();
}
