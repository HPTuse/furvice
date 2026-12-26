import { apiFetch, esc, formatDate, formatPhp } from '../api.js';
import { assignColors, renderDonut, renderMonthChart } from '../charts.js';
import { openEntryPopup } from '../entryPopup.js';
import { openHistoryPopup } from '../historyPopup.js';
import { icon } from '../icons.js';
import { openLayer, toast } from '../layers.js';

const VIEWS = [
  { key: 'by_category', label: 'By Category' },
  { key: 'by_cat', label: 'By Cat' }
];

/** Donut plus the By Category / By Cat choice, used on the page and in the monthly pop-up. */
function mountStructure(container, { structure, colors, emptyText, view = 'by_category', onView = () => {} }) {
  container.innerHTML = `
    <div class="tab-row" role="group" aria-label="Divide expenses">
      ${VIEWS.map((v) => `<button type="button" data-view="${v.key}">${v.label}</button>`).join('')}
    </div>
    <div data-chart></div>
  `;
  const show = (key) => {
    container.querySelectorAll('[data-view]').forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.view === key)));
    renderDonut(container.querySelector('[data-chart]'), {
      items: structure[key],
      total: structure.total_php,
      colors: colors[key],
      emptyText
    });
    onView(key);
  };
  container.querySelectorAll('[data-view]').forEach((btn) => btn.addEventListener('click', () => show(btn.dataset.view)));
  show(view);
}

export async function renderOwnerFinances({ root, isStale }) {
  let view = 'by_category';

  async function load() {
    const s = await apiFetch('/api/owner/finances/summary');
    if (isStale()) return;
    const structure = s.expense_structure;
    // Shared with the monthly pop-up so a category keeps its color everywhere
    const colors = { by_category: assignColors(structure.by_category), by_cat: assignColors(structure.by_cat) };
    const money = (value) => `<span class="${value < 0 ? 'negative' : ''}">${esc(formatPhp(value))}</span>`;

    root.innerHTML = `
      <div class="container finances">
        <section class="balance">
          <h1>Current Available Balance</h1>
          <p class="balance-figure tabular">${money(s.current_balance_php)}</p>
          <p class="muted tabular">${esc(formatPhp(s.total_income_php))} total income, ${esc(formatPhp(s.total_expense_php))} total expenses</p>
        </section>

        <section class="finance-section">
          <h2>Expenses Structure</h2>
          <div id="structure"></div>
        </section>

        <section class="finance-section">
          <h2>Profits</h2>
          <dl class="profits">
            <div><dt>Today</dt><dd class="tabular">${money(s.profits.today)}</dd></div>
            <div><dt>Last 7 Days</dt><dd class="tabular">${money(s.profits.last_7_days)}</dd></div>
            <div><dt>Last 30 Days</dt><dd class="tabular">${money(s.profits.last_30_days)}</dd></div>
          </dl>
        </section>

        <section class="finance-section">
          <h2>Month-over-Month Cash Flow</h2>
          <p class="muted">Choose a month to see where the money went.</p>
          <div id="months"></div>
        </section>

        <section class="finance-section finance-history">
          <button type="button" class="btn btn-outline" id="show-history">Show Transaction History</button>
        </section>
      </div>
      <button type="button" class="fab" id="add-entry" aria-label="Record income or expense" title="Record income or expense">${icon('plus')}</button>
    `;

    mountStructure(document.getElementById('structure'), {
      structure,
      colors,
      emptyText: 'No expenses recorded yet. Use the + button to add the first one.',
      view,
      onView: (key) => { view = key; }
    });
    renderMonthChart(document.getElementById('months'), s.month_over_month, async (month) => {
      const layer = openLayer({ title: `Expense Breakdown, ${formatDate(month)}`, className: 'layer-wide', body: '<p class="muted">Loading...</p>' });
      const data = await apiFetch(`/api/owner/finances/breakdown?month=${month}`);
      if (layer.isOpen) mountStructure(layer.body, { structure: data, colors, emptyText: 'No expenses were recorded in this month.' });
    });

    document.getElementById('add-entry').addEventListener('click', () => {
      openEntryPopup({
        onSaved: (message) => {
          if (message) toast(message);
          load();
        }
      });
    });
    document.getElementById('show-history').addEventListener('click', () => openHistoryPopup({ onChanged: load }));
  }

  await load();
}
