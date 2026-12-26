import { apiFetch, esc, renderThumb } from './api.js';
import { askConfirm, openLayer, showLayerError } from './layers.js';

/** Creates a group of cats, or edits `group`. */
export function openGroupEditor({ group = null, cats, onSaved, onDeleted = null }) {
  const chosen = new Set(group ? group.cats.map((c) => c.id) : []);
  const layer = openLayer({
    title: group ? 'Edit Group' : 'New Group of Cats',
    body: `
      <form>
        <div class="field">
          <label for="group-name">Group Name</label>
          <input type="text" id="group-name" required maxlength="100" value="${esc(group?.group_name)}" />
        </div>
        <div class="field">
          <label for="group-notes">Notes</label>
          <textarea id="group-notes" maxlength="500">${esc(group?.notes)}</textarea>
        </div>
        <fieldset class="field">
          <legend>Members</legend>
          ${cats.length === 0 ? '<p class="muted">You have no cats yet. You can add them to this group later.</p>' : `
            <div class="pick-list">
              ${cats.map((c) => `
                <label class="pick-row">
                  <input type="checkbox" value="${c.id}" ${chosen.has(c.id) ? 'checked' : ''} />
                  ${renderThumb(c)}
                  <span class="pick-name">${esc(c.name)}<small>${esc(c.status)}</small></span>
                </label>
              `).join('')}
            </div>`}
        </fieldset>
        <div class="layer-buttons">
          <button type="submit" class="btn btn-primary">${group ? 'Save Group' : 'Create Group'}</button>
          ${group && onDeleted ? '<button type="button" class="btn btn-danger" data-delete>Delete Group</button>' : ''}
        </div>
      </form>
    `
  });
  const nameInput = layer.body.querySelector('#group-name');
  if (!group) nameInput.focus();

  layer.body.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch(group ? `/api/owner/groups/${group.id}` : '/api/owner/groups', {
        method: group ? 'PATCH' : 'POST',
        body: {
          group_name: nameInput.value.trim(),
          notes: layer.body.querySelector('#group-notes').value.trim(),
          cat_ids: [...layer.body.querySelectorAll('.pick-row input:checked')].map((el) => Number(el.value))
        }
      });
      layer.close();
      onSaved(res.group);
    } catch (err) {
      showLayerError(layer, err.message);
    }
  });

  layer.body.querySelector('[data-delete]')?.addEventListener('click', async () => {
    const ok = await askConfirm({
      title: `Delete ${group.group_name}?`,
      message: 'Only the group is deleted. Its cats stay, and past expenses keep the way they were split.',
      confirmLabel: 'Delete Group',
      danger: true
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/owner/groups/${group.id}`, { method: 'DELETE' });
      layer.close();
      onDeleted();
    } catch (err) {
      showLayerError(layer, err.message);
    }
  });
}

/** One tap picks a cat. */
export function openCatPicker({ title, cats, emptyText = 'You have no cats yet.', onPick, extra = '' }) {
  const layer = openLayer({
    title,
    body: `
      ${extra}
      ${cats.length === 0 ? `<p class="muted">${esc(emptyText)}</p>` : `
        <ul class="pick-list">
          ${cats.map((c) => `
            <li><button type="button" class="pick-row" data-cat="${c.id}">
              ${renderThumb(c)}
              <span class="pick-name">${esc(c.name)}<small>${esc([c.breed_name, c.status].filter(Boolean).join(', '))}</small></span>
            </button></li>
          `).join('')}
        </ul>`}
    `
  });
  layer.body.querySelectorAll('[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      layer.close();
      onPick(cats.find((c) => c.id === Number(btn.dataset.cat)));
    });
  });
  return layer;
}
