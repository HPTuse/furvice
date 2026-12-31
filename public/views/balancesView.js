import { apiFetch, esc, formatPhp, todayLocal } from '../api.js';
import { formatEditorialDate, mountEditorialCalendar, renderEditorialDateField } from '../calendarPicker.js';
import { showErrorNotice } from '../notice.js';
import { openPopup, savePopup } from '../popup.js';
import { UNASSIGNED, WALLET_ICONS, paymentName, walletIconSvg } from '../walletLooks.js';

// Finances > Reports > Account Balances:
// the money of each of the owner's accounts over time, then the wallets of the
// account being used.

const API = '/api/owner/finances';
const DAY = 86400000;
// Told apart by color-blind people too. An account always keeps its color.
const PERSON_COLORS = ['#C5522B', '#2F78B0', '#A8780A', '#8A4FB0', '#3E8E3A', '#B83A7A'];
const RECENT_TRANSFERS = 5;

export const BALANCE_RANGES = [
  ['all', 'All Dates'],
  ['7d', '7 Days'],
  ['30d', '30 Days'],
  ['month', 'This Month']
];

const dayNumber = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
const isoOfDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trim()}…` : text);
const shortDate = (iso) => formatEditorialDate(iso).replace(/, \d{4}$/, '');
const icon = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const TRANSFER_ICON = icon('<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>');
const EDIT_ICON = icon('<path d="M4 20h4L19 9l-4-4L4 16Z"/>');

function shortPeso(v) {
  const abs = Math.abs(v);
  const text = abs >= 1000 ? `${Number((abs / 1000).toFixed(1))}k` : String(Math.round(abs));
  return `${v < 0 ? '-' : ''}₱${text}`;
}

// Total at the end of a day: the last known total on or before it (null before the first one)
function totalOn(person, iso) {
  let total = null;
  for (const d of person.daily_totals) {
    if (d.date > iso) break;
    total = d.total_php;
  }
  return total;
}

const readPeople = (people) => people.map((p) => ({
  ...p,
  color: PERSON_COLORS[p.color_index] || '#7A6F64',
  total: p.daily_totals.at(-1)?.total_php ?? 0
}));

function renderPersonCards(shown) {
  const monthStart = `${todayLocal().slice(0, 7)}-01`;
  const beforeMonth = isoOfDay(dayNumber(monthStart) - 1);
  const thisMonth = (change) => (change === 0
    ? 'No change this month'
    : `<strong class="${change < 0 ? 'negative' : 'positive'}">${change < 0 ? '-' : '+'}${esc(formatPhp(Math.abs(change)))}</strong> this month`);
  const changeOf = (p) => p.total - (totalOn(p, beforeMonth) ?? 0);
  const cards = shown.map((p) => `
    <div class="bal-person" style="--person:${p.color}">
      <span class="bal-avatar" aria-hidden="true">${p.photo_path ? `<img src="${esc(p.photo_path)}" alt="" />` : esc(p.name[0].toUpperCase())}</span>
      <div class="rep-card-text">
        <div class="rep-card-label">${esc(p.name)}${p.is_me ? ' <span class="bal-you">In Use</span>' : ''}</div>
        <div class="rep-card-value ${p.total < 0 ? 'negative' : ''}">${esc(formatPhp(p.total))}</div>
        <div class="rep-card-sub"><span>${thisMonth(changeOf(p))}</span></div>
      </div>
    </div>
  `);
  if (shown.length > 1) {
    const total = shown.reduce((sum, p) => sum + p.total, 0);
    cards.push(`
      <div class="bal-person bal-together">
        <span class="bal-avatar" aria-hidden="true">${icon('<circle cx="9" cy="9" r="3.2"/><circle cx="17" cy="10" r="2.5"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M15 14.6a4.6 4.6 0 0 1 5.8 4.4"/>')}</span>
        <div class="rep-card-text">
          <div class="rep-card-label">Together</div>
          <div class="rep-card-value ${total < 0 ? 'negative' : ''}">${esc(formatPhp(total))}</div>
          <div class="rep-card-sub"><span>${thisMonth(shown.reduce((sum, p) => sum + changeOf(p), 0))}</span></div>
        </div>
      </div>
    `);
  }
  return `<div class="bal-people">${cards.join('')}</div>`;
}

function rangeStart(range, shown) {
  const today = todayLocal();
  const day = dayNumber(today);
  if (range === '7d') return day - 6;
  if (range === '30d') return day - 29;
  if (range === 'month') return Math.min(dayNumber(`${today.slice(0, 7)}-01`), day - 1);
  const firsts = shown.flatMap((p) => p.daily_totals.slice(0, 1).map((d) => dayNumber(d.date)));
  return Math.min(day - 6, ...firsts);
}

// The same numbers as the chart, on the days something changed
function renderChartTable(shown, start) {
  const dates = [...new Set(shown.flatMap((p) => p.daily_totals.map((d) => d.date)))]
    .filter((iso) => dayNumber(iso) >= start).sort().reverse();
  if (dates.length === 0) return '';
  return `
    <details class="bal-table">
      <summary>See the numbers as a table</summary>
      <div class="bal-table-scroll">
        <table>
          <thead><tr><th>Date</th>${shown.map((p) => `<th class="num-col">${esc(p.name)}</th>`).join('')}</tr></thead>
          <tbody>
            ${dates.map((iso) => `
              <tr><td>${esc(formatEditorialDate(iso))}</td>${shown.map((p) => {
                const total = totalOn(p, iso);
                return `<td class="num-col">${total === null ? '&mdash;' : esc(formatPhp(total))}</td>`;
              }).join('')}</tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </details>
  `;
}

function renderWallet(w) {
  if (w.key === UNASSIGNED) {
    return `
      <button type="button" class="bal-wallet bal-unassigned" id="bal-unassigned">
        <span class="bal-wallet-top">
          <span class="bal-wallet-icon">${walletIconSvg(w.icon)}</span>
          <h3>${esc(w.name)}</h3>
        </span>
        <span class="bal-wallet-value ${w.balance_php < 0 ? 'negative' : ''}">${esc(formatPhp(w.balance_php))}</span>
        <span class="bal-hint">This money has no wallet yet.</span>
        <span class="bal-btn">Choose Wallets</span>
      </button>
    `;
  }
  const custom = w.id !== null;
  const moved = w.moved_in_php || w.moved_out_php;
  return `
    <article class="bal-wallet">
      <div class="bal-wallet-top">
        <span class="bal-wallet-icon">${walletIconSvg(w.icon)}</span>
        <h3>${esc(w.name)}</h3>
      </div>
      <div class="bal-wallet-value ${w.balance_php < 0 ? 'negative' : ''}">${esc(formatPhp(w.balance_php))}</div>
      <dl class="bal-wallet-lines">
        <div><dt>Income</dt><dd>${esc(formatPhp(w.income_php))}</dd></div>
        <div><dt>Expenses</dt><dd>${esc(formatPhp(w.expense_php))}</dd></div>
        ${moved ? `
          <div><dt>Moved in</dt><dd>${esc(formatPhp(w.moved_in_php))}</dd></div>
          <div><dt>Moved out</dt><dd>${esc(formatPhp(w.moved_out_php))}</dd></div>
        ` : ''}
      </dl>
      <div class="bal-wallet-actions">
        <button type="button" class="bal-btn" data-transfer="${esc(w.key)}">${TRANSFER_ICON}Transfer</button>
        ${custom ? `<button type="button" class="bal-btn" data-edit-wallet="${w.id}" aria-label="Edit ${esc(w.name)}">${EDIT_ICON}Edit</button>` : ''}
      </div>
    </article>
  `;
}

const renderTransferRow = (t) => `
  <li>
    <span class="bal-move-icon">${TRANSFER_ICON}</span>
    <span class="bal-move-text">
      <strong>${esc(t.from_name)} <span aria-label="to">&rarr;</span> ${esc(t.to_name)}</strong>
      <span>${esc(formatEditorialDate(t.transfer_date))}${t.note ? ` &middot; ${esc(t.note)}` : ''}</span>
    </span>
    <strong class="bal-move-amount">${esc(formatPhp(t.amount_php))}</strong>
    <button type="button" class="bal-undo" data-undo="${t.id}">Undo</button>
  </li>
`;

export function renderBalancesSection({ balances, balanceRange, currentBalance }) {
  if (!balances) return '<div class="fin-empty-card"><p class="muted" style="margin:0;">The balances could not be loaded. Please refresh the page.</p></div>';
  const shown = readPeople(balances.people);
  const start = rangeStart(balanceRange, shown);
  const inUse = shown.find((p) => p.is_me);
  const { transfers } = balances;
  return `
    ${renderPersonCards(shown)}

    <section class="bal-chart-card">
      <div class="bal-head">
        <div>
          <h2 class="bal-title">Money Over Time</h2>
          <p class="bal-sub">Each account's total at the end of the day.</p>
        </div>
      </div>
      ${shown.length > 1 ? `
        <div class="bal-legend">${shown.map((p) => `<span><i style="background:${p.color}"></i>${esc(p.name)}</span>`).join('')}</div>
      ` : ''}
      <div class="bal-chart" id="bal-chart"></div>
      ${renderChartTable(shown, start)}
    </section>

    <section class="bal-wallets">
      <div class="bal-head">
        <div>
          <h2 class="bal-title">My Wallets</h2>
          <p class="bal-sub">Where the ${esc(formatPhp(currentBalance))} of ${esc(inUse.name)} is kept. Only you can see these.</p>
        </div>
        <div class="bal-head-btns">
          <button type="button" class="bal-btn bal-btn-lg" data-transfer="">${TRANSFER_ICON}Transfer Money</button>
          <button type="button" class="bud-new-btn bal-add-btn" id="bal-add-wallet">${icon('<path d="M12 3v18M3 12h18"/>')}Add Wallet</button>
        </div>
      </div>
      <div class="bal-wallet-grid">${balances.wallets.map(renderWallet).join('')}</div>
      <div class="bal-moves">
        <h3>Recent Transfers</h3>
        ${transfers.length ? `
          <ul>${transfers.slice(0, RECENT_TRANSFERS).map(renderTransferRow).join('')}</ul>
          ${transfers.length > RECENT_TRANSFERS ? `<button type="button" class="bal-btn" id="bal-all-moves">See All ${transfers.length} Transfers</button>` : ''}
        ` : '<p>No transfers yet. When you move money, like putting cash into GCash, it shows here. It is not counted as income or an expense.</p>'}
      </div>
    </section>
  `;
}

// ---- Chart -----------------------------------------------------------------
function niceStep(span) {
  const rough = span / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough);
}

