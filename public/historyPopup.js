import { apiFetch, esc, formatDate, formatPhp } from './api.js';
import { openEntryPopup } from './entryPopup.js';
import { icon } from './icons.js';
import { askConfirm, openLayer, toast } from './layers.js';

const ACTIONS = { CREATE: 'Added', UPDATE: 'Edited', VOID: 'Voided', DELETE: 'Deleted' };
const HIDDEN_FIELDS = new Set(['id', 'owner_id', 'created_at', 'updated_at', 'is_void']);

function describeCats(t) {
  if (t.tx_type === 'Income') return '';
  if (t.grouping_mode === 'One Cat') return t.allocations[0]?.cat_name || 'One cat';
  if (t.grouping_mode === 'Unassigned') return 'Unassigned';
  const name = t.grouping_mode === 'All Cats' ? 'All Cats' : t.group_name || 'Deleted group';
  return `${name}: ${t.allocations.map((a) => a.cat_name).join(', ')}`;
}

function fieldName(key) {
  const words = key.replace(/^tx_/, '').replace(/_php$/, '').replaceAll('_', ' ');
  return words[0].toUpperCase() + words.slice(1);
}

function fieldValue(key, value) {
  if (value === null || value === undefined || value === '') return 'blank';
  return key.endsWith('_php') ? formatPhp(value) : String(value);
}

// Turns the stored before and after records into short lines such as "Amount: ₱100.00 to ₱150.00"
function describeChange({ before, after, note }) {
  const keys = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])]
    .filter((k) => !HIDDEN_FIELDS.has(k) && !k.endsWith('_id'));
  const lines = before && after
    ? keys.filter((k) => k in after && String(before[k] ?? '') !== String(after[k] ?? ''))
      .map((k) => `${fieldName(k)}: ${fieldValue(k, before[k])} to ${fieldValue(k, after[k])}`)
    : [keys.map((k) => [k, (after || before)[k]])
      .filter(([, v]) => v !== '' && v !== null && typeof v !== 'object')
      .map(([k, v]) => `${fieldName(k)}: ${fieldValue(k, v)}`).join(', ')].filter(Boolean);
  if (note && !lines.some((l) => l.includes(note))) lines.push(note);
  return lines;
}

export async function openHistoryPopup({ onChanged }) {
  let showVoid = false;
  let showAudit = false;
  const layer = openLayer({
    title: 'Transaction History',
    kind: 'screen',
    className: 'layer-history',
    body: '<div class="history"><p class="muted">Loading...</p></div>'
  });
  const root = layer.body.querySelector('.history');

  function rowActions(t) {
    if (t.is_reservation_linked) return '<span class="muted small">Managed in Reservations</span>';
    if (t.is_void) return `<button type="button" class="btn btn-quiet btn-sm" data-restore="${t.id}">Undo Void</button>`;
    return `
      <div class="tx-actions">
        <button type="button" class="icon-btn" data-edit="${t.id}" aria-label="Edit this entry" title="Edit">${icon('pencil')}</button>
        <button type="button" class="icon-btn icon-btn-danger" data-void="${t.id}" aria-label="Void this entry" title="Void">${icon('void')}</button>
      </div>`;
  }

  async function load() {
    const [{ transactions }, audit] = await Promise.all([
      apiFetch(`/api/owner/finances/transactions?include_void=${showVoid ? '1' : '0'}`),
      showAudit ? apiFetch('/api/owner/finances/audit') : { audit_logs: [] }
    ]);
    if (!layer.isOpen) return;

    root.innerHTML = `
      <div class="history-bar">
        <span class="muted">${transactions.length === 1 ? '1 entry' : `${transactions.length} entries`}</span>
        <span class="tx-actions">
          <button type="button" class="btn btn-quiet btn-sm" data-toggle-void>${showVoid ? 'Hide Voided' : 'Show Voided'}</button>
          <button type="button" class="btn btn-quiet btn-sm" data-toggle-audit>${showAudit ? 'Hide Change Log' : 'Show Change Log'}</button>
        </span>
      </div>
      ${showAudit ? `
        <section class="audit">
          <h3>Change Log</h3>
          <ul class="audit-list">
            ${audit.audit_logs.map((a) => `
              <li>
                <span class="muted tabular">${esc(formatDate(a.created_at.slice(0, 10)))}</span>
                <div>
                  <strong>${ACTIONS[a.action] || esc(fieldName(a.action.toLowerCase()))} ${esc(a.entity_type.replaceAll('_', ' '))}</strong>
                  ${describeChange(a).map((line) => `<div class="muted">${esc(line)}</div>`).join('')}
                </div>
              </li>
            `).join('') || '<li class="muted">Nothing has been changed yet.</li>'}
          </ul>
        </section>
      ` : ''}
      ${transactions.length === 0 ? '<p class="muted">Nothing recorded yet.</p>' : `
        <div class="table-wrap">
          <table class="history-table">
            <thead>
              <tr><th>Date</th><th>Category</th><th>Details</th><th>Method</th><th class="num-col">Amount</th><th><span class="visually-hidden">Actions</span></th></tr>
            </thead>
            <tbody>
              ${transactions.map((t) => `
                <tr class="${t.is_void ? 'is-void' : ''}">
                  <td class="tabular nowrap">${esc(formatDate(t.tx_date))}${t.tx_time ? `<div class="muted small">${esc(t.tx_time)}</div>` : ''}</td>
                  <td><strong>${esc(t.category)}</strong><div class="muted small">${esc(t.tx_type)}</div></td>
                  <td>
                    ${[t.description, t.place].filter(Boolean).map((v) => `<div>${esc(v)}</div>`).join('')}
                    <div class="muted small">${esc(describeCats(t))}</div>
                    ${t.attachments.length > 0 ? `
                      <div class="attachment-links small">${icon('clip')}
                        ${t.attachments.map((a, i) => `<a href="/api/owner/finances/attachments/${a.id}" target="_blank" rel="noopener">Image ${i + 1}</a>`).join('')}
                      </div>` : ''}
                    ${t.is_void ? `<div class="negative small">Voided: ${esc(t.void_reason)}</div>` : ''}
                  </td>
                  <td>${esc(t.payment_method)}</td>
                  <td class="num-col ${t.tx_type === 'Income' ? 'positive' : 'negative'}">${t.tx_type === 'Income' ? '+' : '−'}${esc(formatPhp(t.amount_php))}</td>
                  <td>${rowActions(t)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    `;

    root.querySelector('[data-toggle-void]').addEventListener('click', () => {
      showVoid = !showVoid;
      load();
    });
    root.querySelector('[data-toggle-audit]').addEventListener('click', () => {
      showAudit = !showAudit;
      load();
    });

    const changed = (message) => {
      if (message) toast(message);
      load();
      onChanged();
    };
    root.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openEntryPopup({ tx: transactions.find((t) => t.id === Number(btn.dataset.edit)), onSaved: changed });
      });
    });
    root.querySelectorAll('[data-void]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const reason = await askConfirm({
          title: 'Void this entry?',
          message: 'It stops counting toward your balance. You can undo this later.',
          confirmLabel: 'Void Entry',
          danger: true,
          input: { label: 'Reason', value: 'Entered in error' }
        });
        if (reason === false) return;
        try {
          await apiFetch(`/api/owner/finances/transactions/${btn.dataset.void}`, { method: 'DELETE', body: { reason } });
          changed('Entry voided.');
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
    root.querySelectorAll('[data-restore]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/finances/transactions/${btn.dataset.restore}/restore`, { method: 'POST', body: {} });
          changed('Entry restored.');
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  await load();
}
