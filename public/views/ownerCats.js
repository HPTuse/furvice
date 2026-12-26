import { apiFetch, esc, getFlag, getSavedViewMode, renderPhotoBox, renderSwitch, renderThumb, saveFlag, saveViewMode } from '../api.js';
import { bindCatActions, deleteCats, openCatProfile, renderRecordButtons } from '../catActions.js';
import { matchesFilter, toggleFilterPanel } from '../filterPanel.js';
import { openCatPicker, openGroupEditor } from '../groupEditor.js';
import { icon } from '../icons.js';
import { toast } from '../layers.js';
import { breedsOf, renderToolbar } from './publicCatalog.js';

const PHOTO_KEY = 'furvice_cats_photo';
const VIEW_KEY = 'furvice_view_cats';

export async function renderOwnerCats({ root, isStale }) {
  const filter = { status: 'all', breed: 'all', q: '' };
  let viewMode = getSavedViewMode(VIEW_KEY);
  let showPhoto = getFlag(PHOTO_KEY);
  let cats = [];
  let groups = [];
  const selected = new Set();

  root.innerHTML = `
    <div class="container cats-page">
      <h1>Cats, Kittens &amp; Litters</h1>
      <section>
        <div class="section-row">
          <h2>Cat Groups</h2>
          <button type="button" class="btn btn-outline btn-sm" id="new-group">New Group</button>
        </div>
        <div class="group-columns" id="groups"></div>
      </section>
      <section>
        <h2>Your Cats &amp; Kittens</h2>
        <div class="toolbar" id="cats-toolbar"></div>
        <div id="cats-results"></div>
      </section>
    </div>
  `;
  const groupsBox = document.getElementById('groups');
  const toolbar = document.getElementById('cats-toolbar');
  const results = document.getElementById('cats-results');

  function groupCard(g) {
    const card = document.createElement('article');
    card.className = 'group-card';
    card.innerHTML = `
      <button type="button" class="icon-btn group-edit" aria-label="Edit ${esc(g.group_name)}" title="Edit group">${icon('pencil')}</button>
      <h3>${esc(g.group_name)}</h3>
      ${g.notes ? `<p class="muted">${esc(g.notes)}</p>` : ''}
      <h4>Members</h4>
      ${g.cats.length === 0 ? '<p class="muted small">No cats in this group yet.</p>' : `
        <ul class="group-members">
          ${g.cats.map((c) => `<li>${renderThumb(c)}<span>${esc(c.name)}</span></li>`).join('')}
        </ul>`}
      <button type="button" class="btn btn-quiet btn-sm group-add">${icon('plus')} Add Cat / Kitten</button>
    `;
    card.querySelector('.group-edit').addEventListener('click', () => {
      openGroupEditor({
        group: g,
        cats,
        onSaved: () => {
          toast('Group saved.');
          load();
        },
        onDeleted: () => {
          toast(`${g.group_name} deleted.`);
          load();
        }
      });
    });
    card.querySelector('.group-add').addEventListener('click', () => addToGroup(g));
    return card;
  }

  function addToGroup(g) {
    const memberIds = g.cats.map((c) => c.id);
    const picker = openCatPicker({
      title: `Add to ${g.group_name}`,
      cats: cats.filter((c) => !memberIds.includes(c.id)),
      emptyText: cats.length === 0 ? 'You have no cats yet.' : 'All of your cats are already in this group.',
      extra: '<button type="button" class="btn btn-primary" data-new-cat>New Cat / Kitten</button>',
      onPick: async (cat) => {
        try {
          await apiFetch(`/api/owner/groups/${g.id}`, { method: 'PATCH', body: { cat_ids: [...memberIds, cat.id] } });
          toast(`${cat.name} added to ${g.group_name}.`);
          load();
        } catch (err) {
          toast(err.message, true);
        }
      }
    });
    picker.body.querySelector('[data-new-cat]').addEventListener('click', () => {
      picker.close();
      openCatProfile({ cats, groups, groupIds: [g.id], onSaved: load });
    });
  }

  // Each card goes under whichever column is shorter at that point
  function renderGroups() {
    if (groups.length === 0) {
      groupsBox.innerHTML = '<p class="empty-note">No groups yet. Create a group first, then add cats and kittens to it.</p>';
      return;
    }
    groupsBox.innerHTML = '<div class="group-column"></div><div class="group-column"></div>';
    const [left, right] = groupsBox.children;
    for (const g of groups) {
      const target = right.offsetHeight < left.offsetHeight ? right : left;
      target.append(groupCard(g));
    }
  }

  function renderCat(c) {
    const buttons = `
      <button type="button" class="btn btn-primary btn-sm" data-act="share" data-id="${c.id}">Share Card</button>
      <button type="button" class="btn btn-outline btn-sm" data-act="edit" data-id="${c.id}">Edit Profile</button>
      ${renderRecordButtons(c)}
    `;
    const check = `<input type="checkbox" data-select="${c.id}" aria-label="Select ${esc(c.name)}" ${selected.has(c.id) ? 'checked' : ''} />`;
    const facts = `
      <span class="record-name">${esc(c.name)}</span>
      <span class="muted tabular">${esc(c.age_label)}</span>
      <span class="status-label status-${c.status.toLowerCase()}">${esc(c.status)}</span>
    `;
    return viewMode === 'grid'
      ? `<article class="record-tile">${showPhoto ? renderPhotoBox(c) : ''}<label class="record-facts">${check}${facts}</label><div class="record-buttons">${buttons}</div></article>`
      : `<article class="record-row">${check}${showPhoto ? renderThumb(c) : ''}<div class="record-facts">${facts}</div><div class="record-buttons">${buttons}</div></article>`;
  }

  function renderCats() {
    const shown = cats.filter((c) => matchesFilter(c, filter));
    // Only cats that are on screen can be selected, so nothing hidden gets deleted
    for (const id of [...selected]) if (!shown.some((c) => c.id === id)) selected.delete(id);

    toolbar.innerHTML = renderToolbar({
      filter,
      count: shown.length,
      viewMode,
      switchHtml: renderSwitch('show-photo', 'Show Photo', showPhoto),
      extra: `
        <label class="check-label"><input type="checkbox" id="select-all" ${shown.length === 0 ? 'disabled' : ''} /> Select all</label>
        <button type="button" class="btn btn-danger btn-sm" id="delete-selected"></button>
      `
    });
    results.className = viewMode === 'grid' ? 'record-tiles' : 'record-rows';
    results.innerHTML = shown.map(renderCat).join('')
      || `<p class="empty-note">${cats.length === 0 ? 'No cats yet. Use Add Cat / Kitten on a group above.' : 'No cats match this filter.'}</p>`;

    const selectAll = document.getElementById('select-all');
    const deleteBtn = document.getElementById('delete-selected');
    const updateSelection = () => {
      selectAll.checked = shown.length > 0 && selected.size === shown.length;
      selectAll.indeterminate = selected.size > 0 && selected.size < shown.length;
      deleteBtn.hidden = selected.size === 0;
      deleteBtn.textContent = `Delete Selected (${selected.size})`;
    };
    updateSelection();
    results.querySelectorAll('[data-select]').forEach((box) => {
      box.addEventListener('change', () => {
        if (box.checked) selected.add(Number(box.dataset.select));
        else selected.delete(Number(box.dataset.select));
        updateSelection();
      });
    });
    selectAll.addEventListener('change', () => {
      selected.clear();
      if (selectAll.checked) shown.forEach((c) => selected.add(c.id));
      results.querySelectorAll('[data-select]').forEach((box) => { box.checked = selectAll.checked; });
      updateSelection();
    });
    deleteBtn.addEventListener('click', async () => {
      if (await deleteCats(cats.filter((c) => selected.has(c.id)))) load();
    });

    toolbar.querySelector('[data-filter]').addEventListener('click', (e) => {
      toggleFilterPanel({ filter, breeds: breedsOf(cats), trigger: e.currentTarget, onChange: renderCats });
    });
    document.getElementById('show-photo').addEventListener('click', () => {
      showPhoto = !showPhoto;
      saveFlag(PHOTO_KEY, showPhoto);
      renderCats();
      document.getElementById('show-photo').focus();
    });
    toolbar.querySelectorAll('[data-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        viewMode = btn.dataset.viewMode;
        saveViewMode(viewMode, VIEW_KEY);
        renderCats();
      });
    });
    bindCatActions(results, { cats, groups, reload: load });
  }

  async function load() {
    const [catsRes, groupsRes] = await Promise.all([apiFetch('/api/owner/cats'), apiFetch('/api/owner/groups')]);
    if (isStale()) return;
    cats = catsRes.cats;
    groups = groupsRes.groups;
    renderGroups();
    renderCats();
  }

  document.getElementById('new-group').addEventListener('click', () => {
    openGroupEditor({
      cats,
      onSaved: (group) => {
        toast(`${group.group_name} created.`);
        load();
      }
    });
  });
  await load();
}