// Drawn at the real width of the card, so the words stay readable on a phone
function mountChart(el, shown, range) {
  const today = dayNumber(todayLocal());
  const start = rangeStart(range, shown);
  const series = shown.map((p) => {
    const pts = [];
    for (let d = start; d <= today; d++) {
      const v = totalOn(p, isoOfDay(d));
      if (v !== null) pts.push({ d, v });
    }
    return { ...p, pts };
  }).filter((s) => s.pts.length > 0);
  if (series.length === 0) {
    el.innerHTML = '<p class="bal-empty">Nothing to show yet. Record an income or expense and the line starts here.</p>';
    return;
  }

  const values = series.flatMap((s) => s.pts.map((p) => p.v));
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const step = niceStep(Math.max(1000, high - low));
  const minV = Math.floor(low / step) * step;
  const maxV = Math.max(minV + step, Math.ceil(high / step) * step);
  let lastWidth = 0;

  const draw = () => {
    const W = Math.round(el.clientWidth);
    if (!W || W === lastWidth) return;
    lastWidth = W;
    const small = W < 560;
    const H = small ? 250 : 320;
    const pad = { l: small ? 48 : 58, r: small ? 82 : 128, t: 16, b: 32 };
    const x = (d) => pad.l + ((d - start) / (today - start)) * (W - pad.l - pad.r);
    const y = (v) => pad.t + ((maxV - v) / (maxV - minV)) * (H - pad.t - pad.b);

    const ticks = [];
    for (let i = 0; minV + i * step <= maxV + step / 100; i++) ticks.push(minV + i * step);
    const tickCount = Math.min(today - start, small ? 3 : 6);
    const days = [...new Set(Array.from({ length: tickCount + 1 }, (_, i) => Math.round(start + ((today - start) * i) / tickCount)))];

    // Names at the line ends, pushed apart when two lines finish close together
    const gap = small ? 18 : 36;
    const ends = series.map((s) => ({ s, y: y(s.pts.at(-1).v) })).sort((a, b) => a.y - b.y);
    ends.forEach((e, i) => { e.ly = i ? Math.max(e.y, ends[i - 1].ly + gap) : e.y; });
    const over = ends.at(-1).ly - (H - pad.b - 4);
    if (over > 0) ends.forEach((e) => { e.ly -= over; });

    el.innerHTML = `
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Line chart. ${series.map((s) => `${esc(s.name)}: ${esc(formatPhp(s.pts.at(-1).v))} today`).join('. ')}. Use the left and right arrow keys to read each day.">
        ${ticks.map((v) => `
          <line class="${v === 0 ? 'bal-zero' : 'bal-grid'}" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" />
          <text x="${pad.l - 10}" y="${y(v) + 4}" text-anchor="end">${esc(shortPeso(v))}</text>
        `).join('')}
        ${days.map((d, i) => `<text x="${x(d)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : 'middle'}">${d === today ? 'Today' : esc(shortDate(isoOfDay(d)))}</text>`).join('')}
        <line class="bal-cross" y1="${pad.t}" y2="${H - pad.b}" hidden />
        ${series.map((s) => `
          <path d="${s.pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)} ${y(p.v).toFixed(1)}`).join('')}" stroke="${s.color}" />
          <circle data-end="${s.id}" cx="${x(today)}" cy="${y(s.pts.at(-1).v)}" r="5" fill="${s.color}" />
        `).join('')}
        ${ends.map(({ s, ly }) => `
          <text class="bal-end" x="${W - pad.r + 13}" y="${ly + (small ? 4 : -2)}">${esc(shorten(s.name, small ? 9 : 15))}</text>
          ${small ? '' : `<text x="${W - pad.r + 13}" y="${ly + 14}">${esc(formatPhp(s.pts.at(-1).v))}</text>`}
        `).join('')}
      </svg>
      <div class="bal-tip" role="status" hidden></div>
    `;

    const svg = el.querySelector('svg');
    const tip = el.querySelector('.bal-tip');
    const cross = el.querySelector('.bal-cross');
    let day = today;
    const show = (d) => {
      day = Math.max(start, Math.min(today, d));
      cross.removeAttribute('hidden');
      cross.setAttribute('x1', x(day));
      cross.setAttribute('x2', x(day));
      const date = document.createElement('div');
      date.className = 'bal-tip-date';
      date.textContent = formatEditorialDate(isoOfDay(day));
      tip.replaceChildren(date);
      for (const s of series) {
        const point = s.pts.find((p) => p.d === day);
        const dot = svg.querySelector(`[data-end="${s.id}"]`);
        dot.toggleAttribute('hidden', !point);
        if (!point) continue;
        dot.setAttribute('cx', x(day));
        dot.setAttribute('cy', y(point.v));
        const row = document.createElement('div');
        const key = document.createElement('i');
        key.style.background = s.color;
        const value = document.createElement('strong');
        value.textContent = formatPhp(point.v);
        const name = document.createElement('span');
        name.textContent = s.name;
        row.append(key, value, name);
        tip.append(row);
      }
      tip.hidden = false;
      const left = x(day) + 14;
      tip.style.left = `${left + tip.offsetWidth > W ? Math.max(0, x(day) - 14 - tip.offsetWidth) : left}px`;
    };
    const hide = () => {
      show(today);
      cross.setAttribute('hidden', '');
      tip.hidden = true;
    };
    const fromPointer = (e) => {
      const px = e.clientX - svg.getBoundingClientRect().left;
      show(Math.round(start + ((px - pad.l) / (W - pad.l - pad.r)) * (today - start)));
    };
    svg.addEventListener('pointermove', fromPointer);
    svg.addEventListener('pointerdown', fromPointer);
    svg.addEventListener('pointerleave', hide);
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => {
      const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!move) return;
      e.preventDefault();
      show(tip.hidden ? today : day + move);
    });
  };

  draw();
  const watcher = new ResizeObserver(() => (el.isConnected ? draw() : watcher.disconnect()));
  watcher.observe(el);
}

