import { MONEY_INPUT, apiFetch, esc, formatDate, parseMoney, renderPhotoBox, todayLocal } from './api.js';
import { askConfirm, clearLayerError, openLayer, showLayerError, toast } from './layers.js';
import { openPhotoEditor } from './views/photoEditor.js';
import { openShareCard } from './views/shareModal.js';

// Fields that can be ticked as Unknown: [key, cat column, label, input attributes]
const UNKNOWN_FIELDS = {
  breed: ['breed_name', 'Breed', 'list="breed-options" maxlength="64" required'],
  price: ['price_php', 'Price (PHP)', MONEY_INPUT],
  color: ['color', 'Color', 'maxlength="80"'],
  mother: ['mother_label', 'Mother', 'list="cat-options" maxlength="80"'],
  father: ['father_label', 'Father', 'list="cat-options" maxlength="80"'],
  vaccination: ['vaccination_summary', 'Vaccination Status Summary', 'maxlength="240" required'],
  deworming: ['deworming_summary', 'Deworming Summary', 'maxlength="240"'],
  diet: ['diet', 'Current Diet', 'maxlength="240"'],
  pedigree: ['pedigree_info', 'Pedigree Info', 'maxlength="240"'],
  papers: ['registration_papers', 'Registration Papers', 'maxlength="160"']
};

