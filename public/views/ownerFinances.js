import { apiFetch, breedLabel, esc, formatPhp, statusKey, todayLocal } from '../api.js';
import { catIconSrc } from '../catIcons.js';
import { bindNotice, renderNotice, showErrorNotice } from '../notice.js';
import { showReceiptAnimation } from '../receipt.js';
import { openPopup } from '../popup.js';
import { CALENDAR_ICONS, getTypeMeta, groupEventsByDate, isoDate, renderEventItem } from '../reminderEvents.js';
import { BUILT_IN_WALLETS, UNASSIGNED, walletIconSvg } from '../walletLooks.js';
import { bindBalancesSection, openAssignForm } from './balancesView.js';
import {
  closeFloatingCalculator,
  mountFloatingCalculator,
  bindBudgetsSection,
  bindGoalsSection,
  renderBudgetsSection,
  renderGoalsSection,
  renderReportsSection
} from './financeModules.js';

const INCOME_CATS = ['Reservation Fee', 'Full Payment', 'Installment', 'Other Income'];
const EXPENSE_CATS = [
  'Food - Wet', 'Food - Dry', 'Food - Treats', 'Potty Litter', 'Vet Care',
  'Cleaning Supplies', 'Grooming Items', 'Registration Papers', 'Buyer Freebies',
  'Refund', 'Other Expense'
];
const GONE_STATUSES = new Set(['Rehomed', 'Passed Away']); // cats that no longer cost money
const PAYMENT_METHODS = BUILT_IN_WALLETS.map((w) => w.key);
const SHARED_ACTIVE_CATS = new Set(['Food - Wet', 'Food - Dry', 'Food - Treats', 'Potty Litter', 'Grooming Items']);
const DEFAULT_EXPENSE_PRESETS = [
  { id: 'preset-wet', label: 'Wet Food', tx_type: 'Expense', category: 'Food - Wet', amount_php: 1200, payment_method: 'GCash', mode: 'Activity', desc: 'Wet food pouches', activity_label: 'Wet Food' },
  { id: 'preset-litter', label: 'Potty Litter', tx_type: 'Expense', category: 'Potty Litter', amount_php: 850, payment_method: 'GCash', mode: 'Activity', desc: 'Litter sand refill', activity_label: 'Potty Litter' },
  { id: 'preset-vet', label: 'Vet Booster', tx_type: 'Expense', category: 'Vet Care', amount_php: 1500, payment_method: 'Cash', mode: 'None', desc: 'Vet clinic visit / vaccines', activity_label: '' }
];
const VOID_REASONS = ['Entered in error', 'Duplicate entry', 'Wrong amount', 'Cancelled purchase'];
const CUSTOM_PRESETS_KEY = 'furvice_expense_presets_v2';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CAL_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function formatDisplayDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${SHORT_MONTHS[m - 1]} ${d}, ${y}`;
}

function animateNumber(el, fromVal, toVal, durationMs = 440) {
  if (!el || !Number.isFinite(toVal)) return;
  if (!Number.isFinite(fromVal) || fromVal === toVal) {
    el.textContent = formatPhp(toVal);
    return;
  }
  const start = performance.now();
  function tick(now) {
    const p = Math.min(1, (now - start) / durationMs);
    const eased = 1 - Math.pow(1 - p, 3);
    const cur = fromVal + (toVal - fromVal) * eased;
    el.textContent = formatPhp(cur);
    if (p < 1) window.requestAnimationFrame(tick);
    else el.textContent = formatPhp(toVal);
  }
  window.requestAnimationFrame(tick);
}

const LEDGER_CELL_CLASSES = ['ledger-date', '', '', '', 'num-col', '']; // of the six Transactions columns

function animateEntrance(el, { y = 10, scale = 1, duration = 240, delay = 0 } = {}) {
  if (!el || typeof el.animate !== 'function') return;
  el.animate(
    [
      { opacity: 0, transform: `translateY(${y}px) scale(${scale})` },
      { opacity: 1, transform: 'translateY(0px) scale(1)' }
    ],
    { duration, delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
  );
}

function mountAnimatedCalendar({ triggerBtn, displayEl, hiddenInput, popoverEl, maxIso }) {
  if (!triggerBtn || !hiddenInput || !popoverEl) return;
  let open = false;
  let pickerView = 'days'; // 'days' | 'months'
  const maxDate = maxIso || todayLocal();
  const maxYear = Number(maxDate.slice(0, 4));
  const maxMonth = Number(maxDate.slice(5, 7));
  const initialIso = hiddenInput.value || todayLocal();
  let [viewYear, viewMonth] = initialIso.split('-').map(Number);

  function renderCalendar(slideDir = 0) {
    const selectedIso = hiddenInput.value || todayLocal();
    const today = todayLocal();

    if (pickerView === 'months') {
      const years = [];
      for (let y = maxYear; y >= maxYear - 5; y--) years.push(y);

      popoverEl.innerHTML = `
        <div class="fcal-head">
          <button type="button" class="fcal-nav" id="fcal-back-days" aria-label="Back to days">&lsaquo;</button>
          <div class="fcal-month-label">Jump to Month / Year</div>
          <span style="width:30px;"></span>
        </div>
        <div class="fcal-year-pills">
          ${years.map((y) => `
            <button type="button" class="fcal-year-pill ${y === viewYear ? 'is-selected' : ''}" data-yr="${y}">${y}</button>
          `).join('')}
        </div>
        <div class="fcal-month-grid" id="fcal-grid-body">
          ${SHORT_MONTHS.map((mName, idx) => {
            const mNum = idx + 1;
            const disabled = viewYear > maxYear || (viewYear === maxYear && mNum > maxMonth);
            return `
              <button type="button" class="fcal-month-btn ${mNum === viewMonth ? 'is-selected' : ''}" data-mo="${mNum}" ${disabled ? 'disabled' : ''}>${mName}</button>
            `;
          }).join('')}
        </div>
        <div class="fcal-foot">
          <button type="button" class="fcal-today-btn" id="fcal-jump-today">Jump to Today</button>
        </div>
      `;

      const gridBody = popoverEl.querySelector('#fcal-grid-body');
      animateEntrance(gridBody, { y: 6, duration: 180 });

      popoverEl.querySelector('#fcal-back-days').addEventListener('click', (e) => {
        e.stopPropagation();
        pickerView = 'days';
        renderCalendar(0);
      });
      popoverEl.querySelectorAll('.fcal-year-pill').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          viewYear = Number(btn.dataset.yr);
          if (viewYear === maxYear && viewMonth > maxMonth) viewMonth = maxMonth;
          renderCalendar(0);
        });
      });
      popoverEl.querySelectorAll('.fcal-month-btn:not(:disabled)').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          viewMonth = Number(btn.dataset.mo);
          pickerView = 'days';
          renderCalendar(1);
        });
      });
      popoverEl.querySelector('#fcal-jump-today').addEventListener('click', (e) => {
        e.stopPropagation();
        const t = todayLocal();
        hiddenInput.value = t;
        if (displayEl) displayEl.textContent = formatDisplayDate(t);
        closeCal();
      });
      return;
    }

    const firstDow = new Date(viewYear, viewMonth - 1, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells = [];
    for (let i = 0; i < firstDow; i++) {
      cells.push('<span class="fcal-empty"></span>');
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isFuture = iso > maxDate;
      const isSelected = iso === selectedIso;
      const isToday = iso === today;
      cells.push(`
        <button
          type="button"
          class="fcal-day ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}"
          data-iso="${iso}"
          ${isFuture ? 'disabled' : ''}
        >${day}</button>
      `);
    }

    const canGoNext = `${viewYear}-${String(viewMonth).padStart(2, '0')}` < maxDate.slice(0, 7);

    popoverEl.innerHTML = `
      <div class="fcal-head">
        <button type="button" class="fcal-nav" id="fcal-prev" aria-label="Previous month">&lsaquo;</button>
        <button type="button" class="fcal-month-switch" id="fcal-open-months" title="Jump to any month or year">
          <span>${FULL_MONTHS[viewMonth - 1]} ${viewYear}</span>
          <span class="fcal-caret">&#9662;</span>
        </button>
        <button type="button" class="fcal-nav" id="fcal-next" aria-label="Next month" ${canGoNext ? '' : 'disabled'}>&rsaquo;</button>
      </div>
      <div class="fcal-weekdays">
        ${CAL_DAYS.map((d) => `<span>${d}</span>`).join('')}
      </div>
      <div class="fcal-grid" id="fcal-grid-body">
        ${cells.join('')}
      </div>
      <div class="fcal-foot">
        <button type="button" class="fcal-today-btn" id="fcal-jump-today">Jump to Today</button>
      </div>
    `;

    const gridBody = popoverEl.querySelector('#fcal-grid-body');
    if (gridBody && slideDir !== 0 && typeof gridBody.animate === 'function') {
      gridBody.animate(
        [
          { opacity: 0, transform: `translateX(${slideDir * 22}px)` },
          { opacity: 1, transform: 'translateX(0px)' }
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }

    popoverEl.querySelector('#fcal-open-months').addEventListener('click', (e) => {
      e.stopPropagation();
      pickerView = 'months';
      renderCalendar(0);
    });
    popoverEl.querySelector('#fcal-prev').addEventListener('click', (e) => {
      e.stopPropagation();
      viewMonth -= 1;
      if (viewMonth < 1) { viewMonth = 12; viewYear -= 1; }
      renderCalendar(-1);
    });
    const nextBtn = popoverEl.querySelector('#fcal-next');
    if (nextBtn) {
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canGoNext) return;
        viewMonth += 1;
        if (viewMonth > 12) { viewMonth = 1; viewYear += 1; }
        renderCalendar(1);
      });
    }
    popoverEl.querySelector('#fcal-jump-today').addEventListener('click', (e) => {
      e.stopPropagation();
      const t = todayLocal();
      hiddenInput.value = t;
      if (displayEl) displayEl.textContent = formatDisplayDate(t);
      const [ty, tm] = t.split('-').map(Number);
      viewYear = ty;
      viewMonth = tm;
      closeCal();
    });
    popoverEl.querySelectorAll('.fcal-day:not(:disabled)').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const iso = btn.dataset.iso;
        hiddenInput.value = iso;
        if (displayEl) displayEl.textContent = formatDisplayDate(iso);
        if (typeof btn.animate === 'function') {
          btn.animate([{ transform: 'scale(0.84)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 180 });
        }
        closeCal();
      });
    });
  }

  function openCal() {
    if (open) return;
    open = true;
    pickerView = 'days';
    const cur = hiddenInput.value || todayLocal();
    const [cy, cm] = cur.split('-').map(Number);
    viewYear = cy;
    viewMonth = cm;
    popoverEl.style.display = 'block';
    triggerBtn.setAttribute('aria-expanded', 'true');
    renderCalendar(0);
    animateEntrance(popoverEl, { y: -6, scale: 0.97, duration: 200 });
  }

  function closeCal() {
    if (!open) return;
    open = false;
    popoverEl.style.display = 'none';
    triggerBtn.setAttribute('aria-expanded', 'false');
  }

  triggerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (open) closeCal();
    else openCal();
  });

  const onOutside = (e) => {
    if (!document.body.contains(popoverEl)) {
      document.removeEventListener('click', onOutside);
      return;
    }
    if (!popoverEl.contains(e.target) && !triggerBtn.contains(e.target)) {
      closeCal();
    }
  };
  document.addEventListener('click', onOutside);
}

function loadPresets() {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return DEFAULT_EXPENSE_PRESETS.map((p) => ({ ...p }));
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_EXPENSE_PRESETS.map((p) => ({ ...p }));
  } catch {
    return DEFAULT_EXPENSE_PRESETS.map((p) => ({ ...p }));
  }
}

function savePresets(list) {
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // ignore storage errors
  }
}

function shiftDateLocal(isoDate, deltaDays) {
  const [y, m, d] = (isoDate || todayLocal()).split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function evaluateAmountExpr(raw) {
  const cleaned = String(raw || '')
    .replace(/,/g, '')
    .replace(/[×xX]/g, '*')
    .replace(/÷/g, '/')
    .replace(/\s+/g, '');
  if (!cleaned || !/^[0-9.+*/()-]+$/.test(cleaned)) return NaN;

  let pos = 0;
  function parseExpr() {
    let left = parseTerm();
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseTerm() {
    let left = parseFactor();
    while (pos < cleaned.length && (cleaned[pos] === '*' || cleaned[pos] === '/')) {
      const op = cleaned[pos++];
      const right = parseFactor();
      if (op === '/' && right === 0) return NaN;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }
  function parseFactor() {
    if (cleaned[pos] === '+') { pos++; return parseFactor(); }
    if (cleaned[pos] === '-') { pos++; return -parseFactor(); }
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpr();
      if (cleaned[pos] !== ')') return NaN;
      pos++;
      return val;
    }
    const start = pos;
    let dots = 0;
    while (pos < cleaned.length && ((cleaned[pos] >= '0' && cleaned[pos] <= '9') || cleaned[pos] === '.')) {
      if (cleaned[pos] === '.') dots++;
      pos++;
    }
    if (start === pos || dots > 1) return NaN;
    return Number(cleaned.slice(start, pos));
  }

  const res = parseExpr();
  if (pos !== cleaned.length || !Number.isFinite(res)) return NaN;
  return Math.round(res * 100) / 100;
}

function hasMathOperator(raw) {
  return /[+\-*/×xX÷]/.test(String(raw || '').trim());
}

function formatMonthTick(ym) {
  const m = Number(String(ym || '').split('-')[1]);
  return m >= 1 && m <= 12 ? SHORT_MONTHS[m - 1] : ym;
}

function formatCompactPhp(val) {
  const n = Number(val || 0);
  if (n === 0) return '₱0';
  if (Math.abs(n) >= 1000) {
    const k = n / 1000;
    return `₱${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `₱${Math.round(n)}`;
}

const SHORT_CAT_LABELS = {
  'Food - Wet': 'Wet Food',
  'Food - Dry': 'Dry Food',
  'Food - Treats': 'Treats',
  'Potty Litter': 'Litter',
  'Vet Care': 'Vet Care',
  'Cleaning Supplies': 'Cleaning',
  'Grooming Items': 'Grooming',
  'Registration Papers': 'Papers',
  'Buyer Freebies': 'Freebies',
  'Refund': 'Refund',
  'Other Expense': 'Other',
  'Reservation Fee': 'Reservation',
  'Full Payment': 'Full Pay',
  'Installment': 'Installment',
  'Other Income': 'Other'
};

function renderCategoryIcon(cat) {
  switch (cat) {
    case 'Food - Wet':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13h16a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7Z" /><path d="M8 9c0-1.5 1-2.5 1-4" /><path d="M12 9c0-1.5 1-2.5 1-4" /><path d="M16 9c0-1.5 1-2.5 1-4" /></svg>`;
    case 'Food - Dry':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l-1 13H7L6 7Z" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><circle cx="12" cy="13.5" r="2" /></svg>`;
    case 'Food - Treats':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 12c-2.5-3.5-6.5-4.5-10-2-1.5 1-2.5 2-4 2 1.5 0 2.5 1 4 2 3.5 2.5 7.5 1.5 10-2Z" /><path d="M18 12l3-3v6l-3-3Z" /><circle cx="10" cy="11.5" r=".7" fill="currentColor" /></svg>`;
    case 'Potty Litter':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h18l-2 7H5l-2-7Z" /><circle cx="9" cy="8" r="1" fill="currentColor" /><circle cx="13" cy="6.5" r="1" fill="currentColor" /><circle cx="16" cy="9" r="1" fill="currentColor" /></svg>`;
    case 'Vet Care':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M12 9v6" /><path d="M9 12h6" /></svg>`;
    case 'Cleaning Supplies':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z" /><path d="M18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8L18 16Z" /></svg>`;
    case 'Grooming Items':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="7" r="2.5" /><circle cx="6" cy="17" r="2.5" /><path d="M20 5 8.2 15.2" /><path d="M14.5 14.5 20 19" /><path d="M8.2 8.8 12 12" /></svg>`;
    case 'Registration Papers':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" /><path d="M14 3v5h5" /><path d="M9 13h6" /><path d="M9 17h4" /></svg>`;
    case 'Buyer Freebies':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13" /><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" /></svg>`;
    case 'Refund':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h11a5 5 0 1 1 0 10h-2" /><path d="m7 6-4 4 4 4" /></svg>`;
    case 'Reservation Fee':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4" /><path d="M8 2v4" /><path d="m9 14 2 2 4-4" /></svg>`;
    case 'Full Payment':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="m8.5 12.5 2.5 2.5 4.5-5" /></svg>`;
    case 'Installment':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="5" /><path d="M15 7a5 5 0 0 1 0 10" /></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3" /><circle cx="5" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></svg>`;
  }
}