// ---- Pop-ups ---------------------------------------------------------------
function openTransferForm({ slotEl, wallets: all, preferredKey, onChanged }) {
  const wallets = all.filter((w) => w.key !== UNASSIGNED);
  const byKey = (key) => wallets.find((w) => w.key === key);
  const richest = (list) => [...list].sort((a, b) => b.balance_php - a.balance_php)[0];
  const preferred = byKey(preferredKey);
  const others = wallets.filter((w) => w !== preferred);
  // A wallet with money sends it; an empty one receives it
  const from = preferred?.balance_php > 0 ? preferred : richest(others);
  const to = preferred && preferred !== from ? preferred : wallets.find((w) => w !== from);
  const options = (chosen, needsMoney) => wallets.map((w) => `
    <option value="${esc(w.key)}" ${w === chosen ? 'selected' : ''} ${needsMoney && w.balance_php <= 0 ? 'disabled' : ''}>${esc(w.name)} (${esc(formatPhp(w.balance_php))})</option>
  `).join('');

  if (from.balance_php <= 0) {
    openPopup(slotEl, 'Transfer Money', '<p style="margin:0;">None of your wallets has money to move yet. Record an income first.</p>');
    return;
  }
  const $ = openPopup(slotEl, 'Transfer Money', `
    <form id="transfer-form">
      <div class="form-grid">
        <div class="field"><label for="tr-from">From</label><select id="tr-from">${options(from, true)}</select></div>
        <div class="field"><label for="tr-to">To</label><select id="tr-to">${options(to, false)}</select></div>
        <div class="field">
          <label for="tr-amount">Amount (PHP) *</label>
          <input type="number" id="tr-amount" step="0.01" min="0.01" required placeholder="500" />
        </div>
        <div class="field"><label>Date</label>${renderEditorialDateField({ id: 'tr-date', value: todayLocal() })}</div>
        <div class="field full">
          <label for="tr-note">Note <span class="muted" style="font-weight:400;">(Optional)</span></label>
          <input type="text" id="tr-note" maxlength="120" placeholder="e.g., Cashed in at 7-Eleven" autocomplete="off" />
        </div>
      </div>
      <div class="bal-after" aria-live="polite"></div>
      <div class="bal-error"></div>
      <div class="bud-form-foot"><button type="submit" class="btn btn-primary">Transfer</button></div>
    </form>
  `);
  mountEditorialCalendar({ id: 'tr-date', maxIso: todayLocal() });

  const preview = () => {
    const a = byKey($('#tr-from').value);
    const b = byKey($('#tr-to').value);
    const amount = Number($('#tr-amount').value) || 0;
    const line = (w, after) => `<div><span>${esc(w.name)}</span><span>${esc(formatPhp(w.balance_php))} &rarr; <strong>${esc(formatPhp(after))}</strong></span></div>`;
    $('.bal-after').innerHTML = a === b
      ? '<p>Choose two different wallets.</p>'
      : amount > a.balance_php
        ? `<p>${esc(a.name)} only has ${esc(formatPhp(a.balance_php))}.</p>`
        : `${line(a, a.balance_php - amount)}${line(b, b.balance_php + amount)}`;
  };
  ['#tr-from', '#tr-to', '#tr-amount'].forEach((sel) => $(sel).addEventListener('input', preview));
  preview();
  $('#tr-amount').focus();

  $('#transfer-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const a = byKey($('#tr-from').value);
    const b = byKey($('#tr-to').value);
    const amount = Number($('#tr-amount').value);
    const body = {
      from_key: a.key,
      to_key: b.key,
      amount_php: amount,
      transfer_date: $('#tr-date').value,
      note: $('#tr-note').value.trim()
    };
    savePopup({
      slotEl,
      button: $('[type="submit"]'),
      request: () => apiFetch(`${API}/transfers`, { method: 'POST', body }),
      msg: `Moved ${formatPhp(amount)} from ${a.name} to ${b.name}.`,
      onChanged
    });
  });
}

