import { apiFetch, esc, formatPhp, getSavedViewMode, renderPhotoBox, renderViewToggleHtml, saveViewMode, todayLocal } from '../api.js';
import { openPhotoEditorModal } from './photoEditor.js';
import { openShareCardModal } from './shareModal.js';

export async function renderOwnerCats({ root, state }) {
  let feedback = null;
  let showAddLitter = false;
  let editingLitter = null;
  let showCatModal = false;
  let editingCat = null;
  let healthModalCat = null;
  let editingHealthLog = null;
  let viewMode = getSavedViewMode('furvice_view_cats');

  async function loadAndRender() {
    const [breedsRes, littersRes, catsRes] = await Promise.all([
      apiFetch('/api/owner/breeds'),
      apiFetch('/api/owner/litters'),
      apiFetch('/api/owner/cats')
    ]);

    const breeds = breedsRes.breeds || [];
    const litters = littersRes.litters || [];
    const cats = catsRes.cats || [];
    const minDays = state.user.rehoming_min_days || 90;

    root.innerHTML = `
      <div class="container section-compact">
        ${feedback ? `<div class="notice ${feedback.ok ? 'notice-success' : 'notice-error'}">${esc(feedback.msg)}</div>` : ''}

        <section style="padding-bottom:28px; border-bottom:1px solid var(--border-hairline);">
          <div style="display:flex; justify-content:space-between; align-items:flex-end; gap:16px; flex-wrap:wrap; margin-bottom:14px;">
            <div>
              <h1 style="font-size:32px;">Cats, Kittens &amp; Litters</h1>
              <p class="muted" style="margin:4px 0 0 0;">Dynamic breed flairs, litter groups, health schedules, and price-excluded record exports.</p>
            </div>
            <div style="display:flex; gap:10px;">
              <button type="button" id="btn-toggle-litter" class="btn btn-outline btn-sm">New Litter Group</button>
              <button type="button" id="btn-new-cat" class="btn btn-primary btn-sm">Add Cat / Kitten</button>
            </div>
          </div>

          <div style="display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-top:18px;">
            <div class="chip-group">
              <span class="spec-label" style="margin-right:4px;">Breed Flairs:</span>
              ${breeds.map((b) => `
                <span class="chip" style="cursor:default;">
                  ${esc(b.name)} (${b.cat_count})
                  ${b.cat_count === 0 ? `<button type="button" class="del-breed-btn" data-id="${b.id}" style="border:none; background:none; cursor:pointer; color:var(--ink-negative); font-weight:700; padding:0 2px;">&times;</button>` : ''}
                </span>
              `).join('')}
            </div>
            <form id="add-breed-form" style="display:flex; gap:8px;">
              <input type="text" id="new-breed-name" placeholder="Add breed flair..." style="width:190px;" required />
              <button type="submit" class="btn btn-quiet btn-sm">Add Breed</button>
            </form>
          </div>
        </section>

        ${showAddLitter || editingLitter ? `
          <form id="litter-form" class="form-panel" style="margin-top:24px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;">
              <h3 style="font-size:20px;">${editingLitter ? `Edit Litter — ${esc(editingLitter.litter_name)}` : 'Create Litter Group'}</h3>
              <button type="button" id="cancel-litter" class="btn btn-quiet btn-sm">Cancel</button>
            </div>
            <div class="form-grid-3">
              <div class="field">
                <label for="lit-name">Litter Name *</label>
                <input type="text" id="lit-name" required value="${editingLitter ? esc(editingLitter.litter_name) : ''}" placeholder="e.g., Spring Fold Litter" />
              </div>
              <div class="field">
                <label for="lit-date">Litter Date *</label>
                <input type="date" id="lit-date" required max="${todayLocal()}" value="${editingLitter ? esc(editingLitter.litter_date) : todayLocal()}" />
              </div>
              <div class="field">
                <label for="lit-breeds">Breed of Parents *</label>
                <input type="text" id="lit-breeds" required value="${editingLitter ? esc(editingLitter.parent_breeds) : ''}" placeholder="e.g., Scottish Fold x Munchkin" />
              </div>
              <div class="field">
                <label for="lit-mother">Mother Cat (Optional)</label>
                <select id="lit-mother">
                  <option value="">Unknown / Unlinked</option>
                  ${cats.map((c) => `<option value="${c.id}" ${editingLitter && editingLitter.mother_id === c.id ? 'selected' : ''}>${esc(c.name)} (${esc(c.cat_code)})</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="lit-father">Father Cat (Optional)</label>
                <select id="lit-father">
                  <option value="">Unknown / Unlinked</option>
                  ${cats.map((c) => `<option value="${c.id}" ${editingLitter && editingLitter.father_id === c.id ? 'selected' : ''}>${esc(c.name)} (${esc(c.cat_code)})</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="lit-notes">Notes</label>
                <input type="text" id="lit-notes" value="${editingLitter ? esc(editingLitter.notes || '') : ''}" placeholder="Optional litter notes" />
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm" style="margin-top:16px;">${editingLitter ? 'Update Litter' : 'Save Litter'}</button>
          </form>
        ` : ''}

        <section style="padding:28px 0; border-bottom:1px solid var(--border-hairline);">
          <h2 style="font-size:22px; margin-bottom:14px;">Litter Groups</h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Litter Name</th><th>Date</th><th>Breed of Parents</th><th>Members</th><th>Notes</th><th>Actions</th></tr>
              </thead>
              <tbody>
                ${litters.map((l) => `
                  <tr>
                    <td><strong>${esc(l.litter_name)}</strong></td>
                    <td class="tabular">${esc(l.litter_date)}</td>
                    <td>${esc(l.parent_breeds)}</td>
                    <td>${l.cats.length > 0 ? l.cats.map((c) => esc(c.name)).join(', ') : '<span class="muted">No kittens linked yet</span>'}</td>
                    <td class="muted">${esc(l.notes || '—')}</td>
                    <td>
                      <div class="tx-actions">
                        <button type="button" class="btn btn-quiet btn-sm edit-litter-btn" data-id="${l.id}">Edit</button>
                        ${l.cats.length === 0 ? `<button type="button" class="btn btn-danger btn-sm del-litter-btn" data-id="${l.id}">Delete</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `).join('') || '<tr><td colspan="6" class="muted">No litters created yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </section>

        <section style="padding:28px 0;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:14px;">
            <h2 style="font-size:22px; margin:0;">Your Cats &amp; Kittens (${cats.length})</h2>
            <div id="cats-view-toggle">${renderViewToggleHtml(viewMode)}</div>
          </div>
          <div id="cats-collection"></div>
        </section>

        <div id="cat-modal-slot"></div>
      </div>
    `;

    // Breed actions
    document.getElementById('add-breed-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('new-breed-name').value.trim();
      try {
        await apiFetch('/api/owner/breeds', { method: 'POST', body: { name } });
        feedback = { ok: true, msg: `Added breed flair "${name}".` };
      } catch (err) {
        feedback = { ok: false, msg: err.message };
      }
      await loadAndRender();
    });

    root.querySelectorAll('.del-breed-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/breeds/${btn.dataset.id}`, { method: 'DELETE' });
          feedback = { ok: true, msg: 'Breed removed.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    // Litter toggle, edit, delete & submit
    document.getElementById('btn-toggle-litter').addEventListener('click', async () => {
      editingLitter = null;
      showAddLitter = !showAddLitter;
      await loadAndRender();
    });
    root.querySelectorAll('.edit-litter-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        editingLitter = litters.find((l) => l.id === Number(btn.dataset.id)) || null;
        showAddLitter = false;
        await loadAndRender();
      });
    });
    root.querySelectorAll('.del-litter-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/litters/${btn.dataset.id}`, { method: 'DELETE' });
          feedback = { ok: true, msg: 'Empty litter group deleted.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });
    if (showAddLitter || editingLitter) {
      document.getElementById('cancel-litter').addEventListener('click', async () => {
        showAddLitter = false;
        editingLitter = null;
        await loadAndRender();
      });
      document.getElementById('litter-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const body = {
          litter_name: document.getElementById('lit-name').value.trim(),
          litter_date: document.getElementById('lit-date').value,
          parent_breeds: document.getElementById('lit-breeds').value.trim(),
          mother_id: document.getElementById('lit-mother').value || null,
          father_id: document.getElementById('lit-father').value || null,
          notes: document.getElementById('lit-notes').value.trim()
        };
        try {
          if (editingLitter) {
            await apiFetch(`/api/owner/litters/${editingLitter.id}`, { method: 'PATCH', body });
            feedback = { ok: true, msg: 'Litter group updated.' };
          } else {
            await apiFetch('/api/owner/litters', { method: 'POST', body });
            feedback = { ok: true, msg: 'Litter group created.' };
          }
          showAddLitter = false;
          editingLitter = null;
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    }

    function renderCatsCollection() {
      const container = document.getElementById('cats-collection');
      if (!container) return;

      if (cats.length === 0) {
        container.innerHTML = '<p class="muted">No cats added yet.</p>';
        return;
      }

      if (viewMode === 'grid') {
        container.innerHTML = `
          <div class="catalog-grid">
            ${cats.map((c) => `
              <article class="catalog-grid-card">
                <div>
                  ${renderPhotoBox(c)}
                  <div class="catalog-grid-photo-actions">
                    <label class="btn btn-quiet btn-sm" style="cursor:pointer;">
                      Upload &amp; Crop
                      <input type="file" accept="image/*" class="cat-photo-input" data-id="${c.id}" style="display:none;" />
                    </label>
                    ${c.photo_path ? `<button type="button" class="btn btn-quiet btn-sm crop-photo-btn" data-id="${c.id}">Crop</button>` : ''}
                    ${c.photo_path ? `<button type="button" class="btn btn-quiet btn-sm reset-photo-btn" data-id="${c.id}">Placeholder</button>` : ''}
                  </div>
                </div>
                <div class="catalog-grid-body">
                  <div class="catalog-row-meta" style="margin-bottom:0;">
                    <span class="status-label status-${c.status.toLowerCase()}">${esc(c.status)}</span>
                    <span class="flair-tag">${esc(c.breed_name)}</span>
                    <span class="muted tabular" style="font-size:12px;">${esc(c.cat_code)}</span>
                    ${c.status !== 'Adult' ? `<span class="flair-tag ${c.release_ready ? 'positive' : 'negative'}">${c.release_ready ? `Ready` : `Hold ${c.age_days}/${minDays}d`}</span>` : ''}
                    ${c.share_enabled ? '<span class="flair-tag positive">Shared Card</span>' : ''}
                  </div>
                  <h2>${esc(c.name)}</h2>
                  <div class="catalog-grid-specs">
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Age</span>
                      <span class="spec-value tabular">${esc(c.age_label)} (${esc(c.birth_date)})</span>
                    </div>
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Private Price</span>
                      <span class="spec-value tabular">${c.price_php !== null ? esc(formatPhp(c.price_php)) : '—'}</span>
                    </div>
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Litter</span>
                      <span class="spec-value">${esc(c.litter_name || 'No litter')}</span>
                    </div>
                    <div class="catalog-grid-spec-row">
                      <span class="spec-label">Vaccination</span>
                      <span class="spec-value">${esc(c.vaccination_summary)}</span>
                    </div>
                  </div>
                  <div class="catalog-grid-actions">
                    <button type="button" class="btn btn-primary btn-sm share-cat-btn" data-id="${c.id}">Share Card</button>
                    <button type="button" class="btn btn-outline btn-sm edit-cat-btn" data-id="${c.id}">Edit</button>
                    <button type="button" class="btn btn-quiet btn-sm health-cat-btn" data-id="${c.id}">Health (${c.health_log_count})</button>
                    <a href="/api/owner/cats/${c.id}/export?format=html" target="_blank" rel="noopener" class="btn btn-quiet btn-sm">Export</a>
                    ${c.status !== 'Reserved' ? `<button type="button" class="btn btn-danger btn-sm del-cat-btn" data-id="${c.id}" data-name="${esc(c.name)}">Delete</button>` : ''}
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="catalog-list">
            ${cats.map((c) => `
              <article class="catalog-row">
                <div>
                  ${renderPhotoBox(c)}
                  <div style="display:flex; gap:8px; margin-top:10px; flex-wrap:wrap;">
                    <label class="btn btn-quiet btn-sm" style="cursor:pointer;">
                      Upload &amp; Crop Photo
                      <input type="file" accept="image/*" class="cat-photo-input" data-id="${c.id}" style="display:none;" />
                    </label>
                    ${c.photo_path ? `<button type="button" class="btn btn-quiet btn-sm crop-photo-btn" data-id="${c.id}">Crop / Rotate</button>` : ''}
                    ${c.photo_path ? `<button type="button" class="btn btn-quiet btn-sm reset-photo-btn" data-id="${c.id}">Use White Placeholder</button>` : ''}
                  </div>
                </div>
                <div>
                  <div class="catalog-row-meta">
                    <span class="status-label status-${c.status.toLowerCase()}">${esc(c.status)}</span>
                    <span class="flair-tag">${esc(c.breed_name)}</span>
                    <span class="muted tabular">${esc(c.cat_code)}</span>
                    ${c.status !== 'Adult' ? `<span class="flair-tag ${c.release_ready ? 'positive' : 'negative'}">${c.release_ready ? `Ready (>=${minDays}d)` : `Hold (${c.age_days}/${minDays}d)`}</span>` : ''}
                    ${c.share_enabled ? '<span class="flair-tag positive">Shared Card</span>' : ''}
                  </div>
                  <h2>${esc(c.name)}</h2>
                  <div class="spec-grid">
                    <div class="spec-item">
                      <span class="spec-label">Birth Date &amp; Age</span>
                      <span class="spec-value tabular">${esc(c.birth_date)} (${esc(c.age_label)})</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Private Price (Hidden Publicly)</span>
                      <span class="spec-value tabular">${c.price_php !== null ? esc(formatPhp(c.price_php)) : '—'}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Litter &amp; Parents</span>
                      <span class="spec-value">${esc(c.litter_name || 'No litter')} — ${esc(c.mother_label)} &times; ${esc(c.father_label)}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Vaccination &amp; Deworming</span>
                      <span class="spec-value">${esc(c.vaccination_summary)}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Diet &amp; Papers</span>
                      <span class="spec-value">${esc(c.diet || '—')} | ${esc(c.registration_papers || '—')}</span>
                    </div>
                    <div class="spec-item">
                      <span class="spec-label">Private Medical Notes</span>
                      <span class="spec-value">${esc(c.medical_notes || '—')}</span>
                    </div>
                  </div>
                  <div style="display:flex; gap:10px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary btn-sm share-cat-btn" data-id="${c.id}">Share Card</button>
                    <button type="button" class="btn btn-outline btn-sm edit-cat-btn" data-id="${c.id}">Edit Profile</button>
                    <button type="button" class="btn btn-quiet btn-sm health-cat-btn" data-id="${c.id}">Health Logs (${c.health_log_count})</button>
                    <a href="/api/owner/cats/${c.id}/export?format=html" target="_blank" rel="noopener" class="btn btn-quiet btn-sm">Export Sheet (No Price)</a>
                    ${c.status !== 'Reserved' ? `<button type="button" class="btn btn-danger btn-sm del-cat-btn" data-id="${c.id}" data-name="${esc(c.name)}">Delete</button>` : ''}
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        `;
      }

      container.querySelectorAll('.cat-photo-input').forEach((input) => {
        input.addEventListener('change', () => {
          const file = input.files && input.files[0];
          if (!file) return;
          const catId = Number(input.dataset.id);
          const cat = cats.find((c) => c.id === catId);
          const slot = document.getElementById('cat-modal-slot');
          openPhotoEditorModal({
            slotEl: slot,
            source: file,
            filename: file.name,
            catName: cat ? cat.name : 'Kitten',
            onCancel: () => {
              input.value = '';
            },
            onConfirm: async ({ filename, data_base64 }) => {
              try {
                await apiFetch(`/api/owner/cats/${catId}/photo`, {
                  method: 'POST',
                  body: { filename, data_base64 }
                });
                feedback = { ok: true, msg: 'Photo cropped, rotated, and uploaded.' };
              } catch (err) {
                feedback = { ok: false, msg: err.message };
              }
              await loadAndRender();
            }
          });
        });
      });

      container.querySelectorAll('.crop-photo-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const catId = Number(btn.dataset.id);
          const cat = cats.find((c) => c.id === catId);
          if (!cat || !cat.photo_path) return;
          const slot = document.getElementById('cat-modal-slot');
          openPhotoEditorModal({
            slotEl: slot,
            source: cat.photo_path,
            filename: `${cat.name}.jpg`,
            catName: cat.name,
            onConfirm: async ({ filename, data_base64 }) => {
              try {
                await apiFetch(`/api/owner/cats/${catId}/photo`, {
                  method: 'POST',
                  body: { filename, data_base64 }
                });
                feedback = { ok: true, msg: 'Updated photo framing.' };
              } catch (err) {
                feedback = { ok: false, msg: err.message };
              }
              await loadAndRender();
            }
          });
        });
      });

      container.querySelectorAll('.share-cat-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cat = cats.find((c) => c.id === Number(btn.dataset.id));
          const slot = document.getElementById('cat-modal-slot');
          if (!cat || !slot) return;
          let dirty = false;
          openShareCardModal({
            slotEl: slot,
            cat,
            onUpdated: (patch) => {
              Object.assign(cat, patch);
              dirty = true;
            },
            onClose: () => {
              if (dirty) loadAndRender();
            }
          });
        });
      });

      container.querySelectorAll('.del-cat-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!window.confirm(`Delete cat profile "${btn.dataset.name}"? (Blocked if this cat has reservation history.)`)) return;
          try {
            await apiFetch(`/api/owner/cats/${btn.dataset.id}`, { method: 'DELETE' });
            feedback = { ok: true, msg: `Deleted profile "${btn.dataset.name}".` };
          } catch (err) {
            feedback = { ok: false, msg: err.message };
          }
          await loadAndRender();
        });
      });

      container.querySelectorAll('.reset-photo-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await apiFetch(`/api/owner/cats/${btn.dataset.id}/photo`, { method: 'DELETE' });
            feedback = { ok: true, msg: 'Reverted to white text placeholder.' };
          } catch (err) {
            feedback = { ok: false, msg: err.message };
          }
          await loadAndRender();
        });
      });

      container.querySelectorAll('.edit-cat-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          editingCat = cats.find((c) => c.id === Number(btn.dataset.id)) || null;
          showCatModal = true;
          renderModals();
        });
      });

      container.querySelectorAll('.health-cat-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          healthModalCat = cats.find((c) => c.id === Number(btn.dataset.id)) || null;
          await renderModals();
        });
      });
    }

    root.querySelectorAll('#cats-view-toggle .view-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.viewMode;
        if (next === viewMode) return;
        viewMode = next;
        saveViewMode(viewMode, 'furvice_view_cats');
        root.querySelectorAll('#cats-view-toggle .view-toggle-btn').forEach((b) => {
          const active = b.dataset.viewMode === viewMode;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        renderCatsCollection();
      });
    });

    document.getElementById('btn-new-cat').addEventListener('click', () => {
      editingCat = null;
      showCatModal = true;
      renderModals();
    });

    renderCatsCollection();

    async function renderModals() {
      const slot = document.getElementById('cat-modal-slot');
      if (!slot) return;

      if (showCatModal) {
        const c = editingCat;
        const isReserved = Boolean(c && c.status === 'Reserved');
        slot.innerHTML = `
          <div class="modal-backdrop">
            <div class="modal-box">
              <div class="modal-header">
                <h2 style="font-size:24px;">${c ? `Edit ${esc(c.name)}` : 'Add Cat / Kitten'}</h2>
                <button type="button" id="close-cat-modal" class="btn btn-quiet btn-sm">Close</button>
              </div>
              <form id="cat-modal-form">
                <div class="form-grid">
                  <div class="field">
                    <label>Name *</label>
                    <input type="text" id="cat-name" required value="${c ? esc(c.name) : ''}" />
                  </div>
                  <div class="field">
                    <label>Breed *</label>
                    <select id="cat-breed" required>
                      ${breeds.map((b) => `<option value="${b.id}" ${c && c.breed_id === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field">
                    <label>Birth Date *</label>
                    <input type="date" id="cat-dob" required max="${todayLocal()}" value="${c ? esc(c.birth_date) : todayLocal()}" />
                  </div>
                  <div class="field">
                    <label>Status</label>
                    <select id="cat-status" ${isReserved ? 'disabled' : ''}>
                      ${['Available', 'Adult', 'Rehomed', ...(isReserved ? ['Reserved'] : [])].map((s) => `<option value="${s}" ${c && c.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field">
                    <label>Litter Group</label>
                    <select id="cat-litter">
                      <option value="">None</option>
                      ${litters.map((l) => `<option value="${l.id}" ${c && c.litter_id === l.id ? 'selected' : ''}>${esc(l.litter_name)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field">
                    <label>Private Price (PHP)${isReserved ? ' — Locked' : ''}</label>
                    <input type="number" step="0.01" min="0" id="cat-price" ${isReserved ? 'disabled' : ''} value="${c && c.price_php !== null ? esc(c.price_php) : ''}" placeholder="Hidden on public catalog" />
                  </div>
                  <div class="field">
                    <label>Color</label>
                    <input type="text" id="cat-color" value="${c ? esc(c.color) : ''}" />
                  </div>
                  <div class="field">
                    <label>Sex</label>
                    <select id="cat-sex">
                      <option value="">Unspecified</option>
                      <option value="Male" ${c && c.sex === 'Male' ? 'selected' : ''}>Male</option>
                      <option value="Female" ${c && c.sex === 'Female' ? 'selected' : ''}>Female</option>
                    </select>
                  </div>
                  <div class="field">
                    <label>Mother (or Unknown)</label>
                    <input type="text" id="cat-mother-label" value="${c ? esc(c.mother_label) : 'Unknown'}" />
                  </div>
                  <div class="field">
                    <label>Father (or Unknown)</label>
                    <input type="text" id="cat-father-label" value="${c ? esc(c.father_label) : 'Unknown'}" />
                  </div>
                  <div class="field full">
                    <label>Vaccination Status Summary *</label>
                    <input type="text" id="cat-vacc" required value="${c ? esc(c.vaccination_summary) : ''}" placeholder="e.g., 1st 4-in-1 core vaccine completed" />
                  </div>
                  <div class="field">
                    <label>Deworming Summary</label>
                    <input type="text" id="cat-deworm" value="${c ? esc(c.deworming_summary) : ''}" />
                  </div>
                  <div class="field">
                    <label>Current Diet</label>
                    <input type="text" id="cat-diet" value="${c ? esc(c.diet) : ''}" />
                  </div>
                  <div class="field">
                    <label>Pedigree Info</label>
                    <input type="text" id="cat-pedigree" value="${c ? esc(c.pedigree_info) : ''}" />
                  </div>
                  <div class="field">
                    <label>Registration Papers</label>
                    <input type="text" id="cat-papers" value="${c ? esc(c.registration_papers) : ''}" />
                  </div>
                  <div class="field full">
                    <label>Personality Description</label>
                    <textarea id="cat-personality">${c ? esc(c.personality) : ''}</textarea>
                  </div>
                  <div class="field full">
                    <label>Private Medical Notes (Never Shown Publicly)</label>
                    <textarea id="cat-medical">${c ? esc(c.medical_notes) : ''}</textarea>
                  </div>
                </div>
                <div style="margin-top:20px; display:flex; gap:10px;">
                  <button type="submit" class="btn btn-primary">${c ? 'Save Profile' : 'Create Profile'}</button>
                </div>
              </form>
            </div>
          </div>
        `;

        document.getElementById('close-cat-modal').addEventListener('click', () => {
          showCatModal = false;
          editingCat = null;
          renderModals();
        });

        document.getElementById('cat-modal-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const payload = {
            name: document.getElementById('cat-name').value.trim(),
            breed_id: Number(document.getElementById('cat-breed').value),
            birth_date: document.getElementById('cat-dob').value,
            litter_id: document.getElementById('cat-litter').value ? Number(document.getElementById('cat-litter').value) : null,
            color: document.getElementById('cat-color').value.trim(),
            sex: document.getElementById('cat-sex').value,
            mother_label: document.getElementById('cat-mother-label').value.trim() || 'Unknown',
            father_label: document.getElementById('cat-father-label').value.trim() || 'Unknown',
            vaccination_summary: document.getElementById('cat-vacc').value.trim(),
            deworming_summary: document.getElementById('cat-deworm').value.trim(),
            diet: document.getElementById('cat-diet').value.trim(),
            pedigree_info: document.getElementById('cat-pedigree').value.trim(),
            registration_papers: document.getElementById('cat-papers').value.trim(),
            personality: document.getElementById('cat-personality').value.trim(),
            medical_notes: document.getElementById('cat-medical').value.trim()
          };
          if (!isReserved) {
            payload.status = document.getElementById('cat-status').value;
            const rawP = document.getElementById('cat-price').value;
            payload.price_php = rawP === '' ? null : Number(rawP);
          }

          try {
            if (c) {
              await apiFetch(`/api/owner/cats/${c.id}`, { method: 'PATCH', body: payload });
              feedback = { ok: true, msg: `Updated ${payload.name}.` };
            } else {
              await apiFetch('/api/owner/cats', { method: 'POST', body: payload });
              feedback = { ok: true, msg: `Created profile for ${payload.name}.` };
            }
            showCatModal = false;
            editingCat = null;
            await loadAndRender();
          } catch (err) {
            feedback = { ok: false, msg: err.message };
            showCatModal = false;
            await loadAndRender();
          }
        });
      } else if (healthModalCat) {
        const resLogs = await apiFetch(`/api/owner/cats/${healthModalCat.id}/health`);
        const logs = resLogs.logs || [];
        const eh = editingHealthLog;
        slot.innerHTML = `
          <div class="modal-backdrop">
            <div class="modal-box">
              <div class="modal-header">
                <h2 style="font-size:24px;">Health Schedule — ${esc(healthModalCat.name)}</h2>
                <button type="button" id="close-health-modal" class="btn btn-quiet btn-sm">Close</button>
              </div>
              <form id="health-log-form" class="form-panel">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                  <strong>${eh ? `Edit Entry #${eh.id}` : 'Add Health Entry'}</strong>
                  ${eh ? '<button type="button" id="cancel-edit-hl" class="btn btn-quiet btn-sm">Cancel Edit</button>' : ''}
                </div>
                <div class="form-grid">
                  <div class="field">
                    <label>Type</label>
                    <select id="hl-type">
                      <option value="Vaccination" ${eh && eh.log_type === 'Vaccination' ? 'selected' : ''}>Vaccination</option>
                      <option value="Deworming" ${eh && eh.log_type === 'Deworming' ? 'selected' : ''}>Deworming</option>
                      <option value="Vet Checkup" ${eh && eh.log_type === 'Vet Checkup' ? 'selected' : ''}>Vet Checkup</option>
                    </select>
                  </div>
                  <div class="field">
                    <label>Title *</label>
                    <input type="text" id="hl-title" required value="${eh ? esc(eh.title) : ''}" placeholder="e.g., 4-in-1 Core Booster" />
                  </div>
                  <div class="field">
                    <label>Administered Date *</label>
                    <input type="date" id="hl-date" required min="${esc(healthModalCat.birth_date)}" max="${todayLocal()}" value="${eh ? esc(eh.administered_date) : todayLocal()}" />
                  </div>
                  <div class="field">
                    <label>Next Due Date (Optional Reminder)</label>
                    <input type="date" id="hl-due" value="${eh && eh.next_due_date ? esc(eh.next_due_date) : ''}" />
                  </div>
                  <div class="field full">
                    <label>Notes</label>
                    <input type="text" id="hl-notes" value="${eh ? esc(eh.notes || '') : ''}" />
                  </div>
                </div>
                <button type="submit" class="btn btn-primary btn-sm" style="margin-top:14px;">${eh ? 'Save Changes' : 'Log Health Entry'}</button>
              </form>

              <div class="table-wrap">
                <table>
                  <thead><tr><th>Type</th><th>Title</th><th>Date</th><th>Next Due</th><th>Notes</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${logs.map((l) => `
                      <tr>
                        <td>${esc(l.log_type)}</td>
                        <td>${esc(l.title)}</td>
                        <td class="tabular">${esc(l.administered_date)}</td>
                        <td class="tabular">${esc(l.next_due_date || '—')}</td>
                        <td class="muted">${esc(l.notes || '—')}</td>
                        <td>
                          <div class="tx-actions">
                            <button type="button" class="btn btn-quiet btn-sm edit-hl-btn" data-lid="${l.id}">Edit</button>
                            <button type="button" class="btn btn-danger btn-sm del-hl-btn" data-lid="${l.id}">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `).join('') || '<tr><td colspan="6" class="muted">No health logs recorded yet.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;

        document.getElementById('close-health-modal').addEventListener('click', () => {
          healthModalCat = null;
          editingHealthLog = null;
          renderModals();
        });
        if (eh) {
          document.getElementById('cancel-edit-hl').addEventListener('click', () => {
            editingHealthLog = null;
            renderModals();
          });
        }
        slot.querySelectorAll('.edit-hl-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            editingHealthLog = logs.find((l) => l.id === Number(btn.dataset.lid)) || null;
            renderModals();
          });
        });
        slot.querySelectorAll('.del-hl-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            try {
              await apiFetch(`/api/owner/cats/${healthModalCat.id}/health/${btn.dataset.lid}`, { method: 'DELETE' });
              if (editingHealthLog && editingHealthLog.id === Number(btn.dataset.lid)) {
                editingHealthLog = null;
              }
              await renderModals();
            } catch (err) {
              feedback = { ok: false, msg: err.message };
              healthModalCat = null;
              editingHealthLog = null;
              await loadAndRender();
            }
          });
        });
        document.getElementById('health-log-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const body = {
            log_type: document.getElementById('hl-type').value,
            title: document.getElementById('hl-title').value.trim(),
            administered_date: document.getElementById('hl-date').value,
            next_due_date: document.getElementById('hl-due').value || null,
            notes: document.getElementById('hl-notes').value.trim()
          };
          try {
            if (eh) {
              await apiFetch(`/api/owner/cats/${healthModalCat.id}/health/${eh.id}`, { method: 'PATCH', body });
              editingHealthLog = null;
            } else {
              await apiFetch(`/api/owner/cats/${healthModalCat.id}/health`, { method: 'POST', body });
            }
            await renderModals();
          } catch (err) {
            feedback = { ok: false, msg: err.message };
            healthModalCat = null;
            editingHealthLog = null;
            await loadAndRender();
          }
        });
      } else {
        slot.innerHTML = '';
      }
    }
  }

  await loadAndRender();
}
