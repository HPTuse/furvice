import { apiFetch, esc, formatPhp, todayLocal } from '../api.js';

const INCOME_CATS = ['Reservation Fee', 'Full Payment', 'Installment', 'Other Income'];
const EXPENSE_CATS = [
  'Food - Wet', 'Food - Dry', 'Food - Treats', 'Potty Litter', 'Vet Care',
  'Cleaning Supplies', 'Grooming Items', 'Registration Papers', 'Buyer Freebies',
  'Refund', 'Other Expense'
];
const PAYMENT_METHODS = ['GCash', 'Bank Transfer', 'Cash'];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthTick(ym) {
  const m = Number(String(ym || '').split('-')[1]);
  return m >= 1 && m <= 12 ? SHORT_MONTHS[m - 1] : ym;
}

function renderCategorySvg(items) {
  if (!items || items.length === 0) {
    return '<p class="muted">No expenses recorded yet.</p>';
  }
  const top = items.slice(0, 7);
  const maxVal = Math.max(...top.map((i) => i.total_php), 1);
  const rowH = 36;
  const width = 430;
  const height = top.length * rowH + 16;

  return `
    <svg viewBox="0 0 ${width} ${height}" style="display:block; width:100%; height:auto;" role="img" aria-label="Expense breakdown by category">
      ${top.map((item, idx) => {
        const y = idx * rowH + 10;
        const barMaxW = 178;
        const barW = Math.max(4, Math.round((item.total_php / maxVal) * barMaxW));
        const fill = idx % 2 === 0 ? '#AE5932' : '#BD8E59';
        return `
          <text x="0" y="${y + 16}" font-size="13" fill="#141413" font-family="Plus Jakarta Sans, sans-serif">${esc(item.category)}</text>
          <rect class="svg-bar-h" style="animation-delay:${idx * 45}ms" x="140" y="${y + 4}" width="${barW}" height="15" fill="${fill}" rx="1" />
          <text x="${140 + barW + 8}" y="${y + 16}" font-size="13" fill="#57534E" font-family="Plus Jakarta Sans, sans-serif">${esc(formatPhp(item.total_php))}</text>
        `;
      }).join('')}
    </svg>
  `;
}

function renderMonthlySvg(months) {
  if (!months || months.length === 0) {
    return '<p class="muted">No monthly data yet.</p>';
  }
  const maxVal = Math.max(...months.flatMap((m) => [m.income, m.expense]), 100);
  const width = 430;
  const height = 220;
  const chartBottom = 176;
  const chartTop = 34;
  const availH = chartBottom - chartTop;
  const colW = width / months.length;

  return `
    <svg viewBox="0 0 ${width} ${height}" style="display:block; width:100%; height:auto;" role="img" aria-label="Month over month income versus expenses">
      <line x1="0" y1="${chartBottom}" x2="${width}" y2="${chartBottom}" stroke="#E7E5E4" stroke-width="1" />
      ${months.map((m, idx) => {
        const cx = idx * colW + colW / 2;
        const incH = Math.round((m.income / maxVal) * availH);
        const expH = Math.round((m.expense / maxVal) * availH);
        return `
          <rect class="svg-bar-v" style="animation-delay:${idx * 50}ms" x="${cx - 17}" y="${chartBottom - incH}" width="15" height="${incH}" fill="#2D6A4F" rx="1" />
          <rect class="svg-bar-v" style="animation-delay:${idx * 50 + 30}ms" x="${cx + 2}" y="${chartBottom - expH}" width="15" height="${expH}" fill="#AE5932" rx="1" />
          <text x="${cx}" y="${height - 14}" text-anchor="middle" font-size="13.5" fill="#57534E" font-family="Plus Jakarta Sans, sans-serif">${esc(formatMonthTick(m.month))}</text>
        `;
      }).join('')}
      <rect x="0" y="5" width="12" height="12" fill="#2D6A4F" rx="1" />
      <text x="18" y="16" font-size="13.5" fill="#57534E" font-family="Plus Jakarta Sans, sans-serif">Income</text>
      <rect x="86" y="5" width="12" height="12" fill="#AE5932" rx="1" />
      <text x="104" y="16" font-size="13.5" fill="#57534E" font-family="Plus Jakarta Sans, sans-serif">Expenses</text>
    </svg>
  `;
}

