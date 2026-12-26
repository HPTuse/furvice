import { apiFetch, esc, formatDate, formatPhp, readFileAsDataUrl, renderThumb, todayLocal } from './api.js';
import { evaluate, formatExpression, hasOperation, pressKey } from './calc.js';
import { openCatPicker, openGroupEditor } from './groupEditor.js';
import { icon } from './icons.js';
import { askConfirm, clearLayerError, openLayer, showLayerError } from './layers.js';

const CATEGORIES = {
  Income: ['Reservation Fee', 'Full Payment', 'Installment', 'Other Income'],
  Expense: [
    'Food - Wet', 'Food - Dry', 'Food - Treats', 'Potty Litter', 'Vet Care',
    'Cleaning Supplies', 'Grooming Items', 'Registration Papers', 'Buyer Freebies',
    'Refund', 'Other Expense'
  ]
};
const PAYMENT_METHODS = ['GCash', 'Bank Transfer', 'Cash'];
const GROUPING_MODES = [
  { mode: 'One Cat', icon: 'cat', hint: 'Choose the cat this expense is for' },
  { mode: 'Group of Cats', icon: 'cats', hint: 'Split evenly between the cats in a group' },
  { mode: 'All Cats', icon: 'allCats', hint: '' },
  { mode: 'Unassigned', icon: 'none', hint: 'Not related to any cat' }
];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 10;

const NUMBER_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'back'];
const OPERATOR_KEYS = [
  { key: '/', icon: 'divide', label: 'Divide' },
  { key: '*', icon: 'times', label: 'Multiply' },
  { key: '-', icon: 'minus', label: 'Minus' },
  { key: '+', icon: 'plus', label: 'Plus' },
  { key: '=', icon: 'equals', label: 'Equals' }
];

function nowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** The full-screen pop-up behind the "+" button. Pass `tx` to edit a recorded entry. */
export async function openEntryPopup({ tx = null, onSaved }) {
  const [{ cats }, groupsRes] = await Promise.all([apiFetch('/api/owner/cats'), apiFetch('/api/owner/groups')]);
  let { groups } = groupsRes;

  let editing = tx;
  let type = tx ? tx.tx_type : 'Expense';
  let calc = { expr: tx ? String(tx.amount_php) : '', done: Boolean(tx) };
  const category = { Income: '', Expense: '' };
  if (tx) category[type] = tx.category;
  // On an edit this stays null until changed, which keeps the cats exactly as they were
  let grouping = tx ? null : { mode: 'Unassigned' };
  const details = {
    payment_method: tx?.payment_method || PAYMENT_METHODS[0],
    description: tx?.description || '',
    tx_date: tx?.tx_date || todayLocal(),
    tx_time: tx ? tx.tx_time : nowTime(),
    place: tx?.place || ''
  };
  let attached = tx ? [...tx.attachments] : [];
  const removedIds = [];
  let newFiles = [];
  let saving = false;

  const layer = openLayer({
    title: tx ? 'Edit Entry' : 'New Entry',
    kind: 'screen',
    className: 'layer-entry',
    action: `<button type="button" class="icon-btn icon-btn-primary" data-save aria-label="Save entry">${icon('check')}</button>`,
    onClose: () => {
      document.removeEventListener('keydown', onKeydown);
      newFiles.forEach((f) => URL.revokeObjectURL(f.url));
    },
    body: `
      <div class="entry">
        <div class="entry-types" role="group" aria-label="Type of entry">
          <button type="button" data-type="Income">Income</button>
          <button type="button" data-type="Expense">Expense</button>
        </div>
        <div class="entry-amount">
          <div class="entry-figures" aria-live="polite">
            <span class="entry-expression tabular"></span>
            <span class="entry-result tabular"></span>
            <span class="entry-notes"></span>
          </div>
          <button type="button" class="entry-more" data-details aria-label="More details" title="More details">${icon('left')}</button>
        </div>
        <div class="entry-choices">
          <button type="button" class="entry-choice" data-category></button>
          <button type="button" class="entry-choice" data-grouping></button>
        </div>
        <div class="keypad">
          <div class="keypad-numbers">
            ${NUMBER_KEYS.map((k) => `<button type="button" data-key="${k}" ${k === 'back' ? 'aria-label="Delete last digit"' : ''}>${k === 'back' ? icon('backspace') : k}</button>`).join('')}
          </div>
          <div class="keypad-operators">
            ${OPERATOR_KEYS.map((k) => `<button type="button" data-key="${k.key}" aria-label="${k.label}">${icon(k.icon)}</button>`).join('')}
          </div>
        </div>
      </div>
    `
  });
  const $ = (selector) => layer.body.querySelector(selector);

  // What the grouping button says: { icon, title, count }
  function groupingSummary() {
    if (!grouping) {
      const group = editing.grouping_mode === 'Group of Cats' ? editing.group_name || 'Deleted group' : null;
      const title = editing.grouping_mode === 'One Cat' ? editing.allocations[0]?.cat_name : group || editing.grouping_mode;
      return { icon: GROUPING_MODES.find((g) => g.mode === editing.grouping_mode).icon, title, count: editing.allocations.length };
    }
    const { mode } = grouping;
    const base = { icon: GROUPING_MODES.find((g) => g.mode === mode).icon };
    if (mode === 'One Cat') return { ...base, title: grouping.cat.name, count: 1 };
    if (mode === 'Group of Cats') return { ...base, title: grouping.group.group_name, count: grouping.group.cats.length };
    return { ...base, title: mode, count: mode === 'All Cats' ? cats.length : 0 };
  }

  function update() {
    const total = evaluate(calc.expr);
    layer.body.querySelectorAll('[data-type]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.type === type));
    });

    const expression = $('.entry-expression');
    expression.textContent = `₱${formatExpression(calc.expr)}`;
    expression.classList.toggle('long', calc.expr.length > 11);
    $('.entry-result').textContent = hasOperation(calc.expr) && total !== null ? `= ${formatPhp(total)}` : '';
    const files = attached.length + newFiles.length;
    $('.entry-notes').textContent = [
      details.payment_method,
      `${formatDate(details.tx_date)}${details.tx_time ? ` at ${details.tx_time}` : ''}`,
      details.place,
      details.description,
      files > 0 ? `${files} ${files === 1 ? 'image' : 'images'}` : ''
    ].filter(Boolean).join(', ');

    const chosen = category[type];
    $('[data-category]').innerHTML = `
      ${icon(chosen || 'none')}
      <span class="entry-choice-text"><small>Category</small>${chosen ? esc(chosen) : 'Choose a category'}</span>
    `;

    const groupBtn = $('[data-grouping]');
    groupBtn.hidden = type !== 'Expense';
    if (type === 'Expense') {
      const g = groupingSummary();
      const split = g.count > 1 ? `${g.count} cats${total > 0 ? `, about ${formatPhp(total / g.count)} each` : ''}` : '';
      groupBtn.innerHTML = `
        ${icon(g.icon)}
        <span class="entry-choice-text"><small>Grouping Mode</small>${esc(g.title)}${split ? `<small class="tabular">${esc(split)}</small>` : ''}</span>
      `;
    }
  }

  function press(key) {
    calc = pressKey(calc, key);
    clearLayerError(layer);
    update();
  }

  function onKeydown(e) {
    if (!layer.isTop() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter' && e.target.closest?.('button')) return;
    const key = { Enter: '=', Backspace: 'back', ',': '.', x: '*' }[e.key] || e.key;
    if (/^([0-9.+\-*/=]|back)$/.test(key)) {
      e.preventDefault();
      press(key);
    }
  }
  document.addEventListener('keydown', onKeydown);

  function openCategories() {
    const pop = openLayer({
      title: `${type} Category`,
      body: `
        <ul class="category-list">
          ${CATEGORIES[type].map((c) => `
            <li><button type="button" data-value="${esc(c)}" aria-pressed="${c === category[type]}">${icon(c)}<span>${esc(c)}</span></button></li>
          `).join('')}
        </ul>
      `
    });
    pop.body.querySelectorAll('[data-value]').forEach((btn) => {
      btn.addEventListener('click', () => {
        category[type] = btn.dataset.value;
        pop.close();
        clearLayerError(layer);
        update();
      });
    });
  }

  function openGroups(done) {
    const pop = openLayer({ title: 'Group of Cats' });
    const choose = (group) => {
      pop.close();
      done({ mode: 'Group of Cats', group });
    };
    const create = (group = null) => openGroupEditor({
      group,
      cats,
      onSaved: (saved) => {
        groups = group ? groups.map((g) => (g.id === saved.id ? saved : g)) : [...groups, saved];
        if (saved.cats.length > 0) choose(saved);
        else render();
      }
    });
    function render() {
      pop.body.innerHTML = `
        ${groups.length === 0 ? '<p class="muted">No groups yet. Create one now and use it again for later expenses.</p>' : `
          <ul class="pick-list">
            ${groups.map((g) => `
              <li><button type="button" class="pick-row pick-group" data-group="${g.id}">
                <span class="pick-name">${esc(g.group_name)}<small>${g.cats.length > 0 ? esc(g.cats.map((c) => c.name).join(', ')) : 'No cats yet. Choose to add some.'}</small></span>
                <span class="thumb-stack">${g.cats.slice(0, 3).map(renderThumb).join('')}</span>
              </button></li>
            `).join('')}
          </ul>`}
        <div class="layer-buttons"><button type="button" class="btn btn-outline" data-new>Create a Group</button></div>
      `;
      pop.body.querySelector('[data-new]').addEventListener('click', () => create());
      pop.body.querySelectorAll('[data-group]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const group = groups.find((g) => g.id === Number(btn.dataset.group));
          if (group.cats.length > 0) choose(group);
          else create(group);
        });
      });
    }
    render();
  }

  function openGrouping() {
    const current = grouping ? grouping.mode : editing.grouping_mode;
    const allHint = `Split evenly between all ${cats.length} of your cats, rehomed ones included`;
    const pop = openLayer({
      title: 'Grouping Mode',
      body: `
        <ul class="pick-list">
          ${GROUPING_MODES.map((g) => `
            <li><button type="button" class="pick-row" data-mode="${g.mode}" aria-pressed="${g.mode === current}" ${g.mode === 'All Cats' && cats.length === 0 ? 'disabled' : ''}>
              ${icon(g.icon)}
              <span class="pick-name">${g.mode}<small>${g.hint || allHint}</small></span>
            </button></li>
          `).join('')}
        </ul>
      `
    });
    const done = (value) => {
      grouping = value;
      pop.close();
      clearLayerError(layer);
      update();
    };
    pop.body.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const { mode } = btn.dataset;
        if (mode === 'One Cat') openCatPicker({ title: 'Choose a Cat', cats, onPick: (cat) => done({ mode, cat }) });
        else if (mode === 'Group of Cats') openGroups(done);
        else done({ mode });
      });
    });
  }

  function openDetails() {
    const pop = openLayer({
      title: 'More Details',
      kind: 'screen',
      className: 'layer-details',
      onClose: update,
      body: `
        <div class="entry-details">
          <fieldset class="field">
            <legend>Payment Method</legend>
            <div class="chip-group">
              ${PAYMENT_METHODS.map((m) => `<button type="button" class="chip" data-method="${m}">${m}</button>`).join('')}
            </div>
          </fieldset>
          <div class="field">
            <label for="entry-description">Description</label>
            <textarea id="entry-description" data-detail="description" maxlength="240">${esc(details.description)}</textarea>
          </div>
          <div class="form-grid">
            <div class="field">
              <label for="entry-date">Date</label>
              <input type="date" id="entry-date" data-detail="tx_date" max="${todayLocal()}" value="${esc(details.tx_date)}" />
            </div>
            <div class="field">
              <label for="entry-time">Time</label>
              <input type="time" id="entry-time" data-detail="tx_time" value="${esc(details.tx_time)}" />
            </div>
          </div>
          <div class="field">
            <label for="entry-place">Place</label>
            <input type="text" id="entry-place" data-detail="place" maxlength="160" value="${esc(details.place)}" />
          </div>
          <div class="field">
            <span class="label">Attachments</span>
            <span class="field-hint">JPEG, PNG or WebP images, up to 10 MB each.</span>
            <div class="attachments"></div>
            <label class="btn btn-outline btn-sm file-button">
              ${icon('clip')} Attach Images
              <input type="file" id="entry-files" class="visually-hidden" accept="image/jpeg,image/png,image/webp" multiple />
            </label>
          </div>
          <div class="layer-buttons"><button type="button" class="btn btn-primary" data-done>Done</button></div>
        </div>
      `
    });

    function markMethod() {
      pop.body.querySelectorAll('[data-method]').forEach((btn) => {
        const on = btn.dataset.method === details.payment_method;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
      });
    }
    function renderFiles() {
      const box = pop.body.querySelector('.attachments');
      box.innerHTML = [
        ...attached.map((a) => ({ src: `/api/owner/finances/attachments/${a.id}`, name: a.original_name, key: `old-${a.id}` })),
        ...newFiles.map((f, i) => ({ src: f.url, name: f.file.name, key: `new-${i}` }))
      ].map((a) => `
        <figure>
          <a href="${esc(a.src)}" target="_blank" rel="noopener"><img src="${esc(a.src)}" alt="${esc(a.name)}" /></a>
          <button type="button" class="text-link" data-remove="${a.key}" aria-label="Remove ${esc(a.name)}">Remove</button>
        </figure>
      `).join('');
      box.querySelectorAll('[data-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [kind, id] = btn.dataset.remove.split('-');
          if (kind === 'old') {
            attached = attached.filter((a) => a.id !== Number(id));
            removedIds.push(Number(id));
          } else {
            const [gone] = newFiles.splice(Number(id), 1);
            URL.revokeObjectURL(gone.url);
          }
          renderFiles();
        });
      });
    }
    markMethod();
    renderFiles();

    pop.body.querySelectorAll('[data-method]').forEach((btn) => {
      btn.addEventListener('click', () => {
        details.payment_method = btn.dataset.method;
        markMethod();
      });
    });
    pop.body.querySelectorAll('[data-detail]').forEach((input) => {
      input.addEventListener('input', () => {
        details[input.dataset.detail] = input.value.trim();
      });
    });
    pop.body.querySelector('#entry-files').addEventListener('change', (e) => {
      clearLayerError(pop);
      for (const file of e.target.files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          showLayerError(pop, `${file.name} is not a JPEG, PNG or WebP image.`);
        } else if (file.size > MAX_FILE_BYTES) {
          showLayerError(pop, `${file.name} is larger than 10 MB.`);
        } else if (attached.length + newFiles.length >= MAX_FILES) {
          showLayerError(pop, `An entry can have up to ${MAX_FILES} images.`);
        } else {
          newFiles.push({ file, url: URL.createObjectURL(file) });
        }
      }
      e.target.value = '';
      renderFiles();
    });
    pop.body.querySelector('[data-done]').addEventListener('click', pop.close);
  }

  async function save(allowDuplicate = false) {
    if (saving) return;
    const amount = evaluate(calc.expr);
    if (amount === null || amount <= 0) {
      showLayerError(layer, 'Enter an amount greater than zero.');
      return;
    }
    if (!category[type]) {
      showLayerError(layer, 'Choose a category.');
      return;
    }
    if (!details.tx_date) {
      showLayerError(layer, 'Add a date under More Details.');
      return;
    }

    const body = { tx_type: type, amount_php: amount, category: category[type], ...details, allow_duplicate: allowDuplicate };
    if (type === 'Expense' && grouping) {
      body.grouping_mode = grouping.mode;
      if (grouping.cat) body.cat_id = grouping.cat.id;
      if (grouping.group) body.group_id = grouping.group.id;
    }

    saving = true;
    const saveBtn = layer.root.querySelector('[data-save]');
    saveBtn.disabled = true;
    const wasEditing = Boolean(tx);
    try {
      const url = '/api/owner/finances/transactions';
      const res = await apiFetch(editing ? `${url}/${editing.id}` : url, { method: editing ? 'PATCH' : 'POST', body });
      // From here on the entry exists, so pressing save again updates it instead of adding a second one
      editing = { ...editing, ...res.transaction };
      while (removedIds.length > 0) {
        await apiFetch(`/api/owner/finances/attachments/${removedIds[0]}`, { method: 'DELETE' });
        removedIds.shift();
      }
      while (newFiles.length > 0) {
        const { file, url: preview } = newFiles[0];
        try {
          const added = await apiFetch(`${url}/${editing.id}/attachments`, {
            method: 'POST',
            body: { filename: file.name, data_base64: await readFileAsDataUrl(file) }
          });
          attached.push(added.attachment);
        } catch (err) {
          throw new Error(`The entry is saved, but ${file.name} was not attached: ${err.message}`);
        }
        URL.revokeObjectURL(preview);
        newFiles = newFiles.slice(1);
      }
      layer.close();
      onSaved(wasEditing ? 'Entry updated.' : `${type} of ${formatPhp(amount)} recorded.`);
    } catch (err) {
      saving = false;
      saveBtn.disabled = false;
      if (err.status === 409 && !editing) {
        const again = await askConfirm({
          title: 'Record it twice?',
          message: 'You recorded the same amount and category a few seconds ago.',
          confirmLabel: 'Record Again'
        });
        if (again) await save(true);
        return;
      }
      if (editing) onSaved(null);
      showLayerError(layer, err.message);
    }
  }

  layer.body.querySelectorAll('[data-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      type = btn.dataset.type;
      // An income that becomes an expense starts without cats
      if (type === 'Expense' && !grouping && editing?.tx_type === 'Income') grouping = { mode: 'Unassigned' };
      clearLayerError(layer);
      update();
    });
  });
  layer.body.querySelectorAll('[data-key]').forEach((btn) => btn.addEventListener('click', () => press(btn.dataset.key)));
  $('[data-category]').addEventListener('click', openCategories);
  $('[data-grouping]').addEventListener('click', openGrouping);
  $('[data-details]').addEventListener('click', openDetails);
  layer.root.querySelector('[data-save]').addEventListener('click', () => save());
  update();
}