function openWalletForm({ slotEl, wallet = null, onChanged }) {
  const url = `${API}/wallets${wallet ? `/${wallet.id}` : ''}`;
  const chosen = wallet?.icon || WALLET_ICONS[0].key;
  const $ = openPopup(slotEl, wallet ? 'Edit Wallet' : 'Add Wallet', `
    <form id="wallet-form">
      <div class="field">
        <label for="wl-name">Wallet Name *</label>
        <input type="text" id="wl-name" required maxlength="30" placeholder="e.g., Maya, BPI Savings, Piggy Bank" value="${esc(wallet?.name || '')}" autocomplete="off" />
      </div>
      <fieldset class="bal-types">
        <legend>Type</legend>
        ${WALLET_ICONS.map((t) => `
          <label><input type="radio" name="wl-icon" value="${t.key}" ${t.key === chosen ? 'checked' : ''} /><span>${walletIconSvg(t.key)}${esc(t.label)}</span></label>
        `).join('')}
      </fieldset>
      ${wallet ? '' : '<p class="bal-hint">It starts at ₱0.00. Put money in with a transfer, or choose it when you record an income or expense.</p>'}
      <div class="bal-error"></div>
      <div class="bud-form-foot">
        <button type="submit" class="btn btn-primary">${wallet ? 'Save Changes' : 'Add Wallet'}</button>
        ${wallet ? '<button type="button" id="wl-remove" class="btn btn-danger">Remove Wallet</button>' : ''}
      </div>
      ${wallet ? `
        <div class="bud-form-foot bud-confirm" id="wl-confirm" hidden>
          <span><strong>Remove this wallet?</strong> Your old transactions and transfers stay.</span>
          <span class="bud-confirm-btns">
            <button type="button" id="wl-keep" class="btn btn-quiet btn-sm">Keep It</button>
            <button type="button" id="wl-yes" class="btn btn-danger btn-sm">Yes, Remove</button>
          </span>
        </div>
      ` : ''}
    </form>
  `);
  $('#wl-name').focus();
  $('#wallet-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const body = { name: $('#wl-name').value.trim(), icon: $('[name="wl-icon"]:checked').value };
    savePopup({
      slotEl,
      button: $('[type="submit"]'),
      request: () => apiFetch(url, { method: wallet ? 'PATCH' : 'POST', body }),
      msg: wallet ? 'Wallet updated.' : `${body.name} was added to your wallets.`,
      onChanged
    });
  });
  if (!wallet) return;
  const confirming = (on) => {
    $('#wl-confirm').hidden = !on;
    $('#wl-remove').hidden = on;
    $(on ? '#wl-keep' : '#wl-remove').focus();
  };
  $('#wl-remove').addEventListener('click', () => {
    if (wallet.balance_php === 0) confirming(true);
    else showErrorNotice($('.bal-error'), `${wallet.name} still has ${formatPhp(wallet.balance_php)}. Bring it to ₱0.00 with a transfer first.`);
  });
  $('#wl-keep').addEventListener('click', () => confirming(false));
  $('#wl-yes').addEventListener('click', (e) => savePopup({
    slotEl,
    button: e.currentTarget,
    request: () => apiFetch(url, { method: 'DELETE' }),
    msg: `${wallet.name} was removed.`,
    onChanged
  }));
}

