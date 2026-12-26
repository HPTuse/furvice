import { apiFetch, esc } from '../api.js';

export async function renderAdminConsole({ root }) {
  let feedback = null;

  async function loadAndRender() {
    const [ownersRes, termsRes] = await Promise.all([
      apiFetch('/api/admin/owners'),
      apiFetch('/api/public/terms')
    ]);

    const accounts = ownersRes.accounts || [];
    const t = termsRes.terms || {};

    root.innerHTML = `
      <div class="container section-compact">
        ${feedback ? `<div class="notice ${feedback.ok ? 'notice-success' : 'notice-error'}">${esc(feedback.msg)}</div>` : ''}

        <div style="padding-bottom:24px; border-bottom:1px solid var(--border-hairline);">
          <h1 style="font-size:32px;">Accounts</h1>
          <p class="muted" style="margin:6px 0 0 0;">
            Add or deactivate cattery accounts and set the default meetup terms. You cannot see any cattery's cats, reservations or finances here.
          </p>
        </div>

        <div class="split-50-50" style="padding:28px 0;">
          <div>
            <h2 style="font-size:22px; margin-bottom:12px;">Cattery &amp; Admin Accounts</h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  ${accounts.map((a) => `
                    <tr>
                      <td class="tabular"><strong>${esc(a.username)}</strong></td>
                      <td>${esc(a.display_name)}<br><span class="muted" style="font-size:12px;">${esc([a.cattery_name, a.google_email].filter(Boolean).join(', '))}</span></td>
                      <td>${esc(a.role)}</td>
                      <td>${a.is_active ? '<span class="positive">Active</span>' : '<span class="negative">Inactive</span>'}</td>
                      <td>
                        ${a.role === 'owner'
                          ? `<button type="button" class="btn btn-quiet btn-sm toggle-owner-btn" data-id="${a.id}" data-active="${a.is_active}">${a.is_active ? 'Deactivate' : 'Activate'}</button>`
                          : '<span class="muted" style="font-size:12px;">Protected</span>'}
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>

            <form id="create-owner-form" class="form-panel" style="margin-top:24px;">
              <h3 style="font-size:20px; margin-bottom:14px;">Add a Cattery Account</h3>
              <div class="form-grid">
                <div class="field">
                  <label>Username *</label>
                  <input type="text" id="co-user" required />
                </div>
                <div class="field">
                  <label>Display Name *</label>
                  <input type="text" id="co-name" required placeholder="Full Name" />
                </div>
                <div class="field">
                  <label for="co-cattery">Cattery Name *</label>
                  <input type="text" id="co-cattery" required maxlength="100" />
                </div>
                <div class="field">
                  <label>Initial Password *</label>
                  <input type="password" id="co-pass" required minlength="6" />
                </div>
                <div class="field">
                  <label>Pickup Area Note</label>
                  <input type="text" id="co-area" placeholder="e.g., Pasig / Ortigas" />
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm" style="margin-top:14px;">Create Account</button>
            </form>
          </div>

          <form id="admin-terms-form" class="form-panel">
            <h2 style="font-size:22px; margin-bottom:14px;">Default Meetup &amp; Delivery Terms</h2>
            <div class="form-grid">
              <div class="field full">
                <label>Meetup Hours</label>
                <input type="text" id="adm-hours" required value="${esc(t.meetup_hours)}" />
              </div>
              <div class="field full">
                <label>Meetup Days</label>
                <input type="text" id="adm-days" required value="${esc(t.meetup_days)}" />
              </div>
              <div class="field full">
                <label>Service Areas</label>
                <input type="text" id="adm-areas" required value="${esc(t.service_areas)}" />
              </div>
              <div class="field full">
                <label>Delivery Fee Notes</label>
                <textarea id="adm-fees" required>${esc(t.delivery_fee_notes)}</textarea>
              </div>
              <div class="field full">
                <label>Rescheduling Policy</label>
                <textarea id="adm-resched" required>${esc(t.rescheduling_policy)}</textarea>
              </div>
              <div class="field full">
                <label>Handover Checklist</label>
                <textarea id="adm-check" required>${esc(t.handover_checklist)}</textarea>
              </div>
            </div>
            <button type="submit" class="btn btn-outline btn-sm" style="margin-top:14px;">Save Terms</button>
          </form>
        </div>
      </div>
    `;

    root.querySelectorAll('.toggle-owner-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextActive = btn.dataset.active !== '1';
        try {
          await apiFetch(`/api/admin/owners/${btn.dataset.id}`, {
            method: 'PATCH',
            body: { is_active: nextActive }
          });
          feedback = { ok: true, msg: 'Account status updated.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    document.getElementById('create-owner-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/admin/owners', {
          method: 'POST',
          body: {
            username: document.getElementById('co-user').value.trim(),
            display_name: document.getElementById('co-name').value.trim(),
            cattery_name: document.getElementById('co-cattery').value.trim(),
            password: document.getElementById('co-pass').value,
            pickup_area_note: document.getElementById('co-area').value.trim()
          }
        });
        feedback = { ok: true, msg: 'Account created.' };
      } catch (err) {
        feedback = { ok: false, msg: err.message };
      }
      await loadAndRender();
    });

    document.getElementById('admin-terms-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/terms', {
          method: 'PATCH',
          body: {
            meetup_hours: document.getElementById('adm-hours').value.trim(),
            meetup_days: document.getElementById('adm-days').value.trim(),
            service_areas: document.getElementById('adm-areas').value.trim(),
            delivery_fee_notes: document.getElementById('adm-fees').value.trim(),
            rescheduling_policy: document.getElementById('adm-resched').value.trim(),
            handover_checklist: document.getElementById('adm-check').value.trim()
          }
        });
        feedback = { ok: true, msg: 'Public terms updated.' };
      } catch (err) {
        feedback = { ok: false, msg: err.message };
      }
      await loadAndRender();
    });
  }

  await loadAndRender();
}
