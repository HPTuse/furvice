import { esc, formatPhp, shortMonth } from './api.js';

// Checked for color-blind separation against the page background, in this order
const SLICE_COLORS = ['#AE5932', '#00929C', '#C08A1A', '#2F6DB0', '#728F2E', '#B0406A'];
const REST_COLOR = '#8A8580';
const UNASSIGNED_COLOR = '#CFCAC4';

/** The biggest six get their own color. Everything after that shares one gray slice. */
export function assignColors(items) {
  const colors = new Map();
  items.filter((i) => i.cat_id !== null).slice(0, SLICE_COLORS.length)
    .forEach((item, i) => colors.set(item.label, SLICE_COLORS[i]));
  return colors;
}

function colorOf(item, colors) {
  if (item.cat_id === null) return UNASSIGNED_COLOR;
  return colors.get(item.label) || REST_COLOR;
}

function percent(part, total) {
  const pct = (part / total) * 100;
  return pct > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
}

/** A donut with a ruled list beside it that doubles as its legend and table. */
export function renderDonut(container, { items, total, colors, emptyText }) {
  if (items.length === 0 || total <= 0) {
    container.innerHTML = `<p class="muted">${esc(emptyText)}</p>`;
    return;
  }

  const slices = [];
  items.forEach((item, index) => {
    const color = colorOf(item, colors);
    const rest = color === REST_COLOR ? slices.find((s) => s.color === REST_COLOR) : null;
    if (rest) {
      rest.value += item.total_php;
      rest.rows.push(index);
      rest.label = 'All others';
    } else {
      slices.push({ label: item.label, value: item.total_php, color, rows: [index] });
    }
  });

  const radius = 78;
  const around = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 2 : 0;
  let start = 0;
  const arcs = slices.map((s, i) => {
    const length = (s.value / total) * around;
    const arc = `<circle class="donut-slice" data-slice="${i}" r="${radius}" cx="100" cy="100" stroke="${s.color}"
      stroke-dasharray="${Math.max(length - gap, 1).toFixed(2)} ${around.toFixed(2)}" stroke-dashoffset="${(-start).toFixed(2)}" />`;
    start += length;
    return arc;
  }).join('');

  container.innerHTML = `
    <div class="donut-layout">
      <div class="donut">
        <svg viewBox="0 0 200 200" role="img" aria-label="Donut chart of expenses, total ${esc(formatPhp(total))}. The list beside it has every amount.">
          <g transform="rotate(-90 100 100)">${arcs}</g>
        </svg>
        <div class="donut-center" aria-hidden="true">
          <span data-center-label></span>
          <strong class="tabular" data-center-value></strong>
          <span class="tabular" data-center-share></span>
        </div>
      </div>
      <ul class="donut-list">
        ${items.map((item, i) => `
          <li data-row="${i}">
            <span class="color-key" style="background:${colorOf(item, colors)}"></span>
            <span class="donut-name">${esc(item.label)}</span>
            <span class="tabular">${esc(formatPhp(item.total_php))}</span>
            <span class="tabular muted">${percent(item.total_php, total)}</span>
          </li>
        `).join('')}
      </ul>
    </div>
  `;

  const setCenter = (label, value, share) => {
    container.querySelector('[data-center-label]').textContent = label;
    container.querySelector('[data-center-value]').textContent = formatPhp(value);
    container.querySelector('[data-center-share]').textContent = share;
  };
  const highlight = (sliceIndex, label, value) => {
    const active = sliceIndex !== null;
    container.querySelectorAll('[data-slice]').forEach((el) => {
      el.classList.toggle('dim', active && Number(el.dataset.slice) !== sliceIndex);
    });
    container.querySelectorAll('[data-row]').forEach((el) => {
      el.classList.toggle('active', active && slices[sliceIndex].rows.includes(Number(el.dataset.row)));
    });
    if (active) setCenter(label, value, percent(value, total));
    else setCenter('Total', total, '');
  };

  container.querySelectorAll('[data-slice]').forEach((el) => {
    const i = Number(el.dataset.slice);
    el.addEventListener('pointerenter', () => highlight(i, slices[i].label, slices[i].value));
    el.addEventListener('pointerleave', () => highlight(null));
  });
  container.querySelectorAll('[data-row]').forEach((el) => {
    const i = Number(el.dataset.row);
    const sliceIndex = slices.findIndex((s) => s.rows.includes(i));
    el.addEventListener('pointerenter', () => highlight(sliceIndex, items[i].label, items[i].total_php));
    el.addEventListener('pointerleave', () => highlight(null));
  });
  highlight(null);
}

// Rounds the top of the scale up to 1, 2, 2.5 or 5 times a power of ten
function niceStep(max, steps) {
  const raw = max / steps;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].find((n) => n * power >= raw) * power;
}

function shortPhp(value) {
  if (value >= 1e6) return `₱${Number((value / 1e6).toFixed(2))}M`;
  return value >= 1000 ? `₱${Number((value / 1000).toFixed(1))}k` : `₱${value}`;
}

/** Six months of income beside expenses. Each month is one button. */
export function renderMonthChart(container, months, onSelect) {
  const biggest = Math.max(...months.map((m) => Math.max(m.income, m.expense))) || 1000;
  const step = niceStep(biggest, 4);
  const steps = Math.ceil(biggest / step);
  const top = step * steps;
  const height = (value) => (value > 0 ? `max(2px, ${((value / top) * 100).toFixed(2)}%)` : '0');

  container.innerHTML = `
    <div class="month-legend">
      <span><span class="color-key key-income"></span>Income</span>
      <span><span class="color-key key-expense"></span>Expenses</span>
    </div>
    <div class="month-chart">
      <div class="month-scale tabular" aria-hidden="true">
        ${Array.from({ length: steps + 1 }, (_, i) => `<span style="bottom:${(i / steps) * 100}%">${shortPhp(step * i)}</span>`).join('')}
      </div>
      <div class="month-plot">
        <div class="month-lines" aria-hidden="true">
          ${Array.from({ length: steps + 1 }, (_, i) => `<span style="bottom:${(i / steps) * 100}%"></span>`).join('')}
        </div>
        ${months.map((m) => `
          <button type="button" class="month" data-month="${m.month}"
            aria-label="${shortMonth(m.month)} ${m.month.slice(0, 4)}: income ${esc(formatPhp(m.income))}, expenses ${esc(formatPhp(m.expense))}. Show expense breakdown.">
            <span class="month-bars">
              <span class="month-bar key-income" style="height:${height(m.income)}"></span>
              <span class="month-bar key-expense" style="height:${height(m.expense)}"></span>
            </span>
            <span class="month-name">${shortMonth(m.month)}</span>
            <span class="month-tip tabular" aria-hidden="true">
              <span>Income <b>${esc(formatPhp(m.income))}</b></span>
              <span>Expenses <b>${esc(formatPhp(m.expense))}</b></span>
              <span>Left over <b>${esc(formatPhp(m.net_profit))}</b></span>
            </span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
  container.querySelectorAll('.month').forEach((btn) => {
    btn.addEventListener('click', () => onSelect(btn.dataset.month));
  });
}