export async function renderOwnerFinances({ root }) {
  let activeDrawerType = null; // 'Income' | 'Expense' | null
  let editingTx = null;
  let showVoid = false;
  let showAudit = false;
  let feedback = null;

  async function loadAndRender() {
    const [summary, prof, txData, littersData, catsData, auditData] = await Promise.all([
      apiFetch('/api/owner/finances/summary'),
      apiFetch('/api/owner/finances/profitability'),
      apiFetch(`/api/owner/finances/transactions?include_void=${showVoid ? '1' : '0'}`),
      apiFetch('/api/owner/litters'),
      apiFetch('/api/owner/cats'),
      showAudit ? apiFetch('/api/owner/finances/audit') : Promise.resolve({ audit_logs: [] })
    ]);

    const litters = littersData.litters || [];
    const cats = catsData.cats || [];
    const bal = summary.current_balance_php;

    root.innerHTML = `
      <div class="container section-compact">
        ${feedback ? `<div class="notice ${feedback.ok ? 'notice-success' : 'notice-error'}">${esc(feedback.msg)}</div>` : ''}

        <div class="balance-strip">
          <div>
            <div class="balance-label">Current Available Balance</div>
            <div class="balance-figure ${bal < 0 ? 'negative' : ''}">${esc(formatPhp(bal))}</div>
            <div class="muted tabular" style="font-size:13px; margin-top:6px;">
              Total Income: ${esc(formatPhp(summary.total_income_php))} &nbsp;|&nbsp; Total Expenses: ${esc(formatPhp(summary.total_expense_php))}
            </div>
          </div>
          <div style="display:flex; gap:12px; flex-wrap:wrap;">
            <button type="button" id="btn-fast-income" class="btn btn-primary">Record Income</button>
            <button type="button" id="btn-fast-expense" class="btn btn-outline">Record Expense</button>
          </div>
        </div>

        <div id="fast-entry-slot"></div>

        <div class="period-strip">
          <div class="period-cell">
            <div class="period-title">Today</div>
            <div class="period-net ${summary.periods.daily.net_profit < 0 ? 'negative' : 'positive'}">${esc(formatPhp(summary.periods.daily.net_profit))}</div>
            <div class="period-sub">In ${esc(formatPhp(summary.periods.daily.income))} &middot; Out ${esc(formatPhp(summary.periods.daily.expense))}</div>
          </div>
          <div class="period-cell">
            <div class="period-title">Last 7 Days</div>
            <div class="period-net ${summary.periods.weekly.net_profit < 0 ? 'negative' : 'positive'}">${esc(formatPhp(summary.periods.weekly.net_profit))}</div>
            <div class="period-sub">In ${esc(formatPhp(summary.periods.weekly.income))} &middot; Out ${esc(formatPhp(summary.periods.weekly.expense))}</div>
          </div>
          <div class="period-cell">
            <div class="period-title">This Month</div>
            <div class="period-net ${summary.periods.monthly.net_profit < 0 ? 'negative' : 'positive'}">${esc(formatPhp(summary.periods.monthly.net_profit))}</div>
            <div class="period-sub">In ${esc(formatPhp(summary.periods.monthly.income))} &middot; Out ${esc(formatPhp(summary.periods.monthly.expense))}</div>
          </div>
        </div>

        <section style="padding:36px 0; border-bottom:1px solid var(--border-hairline);">
          <div class="split-45-55">
            <div>
              <h2 style="font-size:22px; margin-bottom:14px;">Expense Breakdown</h2>
              ${renderCategorySvg(summary.expense_by_category)}
            </div>
            <div>
              <h2 style="font-size:22px; margin-bottom:14px;">Month-over-Month Cash Flow</h2>
              ${renderMonthlySvg(summary.month_over_month)}
            </div>
          </div>
        </section>

        <section style="padding:36px 0; border-bottom:1px solid var(--border-hairline);">
          <h2 style="font-size:24px; margin-bottom:6px;">Per-Litter Profitability</h2>
          <p class="muted" style="font-size:14px; margin-bottom:16px;">
            Combines direct pregnancy/rearing litter costs plus each cat's equal split from shared Litter and Activity expenses.
          </p>
          <div class="mobile-scroll-hint">Swipe horizontally to view all columns.</div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Litter</th>
                  <th>Litter Date</th>
                  <th class="num-col">Cats</th>
                  <th class="num-col">Direct Costs</th>
                  <th class="num-col">Allocated Shares</th>
                  <th class="num-col">Total Costs</th>
                  <th class="num-col">Verified Earnings</th>
                  <th class="num-col">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                ${(prof.litters || []).map((l) => `
                  <tr>
                    <td><strong>${esc(l.litter_name)}</strong><br><span class="muted" style="font-size:12px;">${esc(l.parent_breeds)}</span></td>
                    <td class="tabular">${esc(l.litter_date)}</td>
                    <td class="num-col">${l.cat_count}</td>
                    <td class="num-col">${esc(formatPhp(l.direct_costs_php))}</td>
                    <td class="num-col">${esc(formatPhp(l.allocated_costs_php))}</td>
                    <td class="num-col">${esc(formatPhp(l.total_costs_php))}</td>
                    <td class="num-col">${esc(formatPhp(l.earnings_php))}</td>
                    <td class="num-col ${l.net_profit_php < 0 ? 'negative' : 'positive'}"><strong>${esc(formatPhp(l.net_profit_php))}</strong></td>
                  </tr>
                `).join('') || '<tr><td colspan="8" class="muted">No litters recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </section>

        <section style="padding:36px 0;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:16px;">
            <div>
              <h2 style="font-size:24px;">Transaction History</h2>
              <p class="muted" style="font-size:13px; margin:0;">Reservation-linked entries are edited or voided in Reservations to keep balances synced.</p>
            </div>
            <div style="display:flex; gap:10px; flex-wrap:wrap;">
              <button type="button" id="toggle-void" class="btn btn-quiet btn-sm">${showVoid ? 'Hide Voided' : 'Show Voided'}</button>
              <button type="button" id="toggle-audit" class="btn btn-quiet btn-sm">${showAudit ? 'Hide Audit Log' : 'View Audit Log'}</button>
            </div>
          </div>

          <div class="mobile-scroll-hint">Swipe horizontally to view all columns.</div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type &amp; Category</th>
                  <th>Grouping / Notes</th>
                  <th>Method</th>
                  <th class="num-col">Amount</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${(txData.transactions || []).map((t) => {
                  const groupDesc = t.grouping_mode === 'Litter'
                    ? `Litter: ${t.litter_name || '—'} (${t.allocations.length} cats)`
                    : t.grouping_mode === 'Activity'
                      ? `Activity (${t.activity_label || t.category}): ${t.allocations.map((a) => a.cat_name).join(', ')}`
                      : (t.litter_name ? `Litter: ${t.litter_name}` : (t.cat_name ? `Cat: ${t.cat_name}` : 'General'));
                  return `
                    <tr style="${t.is_void ? 'opacity:0.55;' : ''}">
                      <td class="tabular">${esc(t.tx_date)}</td>
                      <td>
                        <strong>${esc(t.category)}</strong>
                        ${t.is_void ? ' <span class="negative">(VOID)</span>' : ''}
                        <div class="muted" style="font-size:12px;">${esc(t.tx_type)}</div>
                      </td>
                      <td>
                        <div>${esc(t.description || '—')}</div>
                        <div class="muted" style="font-size:12px;">${esc(groupDesc)}</div>
                      </td>
                      <td>${esc(t.payment_method)}</td>
                      <td class="num-col ${t.tx_type === 'Income' ? 'positive' : 'negative'}">
                        ${t.tx_type === 'Income' ? '+' : '-'}${esc(formatPhp(t.amount_php))}
                      </td>
                      <td>
                        ${t.is_void
                          ? `<div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">
                               <span class="muted" style="font-size:12px;">${esc(t.void_reason)}</span>
                               ${!t.is_reservation_linked ? `<button type="button" class="btn btn-outline btn-sm restore-tx-btn" data-id="${t.id}">Undo Void</button>` : ''}
                             </div>`
                          : t.is_reservation_linked
                            ? `<span class="muted" style="font-size:12px;">Linked to Reservation #${t.linked_reservation_id}</span>`
                            : `<div class="tx-actions">
                                 <button type="button" class="btn btn-quiet btn-icon edit-tx-btn" data-id="${t.id}" title="Edit transaction" aria-label="Edit transaction">
                                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                     <path d="M12 20h9" />
                                     <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                   </svg>
                                 </button>
                                 <button type="button" class="btn btn-danger btn-icon void-tx-btn" data-id="${t.id}" title="Void transaction" aria-label="Void transaction">
                                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                     <circle cx="12" cy="12" r="9" />
                                     <path d="m5.6 5.6 12.8 12.8" />
                                   </svg>
                                 </button>
                               </div>`}
                      </td>
                    </tr>
                  `;
                }).join('') || '<tr><td colspan="6" class="muted">No transactions recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>

          ${showAudit ? `
            <div style="margin-top:36px; padding-top:24px; border-top:1px solid var(--border-hairline);">
              <h3 style="font-size:20px; margin-bottom:12px;">Financial Edit &amp; Void Audit Log</h3>
              <div class="mobile-scroll-hint">Swipe horizontally to view all columns.</div>
          <div class="table-wrap">
                <table>
                  <thead><tr><th>Timestamp</th><th>Entity</th><th>Action</th><th>Before</th><th>After / Note</th></tr></thead>
                  <tbody>
                    ${(auditData.audit_logs || []).map((a) => `
                      <tr>
                        <td class="tabular" style="font-size:12px;">${esc(a.created_at.replace('T', ' ').slice(0, 19))}</td>
                        <td class="tabular">${esc(a.entity_type)} #${a.entity_id}</td>
                        <td><strong>${esc(a.action)}</strong></td>
                        <td style="font-size:12px; max-width:240px; word-break:break-word;">${esc(a.before_json || '—')}</td>
                        <td style="font-size:12px; max-width:260px; word-break:break-word;">${esc(a.after_json || a.note || '—')}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="5" class="muted">No audit entries yet.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          ` : ''}
        </section>
      </div>
    `;

    function renderEntryDrawer() {
      const slot = document.getElementById('fast-entry-slot');
      if (!slot) return;
      if (!activeDrawerType && !editingTx) {
        slot.innerHTML = '';
        return;
      }

      const isEdit = Boolean(editingTx);
      const txType = isEdit ? editingTx.tx_type : activeDrawerType;
      const catsList = txType === 'Income' ? INCOME_CATS : EXPENSE_CATS;
      const curCat = isEdit ? editingTx.category : catsList[0];
      const curMode = isEdit ? editingTx.grouping_mode : 'None';
      const selectedCatIds = new Set(isEdit ? (editingTx.allocations || []).map((a) => a.cat_id) : []);

      slot.innerHTML = `
        <form id="tx-entry-form" class="form-panel" style="margin-top:24px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
            <h3 style="font-size:22px;">${isEdit ? `Edit ${esc(txType)} #${editingTx.id}` : `Record ${esc(txType)}`}</h3>
            <button type="button" id="cancel-tx-form" class="btn btn-quiet btn-sm">Cancel</button>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label for="tx-amount">Amount (PHP)</label>
              <input type="number" step="0.01" min="0.01" id="tx-amount" required value="${isEdit ? esc(editingTx.amount_php) : ''}" placeholder="0.00" />
            </div>
            <div class="field">
              <label for="tx-category">Category</label>
              <select id="tx-category">
                ${catsList.map((c) => `<option value="${esc(c)}" ${c === curCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="tx-method">Payment Method</label>
              <select id="tx-method">
                ${PAYMENT_METHODS.map((m) => `<option value="${esc(m)}" ${isEdit && editingTx.payment_method === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="tx-date">Date (Backdating Allowed)</label>
              <input type="date" id="tx-date" required max="${todayLocal()}" value="${isEdit ? esc(editingTx.tx_date) : todayLocal()}" />
            </div>
            <div class="field">
              <label for="tx-grouping">Grouping Mode</label>
              <select id="tx-grouping">
                <option value="None" ${curMode === 'None' ? 'selected' : ''}>Single / General</option>
                <option value="Litter" ${curMode === 'Litter' ? 'selected' : ''}>Litter Group (Group by cats)</option>
                <option value="Activity" ${curMode === 'Activity' ? 'selected' : ''}>Activity Group (Shared across selected cats)</option>
              </select>
            </div>
            <div class="field">
              <label for="tx-desc">Description</label>
              <input type="text" id="tx-desc" value="${isEdit ? esc(editingTx.description) : ''}" placeholder="Optional note (e.g., 24-pack wet pouches)" />
            </div>
          </div>

          <div id="grouping-extra" style="margin-top:16px;"></div>

          <div style="margin-top:20px; display:flex; gap:12px;">
            <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : `Save ${esc(txType)}`}</button>
          </div>
        </form>
      `;

      const groupingSelect = document.getElementById('tx-grouping');
      const amountInput = document.getElementById('tx-amount');
      const extraEl = document.getElementById('grouping-extra');

      function renderGroupingExtra() {
        const mode = groupingSelect.value;
        const amt = Number(amountInput.value || 0);
        if (mode === 'None') {
          extraEl.innerHTML = `
            <div class="form-grid">
              <div class="field">
                <label for="tx-litter-opt">Optional Litter Tag</label>
                <select id="tx-litter-opt">
                  <option value="">None</option>
                  ${litters.map((l) => `<option value="${l.id}" ${isEdit && editingTx.litter_id === l.id ? 'selected' : ''}>${esc(l.litter_name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="tx-cat-opt">Optional Specific Cat</label>
                <select id="tx-cat-opt">
                  <option value="">None</option>
                  ${cats.map((c) => `<option value="${c.id}" ${isEdit && editingTx.cat_id === c.id ? 'selected' : ''}>${esc(c.name)} (${esc(c.cat_code)})</option>`).join('')}
                </select>
              </div>
            </div>
          `;
        } else if (mode === 'Litter') {
          extraEl.innerHTML = `
            <div class="field">
              <label for="tx-litter-group">Select Litter (splits equally across all cats in this litter)</label>
              <select id="tx-litter-group" required>
                <option value="">Choose a litter...</option>
                ${litters.map((l) => `<option value="${l.id}" ${isEdit && editingTx.litter_id === l.id ? 'selected' : ''}>${esc(l.litter_name)} (${l.cats.length} cats)</option>`).join('')}
              </select>
            </div>
          `;
        } else {
          extraEl.innerHTML = `
            <div class="form-grid">
              <div class="field">
                <label for="tx-activity-label">Activity Label</label>
                <input type="text" id="tx-activity-label" value="${isEdit ? esc(editingTx.activity_label) : ''}" placeholder="e.g., Food or Potty Litter" />
              </div>
              <div class="field">
                <label>Equal Split Preview</label>
                <div id="split-preview" class="muted tabular" style="padding:9px 0;">Select cats below</div>
              </div>
              <div class="field full">
                <label>Select Cats for This Activity (Unlimited)</label>
                <div class="cat-checkbox-list">
                  ${cats.map((c) => `
                    <label class="cat-checkbox-item">
                      <input type="checkbox" class="activity-cat-cb" value="${c.id}" ${selectedCatIds.has(c.id) ? 'checked' : ''} />
                      <span>${esc(c.name)} (${esc(c.litter_name || c.status)})</span>
                    </label>
                  `).join('')}
                </div>
              </div>
            </div>
          `;

          const updatePreview = () => {
            const count = extraEl.querySelectorAll('.activity-cat-cb:checked').length;
            const prevEl = document.getElementById('split-preview');
            if (!prevEl) return;
            if (count === 0 || amt <= 0) {
              prevEl.textContent = count === 0 ? 'Select cats below' : 'Enter amount to preview split';
            } else {
              prevEl.textContent = `${formatPhp(amt / count)} per cat (${count} cats)`;
            }
          };
          extraEl.querySelectorAll('.activity-cat-cb').forEach((cb) => cb.addEventListener('change', updatePreview));
          updatePreview();
        }
      }

      groupingSelect.addEventListener('change', renderGroupingExtra);
      amountInput.addEventListener('input', () => {
        if (groupingSelect.value === 'Activity') renderGroupingExtra();
      });
      renderGroupingExtra();

      document.getElementById('cancel-tx-form').addEventListener('click', () => {
        activeDrawerType = null;
        editingTx = null;
        renderEntryDrawer();
      });

      document.getElementById('tx-entry-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const mode = groupingSelect.value;
        const payload = {
          tx_type: txType,
          amount_php: Number(amountInput.value),
          category: document.getElementById('tx-category').value,
          payment_method: document.getElementById('tx-method').value,
          tx_date: document.getElementById('tx-date').value,
          description: document.getElementById('tx-desc').value.trim(),
          grouping_mode: mode
        };

        if (mode === 'None') {
          const lit = document.getElementById('tx-litter-opt')?.value;
          const cat = document.getElementById('tx-cat-opt')?.value;
          payload.litter_id = lit ? Number(lit) : null;
          payload.cat_id = cat ? Number(cat) : null;
        } else if (mode === 'Litter') {
          const lit = document.getElementById('tx-litter-group')?.value;
          payload.litter_id = lit ? Number(lit) : null;
        } else {
          payload.activity_label = document.getElementById('tx-activity-label')?.value.trim() || payload.category;
          payload.cat_ids = [...extraEl.querySelectorAll('.activity-cat-cb:checked')].map((cb) => Number(cb.value));
        }

        try {
          if (isEdit) {
            await apiFetch(`/api/owner/finances/transactions/${editingTx.id}`, { method: 'PATCH', body: payload });
            feedback = { ok: true, msg: `Transaction #${editingTx.id} updated and logged in audit trail.` };
          } else {
            await apiFetch('/api/owner/finances/transactions', { method: 'POST', body: payload });
            feedback = { ok: true, msg: `${txType} of ${formatPhp(payload.amount_php)} recorded.` };
          }
          activeDrawerType = null;
          editingTx = null;
          await loadAndRender();
        } catch (err) {
          feedback = { ok: false, msg: err.message };
          await loadAndRender();
        }
      });
    }

    document.getElementById('btn-fast-income').addEventListener('click', () => {
      editingTx = null;
      activeDrawerType = 'Income';
      renderEntryDrawer();
    });
    document.getElementById('btn-fast-expense').addEventListener('click', () => {
      editingTx = null;
      activeDrawerType = 'Expense';
      renderEntryDrawer();
    });

    document.getElementById('toggle-void').addEventListener('click', async () => {
      showVoid = !showVoid;
      await loadAndRender();
    });
    document.getElementById('toggle-audit').addEventListener('click', async () => {
      showAudit = !showAudit;
      await loadAndRender();
    });

    root.querySelectorAll('.edit-tx-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.id);
        editingTx = (txData.transactions || []).find((t) => t.id === id) || null;
        activeDrawerType = null;
        renderEntryDrawer();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    root.querySelectorAll('.void-tx-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.id);
        const reason = window.prompt('Reason for voiding this transaction:', 'Entered in error');
        if (reason === null) return;
        try {
          await apiFetch(`/api/owner/finances/transactions/${id}`, {
            method: 'DELETE',
            body: { reason }
          });
          feedback = { ok: true, msg: `Transaction #${id} voided and recorded in audit history.` };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    root.querySelectorAll('.restore-tx-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.id);
        try {
          await apiFetch(`/api/owner/finances/transactions/${id}/restore`, { method: 'POST', body: {} });
          feedback = { ok: true, msg: `Transaction #${id} restored.` };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });

    renderEntryDrawer();
  }

  await loadAndRender();
}