// Choose the wallet for records that have none yet. Money in "transactions" may
// be mixed: income and expenses, and reservation payments too.
export function openAssignForm({ slotEl, wallets, transactions, onChanged }) {
  const choices = wallets.filter((w) => w.key !== UNASSIGNED);
  const single = transactions.length === 1;
  const $ = openPopup(slotEl, single ? 'Choose a Wallet' : `Unassigned Records (${transactions.length})`, `
    <p class="bal-hint">${single ? 'Which wallet was used for this record?' : 'These records have no wallet yet. Tap a record to pick its wallet, or give all of them the same one.'}</p>
    ${single ? '' : `
      <form class="bal-assign-all">
        <label for="as-all">Put all of them in</label>
        <select id="as-all">${choices.map((w) => `<option value="${esc(paymentName(w))}">${esc(w.name)}</option>`).join('')}</select>
        <button type="submit" class="btn btn-primary btn-sm">Assign All</button>
      </form>
    `}
    <div class="bal-error"></div>
    <ul class="bal-assign-list">
      ${transactions.map((t) => `
        <li>
          <button type="button" class="bal-assign-row" data-tx="${t.id}" aria-expanded="${single}" ${single ? 'disabled' : ''}>
            <span><strong>${esc(t.category)}</strong><small>${esc(formatEditorialDate(t.tx_date))}${t.description ? ` &middot; ${esc(t.description)}` : ''}</small></span>
            <strong class="tabular ${t.tx_type === 'Income' ? 'positive' : 'negative'}">${t.tx_type === 'Income' ? '+' : '-'}${esc(formatPhp(t.amount_php))}</strong>
          </button>
          <div class="bal-assign-wallets" ${single ? '' : 'hidden'}>
            ${choices.map((w) => `<button type="button" class="bal-btn" data-wallet="${esc(paymentName(w))}">${walletIconSvg(w.icon)}${esc(w.name)}</button>`).join('')}
          </div>
        </li>
      `).join('')}
    </ul>
  `);
  const assign = (button, ids, name) => savePopup({
    slotEl,
    button,
    request: () => apiFetch(`${API}/assign-wallet`, { method: 'POST', body: { transaction_ids: ids, payment_method: name } }),
    msg: `${ids.length === 1 ? 'The record is' : `${ids.length} records are`} now in ${choices.find((w) => paymentName(w) === name).name}.`,
    onChanged
  });
  slotEl.querySelectorAll('.bal-assign-row').forEach((row) => {
    row.addEventListener('click', () => {
      const open = row.getAttribute('aria-expanded') !== 'true';
      slotEl.querySelectorAll('.bal-assign-row').forEach((other) => {
        other.setAttribute('aria-expanded', open && other === row);
        other.nextElementSibling.hidden = !(open && other === row);
      });
    });
    row.nextElementSibling.querySelectorAll('[data-wallet]').forEach((btn) => {
      btn.addEventListener('click', () => assign(btn, [Number(row.dataset.tx)], btn.dataset.wallet));
    });
  });
  $('.bal-assign-all')?.addEventListener('submit', (e) => {
    e.preventDefault();
    assign($('.bal-assign-all [type="submit"]'), transactions.map((t) => t.id), $('#as-all').value);
  });
}