/** Edit Profile, or a new profile when `cat` is null. `groupIds` preselects groups for a new cat. */
export function openCatProfile({ cat = null, cats, groups, groupIds = [], onSaved }) {
  const isReserved = cat?.status === 'Reserved';
  const inGroups = new Set(cat ? cat.group_ids : groupIds);
  const breeds = [...new Set(cats.map((c) => c.breed_name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  let saved = cat; // set once a new profile exists, so a second save edits it
  let photo = null; // null keeps the current one, 'remove', or { filename, data_base64 }

  const unknownField = (key) => {
    const [column, label, attrs] = UNKNOWN_FIELDS[key];
    const raw = cat?.[column] ?? '';
    const unknown = Boolean(cat) && (cat.unknown_fields.includes(key) || raw === 'Unknown');
    const locked = key === 'price' && isReserved;
    const typed = attrs.includes('type=') ? attrs : `type="text" ${attrs}`;
    return `
      <div class="field" data-field="${key}">
        <div class="label-row">
          <label for="cat-${key}">${label}${locked ? ' (locked while reserved)' : ''}</label>
          <label class="check-label"><input type="checkbox" data-unknown="${key}" ${unknown ? 'checked' : ''} ${locked ? 'disabled' : ''} /> Unknown</label>
        </div>
        <input id="cat-${key}" data-column="${column}" ${typed} value="${unknown ? '' : esc(raw)}" ${unknown || locked ? 'disabled' : ''} />
      </div>`;
  };
  const statuses = ['Available', 'Adult', 'Rehomed', ...(isReserved ? ['Reserved'] : [])];

  const layer = openLayer({
    title: cat ? 'Edit Profile' : 'New Cat / Kitten',
    className: 'layer-wide',
    body: `
      <form novalidate>
        <div class="profile-photo">
          <div data-photo></div>
          <div class="profile-photo-actions">
            <label class="btn btn-outline btn-sm">
              <span data-photo-label></span>
              <input type="file" accept="image/*" class="visually-hidden" data-photo-input />
            </label>
            <button type="button" class="btn btn-quiet btn-sm" data-photo-crop>Crop or Rotate</button>
            <button type="button" class="btn btn-quiet btn-sm" data-photo-remove>Remove Photo</button>
          </div>
        </div>

        <div class="form-grid">
          <div class="field">
            <label for="cat-name">Name</label>
            <input type="text" id="cat-name" required maxlength="80" value="${esc(cat?.name)}" />
          </div>
          ${unknownField('breed')}
          <div class="field">
            <label for="cat-birth">Birth Date</label>
            <input type="date" id="cat-birth" required max="${todayLocal()}" value="${esc(cat?.birth_date || todayLocal())}" />
          </div>
          <div class="field">
            <label for="cat-status">Status</label>
            <select id="cat-status" ${isReserved ? 'disabled' : ''}>
              ${statuses.map((s) => `<option ${cat?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="cat-sex">Sex</label>
            <select id="cat-sex">
              <option value="">Not set</option>
              ${['Male', 'Female'].map((s) => `<option ${cat?.sex === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          ${['color', 'mother', 'father', 'vaccination', 'deworming', 'diet', 'pedigree', 'papers', 'price'].map(unknownField).join('')}
          <fieldset class="field full">
            <legend>Groups</legend>
            ${groups.length === 0 ? '<span class="muted">No groups yet.</span>' : `
              <div class="check-row">
                ${groups.map((g) => `<label class="check-label"><input type="checkbox" data-group="${g.id}" ${inGroups.has(g.id) ? 'checked' : ''} /> ${esc(g.group_name)}</label>`).join('')}
              </div>`}
          </fieldset>
          <div class="field full">
            <label for="cat-personality">Description</label>
            <textarea id="cat-personality" maxlength="300">${esc(cat?.personality)}</textarea>
          </div>
          <div class="field full">
            <label for="cat-medical">Private Medical Notes</label>
            <span class="field-hint">Only you can see these.</span>
            <textarea id="cat-medical" maxlength="600">${esc(cat?.medical_notes)}</textarea>
          </div>
        </div>
        <datalist id="breed-options">${breeds.map((b) => `<option value="${esc(b)}"></option>`).join('')}</datalist>
        <datalist id="cat-options">${cats.filter((c) => c.id !== cat?.id).map((c) => `<option value="${esc(c.name)}"></option>`).join('')}</datalist>
        <div class="layer-buttons"><button type="submit" class="btn btn-primary">${cat ? 'Save Profile' : 'Create Profile'}</button></div>
      </form>
    `
  });
  const $ = (selector) => layer.body.querySelector(selector);

  function renderPhoto() {
    const src = photo === 'remove' ? null : photo?.data_base64 || cat?.photo_path || null;
    $('[data-photo]').innerHTML = renderPhotoBox({ name: cat?.name || 'New cat', photo_path: src, placeholder_label: 'No photo yet' });
    $('[data-photo-label]').textContent = src ? 'Change Photo' : 'Upload Photo';
    $('[data-photo-crop]').hidden = !src;
    $('[data-photo-remove]').hidden = !src;
    return src;
  }
  const editPhoto = (source, filename) => openPhotoEditor({
    source,
    filename,
    catName: $('#cat-name').value || 'cat',
    onConfirm: (result) => {
      photo = result;
      renderPhoto();
    }
  });
  renderPhoto();
  $('[data-photo-input]').addEventListener('change', (e) => {
    const [file] = e.target.files;
    e.target.value = '';
    if (file) editPhoto(file, file.name);
  });
  $('[data-photo-crop]').addEventListener('click', () => editPhoto(renderPhoto(), `${$('#cat-name').value || 'cat'}.jpg`));
  $('[data-photo-remove]').addEventListener('click', () => {
    photo = cat?.photo_path ? 'remove' : null;
    renderPhoto();
  });

  layer.body.querySelectorAll('[data-unknown]').forEach((box) => {
    const input = $(`#cat-${box.dataset.unknown}`);
    box.addEventListener('change', () => {
      input.disabled = box.checked;
      if (box.checked) {
        input.dataset.previous = input.value;
        input.value = '';
      } else {
        input.value = input.dataset.previous || '';
        input.focus();
      }
    });
  });

  function readParent(role, body) {
    const label = body[`${role}_label`];
    if (label === undefined || (saved && label === saved[`${role}_label`])) return;
    // Link the parent's own profile when the name matches exactly one cat
    const matches = cats.filter((c) => c.id !== saved?.id && c.name.toLowerCase() === label.toLowerCase());
    body[`${role}_id`] = matches.length === 1 ? matches[0].id : null;
  }

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearLayerError(layer);
    const invalid = $('input:invalid');
    if (invalid) {
      const label = layer.body.querySelector(`label[for="${invalid.id}"]`).textContent;
      showLayerError(layer, invalid.validity.valueMissing
        ? `${label} is missing.${invalid.closest('[data-field]') ? ' Fill it in or tick Unknown.' : ''}`
        : `Check ${label}. ${invalid.title}`);
      invalid.focus();
      return;
    }

    const body = {
      name: $('#cat-name').value.trim(),
      birth_date: $('#cat-birth').value,
      sex: $('#cat-sex').value,
      personality: $('#cat-personality').value.trim(),
      medical_notes: $('#cat-medical').value.trim(),
      group_ids: [...layer.body.querySelectorAll('[data-group]:checked')].map((el) => Number(el.dataset.group)),
      unknown_fields: [...layer.body.querySelectorAll('[data-unknown]:checked')].map((el) => el.dataset.unknown)
    };
    if (!isReserved) body.status = $('#cat-status').value;
    layer.body.querySelectorAll('[data-column]:not(:disabled)').forEach((input) => {
      body[input.dataset.column] = input.dataset.column === 'price_php' ? parseMoney(input.value) : input.value.trim();
    });
    readParent('mother', body);
    readParent('father', body);

    const button = $('[type="submit"]');
    button.disabled = true;
    try {
      const res = await apiFetch(saved ? `/api/owner/cats/${saved.id}` : '/api/owner/cats', { method: saved ? 'PATCH' : 'POST', body });
      saved = res.cat;
      if (photo) {
        try {
          await apiFetch(`/api/owner/cats/${saved.id}/photo`, photo === 'remove' ? { method: 'DELETE' } : { method: 'POST', body: photo });
        } catch (err) {
          throw new Error(`The profile is saved, but the photo was not: ${err.message}`);
        }
      }
      layer.close();
      toast(!cat ? `${body.name} added.` : `${body.name} updated.`);
      onSaved();
    } catch (err) {
      button.disabled = false;
      showLayerError(layer, err.message);
    }
  });
}

export async function openHealthLogs({ cat, onChanged }) {
  const endpoint = `/api/owner/cats/${cat.id}/health`;
  let editing = null;
  let changed = false;
  const layer = openLayer({
    title: `Health Logs, ${cat.name}`,
    className: 'layer-wide',
    body: '<p class="muted">Loading...</p>',
    onClose: () => {
      if (changed) onChanged();
    }
  });

  async function load() {
    const { logs } = await apiFetch(endpoint);
    if (!layer.isOpen) return;
    layer.body.innerHTML = `
      ${logs.length === 0 ? '<p class="muted">No health logs yet.</p>' : `
        <ul class="health-list">
          ${logs.map((l) => `
            <li>
              <div>
                <strong>${esc(l.title)}</strong>
                <div class="muted small">${esc(l.log_type)}, ${esc(formatDate(l.administered_date))}${l.next_due_date ? `. Next due ${esc(formatDate(l.next_due_date))}` : ''}</div>
                ${l.notes ? `<div class="small">${esc(l.notes)}</div>` : ''}
              </div>
              <div class="tx-actions">
                <button type="button" class="btn btn-quiet btn-sm" data-edit="${l.id}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-delete="${l.id}">Delete</button>
              </div>
            </li>
          `).join('')}
        </ul>`}
      <form class="health-form">
        <h3>${editing ? 'Edit Entry' : 'Add an Entry'}</h3>
        <div class="form-grid">
          <div class="field">
            <label for="hl-type">Type</label>
            <select id="hl-type">
              ${['Vaccination', 'Deworming', 'Vet Checkup'].map((t) => `<option ${editing?.log_type === t ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="hl-title">Title</label>
            <input type="text" id="hl-title" required value="${esc(editing?.title)}" />
          </div>
          <div class="field">
            <label for="hl-date">Date Given</label>
            <input type="date" id="hl-date" required min="${esc(cat.birth_date)}" max="${todayLocal()}" value="${esc(editing?.administered_date || todayLocal())}" />
          </div>
          <div class="field">
            <label for="hl-due">Next Due Date (optional)</label>
            <input type="date" id="hl-due" value="${esc(editing?.next_due_date)}" />
          </div>
          <div class="field full">
            <label for="hl-notes">Notes</label>
            <input type="text" id="hl-notes" value="${esc(editing?.notes)}" />
          </div>
        </div>
        <div class="layer-buttons">
          <button type="submit" class="btn btn-primary btn-sm">${editing ? 'Save Entry' : 'Add Entry'}</button>
          ${editing ? '<button type="button" class="btn btn-quiet btn-sm" data-cancel>Cancel</button>' : ''}
        </div>
      </form>
    `;

    const edit = (log) => {
      editing = log;
      load().then(() => log && layer.body.querySelector('#hl-title').focus());
    };
    const run = async (url, options) => {
      try {
        await apiFetch(url, options);
        editing = null;
        changed = true;
        await load();
      } catch (err) {
        showLayerError(layer, err.message);
      }
    };
    layer.body.querySelector('[data-cancel]')?.addEventListener('click', () => edit(null));
    layer.body.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => edit(logs.find((l) => l.id === Number(btn.dataset.edit))));
    });
    layer.body.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const log = logs.find((l) => l.id === Number(btn.dataset.delete));
        const ok = await askConfirm({
          title: 'Delete this entry?',
          message: `${log.title} is removed from ${cat.name}'s health logs. This cannot be undone.`,
          confirmLabel: 'Delete Entry',
          danger: true
        });
        if (ok) await run(`${endpoint}/${log.id}`, { method: 'DELETE' });
      });
    });
    layer.body.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const value = (id) => layer.body.querySelector(id).value.trim();
      run(editing ? `${endpoint}/${editing.id}` : endpoint, {
        method: editing ? 'PATCH' : 'POST',
        body: {
          log_type: value('#hl-type'),
          title: value('#hl-title'),
          administered_date: value('#hl-date'),
          next_due_date: value('#hl-due') || null,
          notes: value('#hl-notes')
        }
      });
    });
  }
  await load();
}