function renderAllocIcon(mode) {
  if (mode === 'Litter') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 4l9 6.5" /><path d="M5 9.5V19h14V9.5" /><circle cx="12" cy="14" r="2" /></svg>`;
  }
  if (mode === 'Activity') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="3" /><circle cx="16.5" cy="10" r="2.5" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M14.5 19a4.5 4.5 0 0 1 6-4.2" /></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M9 12h6" /></svg>`;
}

function renderMethodIcon(method, walletIcon = '') {
  if (walletIcon) return walletIconSvg(walletIcon);
  if (method === UNASSIGNED) return walletIconSvg('unassigned');
  if (method === 'GCash') {
    return `<svg class="pm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M12 18h.01" /></svg>`;
  }
  if (method === 'Bank Transfer') {
    return `<svg class="pm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10h18" /><path d="M5 10v8" /><path d="M9.5 10v8" /><path d="M14.5 10v8" /><path d="M19 10v8" /><path d="M3 20h18" /><path d="M12 3 3 8h18Z" /></svg>`;
  }
  return `<svg class="pm-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01" /><path d="M18 12h.01" /></svg>`;
}

// With a transaction id, an unassigned badge can be clicked to choose a wallet
function renderMethodBadge(method, walletIcon = '', txId = null) {
  if (method === UNASSIGNED && txId) {
    return `<button type="button" class="pm-badge pm-bank pm-assign" data-wallet="unassigned" data-assign-tx="${txId}" title="Choose a wallet">${renderMethodIcon(method)}<span>${UNASSIGNED}</span></button>`;
  }
  const cls = walletIcon || method === UNASSIGNED ? 'pm-bank' : method === 'GCash' ? 'pm-gcash' : method === 'Bank Transfer' ? 'pm-bank' : 'pm-cash';
  const icon = method === UNASSIGNED ? 'unassigned' : walletIcon || BUILT_IN_WALLETS.find((w) => w.key === method)?.icon || 'cash';
  return `<span class="pm-badge ${cls}" data-wallet="${esc(icon)}">${renderMethodIcon(method, walletIcon)}<span>${esc(method)}</span></span>`;
}

function formatAuditJson(raw) {
  if (!raw) return '—';
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return esc(raw);
    const parts = [];
    if (obj.tx_type || obj.category) parts.push(`${obj.tx_type || ''} ${obj.category || ''}`.trim());
    if (obj.amount_php !== undefined) parts.push(formatPhp(obj.amount_php));
    if (obj.payment_method) parts.push(obj.payment_method);
    if (obj.tx_date) parts.push(obj.tx_date);
    if (obj.description) parts.push(`"${obj.description}"`);
    if (obj.void_reason) parts.push(`Reason: ${obj.void_reason}`);
    return esc(parts.length ? parts.join(' · ') : raw);
  } catch {
    return esc(raw);
  }
}

function buildWeeklyBuckets(transactions) {
  const today = todayLocal();
  const active = (transactions || []).filter((t) => !t.is_void);
  const buckets = [];
  for (let i = 6; i >= 0; i--) {
    const iso = shiftDateLocal(today, -i);
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const dayLabel = i === 0 ? 'Today' : `${SHORT_DAYS[dt.getDay()]} ${d}`;
    let income = 0;
    let expense = 0;
    for (const t of active) {
      if (t.tx_date === iso) {
        if (t.tx_type === 'Income') income += Number(t.amount_php || 0);
        else expense += Number(t.amount_php || 0);
      }
    }
    buckets.push({ key: iso, label: dayLabel, income, expense });
  }
  return buckets;
}

function exportTransactionsCsv(rows) {
  const headers = ['Date', 'Type', 'Category', 'Description', 'Payment Method', 'Amount (PHP)', 'Status'];
  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((t) => [
      t.tx_date,
      t.tx_type,
      t.category,
      t.description || '',
      t.payment_method,
      t.tx_type === 'Income' ? t.amount_php : -t.amount_php,
      t.is_void ? 'VOID' : 'Active'
    ].map(csvEscape).join(','))
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `furvice-transactions-${todayLocal()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const EDITORIAL_BAR_COLORS = ['#CB5229', '#F58B78', '#4A8465', '#B4937A', '#8F4523', '#E3B98C'];

const PAW = '<ellipse cx="4.9" cy="11.2" rx="2.1" ry="2.8" transform="rotate(-24 4.9 11.2)"/><ellipse cx="9.2" cy="6" rx="2.2" ry="3.1" transform="rotate(-6 9.2 6)"/><ellipse cx="14.8" cy="6" rx="2.2" ry="3.1" transform="rotate(6 14.8 6)"/><ellipse cx="19.1" cy="11.2" rx="2.1" ry="2.8" transform="rotate(24 19.1 11.2)"/><path d="M12 11c-3.2 0-6.4 3.6-6.4 6.6 0 2 1.4 3.2 3.2 3.2 1.2 0 2.1-.6 3.2-.6s2 .6 3.2.6c1.8 0 3.2-1.2 3.2-3.2 0-3-3.2-6.6-6.4-6.6Z"/>';
const pawIcon = (size, cls = '') => `<svg class="fin-paw ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${PAW}</svg>`;
const ICO = {
  plus: '<svg class="fin-plus" width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M7 1.5v11M1.5 7h11"/></svg>',
  up: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 10 10 2M3.8 2H10v6.2"/></svg>',
  down: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2 10 10M10 3.8V10H3.8"/></svg>',
  arrow: '<svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 6h12M8.5 1.5 13 6l-4.5 4.5"/></svg>',
  sparkle: '<svg width="14" height="15" viewBox="0 0 14 15" fill="currentColor" aria-hidden="true"><path d="M9 3.2Q9.7 8 13.2 9 9.7 10 9 14.8 8.3 10 4.8 9 8.3 8 9 3.2Z"/><path d="M3 .4Q3.4 2.8 5.2 3.3 3.4 3.8 3 6.2 2.6 3.8.8 3.3 2.6 2.8 3 .4Z" opacity=".75"/></svg>',
  seal: '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="#587B64" d="m12 .8 2.7 2 3.3-.4 1.3 3.1 3.1 1.3-.4 3.3 2 2.7-2 2.7.4 3.3-3.1 1.3-1.3 3.1-3.3-.4-2.7 2-2.7-2-3.3.4-1.3-3.1-3.1-1.3.4-3.3-2-2.7 2-2.7-.4-3.3 3.1-1.3L6 2.4l3.3.4z"/><path d="m8 12.2 2.8 2.8 5.2-5.6" fill="none" stroke="#FFF9EC" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  catface: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="#D9A05B" d="M3.2 2.6C3.2 1.3 4.6.8 5.5 1.7L8.7 4.7h6.6l3.2-3c.9-.9 2.3-.4 2.3.9v7.6c1 1.3 1.5 2.9 1.5 4.6 0 5-4.2 7.7-10.3 7.7S1.7 19.8 1.7 14.8c0-1.7.5-3.3 1.5-4.6z"/><g fill="#7A4E22"><ellipse cx="7.9" cy="13" rx="1.5" ry="1.9"/><ellipse cx="16.1" cy="13" rx="1.5" ry="1.9"/><ellipse cx="12" cy="16.8" rx="1.5" ry="1"/></g></svg>',
  goldcat: '<svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true"><path fill="#F9D574" stroke="#D6A24A" stroke-width=".7" d="M1.2 1.6C1.2.7 2 .4 2.7.9l3.4 2.5h5.8L15.3.9c.7-.5 1.5-.2 1.5.7v6.2c.5 1 .8 2 .8 3.1 0 4.2-3.6 6.3-8.6 6.3S.4 15.1.4 10.9c0-1.1.3-2.1.8-3.1z"/><path fill="#B98434" d="M1.8 1.9 5.4 4.4 1.9 6.7ZM16.2 1.9 12.6 4.4l3.5 2.3Z"/><g fill="#8A6018"><ellipse cx="5.5" cy="10.2" rx="1.2" ry="1.6"/><ellipse cx="12.5" cy="10.2" rx="1.2" ry="1.6"/></g><path fill="#B07A34" d="M7.9 12.7h2.2L9 13.9Z"/><path fill="none" stroke="#B07A34" stroke-width=".8" stroke-linecap="round" d="M7 14.7c.8.7 1.5.5 2-.3.5.8 1.2 1 2 .3"/></svg>',
  goldstars: '<svg width="16" height="17" viewBox="0 0 16 17" fill="#EBCF77" aria-hidden="true"><path d="M10.2 2.2Q10.9 8.3 15.6 9.3 10.9 10.3 10.2 16.3 9.5 10.3 4.8 9.3 9.5 8.3 10.2 2.2Z"/><path d="M2.7.7Q3 3.4 5.2 3.9 3 4.4 2.7 7.1 2.4 4.4.2 3.9 2.4 3.4 2.7.7Z" opacity=".8"/><path d="M4 11.3Q4.2 12.9 5.6 13.2 4.2 13.5 4 15.1 3.8 13.5 2.4 13.2 3.8 12.9 4 11.3Z" opacity=".7"/></svg>',
  okdot: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="7" fill="#3E9468"/><path d="m3.9 7.2 2.2 2.2 4-4.3" fill="none" stroke="#F1FAF3" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="5.2"/><path d="m11 11 3.6 3.6"/></svg>',
  file: '<svg width="14" height="15" viewBox="0 0 14 15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.3.9H3.2c-.8 0-1.4.6-1.4 1.4v10.4c0 .8.6 1.4 1.4 1.4h7.6c.8 0 1.4-.6 1.4-1.4V4.8Z"/><path d="M8.3.9v3.9h3.9M4.6 8h4.8v3.6H4.6ZM4.6 9.8h4.8M7 8v3.6"/></svg>',
  list: '<svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M4.6 1.5h8.6M4.6 6h8.6M4.6 10.5h8.6M1 1.5h.6M1 6h.6M1 10.5h.6"/></svg>',
  pencil: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m1.8 14.2.9-3.7 8.7-8.7c.6-.6 1.5-.6 2.1 0l.7.7c.6.6.6 1.5 0 2.1l-8.7 8.7Z"/><path d="m9.9 3.3 2.8 2.8"/></svg>',
  ban: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.4"/><path d="m3.5 3.5 9 9"/></svg>',
  trophy: '<svg width="13" height="15" viewBox="0 0 13 15" aria-hidden="true"><path d="M3 1.8H1.1c-.2 2.7 1 4.1 2.7 4.3M10 1.8h1.9c.2 2.7-1 4.1-2.7 4.3" fill="none" stroke="#B5862F" stroke-width="1.3"/><path d="M2.8.6h7.4c.1 4.3-.9 7.5-3.7 7.9C3.7 8.1 2.7 4.9 2.8.6Z" fill="#D59A35"/><path d="M4.2 1.5c0 2.7.4 4.5 1.3 5.6" fill="none" stroke="#F2CC72" stroke-width="1" stroke-linecap="round"/><path d="M5.8 8.3h1.4l.7 3.3H5.1Z" fill="#8A6018"/><path d="M3.2 11.4h6.6l.6 2.9H2.6Z" fill="#7A5414"/></svg>'
};
const BAR_PAW = '<svg width="16" height="15" viewBox="0 0 20 19" fill="currentColor" aria-hidden="true"><path d="M2.2 13.6C1.2 10.6 4 7.3 7.4 7.5c3.3.2 5.3 3 4.9 6-.3 2.3-1.7 4-3.6 3.6-2.2-.5-5.5-.9-6.5-3.5Z"/><g stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="m1.7 3.9.6 1.5M5.2 1.6l.6 2.5M9.1.9 9 3.3M13.4 1.9l-1 2.4M16.2 5.4l-1.7 1M17 9.7l-1.5.3"/></g></svg>';
const pawPrints = `<svg class="lit-prints" width="17" height="16" viewBox="0 0 38 36" fill="currentColor" aria-hidden="true"><g transform="translate(-1 -1) rotate(-14 11 11) scale(.88)">${PAW}</g><g transform="translate(17 14) rotate(16 11 11) scale(.88)">${PAW}</g></svg>`;

function renderCategorySvg(items) {
  if (!items || items.length === 0) {
    return '<p class="muted">No expenses recorded yet.</p>';
  }
  const top = items.slice(0, 6);
  const totalExp = items.reduce((acc, i) => acc + Number(i.total_php || 0), 0) || 1;
  const radius = 95;
  const stroke = 29;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const slices = top.map((item, idx) => {
    const val = Number(item.total_php || 0);
    const frac = val / totalExp;
    const dash = Math.max(2, frac * circumference);
    const pct = Math.round(frac * 100);
    const color = EDITORIAL_BAR_COLORS[idx % EDITORIAL_BAR_COLORS.length];
    const slice = { item, val, pct, color, dash, offset };
    offset += dash;
    return slice;
  });

  return `
    <div class="donut-layout donut-layout-lg">
      <div class="donut-ring-wrap donut-ring-lg">
        <svg viewBox="0 0 220 220" class="donut-svg donut-svg-lg" role="img" aria-label="Expense breakdown donut chart">
          <circle cx="110" cy="110" r="${radius}" fill="none" stroke="#F6E8D8" stroke-width="${stroke}" />
          ${slices.map((s) => `
            <circle
              class="chart-cat-row donut-slice"
              data-cat="${esc(s.item.category)}"
              data-val="${esc(formatPhp(s.val))}"
              data-pct="${s.pct}%"
              cx="110" cy="110" r="${radius}"
              fill="none"
              stroke="${s.color}"
              stroke-width="${stroke}"
              stroke-dasharray="${Math.max(1, s.dash - 2.5).toFixed(2)} ${circumference.toFixed(2)}"
              stroke-dashoffset="${(-s.offset).toFixed(2)}"
              transform="rotate(-90 110 110)"
            >
              <title>${esc(s.item.category)}: ${esc(formatPhp(s.val))} (${s.pct}%) — click to inspect</title>
            </circle>
          `).join('')}
        </svg>
        <div class="donut-center" data-default-label="Total Out" data-default-val="${esc(formatCompactPhp(totalExp))}">
          <img class="fin-donut-cat" src="/assets/illustrations/finance-donut-cat.svg" alt="">
          <div class="donut-center-label" id="donut-center-label">Total Out</div>
          <div class="donut-center-val tabular" id="donut-center-val">${esc(formatCompactPhp(totalExp))}</div>
          <div class="donut-center-pct tabular" id="donut-center-pct"></div>
        </div>
      </div>

      <div class="donut-legend">
        ${slices.map((s) => `
          <button type="button" class="donut-legend-row chart-cat-row" data-cat="${esc(s.item.category)}" data-val="${esc(formatPhp(s.val))}" data-pct="${s.pct}%">
            <span class="fin-legend-paw" style="color:${s.color};">${pawIcon(18)}</span>
            <span class="donut-cat-name">${esc(s.item.category)}</span>
            <span class="donut-cat-val tabular">${esc(formatPhp(s.val))}</span>
            <span class="donut-cat-pct tabular">${s.pct}%</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

function renderCashFlowSvg(buckets) {
  if (!buckets || buckets.length === 0) {
    return '<p class="muted">No cash flow data for this period.</p>';
  }
  const maxVal = Math.max(...buckets.flatMap((m) => [m.income, m.expense]), 100);
  const width = 740;
  const height = 292;
  const chartBottom = 246;
  const chartTop = 46;
  const availH = chartBottom - chartTop;
  const colW = width / buckets.length;
  const few = buckets.length <= 3;
  const barW = few ? 47 : 35;
  const gap = few ? 15 : 10;
  const font = 'font-family="Plus Jakarta Sans, sans-serif"';
  const midY = Math.round((chartTop + chartBottom) / 2) + 1;

  const barHeight = (val) => Math.max(6, Math.round((val / maxVal) * availH));

  // `split` pushes the two amounts apart when neighbouring bars are about the same height
  const bar = (x, val, kind, delay, split) => {
    const color = kind === 'inc' ? '#4A8465' : '#CB5229';
    if (!(val > 0)) {
      return `<g class="svg-bar-v" style="animation-delay:${delay}ms">
        <rect x="${x}" y="${chartBottom - 18}" width="${barW}" height="18" rx="5" fill="${color}" opacity=".2" />
        <rect x="${x}" y="${chartBottom - 6}" width="${barW}" height="6" rx="1.5" fill="${color}" />
      </g>`;
    }
    const h = barHeight(val);
    const rad = Math.min(6, h);
    const y = chartBottom - h;
    const paw = Math.round(barW * 0.6);
    const anchor = !split ? 'middle' : kind === 'inc' ? 'end' : 'start';
    const labelX = !split ? x + barW / 2 : kind === 'inc' ? x + barW : x;
    return `<g class="svg-bar-v is-${kind}" style="animation-delay:${delay}ms">
        <path d="M${x} ${chartBottom}V${y + rad}q0 ${-rad} ${rad} ${-rad}H${x + barW - rad}q${rad} 0 ${rad} ${rad}V${chartBottom}Z" fill="${color}" />
        ${h >= paw + 16 ? `<g transform="translate(${x + (barW - paw) / 2} ${y + 8}) scale(${paw / 24})" fill="#FFF6EE" opacity=".42">${PAW}</g>` : ''}
      </g>
      <text class="fin-cf-amt" x="${labelX}" y="${y - 9}" text-anchor="${anchor}" font-size="${few ? 15 : 12.5}" font-weight="700" fill="${kind === 'inc' ? '#3F7A5B' : '#C24E27'}" ${font}>${esc(formatCompactPhp(val))}</text>`;
  };

  return `
    <div class="fin-cf-legend"><span><i style="background:#4A8465"></i>Income</span><span><i style="background:#CB5229"></i>Expenses</span></div>
    <div class="fin-cf-scroll">
    <svg viewBox="0 0 ${width} ${height}" class="fin-cf-svg ${few ? '' : 'is-many'}" role="img" aria-label="Cash flow income versus expenses">
      <line x1="0" y1="${midY}" x2="${width}" y2="${midY}" stroke="#F0DDCB" stroke-width="1.3" stroke-dasharray="4 3" />
      ${buckets.map((m, idx) => {
        const cx = idx * colW + colW / 2;
        const income = Number(m.income || 0);
        const expense = Number(m.expense || 0);
        const net = income - expense;
        const split = income > 0 && expense > 0 && Math.abs(barHeight(income) - barHeight(expense)) < 28;
        return `
          <g>
            <title>${esc(m.key)} — Income: ${esc(formatPhp(m.income))} | Expenses: ${esc(formatPhp(m.expense))} | Net: ${esc(formatPhp(net))}</title>
            ${bar(cx - barW - gap / 2, income, 'inc', idx * 45, split)}
            ${bar(cx + gap / 2, expense, 'exp', idx * 45 + 25, split)}
            <text x="${cx}" y="${chartBottom + 34}" text-anchor="middle" font-size="${few ? 17 : 14}" fill="#51453B" ${font}>${esc(m.label)}</text>
          </g>
        `;
      }).join('')}
      <line x1="0" y1="${chartBottom}" x2="${width}" y2="${chartBottom}" stroke="#E9C9AC" stroke-width="1.4" />
    </svg>
    </div>
  `;
}

// The icon the owner chose, or a stand-in drawing that stays the same whatever the sort order
function litterFace(litter, litters) {
  const icon = catIconSrc(litter.icon);
  if (icon) return icon;
  const ids = litters.map((l) => Number(l.litter_id ?? l.id)).sort((a, b) => a - b);
  const isFold = ids.indexOf(Number(litter.litter_id ?? litter.id)) % 2 === 0;
  return `/assets/illustrations/litter-cat-${isFold ? 'fold' : 'grey'}.svg`;
}

function litterRoi(l) {
  return l.total_costs_php > 0
    ? Math.round((l.net_profit_php / l.total_costs_php) * 100)
    : (l.earnings_php > 0 ? 100 : 0);
}

const kittenCount = (n) => `${n} kitten${n === 1 ? '' : 's'}`;
const signedPhp = (n) => `${n > 0 ? '+' : ''}${esc(formatPhp(n))}`;
const signedPct = (n) => `${n > 0 ? '+' : ''}${n}%`;
const perKitten = (total, n) => (n > 0 ? `${esc(formatPhp(total / n).replace(/\.00$/, ''))} / kitten` : 'No kittens yet');

function renderLitterComparison(litters) {
  if (litters.length === 0) {
    return '<p class="lit-empty">No litters recorded yet.</p>';
  }
  const maxVal = Math.max(...litters.flatMap((l) => [l.total_costs_php || 0, l.earnings_php || 0]), 100);
  const bar = (value, cls, delay, inner = '') => (value > 0
    ? `<span class="lit-bar ${cls} svg-bar-h" style="--share:${(value / maxVal).toFixed(4)}; animation-delay:${delay}ms">${inner}</span>`
    : '<span class="lit-bar is-empty"></span>');

  return `
    <div class="lit-rows">
      ${litters.map((l, idx) => {
        const tone = l.net_profit_php >= 0 ? 'is-pos' : 'is-neg';
        return `
          <div class="litter-chart-row lit-row" data-lid="${l.litter_id ?? l.id}" title="${esc(l.litter_name)} — click for cost &amp; kitten breakdown">
            <div class="lit-who">
              <img src="${litterFace(l, litters)}" alt="">
              <div>
                <div class="lit-name">${esc(l.litter_name)}</div>
                <div class="lit-meta">${kittenCount(l.cat_count)} &middot; ${esc(breedLabel(l.parent_breeds))} &middot; <span class="lit-date">${esc(formatDisplayDate(l.litter_date))}</span></div>
              </div>
            </div>
            <div class="lit-bars">
              <div class="lit-bar-line">
                ${bar(l.earnings_php, 'is-earned', idx * 50, l.earnings_php / maxVal > 0.12 ? BAR_PAW : '')}
                <span>${esc(formatPhp(l.earnings_php))}</span>
                ${l.earnings_php > 0 ? '' : '<span class="lit-pending">Pending Sales</span>'}
              </div>
              <div class="lit-bar-line">
                ${bar(l.total_costs_php, 'is-cost', idx * 50 + 30)}
                <span>${esc(formatPhp(l.total_costs_php))}</span>
              </div>
            </div>
            <div class="lit-net ${tone}">${signedPhp(l.net_profit_php)}<small>net</small></div>
            <div class="lit-roi ${tone}">${signedPct(litterRoi(l))}<small>ROI</small></div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

const dayOf = (iso) => new Date(`${iso}T00:00:00`);
const weekStartOf = (iso) => shiftDateLocal(iso, -dayOf(iso).getDay()); // Sunday, as in the Reminders calendar

const fullDate = (iso) => dayOf(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

// One day of the week: its number and a dot for each event. The names are for screen readers.
function renderWeekDay(iso, events = [], isToday) {
  const names = events.length ? `${events.length} event${events.length === 1 ? '' : 's'}: ${events.map((ev) => ev.title).join(', ')}` : 'no events';
  return `
    <button type="button" class="rem-cal-cell ${isToday ? 'is-today' : ''}" data-week-day="${iso}" aria-haspopup="dialog" ${isToday ? 'aria-current="date"' : ''} aria-label="${esc(`${fullDate(iso)}, ${names}`)}">
      <span class="rem-cal-day-num">${dayOf(iso).getDate()}</span>
      <span class="fin-week-dots">
        ${events.slice(0, 4).map((ev) => `<i class="rem-type-${getTypeMeta(ev.type).key}"></i>`).join('')}
        ${events.length > 4 ? `<span class="rem-cal-more">+${events.length - 4}</span>` : ''}
      </span>
    </button>
  `;
}

// The one-week calendar of the Overview. "eventsByDate" is null when the events did not load.
function renderWeekCalendar(eventsByDate, weekStart) {
  const today = isoDate(new Date());
  const isThisWeek = weekStart === weekStartOf(today);
  const days = Array.from({ length: 7 }, (_, i) => shiftDateLocal(weekStart, i));
  const shortDay = (iso) => formatDisplayDate(iso).split(',')[0];
  const isOneYear = days[0].slice(0, 4) === days[6].slice(0, 4);

  return `
    <div class="fin-week-head">
      ${eventsByDate ? `<button type="button" class="rem-nav-btn" data-week-go="prev" aria-label="Previous week">${CALENDAR_ICONS.paw}${CALENDAR_ICONS.prev}Prev</button>` : ''}
      <h2 class="editorial-col-title">${isThisWeek ? 'This Week' : `Week of ${shortDay(weekStart)}`}</h2>
      <div class="fin-col-sub tabular">${isOneYear ? shortDay(days[0]) : formatDisplayDate(days[0])} &ndash; ${formatDisplayDate(days[6])}</div>
      ${eventsByDate ? `<button type="button" class="rem-nav-btn" data-week-go="next" aria-label="Next week">Next${CALENDAR_ICONS.next}${CALENDAR_ICONS.paw}</button>` : ''}
      ${eventsByDate && !isThisWeek ? '<button type="button" class="rem-nav-btn is-today-btn" data-week-go="today">Today</button>' : ''}
    </div>
    ${eventsByDate ? `
      <div class="rem-cal-weekdays">${SHORT_DAYS.map((name) => `<span>${name}</span>`).join('')}</div>
      <div class="rem-cal-grid">${days.map((iso) => renderWeekDay(iso, eventsByDate[iso], iso === today)).join('')}</div>
    ` : '<p class="fin-week-empty">Your events could not load. Refresh the page to try again.</p>'}
  `;
}

// The events of one day, only for looking. "onClose" runs after it closes.
function openWeekDay(iso, events = [], onClose) {
  const slotEl = document.getElementById('finance-modal-slot');
  const $ = openPopup(slotEl, fullDate(iso), `
    ${events.length ? `<div class="rem-day-list">${events.map((ev) => renderEventItem(ev)).join('')}</div>` : '<p class="fin-week-empty">Nothing planned for this day.</p>'}
    <div class="bud-form-foot">
      <button type="button" class="cat-tab active fin-week-open" data-link="/owner/reminders">Open Reminders ${ICO.arrow}</button>
    </div>
  `);
  const backdrop = $('.modal-backdrop');
  const closeBtn = $('.bal-close');
  const openBtn = $('.fin-week-open');
  let pressedOn = null;

  $('.modal-box').classList.add('fin-week-popup');
  $('.modal-box').tabIndex = -1; // keeps Esc working after a click on the text
  closeBtn.addEventListener('click', onClose);
  // A click outside closes it, but not the second click of a double-click on the day
  backdrop.addEventListener('mousedown', (e) => { pressedOn = e.target; });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && pressedOn === backdrop && e.detail < 2) closeBtn.click();
  });
  backdrop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeBtn.click();
    // Tab stays inside the pop-up
    if (e.key === 'Tab' && document.activeElement === (e.shiftKey ? closeBtn : openBtn)) {
      e.preventDefault();
      (e.shiftKey ? openBtn : closeBtn).focus();
    }
  });
  closeBtn.focus();
}