function openUndo({ slotEl, transfer: t, onChanged }) {
  const $ = openPopup(slotEl, 'Undo Transfer', `
    <p class="bal-hint">This puts ${esc(formatPhp(t.amount_php))} back from <strong>${esc(t.to_name)}</strong> to <strong>${esc(t.from_name)}</strong> and removes the transfer.</p>
    <div class="bal-error"></div>
    <div class="bud-form-foot"><button type="button" class="btn btn-danger" id="undo-yes">Yes, Undo</button></div>
  `);
  $('#undo-yes').addEventListener('click', (e) => savePopup({
    slotEl,
    button: e.currentTarget,
    request: () => apiFetch(`${API}/transfers/${t.id}`, { method: 'DELETE' }),
    msg: 'Transfer undone.',
    onChanged
  }));
}

export function bindBalancesSection({ root, slotEl, balances, balanceRange, unassigned, onChanged }) {
  if (!balances) return;
  const { wallets, transfers } = balances;
  mountChart(root.querySelector('#bal-chart'), readPeople(balances.people), balanceRange);

  const bindUndo = (scope) => scope.querySelectorAll('[data-undo]').forEach((btn) => {
    btn.addEventListener('click', () => openUndo({ slotEl, transfer: transfers.find((t) => t.id === Number(btn.dataset.undo)), onChanged }));
  });
  bindUndo(root);
  root.querySelectorAll('[data-transfer]').forEach((btn) => {
    btn.addEventListener('click', () => openTransferForm({ slotEl, wallets, preferredKey: btn.dataset.transfer, onChanged }));
  });
  root.querySelectorAll('[data-edit-wallet]').forEach((btn) => {
    btn.addEventListener('click', () => openWalletForm({ slotEl, wallet: wallets.find((w) => w.id === Number(btn.dataset.editWallet)), onChanged }));
  });
  root.querySelector('#bal-add-wallet').addEventListener('click', () => openWalletForm({ slotEl, onChanged }));
  root.querySelector('#bal-unassigned')?.addEventListener('click', () => openAssignForm({ slotEl, wallets, transactions: unassigned, onChanged }));
  root.querySelector('#bal-all-moves')?.addEventListener('click', () => {
    openPopup(slotEl, 'All Transfers', `<div class="bal-moves bal-moves-all"><ul>${transfers.map(renderTransferRow).join('')}</ul></div>`);
    bindUndo(slotEl);
  });
}