/** Deletes one or several cats after a single question. Resolves to true when anything was deleted. */
export async function deleteCats(list) {
  const names = list.map((c) => c.name).join(', ');
  const ok = await askConfirm({
    title: list.length === 1 ? `Delete ${names}?` : `Delete ${list.length} cats?`,
    message: list.length === 1
      ? 'The profile and its health logs are removed for good.'
      : `${names}. Their profiles and health logs are removed for good.`,
    confirmLabel: list.length === 1 ? 'Delete Cat' : `Delete ${list.length} Cats`,
    danger: true
  });
  if (!ok) return false;
  const failed = [];
  for (const cat of list) {
    try {
      await apiFetch(`/api/owner/cats/${cat.id}`, { method: 'DELETE' });
    } catch (err) {
      failed.push(`${cat.name}: ${err.message}`);
    }
  }
  const done = list.length - failed.length;
  if (failed.length > 0) toast(`${done > 0 ? `${done} deleted. ` : ''}${failed.join(' ')}`, true);
  else toast(list.length === 1 ? `${names} deleted.` : `${done} cats deleted.`);
  return done > 0;
}

/** Wires every [data-act] button inside `container`. The button carries the cat's id in data-id. */
export function bindCatActions(container, { cats, groups, reload }) {
  container.querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cat = cats.find((c) => c.id === Number(btn.dataset.id));
      if (btn.dataset.act === 'share') openShareCard({ cat, onUpdated: (patch) => Object.assign(cat, patch) });
      if (btn.dataset.act === 'edit') openCatProfile({ cat, cats, groups, onSaved: reload });
      if (btn.dataset.act === 'health') openHealthLogs({ cat, onChanged: reload });
      if (btn.dataset.act === 'delete' && await deleteCats([cat])) reload();
    });
  });
}

/** Health Logs, Export Sheet and Delete, shared by the catalog and the cats page. */
export function renderRecordButtons(cat) {
  return `
    <button type="button" class="btn btn-quiet btn-sm" data-act="health" data-id="${cat.id}">Health Logs</button>
    <a class="btn btn-quiet btn-sm" href="/api/owner/cats/${cat.id}/export?format=html" target="_blank" rel="noopener">Export Sheet</a>
    <button type="button" class="btn btn-danger btn-sm" data-act="delete" data-id="${cat.id}">Delete</button>
  `;
}