export async function renderOwnerFinances({ root }) {
  let activeSubView = 'overview'; // 'overview' | 'litters' | 'transactions'
  let cashFlowRange = '3m'; // 'weekly' | '3m' | '6m'

  let activeEntryBtn = null; // which Record button was clicked last
  let modalMode = null; // null | 'entry' | 'void' | 'audit' | 'litter-detail'
  let entryType = 'Expense';
  let editingTx = null;
  let editingPresetId = null;
  let draftPreset = null;
  let voidingTx = null;
  let inspectingLitterId = null;
  let showVoid = false;
  let feedback = null;
  let modalSuccessBanner = null;

  // Ledger filters
  let filterSearch = '';
  let filterType = 'all';
  let filterCategory = 'all';
  let filterMethod = 'all';
  let filterDateRange = 'all'; // 'all' | 'month' | '7d'
  let cameFromOverviewDrilldown = false;

  let cachedLitters = [];
  let cachedCats = [];
  let cachedTransactions = []; // of the account in use
  let sharedTransactions = []; // of all the owner's accounts, for budgets, goals and litters
  let cachedBudgets = [];
  let cachedGoals = [];
  let cachedSummary = null;
  let cachedProf = null;
  let currentFilteredRows = [];
  let lastRenderedBalance = null;
  let donutRange = '30d'; // '30d' | '7d' | '1d'
  let reportTab = 'cashflow'; // 'cashflow' | 'balances' | 'outlook'
  let reportRange = '30d';
  let balanceRange = 'all';
  let cachedBalances = null; // people's totals, wallets and transfers
  let weekEvents = null; // the events of the week calendar by date, or null when they did not load
  let weekStart = weekStartOf(isoDate(new Date()));

  const ownWallets = () => (cachedBalances?.wallets || []).filter((w) => w.id !== null);

  async function loadWeekEvents() {
    const [rem, own] = await Promise.all([apiFetch('/api/owner/reminders'), apiFetch('/api/owner/custom-reminders')]);
    return groupEventsByDate(rem, own.reminders || []);
  }

  // Only the week box is drawn again, so the rest of the page stays as it is
  function bindWeekCalendar() {
    const box = root.querySelector('.fin-week');
    box.addEventListener('click', (e) => {
      const day = e.target.closest('[data-week-day]');
      if (day) {
        const iso = day.dataset.weekDay;
        openWeekDay(iso, weekEvents[iso], () => day.focus({ preventScroll: true }));
        return;
      }
      const go = e.target.closest('[data-week-go]')?.dataset.weekGo;
      if (!go) return;
      const today = isoDate(new Date());
      weekStart = go === 'today' ? weekStartOf(today) : shiftDateLocal(weekStart, go === 'next' ? 7 : -7);
      box.innerHTML = renderWeekCalendar(weekEvents, weekStart);
      box.querySelector(go === 'today' ? `[data-week-day="${today}"]` : `[data-week-go="${go}"]`).focus({ preventScroll: true });
    });
  }

  async function loadAndRender() {
    const [summary, prof, txData, littersData, catsData, budgetsRes, goalsRes, balances, events] = await Promise.all([
      apiFetch('/api/owner/finances/summary'),
      apiFetch('/api/owner/finances/profitability'),
      apiFetch(`/api/owner/finances/transactions?accounts=all&include_void=${showVoid ? '1' : '0'}`),
      apiFetch('/api/owner/litters'),
      apiFetch('/api/owner/cats'),
      apiFetch('/api/owner/budgets').catch(() => ({ budgets: [] })),
      apiFetch('/api/owner/goals').catch(() => ({ goals: [] })),
      apiFetch('/api/owner/finances/balances').catch(() => null),
      loadWeekEvents().catch(() => null)
    ]);

    cachedSummary = summary;
    cachedProf = prof;
    cachedLitters = littersData.litters || [];
    cachedCats = catsData.cats || [];
    sharedTransactions = txData.transactions || [];
    cachedTransactions = sharedTransactions.filter((t) => t.sub_account_id === txData.account_id);
    cachedBudgets = budgetsRes.budgets || [];
    cachedGoals = goalsRes.goals || [];
    cachedBalances = balances;
    weekEvents = events;

    const bal = summary.current_balance_php;
    const totalIncome = Number(summary.total_income_php || 0);
    const totalExpense = Number(summary.total_expense_php || 0);
    const marginPct = totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 100) : null;

    const activeSaleCats = cachedCats.filter((c) => c.status === 'Available' || c.status === 'Reserved');
    const inventoryValue = activeSaleCats.reduce((sum, c) => sum + Number(c.price_php || 0), 0);
    const availableCount = cachedCats.filter((c) => c.status === 'Available').length;
    const reservedCount = cachedCats.filter((c) => c.status === 'Reserved').length;

    const allCategories = [...new Set(cachedTransactions.map((t) => t.category))].sort();

    // Compute Cash Flow buckets + live period summary
    const rawMonths = summary.month_over_month || [];
    const cashFlowBuckets = cashFlowRange === 'weekly'
      ? buildWeeklyBuckets(cachedTransactions)
      : (cashFlowRange === '3m' ? rawMonths.slice(-3) : rawMonths).map((m) => ({
          key: m.month,
          label: formatMonthTick(m.month),
          income: m.income,
          expense: m.expense
        }));
    const cfIn = cashFlowBuckets.reduce((s, b) => s + Number(b.income || 0), 0);
    const cfOut = cashFlowBuckets.reduce((s, b) => s + Number(b.expense || 0), 0);
    const cfNet = cfIn - cfOut;
    const cfLabel = cashFlowRange === 'weekly' ? 'Last 7 Days' : cashFlowRange === '3m' ? 'Last 3 Months' : 'Last 6 Months';

    // Litter headline stats
    const profLitters = prof.litters || [];
    const totalLitterCosts = profLitters.reduce((s, l) => s + Number(l.total_costs_php || 0), 0);
    const totalLitterEarnings = profLitters.reduce((s, l) => s + Number(l.earnings_php || 0), 0);
    const totalLitterCats = profLitters.reduce((s, l) => s + Number(l.cat_count || 0), 0);
    const avgCostPerKitten = totalLitterCats > 0 ? totalLitterCosts / totalLitterCats : 0;
    const overallLitterRoi = totalLitterCosts > 0 ? Math.round(((totalLitterEarnings - totalLitterCosts) / totalLitterCosts) * 100) : 0;
    // Best net profit first, so the top performer leads the chart and the table
    const rankedLitters = [...profLitters].sort((a, b) => b.net_profit_php - a.net_profit_php);
    const topLitter = rankedLitters[0] || null;
    const hasTopProfit = topLitter !== null && topLitter.net_profit_php > 0;

    const recentThree = cachedTransactions.filter((t) => !t.is_void).slice(0, 3);

    // Filter expenses for the interactive Donut Chart (30 Days | 7 Days | 1 Day)
    const todayStr = todayLocal();
    const donutCutoff = donutRange === '1d'
      ? todayStr
      : donutRange === '7d'
        ? shiftDateLocal(todayStr, -6)
        : shiftDateLocal(todayStr, -29);
    const donutCatMap = new Map();
    for (const t of cachedTransactions) {
      if (t.is_void || t.tx_type !== 'Expense') continue;
      if (String(t.tx_date || '') < donutCutoff) continue;
      donutCatMap.set(t.category, (donutCatMap.get(t.category) || 0) + Number(t.amount_php || 0));
    }
    const donutCategories = [...donutCatMap.entries()]
      .map(([category, total_php]) => ({ category, total_php }))
      .sort((a, b) => b.total_php - a.total_php);
    const donutTotalExp = donutCategories.reduce((s, c) => s + c.total_php, 0);

    root.innerHTML = `
      <div class="container section-compact editorial-finances fin-page">
        ${renderNotice(feedback)}

        <div class="editorial-verdict-row">
          <div>
            <div class="balance-label">Available Balance ${pawIcon(17)}</div>
            <div id="fin-balance-fig" class="balance-figure ${bal < 0 ? 'negative' : ''}">${esc(formatPhp(bal))}</div>
          </div>
          <div class="action-hierarchy-bar">
            <button type="button" id="btn-fast-expense" class="btn fin-record-btn is-expense ${activeEntryBtn === 'expense' ? 'is-active' : ''}">${ICO.plus}Record Expense</button>
            <button type="button" id="btn-fast-income" class="btn fin-record-btn is-income ${activeEntryBtn === 'income' ? 'is-active' : ''}">${ICO.plus}Record Income</button>
          </div>
        </div>

        <div class="fin-stat-grid tabular">
          <div class="fin-stat-card is-incoming">
            <img src="/assets/illustrations/finance-incoming.svg" alt="">
            <div>
              <div class="fin-stat-label">${pawIcon(16)}Incoming ${ICO.up}</div>
              <div class="fin-stat-value">${esc(formatPhp(totalIncome))}</div>
              <div class="fin-stat-sub">${totalIncome <= 0 ? 'No income yet' : totalIncome >= totalExpense ? 'Healthy incoming cash' : 'Total income in'}</div>
            </div>
          </div>
          <div class="fin-stat-card is-outgoing">
            <img src="/assets/illustrations/finance-outgoing.svg" alt="">
            <div>
              <div class="fin-stat-label">${pawIcon(16)}Outgoing ${ICO.down}</div>
              <div class="fin-stat-value">${esc(formatPhp(totalExpense))}</div>
              <div class="fin-stat-sub">Total expenses out</div>
            </div>
          </div>
          <div class="fin-stat-card is-margin">
            <img src="/assets/illustrations/finance-margin.svg" alt="">
            <div>
              <div class="fin-stat-label">${ICO.sparkle}Margin ${marginPct !== null && marginPct > 0 ? ICO.seal : ''}</div>
              <div class="fin-stat-value ${marginPct !== null && marginPct < 0 ? 'negative' : ''}">${marginPct !== null ? `${marginPct}%` : '—'}</div>
              <div class="fin-stat-sub">${marginPct !== null ? `${marginPct}% gross profitability` : 'No income yet'}</div>
            </div>
          </div>
          <div class="fin-stat-card is-inventory">
            <img src="/assets/illustrations/finance-inventory.svg" alt="">
            <div>
              <div class="fin-stat-label">${ICO.catface}Inventory</div>
              <div class="fin-stat-value">${esc(formatPhp(inventoryValue))}</div>
              <div class="fin-stat-pill" style="--digits:${`${availableCount}${reservedCount}`.length}">${availableCount} Available &middot; ${reservedCount} Reserved</div>
            </div>
          </div>
        </div>

        <div class="editorial-subbar">
          <div class="finance-view-switcher editorial-tabs">
            <button type="button" class="view-quiet-tab ${activeSubView === 'overview' ? 'active' : ''}" data-view="overview">Overview</button>
            <button type="button" class="view-quiet-tab ${activeSubView === 'litters' ? 'active' : ''}" data-view="litters">Per-Litter Profit (${profLitters.length})</button>
            <button type="button" class="view-quiet-tab ${activeSubView === 'budgets' ? 'active' : ''}" data-view="budgets">Budgets (${cachedBudgets.length})</button>
            <button type="button" class="view-quiet-tab ${activeSubView === 'goals' ? 'active' : ''}" data-view="goals">Goals (${cachedGoals.length})</button>
            <button type="button" class="view-quiet-tab ${activeSubView === 'reports' ? 'active' : ''}" data-view="reports">Reports</button>
            <button type="button" class="view-quiet-tab ${activeSubView === 'transactions' ? 'active' : ''}" data-view="transactions">Transactions (${cachedTransactions.length})</button>
          </div>
        </div>

        ${activeSubView === 'overview' ? `
          <section class="editorial-analytics-split">
            <div class="editorial-col-left">
              <div class="editorial-col-head">
                <div>
                  <h2 class="editorial-col-title">Expense Breakdown</h2>
                  <div class="fin-col-sub tabular">${esc(formatPhp(donutTotalExp))} total</div>
                </div>
                <div class="donut-range-pills fin-range-pills" id="donut-range-pills">
                  <button type="button" class="donut-range-btn ${donutRange === '30d' ? 'active' : ''}" data-dr="30d">30 Days</button>
                  <button type="button" class="donut-range-btn ${donutRange === '7d' ? 'active' : ''}" data-dr="7d">7 Days</button>
                  <button type="button" class="donut-range-btn ${donutRange === '1d' ? 'active' : ''}" data-dr="1d">1 Day</button>
                </div>
              </div>
              ${renderCategorySvg(donutCategories)}
            </div>
            <div class="editorial-col-right">
              <div class="editorial-col-head">
                <div>
                  <h2 class="editorial-col-title">Cash Flow</h2>
                  <div class="fin-col-sub tabular">${esc(cfLabel)}: <strong class="${cfNet < 0 ? 'negative' : 'positive'}">${cfNet >= 0 ? '+' : ''}${esc(formatPhp(cfNet))}</strong> net</div>
                </div>
                <div class="editorial-range-links fin-range-pills" id="cf-range-pills">
                  <button type="button" class="range-text-btn ${cashFlowRange === 'weekly' ? 'active' : ''}" data-range="weekly">Weekly</button>
                  <button type="button" class="range-text-btn ${cashFlowRange === '3m' ? 'active' : ''}" data-range="3m">3 Months</button>
                  <button type="button" class="range-text-btn ${cashFlowRange === '6m' ? 'active' : ''}" data-range="6m">6 Months</button>
                </div>
              </div>
              ${renderCashFlowSvg(cashFlowBuckets)}
            </div>
          </section>

          <section class="fin-week" aria-label="Calendar of the week">${renderWeekCalendar(weekEvents, weekStart)}</section>

          <section class="recent-activity-band">
            <div class="fin-recent-head">
              <span class="spec-label">${pawIcon(18)}Recent Activity</span>
              ${recentThree.map((t) => `<span class="fin-recent-chip tabular">${esc(t.category)} &middot; ${esc(formatPhp(t.amount_php))}</span>`).join('')}
              <button type="button" class="btn-text-link" id="btn-jump-tx">View all ${cachedTransactions.length} transactions ${ICO.arrow}</button>
            </div>
            <div class="table-wrap">
              <table class="compact-table">
                <tbody>
                  ${recentThree.map((t) => `
                    <tr>
                      <td class="tabular muted" style="width:104px;">${esc(t.tx_date)}</td>
                      <td><strong>${esc(t.category)}</strong> <span class="muted">&mdash; ${esc(t.description || 'General')}</span></td>
                      <td style="width:140px;">${renderMethodBadge(t.payment_method, t.wallet_icon)}</td>
                      <td class="num-col ${t.tx_type === 'Income' ? 'positive' : 'negative'}" style="width:120px;">
                        <strong>${t.tx_type === 'Income' ? '+' : '-'}${esc(formatPhp(t.amount_php))}</strong>
                      </td>
                    </tr>
                  `).join('') || '<tr><td class="muted">No transactions recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </section>
        ` : ''}

        ${activeSubView === 'litters' ? `
          <div class="lit-view">
            <div class="lit-stats">
              <div class="lit-stat">
                <div class="lit-art ${hasTopProfit ? 'has-medal' : ''}">
                  <img src="${topLitter ? litterFace(topLitter, profLitters) : '/assets/illustrations/litter-cat-fold.svg'}" alt="">
                  ${hasTopProfit ? '<img src="/assets/illustrations/litter-medal.svg" alt="">' : ''}
                </div>
                <div class="lit-stat-text">
                  <div class="lit-label">${pawIcon(17)}Top Performing Litter</div>
                  <div class="lit-value">${topLitter ? esc(topLitter.litter_name) : '—'}</div>
                  <div class="lit-sub">
                    ${topLitter ? `<span>Net <strong class="${topLitter.net_profit_php < 0 ? 'is-neg' : ''}">${esc(formatPhp(topLitter.net_profit_php))}</strong></span>` : 'No litters yet'}
                    ${hasTopProfit ? `<span class="lit-pill">${ICO.okdot}Top Profit</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="lit-stat">
                <div class="lit-art"><img src="/assets/illustrations/litter-scale-cat.svg" alt=""></div>
                <div class="lit-stat-text">
                  <div class="lit-label">${ICO.goldcat}Avg Cost per Kitten</div>
                  <div class="lit-value">${esc(formatPhp(avgCostPerKitten))}</div>
                  <div class="lit-sub">Across ${totalLitterCats} litter kitten${totalLitterCats === 1 ? '' : 's'} total ${pawPrints}</div>
                </div>
              </div>
              <div class="lit-stat">
                <div class="lit-art"><img src="/assets/illustrations/litter-stretch-cat.svg" alt=""></div>
                <div class="lit-stat-text">
                  <div class="lit-label">${ICO.goldstars}Overall Litter ROI</div>
                  <div class="lit-value ${overallLitterRoi < 0 ? 'is-neg' : 'is-pos'}">${overallLitterRoi >= 0 ? '+' : ''}${overallLitterRoi}%</div>
                  <div class="lit-sub"><span>Earned <strong>${esc(formatPhp(totalLitterEarnings))}</strong> on <strong>${esc(formatPhp(totalLitterCosts))}</strong> cost</span></div>
                </div>
              </div>
            </div>

            <section class="lit-card lit-chart">
              <div class="lit-head">
                <div>
                  <h2 class="lit-title">Earnings vs. Total Costs by Litter</h2>
                  <p>Comparing total verified revenue against care and breeding expenses across litters.</p>
                </div>
                <div class="lit-legend">
                  <span><i class="is-earned"></i>Verified Earnings</span>
                  <span><i class="is-cost"></i>Total Costs</span>
                </div>
              </div>
              ${renderLitterComparison(rankedLitters)}
            </section>

            <section class="lit-card lit-breakdown">
              <div class="lit-head">
                <h2 class="lit-title">Detailed Breakdown</h2>
                <span class="lit-total">${profLitters.length} litter${profLitters.length === 1 ? '' : 's'} total</span>
              </div>
              <div class="mobile-scroll-hint">Swipe horizontally to view all columns.</div>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Litter</th>
                      <th>Kittens</th>
                      <th>Total Costs</th>
                      <th>Earnings</th>
                      <th>Net Profit &amp; ROI</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rankedLitters.map((l) => {
                      const isPos = l.net_profit_php >= 0;
                      return `
                        <tr class="litter-detail-row" data-lid="${l.litter_id ?? l.id}" style="cursor:pointer;">
                          <td>
                            <div class="lit-who">
                              <img src="${litterFace(l, profLitters)}" alt="">
                              <div>
                                <div class="lit-name">${esc(l.litter_name)}</div>
                                <div class="lit-meta">${esc(breedLabel(l.parent_breeds))} &middot; <span class="lit-date">${esc(l.litter_date)}</span></div>
                                ${hasTopProfit && l === topLitter ? `<span class="lit-pill">${ICO.trophy}Top Profit</span>` : ''}
                              </div>
                            </div>
                          </td>
                          <td>
                            <span class="lit-num">${kittenCount(l.cat_count)}</span>
                            <span class="lit-paw-row">${pawPrints.repeat(Math.min(l.cat_count, 10))}</span>
                          </td>
                          <td><span class="lit-num">${esc(formatPhp(l.total_costs_php))}</span>${perKitten(l.total_costs_php, l.cat_count)}</td>
                          <td><span class="lit-num">${esc(formatPhp(l.earnings_php))}</span>${l.earnings_php > 0 ? perKitten(l.earnings_php, l.cat_count) : 'Pending sales'}</td>
                          <td>
                            <span class="lit-num ${isPos ? 'is-pos' : 'is-neg'}">${signedPhp(l.net_profit_php)}</span>
                            ${isPos ? `<span class="lit-pill">${signedPct(litterRoi(l))} ROI</span>` : `${esc(formatPhp(Math.abs(l.net_profit_php)))} to break even`}
                          </td>
                          <td>
                            <button type="button" class="btn btn-quiet btn-sm open-litter-detail-btn" data-lid="${l.litter_id ?? l.id}">Inspect ${ICO.arrow}</button>
                          </td>
                        </tr>
                      `;
                    }).join('') || '<tr><td colspan="6">No litters recorded yet.</td></tr>'}
                  </tbody>
                </table>
              </div>
              <div class="lit-recent">
                <span class="lit-label">${pawIcon(17)}Recent Activity</span>
                ${recentThree.map((t) => `<span class="lit-recent-chip">${esc(t.category)} &middot; ${esc(formatPhp(t.amount_php))}</span>`).join('')}
                <button type="button" class="btn-text-link" id="btn-litters-jump-tx">View all ${cachedTransactions.length} transactions ${ICO.arrow}</button>
              </div>
            </section>
          </div>
        ` : ''}

        ${activeSubView === 'transactions' ? `
          <section class="ledger">
            ${cameFromOverviewDrilldown && filterCategory !== 'all' ? `
              <div class="drilldown-banner">
                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                  <button type="button" id="btn-back-overview" class="btn btn-quiet btn-sm">&larr; Back to Overview</button>
                  <span class="muted" style="font-size:13px;">Filtered by category:</span>
                  <span class="chip active">
                    ${esc(filterCategory)}
                    <button type="button" id="btn-clear-drilldown" style="border:none; background:none; cursor:pointer; color:inherit; font-weight:700; padding:0 2px;">&times;</button>
                  </span>
                </div>
              </div>
            ` : ''}

            <div class="ledger-head">
              <div>
                <h2 class="ledger-title">${pawIcon(27)}Transactions</h2>
                <p id="ledger-summary-line" class="ledger-count"></p>
              </div>
              <p id="ledger-totals" class="ledger-totals"></p>
            </div>

            <div class="ledger-bar">
              <div class="ledger-filters">
                <div class="ledger-group" role="group" aria-label="Type">
                  ${['all', 'Expense', 'Income'].map((t) => `
                    <button type="button" class="ledger-btn ledger-type-chip ${filterType === t ? 'active' : ''}" data-type="${t}" aria-pressed="${filterType === t}">${t === 'all' ? 'All' : t === 'Expense' ? 'Expenses' : 'Income'}</button>
                  `).join('')}
                </div>
                <div class="ledger-group is-dates" role="group" aria-label="Date">
                  ${[
                    { id: 'all', label: 'All Time' },
                    { id: 'month', label: 'This Month' },
                    { id: '7d', label: 'Last 7 Days' }
                  ].map((d) => `
                    <button type="button" class="ledger-btn ledger-date-chip ${filterDateRange === d.id ? 'active' : ''}" data-drange="${d.id}" aria-pressed="${filterDateRange === d.id}">${d.label}</button>
                  `).join('')}
                </div>
              </div>
              <div class="ledger-tools">
                <label class="ledger-search">
                  ${ICO.search}
                  <input type="search" id="ledger-search" value="${esc(filterSearch)}" placeholder="Search notes, cat, litter" aria-label="Search notes, cat, litter" />
                </label>
                <select id="ledger-cat-filter" class="ledger-btn" aria-label="Category">
                  <option value="all">All Categories</option>
                  ${allCategories.map((c) => `<option value="${esc(c)}" ${filterCategory === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                </select>
                <select id="ledger-method-filter" class="ledger-btn" aria-label="Method">
                  <option value="all">All Methods</option>
                  ${[...new Set([...PAYMENT_METHODS, ...cachedTransactions.map((t) => t.payment_method), ...ownWallets().map((w) => w.name)])].map((m) => `<option value="${esc(m)}" ${filterMethod === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
                </select>
                <button type="button" id="btn-export-csv" class="ledger-btn">${ICO.file}Export CSV</button>
                <button type="button" id="toggle-void" class="ledger-link" role="switch" aria-checked="${showVoid}"><span class="ledger-switch"></span>Voided</button>
                <button type="button" id="open-audit-modal" class="ledger-link">${ICO.list}Audit Log</button>
              </div>
            </div>

            <div class="mobile-scroll-hint">Swipe horizontally to view all columns.</div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type &amp; Category</th>
                    <th>Allocation &amp; Notes</th>
                    <th>Method</th>
                    <th class="num-col">Amount</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody id="ledger-tbody"></tbody>
                <tfoot class="ledger-sizer" aria-hidden="true"><tr>${ledgerSizerCells()}</tr></tfoot>
              </table>
            </div>
          </section>
        ` : ''}

        ${activeSubView === 'budgets' ? renderBudgetsSection({ budgets: cachedBudgets, transactions: sharedTransactions, cats: cachedCats, litters: cachedLitters }) : ''}
        ${activeSubView === 'goals' ? renderGoalsSection({ goals: cachedGoals, transactions: sharedTransactions }) : ''}
        ${activeSubView === 'reports' ? renderReportsSection({ transactions: cachedTransactions, currentBalance: bal, reportTab, reportRange, balances, balanceRange }) : ''}

        <div id="finance-modal-slot"></div>
      </div>
    `;
    bindNotice(root, () => { feedback = null; });

    // What a transaction shows in each column
    function ledgerCells(t) {
      const groupDesc = t.grouping_mode === 'Litter'
        ? `Litter Split: ${t.litter_name || '—'} (${t.allocations.length} cats)`
        : t.grouping_mode === 'Activity'
          ? `Shared (${t.activity_label || t.category}): ${t.allocations.map((a) => a.cat_name).join(', ')}`
          : (t.litter_name ? `Litter: ${t.litter_name}` : (t.cat_name ? `Cat: ${t.cat_name}` : 'General Cattery'));
      return [
        esc(t.tx_date),
        `<div class="ledger-cat">
           <strong>${esc(t.category)}</strong>
           ${t.is_void ? ' <span class="negative">(VOID)</span>' : ''}
           <div class="ledger-sub ${t.tx_type === 'Income' ? 'is-income' : 'is-expense'}">${esc(t.tx_type)}</div>
         </div>`,
        `<div class="ledger-notes">
           <div>${esc(t.description || '—')}</div>
           <div class="ledger-sub">${esc(groupDesc)}</div>
         </div>`,
        renderMethodBadge(t.payment_method, t.wallet_icon, t.is_void ? null : t.id),
        `<strong>${t.tx_type === 'Income' ? '+' : '-'}${esc(formatPhp(t.amount_php))}</strong>`,
        t.is_void
          ? `<div class="ledger-void">
               <span class="ledger-sub">${esc(t.void_reason)}</span>
               ${!t.is_reservation_linked ? `<button type="button" class="ledger-act restore-tx-btn" data-id="${t.id}">Undo Void</button>` : ''}
             </div>`
          : t.is_reservation_linked
            ? `<span class="ledger-res">Reservation #${t.linked_reservation_id}</span>`
            : `<div class="ledger-acts">
                 <button type="button" class="ledger-act dup-tx-btn" data-id="${t.id}" title="Duplicate with today's date">Duplicate</button>
                 <button type="button" class="ledger-act is-icon edit-tx-btn" data-id="${t.id}" title="Edit transaction" aria-label="Edit transaction">${ICO.pencil}</button>
                 <button type="button" class="ledger-act is-icon is-void-act void-tx-btn" data-id="${t.id}" title="Void transaction" aria-label="Void transaction">${ICO.ban}</button>
               </div>`
      ];
    }

    // An unseen last row with the contents of every transaction, so the columns
    // keep the same widths whichever ones are listed
    function ledgerSizerCells() {
      const columns = LEDGER_CELL_CLASSES.map(() => new Set());
      cachedTransactions.forEach((t) => ledgerCells(t).forEach((html, i) => {
        columns[i].add(html.replace(/ (data-id|data-assign-tx)="\d+"/g, ''));
      }));
      return columns.map((contents, i) => `
        <td class="${LEDGER_CELL_CLASSES[i]}"><div>${[...contents].map((html) => `<div>${html}</div>`).join('')}</div></td>
      `).join('');
    }

    // Shows the filtered rows while the screen stays where it is, also when the
    // new list is too short to reach that far
    function refreshLedger() {
      const ledger = root.querySelector('.ledger');
      const y = window.scrollY;
      const page = document.documentElement;
      ledger.style.minHeight = '';
      renderLedgerRows();
      if (page.scrollHeight < y + window.innerHeight) {
        const tall = ledger.offsetHeight + y + window.innerHeight;
        ledger.style.minHeight = `${tall}px`;
        ledger.style.minHeight = `${tall - Math.floor(page.scrollHeight - y - window.innerHeight)}px`;
      }
      window.scrollTo(0, y);
    }

    function renderLedgerRows() {
      const tbody = document.getElementById('ledger-tbody');
      const summaryLine = document.getElementById('ledger-summary-line');
      if (!tbody) return;

      const today = todayLocal();
      const monthPrefix = today.slice(0, 7);
      const sevenDaysAgo = shiftDateLocal(today, -6);

      const q = filterSearch.trim().toLowerCase();
      const filtered = cachedTransactions.filter((t) => {
        if (filterType !== 'all' && t.tx_type !== filterType) return false;
        if (filterCategory !== 'all' && t.category !== filterCategory) return false;
        if (filterMethod !== 'all' && t.payment_method !== filterMethod) return false;
        if (filterDateRange === 'month' && !String(t.tx_date || '').startsWith(monthPrefix)) return false;
        if (filterDateRange === '7d' && String(t.tx_date || '') < sevenDaysAgo) return false;
        if (q) {
          const hay = [
            t.category, t.description, t.litter_name, t.cat_name,
            t.activity_label, t.payment_method, t.tx_date,
            ...(t.allocations || []).map((a) => a.cat_name)
          ].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      currentFilteredRows = filtered;

      const activeFiltered = filtered.filter((t) => !t.is_void);
      const sumIn = activeFiltered.filter((t) => t.tx_type === 'Income').reduce((s, t) => s + Number(t.amount_php || 0), 0);
      const sumOut = activeFiltered.filter((t) => t.tx_type === 'Expense').reduce((s, t) => s + Number(t.amount_php || 0), 0);

      if (summaryLine) {
        const totals = document.getElementById('ledger-totals');
        const hasFilter = filterType !== 'all' || filterCategory !== 'all' || filterMethod !== 'all' || filterDateRange !== 'all' || q;
        summaryLine.textContent = `Showing ${filtered.length} of ${cachedTransactions.length} entries`;
        totals.innerHTML = hasFilter
          ? `Filtered In: <span class="positive">${esc(formatPhp(sumIn))}</span> &middot; Out: <span class="negative">${esc(formatPhp(sumOut))}</span>`
          : '';
      }

      tbody.innerHTML = filtered.map((t) => {
        const cells = ledgerCells(t);
        const amountColor = t.tx_type === 'Income' ? 'positive' : 'negative';
        return `
          <tr class="${t.is_void ? 'is-void' : ''}">
            ${cells.map((html, i) => `<td class="${LEDGER_CELL_CLASSES[i]}${i === 4 ? ` ${amountColor}` : ''}">${html}</td>`).join('')}
          </tr>
        `;
      }).join('') || '<tr><td colspan="6"><div class="ledger-empty">No transactions match the current filter.</div></td></tr>';

      tbody.querySelectorAll('.dup-tx-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const orig = cachedTransactions.find((t) => t.id === Number(btn.dataset.id));
          if (!orig) return;
          editingTx = null;
          modalSuccessBanner = null;
          entryType = orig.tx_type;
          draftPreset = {
            amount_php: orig.amount_php,
            category: orig.category,
            payment_method: orig.payment_method,
            description: orig.description,
            grouping_mode: orig.grouping_mode,
            litter_id: orig.litter_id,
            cat_id: orig.cat_id,
            activity_label: orig.activity_label,
            cat_ids: (orig.allocations || []).map((a) => a.cat_id)
          };
          modalMode = 'entry';
          renderModal();
        });
      });

      tbody.querySelectorAll('[data-assign-tx]').forEach((btn) => {
        btn.addEventListener('click', () => openAssignForm({
          slotEl: document.getElementById('finance-modal-slot'),
          wallets: cachedBalances?.wallets || [],
          transactions: cachedTransactions.filter((t) => t.id === Number(btn.dataset.assignTx)),
          onChanged: async (result) => {
            feedback = result;
            await loadAndRender();
          }
        }));
      });

      tbody.querySelectorAll('.edit-tx-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          editingTx = cachedTransactions.find((t) => t.id === Number(btn.dataset.id)) || null;
          draftPreset = null;
          modalSuccessBanner = null;
          if (!editingTx) return;
          entryType = editingTx.tx_type;
          modalMode = 'entry';
          renderModal();
        });
      });

      tbody.querySelectorAll('.void-tx-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          voidingTx = cachedTransactions.find((t) => t.id === Number(btn.dataset.id)) || null;
          if (!voidingTx) return;
          modalMode = 'void';
          renderModal();
        });
      });

      tbody.querySelectorAll('.restore-tx-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await apiFetch(`/api/owner/finances/transactions/${btn.dataset.id}/restore`, { method: 'POST', body: {} });
            feedback = { ok: true, msg: `Transaction #${btn.dataset.id} restored.` };
          } catch (err) {
            feedback = { ok: false, msg: err.message };
          }
          await loadAndRender();
        });
      });
    }

    async function renderModal() {
      const slot = document.getElementById('finance-modal-slot');
      if (!slot) return;

      if (!modalMode) {
        closeFloatingCalculator();
        slot.innerHTML = '';
        return;
      }

      if (modalMode === 'litter-detail' && inspectingLitterId) {
        const litterProf = (cachedProf?.litters || []).find((l) => (l.litter_id ?? l.id) === inspectingLitterId);
        const litterCats = cachedCats.filter((c) => c.litter_id === inspectingLitterId);
        const litterCatIds = new Set(litterCats.map((c) => c.id));
        const activeTxs = sharedTransactions.filter((t) => !t.is_void && t.tx_type === 'Expense');

        // Category spend for this litter
        const catTotals = new Map();
        const perKittenAlloc = new Map();
        litterCats.forEach((c) => perKittenAlloc.set(c.id, 0));

        for (const t of activeTxs) {
          if (t.grouping_mode === 'None' && t.litter_id === inspectingLitterId) {
            catTotals.set(t.category, (catTotals.get(t.category) || 0) + Number(t.amount_php || 0));
            if (litterCats.length > 0) {
              const share = Number(t.amount_php || 0) / litterCats.length;
              litterCats.forEach((c) => perKittenAlloc.set(c.id, (perKittenAlloc.get(c.id) || 0) + share));
            }
          } else if (Array.isArray(t.allocations) && t.allocations.length > 0) {
            let litterSum = 0;
            for (const a of t.allocations) {
              if (litterCatIds.has(a.cat_id)) {
                const amt = Number(a.allocated_amount_php || 0);
                litterSum += amt;
                perKittenAlloc.set(a.cat_id, (perKittenAlloc.get(a.cat_id) || 0) + amt);
              }
            }
            if (litterSum > 0) {
              catTotals.set(t.category, (catTotals.get(t.category) || 0) + litterSum);
            }
          }
        }

        const catEntries = [...catTotals.entries()]
          .map(([category, total_php]) => ({ category, total_php: Math.round(total_php * 100) / 100 }))
          .sort((a, b) => b.total_php - a.total_php);
        const maxCatSpend = Math.max(...catEntries.map((x) => x.total_php), 1);

        slot.innerHTML = `
          <div class="modal-backdrop">
            <div class="modal-box" style="max-width:720px;">
              <div class="modal-header">
                <div>
                  <h2 style="font-size:24px;">${litterProf ? esc(litterProf.litter_name) : 'Litter Breakdown'}</h2>
                  ${litterProf ? `<div class="muted" style="font-size:13px; margin-top:2px;">${esc(breedLabel(litterProf.parent_breeds))} &middot; ${esc(litterProf.litter_date)}</div>` : ''}
                </div>
                <button type="button" id="close-fin-modal" class="btn btn-quiet btn-sm">Close</button>
              </div>

              ${litterProf ? `
                <div class="kpi-strip kpi-strip-3" style="margin-bottom:22px;">
                  <div class="kpi-cell" style="padding-top:8px; padding-bottom:14px;">
                    <div class="kpi-label">Total Costs</div>
                    <div class="kpi-value negative" style="font-size:22px;">${esc(formatPhp(litterProf.total_costs_php))}</div>
                  </div>
                  <div class="kpi-cell" style="padding-top:8px; padding-bottom:14px;">
                    <div class="kpi-label">Verified Earnings</div>
                    <div class="kpi-value positive" style="font-size:22px;">${esc(formatPhp(litterProf.earnings_php))}</div>
                  </div>
                  <div class="kpi-cell" style="padding-top:8px; padding-bottom:14px;">
                    <div class="kpi-label">Net Profit</div>
                    <div class="kpi-value ${litterProf.net_profit_php < 0 ? 'negative' : 'positive'}" style="font-size:22px;">${esc(formatPhp(litterProf.net_profit_php))}</div>
                  </div>
                </div>
              ` : ''}

              <h3 style="font-size:17px; margin-bottom:10px;">Where the Money Went</h3>
              ${catEntries.length > 0 ? `
                <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:24px;">
                  ${catEntries.map((c) => {
                    const pct = Math.round((c.total_php / (litterProf?.total_costs_php || maxCatSpend)) * 100);
                    const w = Math.max(6, Math.round((c.total_php / maxCatSpend) * 100));
                    return `
                      <div style="display:grid; grid-template-columns:130px 1fr 110px; align-items:center; gap:10px; font-size:13px;">
                        <span>${esc(c.category)}</span>
                        <div class="roi-track" style="height:10px;"><div class="roi-fill negative" style="width:${w}%;"></div></div>
                        <span class="tabular muted" style="text-align:right;">${esc(formatPhp(c.total_php))} (${pct}%)</span>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : '<p class="muted" style="margin-bottom:20px;">No expenses allocated to this litter yet.</p>'}

              <h3 style="font-size:17px; margin-bottom:10px;">Per-Kitten Cost vs. Asking Price</h3>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Kitten</th><th>Status</th><th class="num-col">Allocated Cost</th><th class="num-col">Private Price</th><th class="num-col">Est. Margin</th></tr></thead>
                  <tbody>
                    ${litterCats.map((c) => {
                      const cost = Math.round((perKittenAlloc.get(c.id) || 0) * 100) / 100;
                      const price = c.price_php !== null ? Number(c.price_php) : null;
                      const est = price !== null ? price - cost : null;
                      return `
                        <tr>
                          <td><strong>${esc(c.name)}</strong> <span class="muted tabular" style="font-size:12px;">${esc(c.cat_code)}</span></td>
                          <td><span class="status-label status-${statusKey(c.status)}">${esc(c.status)}</span></td>
                          <td class="num-col negative">${esc(formatPhp(cost))}</td>
                          <td class="num-col">${price !== null ? esc(formatPhp(price)) : '—'}</td>
                          <td class="num-col ${est !== null && est < 0 ? 'negative' : 'positive'}"><strong>${est !== null ? esc(formatPhp(est)) : '—'}</strong></td>
                        </tr>
                      `;
                    }).join('') || '<tr><td colspan="5" class="muted">No kittens linked to this litter yet.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        `;
        document.getElementById('close-fin-modal').addEventListener('click', () => {
          modalMode = null;
          inspectingLitterId = null;
          renderModal();
        });
        return;
      }

      if (modalMode === 'audit') {
        slot.innerHTML = `
          <div class="modal-backdrop">
            <div class="modal-box" style="max-width:780px;">
              <div class="modal-header">
                <h2 style="font-size:22px;">Financial Audit Trail</h2>
                <button type="button" id="close-fin-modal" class="btn btn-quiet btn-sm">Close</button>
              </div>
              <div id="audit-modal-body"><p class="muted">Loading audit history...</p></div>
            </div>
          </div>
        `;
        document.getElementById('close-fin-modal').addEventListener('click', () => {
          modalMode = null;
          renderModal();
        });
        try {
          const auditData = await apiFetch('/api/owner/finances/audit');
          const bodyEl = document.getElementById('audit-modal-body');
          if (bodyEl) {
            bodyEl.innerHTML = `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Timestamp</th><th>Record</th><th>Action</th><th>Previous</th><th>Updated / Note</th></tr></thead>
                  <tbody>
                    ${(auditData.audit_logs || []).map((a) => `
                      <tr>
                        <td class="tabular" style="font-size:12px;">${esc(a.created_at.replace('T', ' ').slice(0, 19))}</td>
                        <td class="tabular">${esc(a.entity_type)} #${a.entity_id}</td>
                        <td><span class="flair-tag">${esc(a.action)}</span></td>
                        <td style="font-size:12px; color:var(--ink-muted);">${formatAuditJson(a.before_json)}</td>
                        <td style="font-size:12px;">${formatAuditJson(a.after_json || a.note)}</td>
                      </tr>
                    `).join('') || '<tr><td colspan="5" class="muted">No audit entries yet.</td></tr>'}
                  </tbody>
                </table>
              </div>
            `;
          }
        } catch (err) {
          const bodyEl = document.getElementById('audit-modal-body');
          if (bodyEl) bodyEl.innerHTML = `<div class="notice notice-error">${esc(err.message)}</div>`;
        }
        return;
      }

      if (modalMode === 'void' && voidingTx) {
        slot.innerHTML = `
          <div class="modal-backdrop">
            <div class="modal-box" style="max-width:480px;">
              <div class="modal-header">
                <h2 style="font-size:22px;">Void Transaction #${voidingTx.id}</h2>
                <button type="button" id="close-fin-modal" class="btn btn-quiet btn-sm">Cancel</button>
              </div>
              <p class="muted" style="font-size:14px;">
                Voiding <strong>${esc(voidingTx.category)}</strong> (${esc(formatPhp(voidingTx.amount_php))}) removes it from your balance while preserving the audit trail.
              </p>
              <form id="void-tx-form">
                <div class="chip-group" style="margin-bottom:14px;">
                  ${VOID_REASONS.map((r) => `<button type="button" class="chip void-reason-chip" data-reason="${esc(r)}">${esc(r)}</button>`).join('')}
                </div>
                <div class="field">
                  <label for="void-reason-input">Reason *</label>
                  <input type="text" id="void-reason-input" required value="Entered in error" />
                </div>
                <div id="fin-modal-error" style="margin-top:12px;"></div>
                <div style="margin-top:18px; display:flex; gap:10px;">
                  <button type="submit" class="btn btn-danger">Confirm Void</button>
                  <button type="button" id="cancel-void-btn" class="btn btn-quiet">Cancel</button>
                </div>
              </form>
            </div>
          </div>
        `;
        const closeVoid = () => { modalMode = null; voidingTx = null; renderModal(); };
        document.getElementById('close-fin-modal').addEventListener('click', closeVoid);
        document.getElementById('cancel-void-btn').addEventListener('click', closeVoid);
        slot.querySelectorAll('.void-reason-chip').forEach((c) => {
          c.addEventListener('click', () => {
            document.getElementById('void-reason-input').value = c.dataset.reason;
          });
        });
        document.getElementById('void-tx-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const reason = document.getElementById('void-reason-input').value.trim();
          try {
            await apiFetch(`/api/owner/finances/transactions/${voidingTx.id}`, { method: 'DELETE', body: { reason } });
            feedback = { ok: true, msg: `Transaction #${voidingTx.id} voided.` };
            modalMode = null;
            voidingTx = null;
            await loadAndRender();
          } catch (err) {
            const errEl = document.getElementById('fin-modal-error');
            showErrorNotice(errEl, err.message);
          }
        });
        return;
      }

      // Entry / Edit Modal
      const isEdit = Boolean(editingTx);
      const isCreatingPreset = Boolean(editingPresetId === '__new__' && !isEdit);
      const isEditingPreset = Boolean(editingPresetId && !isEdit);
      const allPresets = loadPresets();
      const editingPresetObj = isEditingPreset && !isCreatingPreset ? allPresets.find((p) => p.id === editingPresetId) : null;
      const src = isEdit ? editingTx : (editingPresetObj || draftPreset || {});
      const txType = isEdit ? editingTx.tx_type : entryType;
      const showPresetStrip = !isEdit && txType === 'Expense';
      const catsList = txType === 'Income' ? INCOME_CATS : EXPENSE_CATS;
      let selectedCategory = src.category && catsList.includes(src.category) ? src.category : catsList[0];
      let curMode = src.grouping_mode || src.mode || (txType === 'Expense' && !isEdit && !draftPreset && !editingPresetObj && SHARED_ACTIVE_CATS.has(selectedCategory) ? 'Activity' : 'None');
      let selectedMethod = !isEdit && src.payment_method === UNASSIGNED ? '' : src.payment_method || '';
      const methodChoices = [...PAYMENT_METHODS.map((name) => ({ name })), ...ownWallets()];
      // An old transaction can still use a wallet that was removed later
      if (isEdit && !methodChoices.some((m) => m.name === selectedMethod)) {
        methodChoices.push({ name: selectedMethod, icon: src.wallet_icon });
      }
      const initialCatIds = isEdit
        ? (editingTx.allocations || []).map((a) => a.cat_id)
        : (src.cat_ids || (curMode === 'Activity' ? cachedCats.filter((c) => !GONE_STATUSES.has(c.status)).map((c) => c.id) : []));
      const selectedCatIds = new Set(initialCatIds);

      slot.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-box" style="max-width:700px;">
            <div class="modal-header">
              <div style="display:flex; align-items:center; gap:12px;">
                ${isEditingPreset ? `<button type="button" id="btn-back-to-expense" class="btn btn-quiet btn-sm">&larr; Back</button>` : ''}
                <h2 style="font-size:24px;">${isEdit ? `Edit ${esc(txType)} #${editingTx.id}` : isCreatingPreset ? 'New Expense Preset' : isEditingPreset ? `Edit Preset — ${esc(editingPresetObj?.label || '')}` : `Record ${esc(txType)}`}</h2>
              </div>
              <button type="button" id="close-fin-modal" class="btn btn-quiet btn-sm">Close</button>
            </div>

            ${showPresetStrip ? `
              <div class="modal-presets-bar">
                <div class="preset-pill-list">
                  <span class="spec-label" style="margin-right:4px;">Presets</span>
                  ${allPresets.map((p) => `
                    <div class="preset-pill-group ${editingPresetId === p.id ? 'editing' : ''}">
                      <button type="button" class="preset-log-btn" data-pid="${esc(p.id)}" title="Log ${esc(p.label)} (${esc(formatPhp(p.amount_php))}) immediately">
                        <span class="preset-log-label">${esc(p.label)}</span>
                        <span class="preset-log-price tabular">${esc(formatPhp(p.amount_php))}</span>
                      </button>
                      <button type="button" class="preset-edit-icon" data-pid="${esc(p.id)}" title="Edit preset" aria-label="Edit preset ${esc(p.label)}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                        </svg>
                      </button>
                    </div>
                  `).join('')}
                  <button type="button" id="btn-add-preset" class="preset-add-icon ${isCreatingPreset ? 'active' : ''}" title="Add new preset" aria-label="Add new preset">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 5v14" />
                      <path d="M5 12h14" />
                    </svg>
                  </button>
                </div>
              </div>
            ` : ''}

            <form id="tx-entry-form">
              ${renderNotice(modalSuccessBanner ? { ok: true, msg: modalSuccessBanner } : null)}
              <div id="fin-modal-error"></div>

              ${isEditingPreset ? `
                <div class="field" style="margin-bottom:14px;">
                  <label for="edit-preset-label">Preset Name *</label>
                  <input type="text" id="edit-preset-label" required value="${esc(editingPresetObj?.label || '')}" placeholder="e.g., Royal Canin 4kg" />
                </div>
              ` : ''}

              <div class="form-grid">
                <div class="field ${isEditingPreset ? 'full' : ''}">
                  <label for="tx-amount">${isEditingPreset ? 'Fixed Price (PHP) *' : 'Amount (PHP) *'}</label>
                  <div class="input-with-addons">
                    <input type="text" inputmode="decimal" id="tx-amount" required value="${src.amount_php ? esc(src.amount_php) : ''}" placeholder="0.00" autocomplete="off" />
                    <button type="button" class="btn btn-quiet btn-sm addon-btn" id="btn-mult-100" title="Multiply by 100">00</button>
                    <button type="button" class="btn btn-outline btn-sm addon-btn" id="btn-mult-1000" title="Multiply by 1,000">000</button>
                  </div>
                  <div id="amount-math-preview" class="muted tabular" style="font-size:12px;"></div>
                </div>

                ${!isEditingPreset ? `
                  <div class="field">
                    <label for="tx-date-trigger">Date</label>
                    <div class="fcal-wrap">
                      <input type="hidden" id="tx-date" value="${isEdit ? esc(editingTx.tx_date) : (src.tx_date || todayLocal())}" />
                      <button type="button" id="tx-date-trigger" class="fcal-trigger" aria-expanded="false">
                        <span id="tx-date-display" class="tabular">${esc(formatDisplayDate(isEdit ? editingTx.tx_date : (src.tx_date || todayLocal())))}</span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4" /><path d="M8 2v4" /><path d="M3 10h18" /></svg>
                      </button>
                      <div id="tx-date-popover" class="fcal-popover" style="display:none;"></div>
                    </div>
                  </div>
                ` : ''}

                <div class="field full">
                  <label>Category</label>
                  <div class="icon-opt-grid" id="category-icon-grid">
                    ${catsList.map((c) => `
                      <button type="button" class="icon-opt-btn ${c === selectedCategory ? 'active' : ''}" data-cat="${esc(c)}">
                        <span class="icon-opt-circle">${renderCategoryIcon(c)}</span>
                        <span class="icon-opt-label">${esc(SHORT_CAT_LABELS[c] || c)}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>

                <div class="field">
                  <label>Payment Method <span class="muted" style="font-weight:400;">(Optional)</span></label>
                  <div class="icon-opt-row" id="method-pills">
                    ${methodChoices.map(({ name: m, icon }) => `
                      <button type="button" class="icon-opt-btn ${selectedMethod === m ? 'active' : ''}" data-method="${esc(m)}">
                        <span class="icon-opt-circle icon-opt-circle-sm">${renderMethodIcon(m, icon)}</span>
                        <span class="icon-opt-label">${esc(m === 'Bank Transfer' ? 'Bank' : m)}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>

                <div class="field">
                  <label>Cost Allocation</label>
                  <div class="icon-opt-row" id="mode-segmented">
                    ${[
                      { mode: 'None', label: 'General' },
                      { mode: 'Litter', label: 'Whole Litter' },
                      { mode: 'Activity', label: 'Custom Cats' }
                    ].map((opt) => `
                      <button type="button" class="icon-opt-btn seg-btn-icon ${curMode === opt.mode ? 'active' : ''}" data-mode="${opt.mode}">
                        <span class="icon-opt-circle icon-opt-circle-sm">${renderAllocIcon(opt.mode)}</span>
                        <span class="icon-opt-label">${opt.label}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>

                <div id="grouping-extra" class="field full"></div>

                <div class="field full">
                  <label for="tx-desc">Description</label>
                  <input type="text" id="tx-desc" value="${src.description || src.desc ? esc(src.description || src.desc) : ''}" placeholder="Optional note (e.g., 24-pack wet pouches)" autocomplete="off" />
                </div>
              </div>

              <div class="modal-footer-bar">
                <div id="balance-after-preview" class="muted tabular" style="font-size:13px;"></div>
                <div style="display:flex; gap:10px; flex-wrap:wrap;">
                  ${isEditingPreset ? `
                    ${!isCreatingPreset ? `<button type="button" id="btn-delete-preset" class="btn btn-danger btn-sm">Delete Preset</button>` : ''}
                    <button type="submit" class="btn btn-primary btn-md">${isCreatingPreset ? 'Create Preset' : 'Save Preset Changes'}</button>
                  ` : `
                    ${!isEdit ? `<button type="button" id="save-and-another-btn" class="btn btn-outline">Save &amp; Add Another</button>` : ''}
                    <button type="submit" class="btn btn-primary btn-md">${isEdit ? 'Save Changes' : `Save ${esc(txType)}`}</button>
                  `}
                </div>
              </div>
            </form>
          </div>
        </div>
      `;

      // 1-Click Instant Preset Logging & Pencil Edit bindings inside modal
      if (showPresetStrip) {
        slot.querySelectorAll('.preset-log-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const p = allPresets.find((x) => x.id === btn.dataset.pid);
            if (!p) return;
            const errEl = document.getElementById('fin-modal-error');
            if (errEl) errEl.style.display = 'none';

            const payload = {
              tx_type: 'Expense',
              amount_php: Number(p.amount_php),
              category: p.category,
              payment_method: p.payment_method || '',
              tx_date: todayLocal(),
              description: p.desc || p.label,
              grouping_mode: p.mode || 'None'
            };
            if (payload.grouping_mode === 'None') {
              payload.litter_id = p.litter_id || null;
              payload.cat_id = p.cat_id || null;
            } else if (payload.grouping_mode === 'Litter') {
              payload.litter_id = p.litter_id || null;
            } else {
              payload.activity_label = p.activity_label || p.label;
              const fallbackActive = cachedCats.filter((c) => !GONE_STATUSES.has(c.status)).map((c) => c.id);
              payload.cat_ids = (Array.isArray(p.cat_ids) && p.cat_ids.length > 0) ? p.cat_ids : fallbackActive;
            }

            try {
              await apiFetch('/api/owner/finances/transactions', { method: 'POST', body: payload });
              const splitNote = payload.grouping_mode === 'Activity' && payload.cat_ids?.length
                ? `Split across ${payload.cat_ids.length} cats (${formatPhp(payload.amount_php / payload.cat_ids.length)} each)`
                : (payload.grouping_mode === 'Litter' ? 'Split across litter' : '');
              const prevBal = Number(cachedSummary?.current_balance_php || 0);
              feedback = null;
              modalMode = null;
              editingPresetId = null;
              draftPreset = null;
              modalSuccessBanner = null;
              await loadAndRender();
              showReceiptAnimation({
                txType: 'Expense',
                category: payload.category,
                amountPhp: payload.amount_php,
                description: payload.description,
                txDate: payload.tx_date,
                paymentMethod: payload.payment_method,
                splitText: splitNote,
                newBalance: prevBal - payload.amount_php
              });
            } catch (err) {
              if (errEl) {
                showErrorNotice(errEl, err.message);
              }
            }
          });
        });

        slot.querySelectorAll('.preset-edit-icon').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            editingPresetId = btn.dataset.pid;
            modalSuccessBanner = null;
            renderModal();
          });
        });

        const addPresetBtn = document.getElementById('btn-add-preset');
        if (addPresetBtn) {
          addPresetBtn.addEventListener('click', () => {
            editingPresetId = '__new__';
            modalSuccessBanner = null;
            renderModal();
          });
        }

        const backToExpenseBtn = document.getElementById('btn-back-to-expense');
        if (backToExpenseBtn) {
          backToExpenseBtn.addEventListener('click', () => {
            editingPresetId = null;
            modalSuccessBanner = null;
            renderModal();
          });
        }

        const delPresetBtn = document.getElementById('btn-delete-preset');
        if (delPresetBtn && editingPresetId) {
          delPresetBtn.addEventListener('click', () => {
            const next = loadPresets().filter((p) => p.id !== editingPresetId);
            savePresets(next);
            editingPresetId = null;
            modalSuccessBanner = 'Preset deleted.';
            renderModal();
          });
        }
      }

      const amountInput = document.getElementById('tx-amount');
      const mathPreviewEl = document.getElementById('amount-math-preview');
      const balancePreviewEl = document.getElementById('balance-after-preview');
      const dateInput = document.getElementById('tx-date');

      if (amountInput) {
        mountFloatingCalculator(amountInput, () => {
          amountInput.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
      const extraEl = document.getElementById('grouping-extra');

      const modalBoxEl = slot.querySelector('.modal-box');
      animateEntrance(modalBoxEl, { y: 12, scale: 0.97, duration: 220 });

      mountAnimatedCalendar({
        triggerBtn: document.getElementById('tx-date-trigger'),
        displayEl: document.getElementById('tx-date-display'),
        hiddenInput: dateInput,
        popoverEl: document.getElementById('tx-date-popover'),
        maxIso: todayLocal()
      });

      function updateAmountHints() {
        const raw = amountInput.value.trim();
        const val = evaluateAmountExpr(raw);
        if (raw && hasMathOperator(raw)) {
          mathPreviewEl.innerHTML = Number.isFinite(val) && val > 0
            ? `= <strong>${esc(formatPhp(val))}</strong>`
            : '<span class="negative">Invalid expression</span>';
        } else {
          mathPreviewEl.textContent = '';
        }

        // Live Balance After Save preview (hidden when editing a preset)
        if (balancePreviewEl && cachedSummary) {
          if (isEditingPreset) {
            balancePreviewEl.textContent = 'Updates preset only — does not log an expense';
          } else {
            const curBal = Number(cachedSummary.current_balance_php || 0);
            const prevAmt = isEdit ? Number(editingTx.amount_php || 0) : 0;
            if (Number.isFinite(val) && val > 0) {
              const delta = txType === 'Income' ? (val - prevAmt) : -(val - prevAmt);
              const nextBal = curBal + delta;
              balancePreviewEl.innerHTML = `Balance after save: <strong class="${nextBal < 0 ? 'negative' : 'positive'}">${esc(formatPhp(nextBal))}</strong>`;
            } else {
              balancePreviewEl.textContent = `Current balance: ${formatPhp(curBal)}`;
            }
          }
        }

        if (curMode === 'Activity') updateSplitPreviewOnly();
      }

      function applyMultiplier(factor) {
        const val = evaluateAmountExpr(amountInput.value);
        if (Number.isFinite(val) && val > 0) {
          const next = Math.round(val * factor * 100) / 100;
          amountInput.value = String(next);
          if (typeof amountInput.animate === 'function') {
            amountInput.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 160 });
          }
          updateAmountHints();
          amountInput.focus();
        } else {
          amountInput.focus();
        }
      }

      document.getElementById('btn-mult-100').addEventListener('click', () => applyMultiplier(100));
      document.getElementById('btn-mult-1000').addEventListener('click', () => applyMultiplier(1000));

      amountInput.addEventListener('input', updateAmountHints);
      amountInput.addEventListener('blur', () => {
        if (hasMathOperator(amountInput.value)) {
          const val = evaluateAmountExpr(amountInput.value);
          if (Number.isFinite(val) && val > 0) {
            amountInput.value = String(val);
            updateAmountHints();
          }
        }
      });

      // Circular iconized Category selector (+ smart category -> allocation default)
      slot.querySelectorAll('#category-icon-grid .icon-opt-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedCategory = btn.dataset.cat;
          slot.querySelectorAll('#category-icon-grid .icon-opt-btn').forEach((b) => b.classList.toggle('active', b === btn));
          const circle = btn.querySelector('.icon-opt-circle');
          if (circle && typeof circle.animate === 'function') {
            circle.animate([{ transform: 'scale(0.88)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 200 });
          }
          // An expense for a linked budget keeps its cat or litter when the category changes
          if (!isEdit && txType === 'Expense' && !src.linked) {
            const nextMode = SHARED_ACTIVE_CATS.has(selectedCategory) ? 'Activity' : 'None';
            if (nextMode !== curMode) {
              curMode = nextMode;
              if (curMode === 'Activity' && selectedCatIds.size === 0) {
                cachedCats.filter((c) => !GONE_STATUSES.has(c.status)).forEach((c) => selectedCatIds.add(c.id));
              }
              slot.querySelectorAll('#mode-segmented .seg-btn-icon').forEach((b) => b.classList.toggle('active', b.dataset.mode === curMode));
              renderGroupingExtra();
            }
          }
        });
      });

      slot.querySelectorAll('#method-pills .icon-opt-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const m = btn.dataset.method;
          selectedMethod = selectedMethod === m ? '' : m;
          slot.querySelectorAll('#method-pills .icon-opt-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.method === selectedMethod);
          });
          const circle = btn.querySelector('.icon-opt-circle');
          if (circle && typeof circle.animate === 'function') {
            circle.animate([{ transform: 'scale(0.88)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 180 });
          }
        });
      });

      const savePresetCb = document.getElementById('save-as-preset-cb');
      const presetNameInput = document.getElementById('preset-name-input');
      if (savePresetCb && presetNameInput) {
        savePresetCb.addEventListener('change', () => {
          presetNameInput.style.display = savePresetCb.checked ? 'block' : 'none';
          if (savePresetCb.checked && !presetNameInput.value) {
            presetNameInput.value = document.getElementById('tx-desc').value.trim() || categorySelect.value;
            presetNameInput.focus();
          }
        });
      }

      function updateSplitPreviewOnly() {
        const prevEl = document.getElementById('split-preview');
        if (!prevEl) return;
        const amt = evaluateAmountExpr(amountInput.value);
        const count = extraEl.querySelectorAll('.activity-cat-cb:checked').length;
        if (count === 0) {
          prevEl.textContent = 'Select cats below to split cost';
        } else if (!Number.isFinite(amt) || amt <= 0) {
          prevEl.textContent = `${count} cat${count > 1 ? 's' : ''} selected — enter amount`;
        } else {
          prevEl.innerHTML = `<strong>${esc(formatPhp(amt / count))}</strong> per cat (${count} cat${count > 1 ? 's' : ''})`;
        }
      }

      function renderGroupingExtra() {
        if (curMode === 'None') {
          extraEl.innerHTML = `
            <div class="form-grid">
              <div class="field">
                <label for="tx-litter-opt">Tag to Litter (Optional)</label>
                <select id="tx-litter-opt">
                  <option value="">None (General Cattery)</option>
                  ${cachedLitters.map((l) => `<option value="${l.id}" ${src.litter_id === l.id ? 'selected' : ''}>${esc(l.litter_name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="tx-cat-opt">Tag to Specific Cat (Optional)</label>
                <select id="tx-cat-opt">
                  <option value="">None</option>
                  ${cachedCats.map((c) => `<option value="${c.id}" ${src.cat_id === c.id ? 'selected' : ''}>${esc(c.name)} (${esc(c.cat_code)})</option>`).join('')}
                </select>
              </div>
            </div>
          `;
        } else if (curMode === 'Litter') {
          extraEl.innerHTML = `
            <div class="field">
              <label for="tx-litter-group">Select Litter (splits equally across all cats in this litter)</label>
              <select id="tx-litter-group" required>
                <option value="">Choose a litter...</option>
                ${cachedLitters.map((l) => `<option value="${l.id}" ${src.litter_id === l.id ? 'selected' : ''}>${esc(l.litter_name)} (${l.cats.length} cats)</option>`).join('')}
              </select>
            </div>
          `;
        } else {
          extraEl.innerHTML = `
            <div class="form-grid">
              <div class="field">
                <label for="tx-activity-label">Split Label</label>
                <input type="text" id="tx-activity-label" value="${src.activity_label ? esc(src.activity_label) : ''}" placeholder="e.g., Wet Food or Potty Litter" />
              </div>
              <div class="field">
                <label>Live Split Preview</label>
                <div id="split-preview" class="muted tabular" style="padding:9px 0;"></div>
              </div>
              <div class="field full">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
                  <label style="margin:0;">Select Cats to Split Across</label>
                  <div class="chip-group">
                    <button type="button" class="chip" id="cb-sel-active">All Active</button>
                    <button type="button" class="chip" id="cb-sel-all">All Cats</button>
                    ${cachedLitters.filter((l) => l.cats.length > 0).map((l) => `
                      <button type="button" class="chip cb-sel-litter" data-lid="${l.id}">${esc(l.litter_name)}</button>
                    `).join('')}
                    <button type="button" class="chip" id="cb-sel-clear">Clear</button>
                  </div>
                </div>
                <div class="cat-checkbox-list">
                  ${cachedCats.map((c) => `
                    <label class="cat-checkbox-item">
                      <input type="checkbox" class="activity-cat-cb" value="${c.id}" data-status="${esc(c.status)}" data-litter="${c.litter_id || ''}" ${selectedCatIds.has(c.id) ? 'checked' : ''} />
                      <span>${esc(c.name)} <span class="muted">(${esc(c.litter_name || c.status)})</span></span>
                    </label>
                  `).join('')}
                </div>
              </div>
            </div>
          `;

          const checkboxes = [...extraEl.querySelectorAll('.activity-cat-cb')];
          checkboxes.forEach((cb) => cb.addEventListener('change', () => {
            if (cb.checked) selectedCatIds.add(Number(cb.value));
            else selectedCatIds.delete(Number(cb.value));
            updateSplitPreviewOnly();
          }));

          document.getElementById('cb-sel-active').addEventListener('click', () => {
            selectedCatIds.clear();
            checkboxes.forEach((cb) => {
              const active = !GONE_STATUSES.has(cb.dataset.status);
              cb.checked = active;
              if (active) selectedCatIds.add(Number(cb.value));
            });
            updateSplitPreviewOnly();
          });
          document.getElementById('cb-sel-all').addEventListener('click', () => {
            selectedCatIds.clear();
            checkboxes.forEach((cb) => {
              cb.checked = true;
              selectedCatIds.add(Number(cb.value));
            });
            updateSplitPreviewOnly();
          });
          document.getElementById('cb-sel-clear').addEventListener('click', () => {
            selectedCatIds.clear();
            checkboxes.forEach((cb) => { cb.checked = false; });
            updateSplitPreviewOnly();
          });
          extraEl.querySelectorAll('.cb-sel-litter').forEach((btn) => {
            btn.addEventListener('click', () => {
              const lid = btn.dataset.lid;
              selectedCatIds.clear();
              checkboxes.forEach((cb) => {
                const match = cb.dataset.litter === lid;
                cb.checked = match;
                if (match) selectedCatIds.add(Number(cb.value));
              });
              updateSplitPreviewOnly();
            });
          });

          updateSplitPreviewOnly();
        }
      }

      slot.querySelectorAll('#mode-segmented .seg-btn-icon').forEach((btn) => {
        btn.addEventListener('click', () => {
          curMode = btn.dataset.mode;
          if (curMode === 'Activity' && selectedCatIds.size === 0) {
            cachedCats.filter((c) => !GONE_STATUSES.has(c.status)).forEach((c) => selectedCatIds.add(c.id));
          }
          slot.querySelectorAll('#mode-segmented .seg-btn-icon').forEach((b) => b.classList.toggle('active', b === btn));
          const circle = btn.querySelector('.icon-opt-circle');
          if (circle && typeof circle.animate === 'function') {
            circle.animate([{ transform: 'scale(0.88)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 180 });
          }
          renderGroupingExtra();
        });
      });

      renderGroupingExtra();
      updateAmountHints();
      amountInput.focus();

      const closeEntry = () => {
        modalMode = null;
        editingTx = null;
        editingPresetId = null;
        draftPreset = null;
        modalSuccessBanner = null;
        renderModal();
      };
      document.getElementById('close-fin-modal').addEventListener('click', closeEntry);
      bindNotice(slot, () => { modalSuccessBanner = null; });

      async function submitTransaction({ keepOpen = false } = {}) {
        const errEl = document.getElementById('fin-modal-error');
        errEl.style.display = 'none';

        const parsedAmount = evaluateAmountExpr(amountInput.value);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
          showErrorNotice(errEl, 'Please enter a valid positive amount (e.g., 2500 or 450*3).');
          return;
        }

        // If creating or editing a preset, save to localStorage instead of logging a transaction
        if (isEditingPreset) {
          const newLabel = (document.getElementById('edit-preset-label')?.value || '').trim() || selectedCategory;
          const presetFields = {
            label: newLabel.slice(0, 28),
            tx_type: 'Expense',
            amount_php: parsedAmount,
            category: selectedCategory,
            payment_method: selectedMethod || '',
            desc: document.getElementById('tx-desc').value.trim(),
            mode: curMode,
            litter_id: curMode === 'None'
              ? (document.getElementById('tx-litter-opt')?.value ? Number(document.getElementById('tx-litter-opt').value) : null)
              : (curMode === 'Litter' ? (document.getElementById('tx-litter-group')?.value ? Number(document.getElementById('tx-litter-group').value) : null) : null),
            cat_id: curMode === 'None' && document.getElementById('tx-cat-opt')?.value ? Number(document.getElementById('tx-cat-opt').value) : null,
            activity_label: curMode === 'Activity' ? (document.getElementById('tx-activity-label')?.value.trim() || newLabel) : '',
            cat_ids: curMode === 'Activity' ? [...extraEl.querySelectorAll('.activity-cat-cb:checked')].map((cb) => Number(cb.value)) : null
          };

          const list = loadPresets();
          if (isCreatingPreset) {
            list.push({ id: `custom-${Date.now()}`, ...presetFields });
            savePresets(list);
            editingPresetId = null;
            modalSuccessBanner = `Added preset "${newLabel}" (${formatPhp(parsedAmount)}). Click it above anytime to log in 1 click.`;
          } else {
            const updatedList = list.map((p) => (p.id === editingPresetId ? { ...p, ...presetFields } : p));
            savePresets(updatedList);
            editingPresetId = null;
            modalSuccessBanner = `Updated preset "${newLabel}" (${formatPhp(parsedAmount)}).`;
          }
          renderModal();
          return;
        }

        const payload = {
          tx_type: txType,
          amount_php: parsedAmount,
          category: selectedCategory,
          payment_method: selectedMethod || '',
          tx_date: dateInput.value,
          description: document.getElementById('tx-desc').value.trim(),
          grouping_mode: curMode
        };

        if (curMode === 'None') {
          const lit = document.getElementById('tx-litter-opt')?.value;
          const cat = document.getElementById('tx-cat-opt')?.value;
          payload.litter_id = lit ? Number(lit) : null;
          payload.cat_id = cat ? Number(cat) : null;
        } else if (curMode === 'Litter') {
          const lit = document.getElementById('tx-litter-group')?.value;
          payload.litter_id = lit ? Number(lit) : null;
        } else {
          payload.activity_label = document.getElementById('tx-activity-label')?.value.trim() || payload.category;
          payload.cat_ids = [...extraEl.querySelectorAll('.activity-cat-cb:checked')].map((cb) => Number(cb.value));
        }

        try {
          if (isEdit) {
            await apiFetch(`/api/owner/finances/transactions/${editingTx.id}`, { method: 'PATCH', body: payload });
            feedback = { ok: true, msg: `Transaction #${editingTx.id} updated.` };
          } else {
            await apiFetch('/api/owner/finances/transactions', { method: 'POST', body: payload });
            const prevBal = Number(cachedSummary?.current_balance_php || 0);
            const nextBal = payload.tx_type === 'Income' ? prevBal + payload.amount_php : prevBal - payload.amount_php;
            const splitNote = payload.grouping_mode === 'Activity' && payload.cat_ids?.length
              ? `Split across ${payload.cat_ids.length} cats (${formatPhp(payload.amount_php / payload.cat_ids.length)} each)`
              : (payload.grouping_mode === 'Litter' ? 'Split equally across litter' : '');
            feedback = null;
            showReceiptAnimation({
              txType: payload.tx_type,
              category: payload.category,
              amountPhp: payload.amount_php,
              description: payload.description,
              txDate: payload.tx_date,
              paymentMethod: payload.payment_method,
              splitText: splitNote,
              newBalance: nextBal
            });
          }

          if (keepOpen && !isEdit) {
            modalSuccessBanner = `Saved ${txType} of ${formatPhp(payload.amount_php)} (${payload.category}). Ready for next entry.`;
            draftPreset = {
              tx_date: payload.tx_date,
              payment_method: selectedMethod,
              category: payload.category,
              grouping_mode: payload.grouping_mode,
              cat_ids: payload.cat_ids || undefined,
              ...(src.linked ? { linked: true, litter_id: payload.litter_id, cat_id: payload.cat_id } : {})
            };
            modalMode = 'entry';
            await loadAndRender();
          } else {
            modalMode = null;
            editingTx = null;
            draftPreset = null;
            modalSuccessBanner = null;
            await loadAndRender();
          }
        } catch (err) {
          showErrorNotice(errEl, err.message);
        }
      }

      document.getElementById('tx-entry-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await submitTransaction({ keepOpen: false });
      });

      const saveAnotherBtn = document.getElementById('save-and-another-btn');
      if (saveAnotherBtn) {
        saveAnotherBtn.addEventListener('click', async () => {
          await submitTransaction({ keepOpen: true });
        });
      }
    }

    // Sub-view quiet tab switching
    root.querySelectorAll('.finance-view-switcher .view-quiet-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSubView = btn.dataset.view;
        cameFromOverviewDrilldown = false;
        loadAndRender();
      });
    });

    // Top action hierarchy: the last clicked Record button keeps the cat-ear glow
    const setActiveEntryBtn = (kind) => {
      activeEntryBtn = kind;
      root.querySelectorAll('.fin-record-btn').forEach((b) => b.classList.toggle('is-active', b.id === `btn-fast-${kind}`));
    };
    document.getElementById('btn-fast-expense').addEventListener('click', () => {
      setActiveEntryBtn('expense');
      editingTx = null;
      editingPresetId = null;
      draftPreset = null;
      modalSuccessBanner = null;
      entryType = 'Expense';
      modalMode = 'entry';
      renderModal();
    });
    document.getElementById('btn-fast-income').addEventListener('click', () => {
      setActiveEntryBtn('income');
      editingTx = null;
      editingPresetId = null;
      draftPreset = null;
      modalSuccessBanner = null;
      entryType = 'Income';
      modalMode = 'entry';
      renderModal();
    });

    // Overview bindings
    if (activeSubView === 'overview') {
      bindWeekCalendar();

      root.querySelectorAll('#cf-range-pills .range-text-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          cashFlowRange = btn.dataset.range;
          loadAndRender();
        });
      });

      root.querySelectorAll('.chart-cat-row').forEach((row) => {
        row.addEventListener('click', () => {
          filterCategory = row.dataset.cat;
          filterType = 'Expense';
          cameFromOverviewDrilldown = true;
          activeSubView = 'transactions';
          loadAndRender();
        });
      });

      document.getElementById('btn-jump-tx').addEventListener('click', () => {
        cameFromOverviewDrilldown = false;
        activeSubView = 'transactions';
        loadAndRender();
      });

      // Donut 30d / 7d / 1d upper-left switcher
      root.querySelectorAll('#donut-range-pills .donut-range-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          donutRange = btn.dataset.dr;
          loadAndRender();
        });
      });

      // On phones the longer ranges scroll sideways: start at the most recent bars
      const cfScroll = root.querySelector('.fin-cf-scroll');
      if (cfScroll) cfScroll.scrollLeft = cfScroll.scrollWidth;

      // Donut segment & legend hover highlight + center readout sync
      const donutSlices = [...root.querySelectorAll('.donut-slice')];
      const donutRows = [...root.querySelectorAll('.donut-legend-row')];
      const centerWrap = root.querySelector('.donut-center');
      const centerLabel = document.getElementById('donut-center-label');
      const centerVal = document.getElementById('donut-center-val');
      const centerPct = document.getElementById('donut-center-pct');

      const setDonutHighlight = (cat, valText, pctText) => {
        donutSlices.forEach((sl) => {
          const match = !cat || sl.dataset.cat === cat;
          sl.classList.toggle('is-active', Boolean(cat && match));
          sl.classList.toggle('is-dimmed', Boolean(cat && !match));
        });
        donutRows.forEach((rw) => {
          const match = Boolean(cat && rw.dataset.cat === cat);
          rw.classList.toggle('is-highlighted', match);
        });
        if (centerWrap && centerLabel && centerVal) {
          centerWrap.classList.toggle('is-detail', Boolean(cat));
          if (cat) {
            centerLabel.textContent = cat;
            centerVal.textContent = valText || '';
            if (centerPct) centerPct.textContent = pctText || '';
          } else {
            centerLabel.textContent = centerWrap.dataset.defaultLabel || 'Total Out';
            centerVal.textContent = centerWrap.dataset.defaultVal || '';
            if (centerPct) centerPct.textContent = '';
          }
        }
      };

      [...donutSlices, ...donutRows].forEach((el) => {
        el.addEventListener('mouseenter', () => setDonutHighlight(el.dataset.cat, el.dataset.val, el.dataset.pct));
        el.addEventListener('mouseleave', () => setDonutHighlight(null));
      });
    }

    // Budgets view bindings
    if (activeSubView === 'budgets') {
      const slot = document.getElementById('finance-modal-slot');
      bindBudgetsSection({
        root,
        slotEl: slot,
        budgets: cachedBudgets,
        transactions: sharedTransactions,
        cats: cachedCats,
        litters: cachedLitters,
        onAddExpense: (category, link) => {
          setActiveEntryBtn('expense');
          editingTx = null;
          editingPresetId = null;
          draftPreset = category
            ? { category, grouping_mode: SHARED_ACTIVE_CATS.has(category) ? 'Activity' : 'None' }
            : null;
          if (link) draftPreset = { ...draftPreset, ...link, linked: true };
          modalSuccessBanner = null;
          entryType = 'Expense';
          modalMode = 'entry';
          renderModal();
        },
        onChanged: async (result) => {
          feedback = result;
          await loadAndRender();
        }
      });
    }

    // Goals view bindings
    if (activeSubView === 'goals') {
      const slot = document.getElementById('finance-modal-slot');
      bindGoalsSection({
        root,
        slotEl: slot,
        goals: cachedGoals,
        transactions: sharedTransactions,
        onChanged: async (result) => {
          feedback = result;
          await loadAndRender();
        }
      });
    }

    // Reports view bindings
    if (activeSubView === 'reports') {
      root.querySelectorAll('[data-rep-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          reportTab = btn.dataset.repTab;
          loadAndRender();
        });
      });
      root.querySelectorAll('[data-rep-range]').forEach((btn) => {
        btn.addEventListener('click', () => {
          reportRange = btn.dataset.repRange;
          loadAndRender();
        });
      });
      root.querySelectorAll('[data-bal-range]').forEach((btn) => {
        btn.addEventListener('click', () => {
          balanceRange = btn.dataset.balRange;
          loadAndRender();
        });
      });
      if (reportTab === 'balances') {
        bindBalancesSection({
          root,
          slotEl: document.getElementById('finance-modal-slot'),
          balances: cachedBalances,
          balanceRange,
          unassigned: cachedTransactions.filter((t) => !t.is_void && t.payment_method === UNASSIGNED),
          onChanged: async (result) => {
            feedback = result;
            await loadAndRender();
          }
        });
      }
    }

    // Per-Litter Profit bindings (clickable deep-dive)
    if (activeSubView === 'litters') {
      const openLitterDetail = (lid) => {
        inspectingLitterId = Number(lid);
        modalMode = 'litter-detail';
        renderModal();
      };
      root.querySelectorAll('.litter-chart-row').forEach((g) => {
        g.addEventListener('click', () => openLitterDetail(g.dataset.lid));
      });
      root.querySelectorAll('.litter-detail-row').forEach((tr) => {
        tr.addEventListener('click', () => openLitterDetail(tr.dataset.lid));
      });
      root.querySelectorAll('.open-litter-detail-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          openLitterDetail(btn.dataset.lid);
        });
      });
      document.getElementById('btn-litters-jump-tx').addEventListener('click', () => {
        cameFromOverviewDrilldown = false;
        activeSubView = 'transactions';
        loadAndRender();
      });
    }

    // Transactions view bindings
    if (activeSubView === 'transactions') {
      const backBtn = document.getElementById('btn-back-overview');
      if (backBtn) {
        backBtn.addEventListener('click', () => {
          filterCategory = 'all';
          filterType = 'all';
          cameFromOverviewDrilldown = false;
          activeSubView = 'overview';
          loadAndRender();
        });
      }
      const clearDrillBtn = document.getElementById('btn-clear-drilldown');
      if (clearDrillBtn) {
        clearDrillBtn.addEventListener('click', () => {
          filterCategory = 'all';
          cameFromOverviewDrilldown = false;
          loadAndRender();
        });
      }

      const pickOne = (sel, onPick) => root.querySelectorAll(sel).forEach((btn) => {
        btn.addEventListener('click', () => {
          onPick(btn.dataset);
          root.querySelectorAll(sel).forEach((b) => {
            b.classList.toggle('active', b === btn);
            b.setAttribute('aria-pressed', b === btn);
          });
          refreshLedger();
        });
      });
      pickOne('.ledger-type-chip', (d) => { filterType = d.type; });
      pickOne('.ledger-date-chip', (d) => { filterDateRange = d.drange; });
      document.getElementById('ledger-search').addEventListener('input', (e) => {
        filterSearch = e.target.value;
        refreshLedger();
      });
      // The lists keep one width, so a long name may be cut short: pointing at it shows all of it
      const showFullName = (select) => {
        select.title = select.value === 'all' ? '' : select.selectedOptions[0].textContent;
      };
      root.querySelectorAll('.ledger select').forEach(showFullName);
      document.getElementById('ledger-cat-filter').addEventListener('change', (e) => {
        filterCategory = e.target.value;
        showFullName(e.target);
        refreshLedger();
      });
      document.getElementById('ledger-method-filter').addEventListener('change', (e) => {
        filterMethod = e.target.value;
        showFullName(e.target);
        refreshLedger();
      });
      document.getElementById('btn-export-csv').addEventListener('click', () => {
        exportTransactionsCsv(currentFilteredRows);
      });
      document.getElementById('toggle-void').addEventListener('click', async () => {
        showVoid = !showVoid;
        await loadAndRender();
        document.getElementById('toggle-void')?.focus({ preventScroll: true });
      });
      document.getElementById('open-audit-modal').addEventListener('click', () => {
        modalMode = 'audit';
        renderModal();
      });

      renderLedgerRows();
    }

    renderModal();

    // Smooth WAAPI / rAF micro-animations (works even when OS reduced-motion overrides CSS @keyframes)
    const balEl = document.getElementById('fin-balance-fig');
    if (balEl) {
      const fromBal = lastRenderedBalance !== null ? lastRenderedBalance : 0;
      animateNumber(balEl, fromBal, bal, 460);
      lastRenderedBalance = bal;
    }

    const activeSection = root.querySelector('.editorial-analytics-split, .lit-view, .kpi-strip, .rep-cards, .bal-people, #ledger-tbody');
    if (activeSection) {
      animateEntrance(activeSection, { y: 10, duration: 260 });
    }

    // Animate Donut slices sweeping in + cross-highlight on legend hover
    const donutSlices = [...root.querySelectorAll('.donut-slice')];
    donutSlices.forEach((circle, idx) => {
      const finalDash = circle.getAttribute('stroke-dasharray') || '';
      const circ = Number(finalDash.split(' ')[1]) || 365;
      if (typeof circle.animate === 'function') {
        circle.animate(
          [
            { strokeDasharray: `0 ${circ}` },
            { strokeDasharray: finalDash }
          ],
          { duration: 520, delay: idx * 70, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    root.querySelectorAll('.donut-legend-row').forEach((row) => {
      const cat = row.dataset.cat;
      row.addEventListener('mouseenter', () => {
        donutSlices.forEach((s) => {
          s.style.opacity = s.dataset.cat === cat ? '1' : '0.3';
          s.style.strokeWidth = s.dataset.cat === cat ? '33' : '27';
        });
      });
      row.addEventListener('mouseleave', () => {
        donutSlices.forEach((s) => {
          s.style.opacity = '1';
          s.style.strokeWidth = '';
        });
      });
    });

    // Animate Budgets & Goals cards and progress bars
    root.querySelectorAll('.bud-card').forEach((card, idx) => {
      if (typeof card.animate === 'function') {
        card.animate(
          [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 320, delay: idx * 55, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    root.querySelectorAll('.bud-bar-fill').forEach((bar, idx) => {
      if (typeof bar.animate === 'function') {
        bar.style.transformOrigin = 'left center';
        bar.animate(
          [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
          { duration: 540, delay: 90 + idx * 65, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    // Animate Reports KPI cards, SVG line draw-in & data point pop-in
    root.querySelectorAll('.fin-report-kpi, .fin-report-card').forEach((el, idx) => {
      if (typeof el.animate === 'function') {
        el.animate(
          [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 300, delay: idx * 50, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    root.querySelectorAll('.fin-report-card svg path[fill="none"]').forEach((path, idx) => {
      if (typeof path.getTotalLength === 'function' && typeof path.animate === 'function') {
        const len = path.getTotalLength();
        if (len > 0) {
          path.style.strokeDasharray = `${len}`;
          path.animate(
            [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
            { duration: 720, delay: 80 + idx * 90, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
          );
        }
      }
    });

    root.querySelectorAll('.fin-report-card svg circle').forEach((dot, idx) => {
      if (typeof dot.animate === 'function') {
        dot.style.transformOrigin = 'center';
        dot.style.transformBox = 'fill-box';
        dot.animate(
          [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 240, delay: 220 + Math.min(idx * 18, 420), easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    // Animate Cash Flow & Litter vertical/horizontal bars springing in
    root.querySelectorAll('.svg-bar-v').forEach((bar, idx) => {
      if (typeof bar.animate === 'function') {
        bar.style.transformOrigin = 'bottom';
        bar.style.transformBox = 'fill-box';
        bar.animate(
          [
            { transform: 'scaleY(0)', opacity: 0.4 },
            { transform: 'scaleY(1)', opacity: 1 }
          ],
          { duration: 420, delay: idx * 45, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    root.querySelectorAll('.svg-bar-h').forEach((bar, idx) => {
      if (typeof bar.animate === 'function') {
        bar.style.transformOrigin = 'left';
        bar.style.transformBox = 'fill-box';
        bar.animate(
          [
            { transform: 'scaleX(0)', opacity: 0.4 },
            { transform: 'scaleX(1)', opacity: 1 }
          ],
          { duration: 420, delay: idx * 45, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });
  }

  await loadAndRender();
}
