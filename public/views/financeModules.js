import { apiFetch, esc, formatPhp, todayLocal } from '../api.js';
import { BUDGET_COLORS, BUDGET_IMAGES, budgetImageSrc } from '../budgetLooks.js';
import { FULL_CATEGORY_NAMES, linkedExpenseFields, shareLabel, shortLitterName, summarizeBudgets } from '../budgetMath.js';
import { formatEditorialDate, mountEditorialCalendar, renderEditorialDateField } from '../calendarPicker.js';
import { catIconSrc, catThumb } from '../catIcons.js';
import { GOAL_IMAGES, goalImageSrc, goalLook } from '../goalLooks.js';
import { showErrorNotice } from '../notice.js';
import { playSound } from '../sounds.js';
import { BALANCE_RANGES, renderBalancesSection } from './balancesView.js';

const EXPENSE_CATEGORIES = [
  'Food - Wet', 'Food - Dry', 'Food - Treats', 'Potty Litter', 'Vet Care',
  'Cleaning', 'Grooming', 'Papers / Reg', 'Buyer Freebies', 'Refund', 'Other Expense'
];

const INCOME_CATEGORIES = [
  'Reservation Fee', 'Installment', 'Full Payment', 'Stud Fee', 'Other Income'
];

// ============================================================================
// 1. FLOATING CALCULATOR POP-UP (Appears on top of screen when typing amount)
// ============================================================================
let activeCalcEl = null;
let activeCalcInput = null;
let activeCalcCleanup = null;

export function closeFloatingCalculator() {
  if (activeCalcCleanup) {
    activeCalcCleanup();
    activeCalcCleanup = null;
  }
  if (activeCalcEl) {
    const el = activeCalcEl;
    activeCalcEl = null;
    activeCalcInput = null;
    if (typeof el.animate === 'function') {
      const anim = el.animate(
        [{ opacity: 1, transform: 'translateY(0) scale(1)' }, { opacity: 0, transform: 'translateY(-8px) scale(0.96)' }],
        { duration: 140, easing: 'ease-in', fill: 'forwards' }
      );
      anim.onfinish = () => el.remove();
    } else {
      el.remove();
    }
  }
}

function safeEvalCalc(expr) {
  const cleaned = String(expr || '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/[^0-9+\-*/.() ]/g, '').trim();
  if (!cleaned) return null;
  try {
    // eslint-disable-next-line no-new-func
    const val = Function(`"use strict"; return (${cleaned});`)();
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return Math.round(val * 100) / 100;
    }
  } catch {
    // incomplete expression
  }
  return null;
}

export function mountFloatingCalculator(inputEl, onValueChanged) {
  if (!inputEl) return;

  function openCalc() {
    if (activeCalcEl && activeCalcInput === inputEl) return;
    closeFloatingCalculator();

    const wrap = document.createElement('div');
    wrap.className = 'fcalc-popup';
    wrap.dataset.forInput = inputEl.id;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', 'Quick Calculator');
    wrap.innerHTML = `
      <div class="fcalc-head">
        <span class="fcalc-title">Quick Calculator</span>
        <button type="button" class="fcalc-close" id="fcalc-close-btn" title="Close calculator">&times;</button>
      </div>
      <div class="fcalc-display">
        <span class="fcalc-currency">₱</span>
        <span class="fcalc-expr tabular" id="fcalc-expr">${esc(inputEl.value || '0')}</span>
      </div>
      <div class="fcalc-grid">
        <button type="button" class="fcalc-key" data-k="7">7</button>
        <button type="button" class="fcalc-key" data-k="8">8</button>
        <button type="button" class="fcalc-key" data-k="9">9</button>
        <button type="button" class="fcalc-key op" data-k="/">÷</button>

        <button type="button" class="fcalc-key" data-k="4">4</button>
        <button type="button" class="fcalc-key" data-k="5">5</button>
        <button type="button" class="fcalc-key" data-k="6">6</button>
        <button type="button" class="fcalc-key op" data-k="*">×</button>

        <button type="button" class="fcalc-key" data-k="1">1</button>
        <button type="button" class="fcalc-key" data-k="2">2</button>
        <button type="button" class="fcalc-key" data-k="3">3</button>
        <button type="button" class="fcalc-key op" data-k="-">−</button>

        <button type="button" class="fcalc-key" data-k=".">.</button>
        <button type="button" class="fcalc-key" data-k="0">0</button>
        <button type="button" class="fcalc-key muted-k" data-k="BS" title="Backspace">⌫</button>
        <button type="button" class="fcalc-key op" data-k="+">+</button>

        <button type="button" class="fcalc-key muted-k" data-k="C">C</button>
        <button type="button" class="fcalc-key muted-k" data-k="00">00</button>
        <button type="button" class="fcalc-key eq" data-k="=" style="grid-column: span 2;">=</button>
      </div>
    `;

    document.body.appendChild(wrap);
    activeCalcEl = wrap;
    activeCalcInput = inputEl;

    // Sit beside the form: center the pair in the space next to the sidebar, both the same size
    const box = inputEl.closest('.modal-box');
    const backdrop = inputEl.closest('.modal-backdrop');
    let sizeWatcher = null;
    const placePair = () => {
      const gap = 24;
      const edge = 16;
      const sidebar = document.querySelector('.app-sidebar');
      const left = sidebar ? Math.max(0, sidebar.getBoundingClientRect().right) : 0;
      const space = backdrop.clientWidth - left;
      const width = Math.min(700, Math.floor((space - gap - edge * 2) / 2));
      const fits = width >= 480;
      wrap.classList.toggle('is-beside-form', fits);
      backdrop.classList.toggle('has-calc', fits);
      const formLeft = left + (space - width * 2 - gap) / 2;
      backdrop.style.setProperty('--pair-w', `${width}px`);
      backdrop.style.setProperty('--form-shift', `${formLeft + width / 2 - backdrop.clientWidth / 2}px`);
      wrap.style.setProperty('--pair-w', `${width}px`);
      wrap.style.setProperty('--calc-left', `${formLeft + width + gap}px`);
      wrap.style.setProperty('--form-h', `${box.offsetHeight}px`);
    };
    if (box && backdrop) {
      placePair();
      sizeWatcher = new ResizeObserver(placePair);
      sizeWatcher.observe(box);
      sizeWatcher.observe(backdrop);
    }

    if (typeof wrap.animate === 'function') {
      wrap.animate(
        [{ opacity: 0, transform: 'translateY(-12px) scale(0.97)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
        { duration: 190, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }

    const exprEl = wrap.querySelector('#fcalc-expr');
    const syncDisplay = () => {
      if (exprEl) exprEl.textContent = inputEl.value || '0';
    };

    wrap.addEventListener('mousedown', (e) => {
      // Keep focus on the amount input when clicking calculator buttons
      if (e.target.closest('.fcalc-key')) e.preventDefault();
    });

    wrap.querySelector('#fcalc-close-btn').addEventListener('click', closeFloatingCalculator);

    wrap.querySelectorAll('.fcalc-key').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.k;
        let cur = inputEl.value || '';
        if (k === 'C') {
          cur = '';
        } else if (k === 'BS') {
          cur = cur.slice(0, -1);
        } else if (k === '=') {
          const val = safeEvalCalc(cur);
          if (val !== null) cur = String(val);
        } else {
          cur += k;
        }
        inputEl.value = cur;
        syncDisplay();
        if (onValueChanged) onValueChanged();
      });
    });

    const onInputSync = () => syncDisplay();
    inputEl.addEventListener('input', onInputSync);

    let slideBackOnRelease = false;
    const onOutside = (ev) => {
      if (!document.body.contains(inputEl)) {
        closeFloatingCalculator();
        return;
      }
      if (!wrap.contains(ev.target) && ev.target !== inputEl && !ev.target.closest('.input-with-addons')) {
        // Slide the form back only after the click lands, so its buttons do not move away mid-click
        slideBackOnRelease = true;
        closeFloatingCalculator();
      }
    };
    window.setTimeout(() => document.addEventListener('mousedown', onOutside), 0);

    activeCalcCleanup = () => {
      inputEl.removeEventListener('input', onInputSync);
      document.removeEventListener('mousedown', onOutside);
      if (sizeWatcher) sizeWatcher.disconnect();
      if (!backdrop) return;
      const slideBack = () => {
        if (activeCalcInput !== inputEl) backdrop.classList.remove('has-calc');
      };
      if (slideBackOnRelease) document.addEventListener('mouseup', () => window.setTimeout(slideBack, 0), { once: true });
      else window.setTimeout(slideBack, 0);
    };
  }

  inputEl.addEventListener('focus', openCalc);
  inputEl.addEventListener('input', openCalc);
}

// ============================================================================
// 2. BUDGETS SUB-VIEW
// ============================================================================
const BUD_PAW = '<ellipse cx="4.9" cy="11.2" rx="2.1" ry="2.8" transform="rotate(-24 4.9 11.2)"/><ellipse cx="9.2" cy="6" rx="2.2" ry="3.1" transform="rotate(-6 9.2 6)"/><ellipse cx="14.8" cy="6" rx="2.2" ry="3.1" transform="rotate(6 14.8 6)"/><ellipse cx="19.1" cy="11.2" rx="2.1" ry="2.8" transform="rotate(24 19.1 11.2)"/><path d="M12 11c-3.2 0-6.4 3.6-6.4 6.6 0 2 1.4 3.2 3.2 3.2 1.2 0 2.1-.6 3.2-.6s2 .6 3.2.6c1.8 0 3.2-1.2 3.2-3.2 0-3-3.2-6.6-6.4-6.6Z"/>';
const budPaw = (cls = '') => `<svg class="bud-paw ${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${BUD_PAW}</svg>`;

const budLine = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const budFill = (d) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`;
const PLAN_CHIP_ICONS = {
  'Food - Wet': budFill('<path d="M6 2.5h12a1 1 0 0 1 1 1V6a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1Z"/><path fill-rule="evenodd" d="M6 8.5h12a2 2 0 0 1 2 2v8.5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-8.5a2 2 0 0 1 2-2Zm1.5 4v5h9v-5h-9Z"/>'),
  'Food - Dry': budFill('<path d="M13.2 3.6c3-2.2 6.3-1.7 7.6.2 1.5 2.2 1 6.2-1.9 9-2.5 2.4-5.7 2.7-8.3 3.2l-3.3 3.3c.3 1.2-.2 2.3-1.3 2.6-.9.2-1.6-.2-1.9-.9-.8-.3-1.2-1-.9-1.9.3-1.1 1.3-1.6 2.5-1.3L9 14.5c.3-3.3.8-8.1 4.2-10.9Z"/>'),
  'Food - Treats': budFill('<path fill-rule="evenodd" d="M22.5 12c-2.3 3.9-5.5 5.8-8.8 5.8-2.7 0-5-1.2-6.8-3.3L2 18.2c-.5.3-1-.1-.8-.7L3 12 1.2 6.5C1 5.9 1.5 5.5 2 5.8l4.9 3.7c1.8-2.1 4.1-3.3 6.8-3.3 3.3 0 6.5 1.9 8.8 5.8Zm-5-2.6a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Z"/>'),
  'Potty Litter': budFill('<path d="M20.3 2.3a1.3 1.3 0 0 1 1.8 1.8l-6.6 7.3 1.2 1.2c.6.6.6 1.5 0 2.1l-.7.7-7.3-7.3.7-.7c.6-.6 1.5-.6 2.1 0l1.3 1.2 7.5-6.3Z"/><path d="m7.6 9.3 7.2 7.2c-2 3.7-6.2 5.3-11.8 5.2-.7 0-.9-.7-.4-1.1l2-1.7-3.1.6c-.6.1-1-.5-.7-1C2.6 15 4 10.8 7.6 9.3Z"/>'),
  'Cleaning': budFill('<path d="M9 2h7.5a1 1 0 0 1 .9 1.4L16.6 5H18a1 1 0 0 1 0 2h-3v2.3c2.3.9 3.5 2.8 3.5 5.2V20a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-5.5c0-2.4 1.2-4.3 3.5-5.2V7H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"/><circle cx="3.3" cy="3" r="1.2"/><circle cx="3.3" cy="7" r="1.2"/>'),
  'Vet Care': budLine('<path d="M5 3H3.5v5.5a4.5 4.5 0 0 0 9 0V3H11"/><path d="M8 13v2.5a5.5 5.5 0 0 0 11 0V13"/><circle cx="19" cy="10.5" r="2.5"/>'),
  'Grooming': budLine('<circle cx="6" cy="6.5" r="3"/><circle cx="6" cy="17.5" r="3"/><path d="M20 4.5 8.5 15.7"/><path d="m8.5 8.3 11.5 11.2"/>'),
  'Papers / Reg': budLine('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>'),
  'Buyer Freebies': budLine('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M12 8S10 3 7.5 3a2.5 2.5 0 0 0 0 5M12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>'),
  'Refund': budLine('<path d="M3 10h11a5 5 0 1 1 0 10h-2"/><path d="m7 6-4 4 4 4"/>'),
  'Reservation Fee': budLine('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4"/><path d="m8.5 14 2.5 2.5 5-5"/>'),
  'Installment': budLine('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>'),
  'Full Payment': budLine('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8 5.2-5.8"/>'),
  'Stud Fee': budLine('<circle cx="12" cy="9" r="6"/><path d="m8.5 14-1.5 8 5-3 5 3-1.5-8"/>'),
  'MANUAL_ONLY': budLine('<path d="M20 12v7a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V6a2 2 0 0 1 2-2h12v4"/><path d="M3 6a2 2 0 0 0 2 2h14a1 1 0 0 1 1 1v3h-4a2 2 0 0 0 0 4h5"/>'),
  'ALL': budFill('<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>'),
  'Other Expense': budFill('<circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/>')
};

// Sparkles behind each picture: [left %, top %, size px], placed where the picture leaves room
const PLAN_SPARKLES = {
  'food': [[88, 17, 15], [14, 36, 10]],
  'milk': [[86, 20, 13], [13, 34, 9]],
  'broom': [[75, 35, 14], [83, 25, 11], [84, 43, 8]],
  'first-aid': [[88, 24, 13], [12, 34, 9]],
  'testing': [[80, 28, 14], [88, 42, 9]],
  'grooming': [[15, 17, 12], [84, 14, 9]],
  'nursery': [[13, 13, 12], [84, 12, 10]],
  'playtime': [[14, 20, 12], [38, 9, 9]],
  'certificate': [[86, 24, 13], [13, 30, 9]],
  'gift-bag': [[87, 18, 13], [13, 12, 9]],
  'carrier': [[17, 18, 13], [32, 9, 9]],
  'bookkeeping': [[86, 22, 13], [11, 28, 9]],
  'maternity': [[14, 17, 13], [28, 8, 9]],
  'playpen': [[13, 20, 12], [87, 18, 9]],
  'catio': [[13, 22, 12], [26, 10, 9]],
  'power': [[80, 19, 14], [90, 32, 9]],
  'import': [[14, 17, 12], [86, 14, 9]],
  'pedigree': [[15, 17, 13], [31, 8, 9]],
  'incubator': [[13, 11, 12], [87, 11, 9]],
  'dna-test': [[85, 21, 13], [13, 34, 9]],
  'salon': [[15, 14, 13], [42, 8, 9]],
  'smart-home': [[80, 14, 13], [68, 23, 9]],
  'show-win': [[14, 16, 12], [87, 22, 10]],
  'delivery': [[13, 13, 12], [88, 15, 10]],
  'cushion': [[14, 17, 13], [85, 12, 9]]
};

function renderPlanArt(image, src) {
  const sparkles = (PLAN_SPARKLES[image] || []).map(([x, y, size]) => `
    <svg class="bud-spark" style="left:${x}%; top:${y}%; width:${size}px; height:${size}px;" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 0c1 7.5 4.5 11 12 12-7.5 1-11 4.5-12 12-1-7.5-4.5-11-12-12 7.5-1 11-4.5 12-12Z"/></svg>
  `).join('');
  return `
    <div class="bud-art">
      ${sparkles}
      ${image ? `<img src="${src(image)}" alt="" />` : budPaw('bud-art-paw')}
    </div>
  `;
}

// The card used by both budgets and goals
function renderPlanCard({ id, name, title, look, imageSrc, chips, whoChips = '', notice = '', word, usedPct, pct, amount, limit, usedWord, foot, status, lastLine }) {
  return `
    <article class="bud-card" data-color="${look.color}">
      <span class="bud-frame" aria-hidden="true"></span>
      ${['tl', 'tr', 'bl', 'br'].map((pos) => budPaw(`bud-corner is-${pos}`)).join('')}

      <div class="bud-hero">
        ${renderPlanArt(look.image, imageSrc)}
        <div class="bud-side">
          <span class="bud-pill bud-spent-pill">${budPaw()}${usedPct}% ${word}</span>
          <button type="button" class="bud-details-btn" data-id="${id}" aria-label="View details for ${esc(name)}">
            ${budLine('<path d="M6 18 18 6"/><path d="M9 6h9v9"/>')}View Details
          </button>
        </div>
      </div>

      <h3 class="bud-name">${esc(title)}</h3>
      <div class="bud-chips">
        ${whoChips}${chips.map(([key, label]) => `<span class="bud-chip">${PLAN_CHIP_ICONS[key] || PLAN_CHIP_ICONS['Other Expense']}${esc(label)}</span>`).join('')}
      </div>${notice}

      <div class="bud-amount-row">
        <span class="bud-amount"><strong>${esc(formatPhp(amount))}</strong> <span>of ${esc(formatPhp(limit))}</span></span>
        <span class="bud-pill">${usedPct}% ${usedWord}</span>
      </div>
      <div class="bud-bar">
        <div class="bud-bar-fill" style="width:${pct}%;"></div>
        <span class="bud-bar-half" aria-hidden="true"></span>
        <span class="bud-bar-knob" style="left:clamp(12px, ${pct}%, 100% - 12px);" aria-hidden="true">${budPaw()}</span>
      </div>
      <div class="bud-foot">
        <span class="bud-foot-left">${foot}</span>
        <span class="bud-status ${status[0]}">${status[1]}${budPaw()}</span>
        <span>${lastLine}</span>
      </div>

      <div class="bud-actions">
        <button type="button" class="bud-action-btn plan-add-btn" data-id="${id}" aria-label="Add to ${esc(name)}">${budLine('<path d="M12 4v16M4 12h16"/>')}Add</button>
        <button type="button" class="bud-action-btn plan-edit-btn" data-id="${id}" aria-label="Edit ${esc(name)}">${budLine('<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13 7 4 4"/>')}Edit</button>
      </div>
    </article>
  `;
}

// Heading, "New" button and either the cards or the empty message
function renderPlanSection({ title, subtitle, newId, newLabel, cards, empty }) {
  return `
    <section class="bud-section">
      <div class="bud-head">
        <div>
          <h2 class="bud-title">${title}</h2>
          <p class="bud-sub">${subtitle}</p>
        </div>
        <button type="button" id="${newId}" class="bud-new-btn">
          ${budLine('<path d="M12 3v18M3 12h18"/>')}${budPaw()}${newLabel}
        </button>
      </div>
      ${cards.length === 0 ? empty : `<div class="bud-grid">${cards.map(renderPlanCard).join('')}</div>`}
    </section>
  `;
}

// Pop-up listing the transactions that make up a card's amount
function openPlanDetails({ slotEl, title, summary, rows, emptyText }) {
  slotEl.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="${esc(title)} details">
        <div class="modal-header">
          <div>
            <h2 style="font-size:23px; margin:0;">${esc(title)}</h2>
            <p class="muted" style="margin:4px 0 0; font-size:13px;">${esc(summary)}</p>
          </div>
          <button type="button" id="close-plan-details" class="btn btn-quiet btn-sm">Close</button>
        </div>
        ${rows.length === 0 ? `<p class="muted" style="margin:0;">${esc(emptyText)}</p>` : `
          <div class="bud-tx-list">
            ${rows.map((r) => `
              <div class="bud-tx">
                <div>
                  <strong>${esc(r.name)}</strong>
                  <span>${esc(r.note)}</span>
                </div>
                <span class="tabular">${esc(formatPhp(r.amount))}</span>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    </div>
  `;
  slotEl.querySelector('#close-plan-details').addEventListener('click', () => { slotEl.innerHTML = ''; });
}

const newestFirst = (list) => [...list].sort((x, y) => y.tx_date.localeCompare(x.tx_date) || y.id - x.id);
const txRow = (t) => ({ name: t.description || t.category, note: `${t.category} · ${t.tx_date}`, amount: t.amount_php });

// Picture and color choices for the budget and goal forms
function renderLookFields({ images, imageSrc, look }) {
  const pick = (name, key, label, cls, inner, selected) => `
    <label class="${cls}" title="${esc(label)}" ${name === 'plan-color' ? `data-color="${key}"` : ''}>
      <input type="radio" name="${name}" value="${key}" aria-label="${esc(label)}" ${key === selected ? 'checked' : ''} />
      ${inner}
    </label>
  `;
  return `
    <div class="field full" role="radiogroup" aria-labelledby="plan-image-label">
      <label id="plan-image-label">Picture (Optional)</label>
      <div class="bud-pic-grid" data-color="${look.color}">
        ${pick('plan-image', '', 'No picture', 'bud-pic', '<span class="bud-pic-none">No picture</span>', look.image)}
        ${images.map((x) => pick('plan-image', x.key, x.label, 'bud-pic', `<img src="${imageSrc(x.key)}" alt="" />`, look.image)).join('')}
      </div>
    </div>
    <div class="field full" role="radiogroup" aria-labelledby="plan-color-label">
      <label id="plan-color-label">Card Color</label>
      <div class="bud-color-grid">
        ${BUDGET_COLORS.map((x) => pick('plan-color', x.key, x.label, 'bud-color', `<span class="bud-swatch"></span><span>${x.label}</span>`, look.color)).join('')}
      </div>
    </div>
  `;
}

const renderPlanPill = (key, label, active) => `
  <button type="button" class="cat-choice-pill ${active ? 'active' : ''}" aria-pressed="${active}" data-plan-cat="${esc(key)}">${esc(label)}</button>
`;

// Pop-up form shared by budgets and goals. With an id it edits, and can also delete.
// readFields() returns the form's own values; categories, picture and color are added here.
function openPlanForm({ slotEl, kind, id = null, heading, fields, categories, selected, soloKeys, look, images, imageSrc, categoryLabel, mount, readFields, deleteNote, onChanged }) {
  const url = `/api/owner/${kind}s`;
  const label = kind === 'budget' ? 'Budget' : 'Goal';
  slotEl.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-box bud-modal" role="dialog" aria-modal="true" aria-label="${esc(heading)}">
        <div class="modal-header">
          <h2 style="font-size:23px; margin:0;">${esc(heading)}</h2>
          <button type="button" id="close-plan-form" class="btn btn-quiet btn-sm">Close</button>
        </div>
        <form id="plan-form">
          <div class="form-grid">
            ${fields}
            <div class="field full">
              <label>${categoryLabel}</label>
              <div class="cat-choice-pills" style="margin-top:4px;">
                ${categories.map(([key, text]) => renderPlanPill(key, text, selected.includes(key))).join('')}
              </div>
            </div>
            ${renderLookFields({ images, imageSrc, look })}
          </div>
          <div id="plan-form-error" style="margin-top:14px;"></div>
          <div class="bud-form-foot">
            <button type="submit" class="btn btn-primary">${id ? 'Save Changes' : `Create ${label}`}</button>
            ${id ? `<button type="button" id="plan-delete" class="btn btn-danger">Delete ${label}</button>` : ''}
          </div>
          ${id ? `
            <div class="bud-form-foot bud-confirm" id="plan-confirm" hidden>
              <span><strong>Delete this ${kind}?</strong> ${esc(deleteNote)}</span>
              <span class="bud-confirm-btns">
                <button type="button" id="plan-delete-no" class="btn btn-quiet btn-sm">Keep It</button>
                <button type="button" id="plan-delete-yes" class="btn btn-danger btn-sm">Yes, Delete</button>
              </span>
            </div>
          ` : ''}
        </form>
      </div>
    </div>
  `;

  const $ = (sel) => slotEl.querySelector(sel);
  const fail = (err) => showErrorNotice($('#plan-form-error'), err.message);
  const done = async (msg) => {
    slotEl.innerHTML = '';
    await onChanged({ ok: true, msg });
  };
  if (mount) mount();
  $('#close-plan-form').addEventListener('click', () => { slotEl.innerHTML = ''; });

  // Choices like "All Categories" stand alone; single categories can be combined
  const pills = [...slotEl.querySelectorAll('[data-plan-cat]')];
  const setPill = (pill, on) => {
    pill.classList.toggle('active', on);
    pill.setAttribute('aria-pressed', String(on));
  };
  const isSolo = (pill) => soloKeys.includes(pill.dataset.planCat);
  pills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const turnOn = !pill.classList.contains('active');
      pills.forEach((other) => {
        if (isSolo(pill) || isSolo(other)) setPill(other, false);
      });
      setPill(pill, turnOn);
    });
  });
  slotEl.querySelectorAll('[name="plan-color"]').forEach((input) => {
    input.addEventListener('change', () => { $('.bud-pic-grid').dataset.color = input.value; });
  });

  $('#plan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const chosen = pills.filter((p) => p.classList.contains('active')).map((p) => p.dataset.planCat);
    try {
      await apiFetch(id ? `${url}/${id}` : url, {
        method: id ? 'PATCH' : 'POST',
        body: {
          ...readFields(),
          categories: chosen.length ? chosen : ['ALL'],
          image: $('[name="plan-image"]:checked').value,
          color: $('[name="plan-color"]:checked').value
        }
      });
    } catch (err) {
      fail(err);
      return;
    }
    await done(id ? `${label} updated.` : `${label} created.`);
  });

  if (!id) return;
  const showConfirm = (on) => {
    $('#plan-confirm').hidden = !on;
    $('#plan-delete').hidden = on;
    $(on ? '#plan-delete-no' : '#plan-delete').focus();
  };
  $('#plan-delete').addEventListener('click', () => showConfirm(true));
  $('#plan-delete-no').addEventListener('click', () => showConfirm(false));
  $('#plan-delete-yes').addEventListener('click', async () => {
    try {
      await apiFetch(`${url}/${id}`, { method: 'DELETE' });
    } catch (err) {
      fail(err);
      return;
    }
    await done(`${label} deleted.`);
  });
}

function bindPlanCards({ root, items, onAdd, onEdit, onDetails }) {
  [['.plan-add-btn', onAdd], ['.plan-edit-btn', onEdit], ['.bud-details-btn', onDetails]].forEach(([sel, handler]) => {
    root.querySelectorAll(sel).forEach((btn) => {
      btn.addEventListener('click', () => handler(items.find((x) => x.id === Number(btn.dataset.id))));
    });
  });
}

// Labels on the card for the chosen cats or litters: up to 3 names, or 2 and "+3 more"
function renderWhoChips(b) {
  const shown = b.who.length > 3 ? b.who.slice(0, 2) : b.who;
  const rest = b.who.slice(shown.length).map((x) => x.name);
  const icon = b.scope === 'cats' ? WHO_ICONS.cats : WHO_ICONS.litters;
  return shown.map((x) => `<span class="bud-chip is-who">${icon}<span>${esc(x.name)}</span></span>`).join('')
    + (rest.length ? `<span class="bud-chip is-who" title="${esc(rest.join(', '))}"><span>+${rest.length} more</span></span>` : '');
}

export function renderBudgetsSection({ budgets, transactions, cats, litters }) {
  const cards = summarizeBudgets(budgets, transactions, { cats, litters }).map((b) => ({
    id: b.id,
    name: b.name,
    title: `${b.name} ${b.period}`,
    look: b.look,
    imageSrc: budgetImageSrc,
    whoChips: renderWhoChips(b),
    notice: b.whoMissing
      ? `<button type="button" class="bud-choose-again plan-edit-btn" data-id="${b.id}">${WHO_ICONS.cats}Choose a cat or litter again</button>`
      : '',
    chips: b.cats.includes('ALL') ? [['ALL', 'All Expense Categories']] : b.cats.map((c) => [c, c]),
    word: 'spent',
    usedWord: 'used',
    usedPct: b.usedPct,
    pct: b.pct,
    amount: b.spent,
    limit: b.limit,
    foot: b.over
      ? `<strong>${esc(formatPhp(b.spent - b.limit))} over limit</strong>`
      : `<strong>${esc(formatPhp(b.left))} left</strong> &middot; ${esc(formatPhp(b.perDay))}/day remaining`,
    status: b.over ? ['is-over', 'Over Budget'] : b.pct >= 85 ? ['is-near', 'Trending Over'] : ['', 'On Track'],
    lastLine: `${b.resetText} &middot; ${b.usedPct}% spent`
  }));
  return renderPlanSection({
    title: 'Category Budgets',
    subtitle: 'Automatically tracks expenses by category, for the whole cattery, a litter or a cat.',
    newId: 'btn-open-budget-modal',
    newLabel: 'New Budget',
    cards,
    empty: `
      <div class="fin-empty-card">
        <h3 style="font-family:var(--font-serif); margin:0 0 6px;">No budgets set yet</h3>
        <p class="muted" style="margin:0 0 14px; font-size:13.5px;">Create a monthly budget for Cat Food, Vet Care, or All Expenses to track pacing live.</p>
        <button type="button" class="btn btn-outline btn-sm" id="btn-empty-budget">+ Create First Budget</button>
      </div>
    `
  });
}

// The full price is shown beside the part of a shared expense that counts
const budgetTxRow = (t, scope) => ({
  ...txRow(t),
  note: `${t.shareOf.length ? `${shareLabel(t.shareOf, scope)} of ${formatPhp(t.amount_php)} · ` : ''}${t.category} · ${t.tx_date}`,
  amount: t.counted_php
});

// onAddExpense(category, link) opens the Record Expense form with that category chosen.
// link holds the cat or litter of a linked budget, or is null.
export function bindBudgetsSection({ root, slotEl, budgets, transactions, cats, litters, onAddExpense, onChanged }) {
  const openForm = (b) => openBudgetForm({ slotEl, budget: b, cats, litters, onChanged });
  root.querySelector('#btn-open-budget-modal')?.addEventListener('click', () => openForm());
  root.querySelector('#btn-empty-budget')?.addEventListener('click', () => openForm());
  bindPlanCards({
    root,
    items: summarizeBudgets(budgets, transactions, { cats, litters }),
    onAdd: (b) => (b.whoMissing ? openForm(b) : onAddExpense(
      b.cats.includes('ALL') ? null : FULL_CATEGORY_NAMES[b.cats[0]] || b.cats[0],
      linkedExpenseFields(b, cats)
    )),
    onEdit: openForm,
    onDetails: (b) => openPlanDetails({
      slotEl,
      title: `${b.name} ${b.period}`,
      summary: `${formatPhp(b.spent)} of ${formatPhp(b.limit)} · ${b.usedPct}% spent`,
      rows: newestFirst(b.expenses).map((t) => budgetTxRow(t, b.scope)),
      emptyText: 'No expenses counted in this budget yet.'
    })
  });
}

const WHO_ICONS = {
  cats: budLine('<path d="M5.2 10.2 5.8 4.6 9.5 7a9.5 9.5 0 0 1 5 0l3.7-2.4.6 5.6a6.6 6.6 0 0 1 .9 3.4c0 3.9-3.4 6.6-7.7 6.6s-7.7-2.7-7.7-6.6c0-1.3.3-2.4.9-3.4z"/><path d="M9.2 13v.1M14.8 13v.1"/>'),
  litters: budPaw()
};
const GONE_CATS = ['Rehomed', 'Passed Away'];
const SEARCH_CATS_FROM = 13;

// Who the budget is for: the three choices, and the lists of litters and cats below them
function renderWhoFields({ scope, chosen, cats, litters }) {
  const choice = (key, label) => `
    <label class="bud-who">
      <input type="radio" name="bg-who" value="${key}" ${scope === key ? 'checked' : ''} />
      <span>${label}</span>
    </label>`;
  const tile = (kind, id, thumb, name, note, tag = '') => `
    <label class="bud-who-pick" data-find="${esc(`${name} ${note}`.toLowerCase())}">
      <input type="checkbox" data-who="${kind}" value="${id}" ${scope === kind && chosen.includes(id) ? 'checked' : ''} />
      <span class="bud-who-thumb">${thumb}</span>
      <span class="bud-who-text"><strong>${esc(name)}</strong><span>${esc(note)}${tag ? ` <em>${esc(tag)}</em>` : ''}</span></span>
      <svg class="bud-who-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>
    </label>`;
  const panel = (kind, label, tiles, search = '') => `
    <div class="field full bud-who-panel" data-who-panel="${kind}" role="group" aria-labelledby="bg-${kind}-label" ${scope === kind ? '' : 'hidden'}>
      <label id="bg-${kind}-label">${label}</label>
      ${tiles.length === 0 ? `<p class="bud-who-empty">You have no ${kind} yet. Add one in the Catalog first.</p>` : `${search}<div class="bud-who-grid">${tiles.join('')}</div>`}
    </div>`;

  const isGone = (c) => GONE_CATS.includes(c.status);
  const sortedCats = [...cats].sort((a, b) => isGone(a) - isGone(b) || a.name.localeCompare(b.name));
  return `
    <div class="field" role="radiogroup" aria-labelledby="bg-who-label">
      <label id="bg-who-label">Who is this budget for?</label>
      <div class="bud-who-row">${choice('all', 'Whole Cattery')}${choice('litters', 'Litters')}${choice('cats', 'Cats')}</div>
    </div>
    ${panel('litters', 'Choose Litters (one or several)', litters.map((l) => {
      const count = cats.filter((c) => c.litter_id === l.id).length;
      const icon = catIconSrc(l.icon);
      return tile('litters', l.id, icon ? `<img class="is-icon" src="${icon}" alt="" />` : budPaw(), l.litter_name, `${count} cat${count === 1 ? '' : 's'}`);
    }))}
    ${panel('cats', 'Choose Cats (one or several)', sortedCats.map((c) => tile(
      'cats', c.id, catThumb(c), c.name, c.litter_name ? shortLitterName(c.litter_name) : 'No litter', c.status === 'Rehomed' ? c.status : ''
    )), cats.length >= SEARCH_CATS_FROM ? `
      <input type="search" id="bg-cat-search" placeholder="Search cats or litters" aria-label="Search cats" autocomplete="off" />
      <p class="bud-who-empty" id="bg-cat-none" hidden>No cats found.</p>` : '')}
  `;
}

function mountWhoFields(slotEl) {
  slotEl.querySelectorAll('[name="bg-who"]').forEach((input) => {
    input.addEventListener('change', () => {
      slotEl.querySelectorAll('[data-who-panel]').forEach((el) => { el.hidden = el.dataset.whoPanel !== input.value; });
    });
  });
  const search = slotEl.querySelector('#bg-cat-search');
  if (!search) return;
  const tiles = [...slotEl.querySelectorAll('[data-who-panel="cats"] .bud-who-pick')];
  search.addEventListener('input', () => {
    const words = search.value.trim().toLowerCase();
    tiles.forEach((el) => { el.hidden = !el.dataset.find.includes(words); });
    slotEl.querySelector('#bg-cat-none').hidden = tiles.some((el) => !el.hidden);
  });
  // Enter in the search box must not save the budget
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
}

function openBudgetForm({ slotEl, budget = null, cats, litters, onChanged }) {
  openPlanForm({
    slotEl,
    kind: 'budget',
    id: budget?.id,
    heading: budget ? 'Edit Budget' : 'New Expense Budget',
    fields: `
      <div class="field">
        <label for="bg-name">Budget Name *</label>
        <input type="text" id="bg-name" required placeholder="e.g., Monthly Cat Food" value="${esc(budget?.name || '')}" />
      </div>
      <div class="field">
        <label for="bg-limit">Limit Amount (PHP) *</label>
        <input type="number" step="0.01" min="1" id="bg-limit" required placeholder="6500" value="${budget ? budget.limit : ''}" />
      </div>
      <div class="field">
        <label for="bg-period">Period</label>
        <select id="bg-period">
          <option value="Monthly">Monthly</option>
          <option value="Weekly" ${budget?.period === 'Weekly' ? 'selected' : ''}>Weekly</option>
        </select>
      </div>
      ${renderWhoFields({ scope: budget?.scope || 'all', chosen: budget?.scope_ids || [], cats, litters })}
    `,
    mount: () => mountWhoFields(slotEl),
    categoryLabel: 'Categories Included (Select one, several, or All)',
    categories: [['ALL', 'All Categories'], ...EXPENSE_CATEGORIES.map((c) => [c, c])],
    selected: budget ? budget.cats : ['Food - Wet', 'Food - Dry'],
    soloKeys: ['ALL'],
    look: budget ? budget.look : { image: '', color: 'sage' },
    images: BUDGET_IMAGES,
    imageSrc: budgetImageSrc,
    readFields: () => {
      const scope = slotEl.querySelector('[name="bg-who"]:checked').value;
      return {
        name: document.getElementById('bg-name').value.trim(),
        limit_php: Number(document.getElementById('bg-limit').value),
        period: document.getElementById('bg-period').value,
        scope,
        scope_ids: [...slotEl.querySelectorAll(`[data-who="${scope}"]:checked`)].map((el) => Number(el.value))
      };
    },
    deleteNote: 'Your recorded expenses stay.',
    onChanged
  });
}

// ============================================================================
// 3. GOALS SUB-VIEW (Income-driven savings & cattery targets)
// ============================================================================
function summarizeGoals(goals, transactions) {
  const activeIncome = (transactions || []).filter((t) => t.tx_type === 'Income' && !t.is_void);

  return (goals || []).map((g) => {
    const cats = Array.isArray(g.categories) ? g.categories : ['ALL'];
    const income = cats.includes('MANUAL_ONLY')
      ? []
      : activeIncome.filter((t) => cats.includes('ALL') || cats.includes(t.category));
    const byHand = Number(g.manual_saved_php || 0);
    const saved = income.reduce((acc, t) => acc + Number(t.amount_php || 0), 0) + byHand;
    const target = Number(g.target_php || 1);
    const savedPct = Math.round((saved / target) * 100);
    const pct = Math.min(100, savedPct);
    const remaining = Math.max(0, target - saved);
    return { ...g, cats, income, byHand, saved, target, savedPct, pct, remaining, look: goalLook(g) };
  });
}

function goalDateText(g) {
  if (!g.target_date) return 'No target date';
  const text = `Target ${formatEditorialDate(g.target_date)}`;
  if (g.remaining === 0) return text;
  const days = Math.round((Date.parse(g.target_date) - Date.parse(todayLocal())) / 86400000);
  if (days < 0) return `${text} &middot; Date passed`;
  if (days === 0) return `${text} &middot; Due today`;
  return `${text} &middot; ${days} day${days === 1 ? '' : 's'} left`;
}

export function renderGoalsSection({ goals, transactions }) {
  const cards = summarizeGoals(goals, transactions).map((g) => ({
    id: g.id,
    name: g.name,
    title: g.name,
    look: g.look,
    imageSrc: goalImageSrc,
    chips: g.cats.includes('ALL')
      ? [['ALL', 'All Income']]
      : g.cats.includes('MANUAL_ONLY') ? [['MANUAL_ONLY', 'Manual Contributions']] : g.cats.map((c) => [c, c]),
    word: 'saved',
    usedWord: 'reached',
    usedPct: g.savedPct,
    pct: g.pct,
    amount: g.saved,
    limit: g.target,
    foot: `<strong>${g.remaining === 0 ? 'Goal reached!' : `${esc(formatPhp(g.remaining))} to go`}</strong>`,
    status: g.remaining === 0 ? ['', 'Completed'] : ['is-active', 'Active'],
    lastLine: goalDateText(g)
  }));
  return renderPlanSection({
    title: 'Income &amp; Savings Goals',
    subtitle: 'Track cattery milestones like a Vet Emergency Fund or Bigger Playpen powered by income.',
    newId: 'btn-open-goal-modal',
    newLabel: 'New Goal',
    cards,
    empty: `
      <div class="fin-empty-card">
        <h3 style="font-family:var(--font-serif); margin:0 0 6px;">No goals created yet</h3>
        <p class="muted" style="margin:0 0 14px; font-size:13.5px;">Set an income target for your cattery upgrades, show travel, or emergency vet fund.</p>
        <button type="button" class="btn btn-outline btn-sm" id="btn-empty-goal">+ Create First Goal</button>
      </div>
    `
  });
}

export function bindGoalsSection({ root, slotEl, goals, transactions, onChanged }) {
  const openForm = (g) => openGoalForm({ slotEl, goal: g, onChanged });
  root.querySelector('#btn-open-goal-modal')?.addEventListener('click', () => openForm());
  root.querySelector('#btn-empty-goal')?.addEventListener('click', () => openForm());
  bindPlanCards({
    root,
    items: summarizeGoals(goals, transactions),
    onAdd: (g) => openContributionForm({ slotEl, goal: g, onChanged }),
    onEdit: openForm,
    onDetails: (g) => openPlanDetails({
      slotEl,
      title: g.name,
      summary: `${formatPhp(g.saved)} of ${formatPhp(g.target)} · ${g.savedPct}% saved`,
      rows: [
        ...(g.byHand > 0 ? [{ name: 'Added by hand', note: 'Starting amount and + Add', amount: g.byHand }] : []),
        ...newestFirst(g.income).map(txRow)
      ],
      emptyText: 'Nothing saved toward this goal yet.'
    })
  });
}

function openContributionForm({ slotEl, goal, onChanged }) {
  slotEl.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal-box" style="max-width:420px;" role="dialog" aria-modal="true" aria-label="Add to ${esc(goal.name)}">
        <div class="modal-header">
          <h2 style="font-size:23px; margin:0;">Add to ${esc(goal.name)}</h2>
          <button type="button" id="close-contribution" class="btn btn-quiet btn-sm">Close</button>
        </div>
        <form id="contribution-form">
          <div class="field">
            <label for="contribution-amount">Amount (PHP) *</label>
            <input type="number" step="0.01" min="0.01" id="contribution-amount" required placeholder="1000" />
          </div>
          <div id="contribution-error" style="margin-top:14px;"></div>
          <button type="submit" class="btn btn-primary" style="margin-top:4px;">Add to Goal</button>
        </form>
      </div>
    </div>
  `;
  const input = slotEl.querySelector('#contribution-amount');
  input.focus();
  slotEl.querySelector('#close-contribution').addEventListener('click', () => { slotEl.innerHTML = ''; });
  slotEl.querySelector('#contribution-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = Number(input.value);
    try {
      await apiFetch(`/api/owner/goals/${goal.id}/contribute`, { method: 'PATCH', body: { amount_php: amount } });
    } catch (err) {
      showErrorNotice(slotEl.querySelector('#contribution-error'), err.message);
      return;
    }
    playSound('goal');
    slotEl.innerHTML = '';
    await onChanged({ ok: true, msg: `Added ${formatPhp(amount)} toward goal.` });
  });
}

function openGoalForm({ slotEl, goal = null, onChanged }) {
  openPlanForm({
    slotEl,
    kind: 'goal',
    id: goal?.id,
    heading: goal ? 'Edit Goal' : 'New Income Goal',
    fields: `
      <div class="field">
        <label for="gl-name">Goal Name *</label>
        <input type="text" id="gl-name" required placeholder="e.g., Vet Emergency Fund" value="${esc(goal?.name || '')}" />
      </div>
      <div class="field">
        <label for="gl-target">Target Amount (PHP) *</label>
        <input type="number" step="0.01" min="1" id="gl-target" required placeholder="40000" value="${goal ? goal.target : ''}" />
      </div>
      <div class="field">
        <label>Target Date (Optional)</label>
        ${renderEditorialDateField({ id: 'gl-date', value: goal?.target_date || '', placeholder: 'Optional target date' })}
      </div>
      <div class="field">
        <label for="gl-start">${goal ? 'Added by Hand (PHP)' : 'Starting Saved (PHP)'}</label>
        <input type="number" step="0.01" min="0" id="gl-start" value="${goal ? goal.byHand : 0}" />
      </div>
    `,
    mount: () => mountEditorialCalendar({ id: 'gl-date', allowClear: true, placeholder: 'Optional target date' }),
    categoryLabel: 'Funded By Income Categories',
    categories: [['ALL', 'All Income'], ['MANUAL_ONLY', 'Manual Only'], ...INCOME_CATEGORIES.map((c) => [c, c])],
    selected: goal ? goal.cats : ['ALL'],
    soloKeys: ['ALL', 'MANUAL_ONLY'],
    look: goal ? goal.look : { image: '', color: 'sage' },
    images: GOAL_IMAGES,
    imageSrc: goalImageSrc,
    readFields: () => ({
      name: document.getElementById('gl-name').value.trim(),
      target_php: Number(document.getElementById('gl-target').value),
      target_date: document.getElementById('gl-date').value || null,
      manual_saved_php: Number(document.getElementById('gl-start').value || 0)
    }),
    deleteNote: 'Your recorded income stays.',
    onChanged
  });
}

// ============================================================================
// 4. REPORTS SUB-VIEW (Cash Flow · Account Balances · Planned Outlook)
// ============================================================================
// Moves a YYYY-MM-DD date without the time zone changing the day
function shiftIso(iso, { days = 0, months = 0 }) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function renderReportCard({ art, label, value, text = formatPhp(value), sub, badge = '' }) {
  return `
    <div class="rep-card">
      <div class="rep-card-art"><img src="/assets/illustrations/${art}.webp" alt="" /></div>
      <div class="rep-card-text">
        <div class="rep-card-label">${label}</div>
        <div class="rep-card-value">${esc(text)}</div>
        <div class="rep-card-sub"><span>${sub}</span>${badge}</div>
      </div>
    </div>
  `;
}

// One group of the Cash Flow table: a total row, then a row for each category
function renderReportGroup({ kind, title, entries, total, before, rows }) {
  // More income or less spending is good (green); the opposite is red
  const change = (st) => {
    if (st.prev === 0) return ['New', kind === 'income'];
    const pct = Math.round(((st.cur - st.prev) / st.prev) * 100);
    return [`${pct > 0 ? '+' : ''}${pct}%`, pct === 0 ? null : (pct > 0) === (kind === 'income')];
  };
  return `
    <tbody class="rep-group is-${kind}">
      <tr class="rep-total">
        <th scope="rowgroup">${title}<span class="rep-count" aria-hidden="true">${entries}</span></th>
        <td class="num-col rep-entries"><span class="rep-entries-box">${entries}</span></td>
        <td class="num-col rep-now">${esc(formatPhp(total))}</td>
        <td class="num-col rep-before">${esc(formatPhp(before))}</td>
        <td class="num-col rep-change">—</td>
      </tr>
      ${rows.map(([cat, st]) => {
        const [text, good] = change(st);
        return `
          <tr>
            <td class="rep-cat">${esc(cat)}</td>
            <td class="num-col rep-entries">${st.entries}</td>
            <td class="num-col rep-now">${esc(formatPhp(st.cur))}</td>
            <td class="num-col rep-before">${esc(formatPhp(st.prev))}</td>
            <td class="num-col rep-change"><span class="rep-badge ${good === null ? '' : good ? 'is-good' : 'is-bad'}">${text}</span></td>
          </tr>
        `;
      }).join('')}
    </tbody>
  `;
}

// --- Planned Outlook: how long the money lasts at the recent spending pace ---
export function projectBalance({ transactions, currentBalance, today }) {
  const spent = new Map();
  for (const t of transactions) {
    if (!t.is_void && t.tx_type === 'Expense') spent.set(t.tx_date, (spent.get(t.tx_date) || 0) + Number(t.amount_php || 0));
  }
  // Oldest first: the 30 days that end today
  const lastDays = Array.from({ length: 30 }, (_, i) => spent.get(shiftIso(today, { days: i - 29 })) || 0);
  const sum = (list) => list.reduce((a, v) => a + v, 0);
  const perDay = sum(lastDays) / 30;
  let busiestWeek = 0;
  for (let i = 0; i + 7 <= 30; i += 1) busiestWeek = Math.max(busiestWeek, sum(lastDays.slice(i, i + 7)));

  // Spending stops at zero; a balance already below zero stays where it is
  const floor = Math.min(0, currentBalance);
  const plan = (pace) => {
    const days = pace > 0 && currentBalance > 0 ? currentBalance / pace : Infinity;
    return { pace, days, on: (day) => (pace > 0 ? Math.max(floor, currentBalance - pace * day) : currentBalance) };
  };
  const usual = plan(perDay);
  const runsOut = usual.days <= 30 + 1e-9 ? shiftIso(today, { days: Math.ceil(usual.days - 1e-9) }) : null;
  // Only worth showing when it tells something other than the usual pace
  const busy = currentBalance > 0 && busiestWeek / 7 > perDay * 1.001 ? plan(busiestWeek / 7) : null;
  return { perDay, usual, busy, lowest: usual.on(30), runsOut };
}

const minusPhp = (v) => (v > 0 ? `–${formatPhp(v)}` : formatPhp(0));

function shortPeso(v) {
  const abs = Math.abs(v);
  const short = (n, unit) => `₱${Number.isInteger(n) ? n : n.toFixed(1)}${unit}`;
  if (abs >= 1e6) return short(abs / 1e6, 'M');
  if (abs >= 1000) return short(abs / 1000, 'k');
  return `₱${Math.round(abs)}`;
}

const shortDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

let measureCtx = null;
function textWidth(text, size) {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = `600 ${size}px "Plus Jakarta Sans", sans-serif`;
  return Math.max(measureCtx.measureText(text).width, text.length * size * 0.5);
}

// The same chart is drawn for five widths, so its text stays readable; CSS shows the one that fits
const OUTLOOK_SIZES = [
  { name: 'wide', width: 1272, left: 133, right: 89, height: 202, font: 13, dot: 6, cat: 74 },
  { name: 'large', width: 1040, left: 60, right: 88, height: 202, font: 13, dot: 6, cat: 74 },
  { name: 'medium', width: 740, left: 52, right: 84, height: 200, font: 13, dot: 6, cat: 70 },
  { name: 'narrow', width: 330, left: 44, right: 12, height: 190, font: 12, dot: 5, cat: 58, small: true },
  { name: 'tiny', width: 250, left: 38, right: 5, height: 180, font: 11, dot: 4.5, cat: 48, small: true }
];

function renderOutlookChart(size, { outlook, currentBalance, today }) {
  const { usual, busy } = outlook;
  const { width, left, right, height, font } = size;
  const plotW = width - left - right;
  const maxV = Math.max(2000, Math.ceil((currentBalance * 1.2) / 1000) * 1000);
  const xOf = (day) => left + (plotW * day) / 30;
  const yOf = (v) => height - (Math.max(0, v) / maxV) * height;
  const yOn = (plan, day) => yOf(plan.on(Math.min(30, Math.max(0, day))));
  const dayAt = (x) => ((x - left) / plotW) * 30;
  const isLow = usual.on(30) < currentBalance;

  // A line also bends on the day the money runs out
  const pathOf = (plan) => [...new Set([0, 10, 20, 30, ...(plan.days < 30 ? [plan.days] : [])])]
    .sort((a, b) => a - b)
    .map((d, i) => `${i ? 'L' : 'M'} ${xOf(d).toFixed(1)} ${yOn(plan, d).toFixed(1)}`)
    .join(' ');

  // Amount boxes sit just above their point and move up when they would touch the line or each other
  const boxH = font * 2 + 2;
  const tagFont = font - 2.5;
  const boxes = [0, 10, 20, 30].map((day) => {
    const text = formatPhp(usual.on(day));
    const tag = day === 0 ? 'Today' : day === 30 && isLow ? 'Projected Low' : '';
    const textW = textWidth(text, font);
    const tagW = tag ? textWidth(tag, tagFont) + 12 : 0;
    const w = textW + 19 + (tag ? tagW + 6 : 0);
    const x = day === 0 ? left - 5 : Math.min(xOf(day) - w / 2, width - w - 1);
    return { day, text, tag, textW, tagW, w, x };
  });
  const placed = [];
  for (const box of [boxes[0], boxes[3], boxes[1], boxes[2]]) {
    const lineTop = Math.min(yOn(usual, dayAt(box.x)), yOn(usual, box.day));
    box.y = lineTop - (box.day === 0 ? 13 : 11) - boxH;
    let hit;
    while ((hit = placed.find((p) => box.x < p.x + p.w + 4 && p.x < box.x + box.w + 4 && box.y < p.y + boxH + 4 && p.y < box.y + boxH + 4))) {
      box.y = hit.y - boxH - 5;
    }
    placed.push(box);
  }
  const top = Math.min(-8, ...boxes.map((b) => b.y - 4));

  // The sleeping cat lies on the bottom line where it covers nothing, as close to +30 Days as possible
  const catH = (size.cat * 72) / 88;
  const catY = height - catH * 0.84;
  const isFree = (x) => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map((t) => dayAt(x + size.cat * t)).filter((d) => d <= 30.2);
    const lines = busy ? [usual, busy] : [usual];
    return x + size.cat <= width
      && steps.every((d) => lines.every((l) => yOn(l, d) < catY - 9))
      && boxes.every((b) => b.x > x + size.cat || b.x + b.w < x || b.y + boxH < catY - 2);
  };
  const catX = [xOf(30) - size.cat + 7, xOf(30) + 11, ...Array.from({ length: 30 }, (_, i) => xOf(29.5 - i) - size.cat)]
    .find((x) => x >= left && isFree(x));

  const fillId = `outlookFill-${size.name}`;
  const n = (v) => v.toFixed(1);
  return `
    <svg class="out-chart is-${size.name}" viewBox="0 ${n(top)} ${width} ${n(height + 48 - top)}" role="img" aria-label="Balance for the next 30 days: ${esc(boxes.map((b) => `${b.day === 0 ? 'today' : `in ${b.day} days`} ${b.text}`).join(', '))}">
      <defs>
        <linearGradient id="${fillId}" gradientUnits="userSpaceOnUse" x1="0" y1="${n(yOf(currentBalance))}" x2="0" y2="${height}">
          <stop offset="0" stop-color="#CFE5DA"/>
          <stop offset=".45" stop-color="#E4F0E8"/>
          <stop offset=".8" stop-color="#F9FAEE"/>
          <stop offset="1" stop-color="#FFFDF1"/>
        </linearGradient>
      </defs>
      <path d="${pathOf(usual)} L ${n(xOf(30))} ${height} L ${left} ${height} Z" fill="url(#${fillId})"/>
      ${[0, 0.25, 0.5, 0.75, 1].map((t) => {
        const y = yOf(t * maxV);
        return `
          <line class="${t === 0 ? 'out-base' : 'out-guide'}" x1="${left}" y1="${n(y)}" x2="${n(t === 0 && catX > xOf(30) ? catX + size.cat - 6 : xOf(30))}" y2="${n(y)}"/>
          <text class="out-axis" x="${left - 11}" y="${n(y + font * 0.33)}" font-size="${font}" text-anchor="end">${shortPeso(t * maxV)}</text>
        `;
      }).join('')}
      ${catX === undefined ? '' : `<image href="/assets/illustrations/outlook-sleeping-cat.svg" x="${n(catX)}" y="${n(catY)}" width="${size.cat}" height="${n(catH)}"/>`}
      ${busy ? `
        <polyline class="out-busy" points="${pathOf(busy).replace(/[ML] /g, '')}" fill="none"/>
        ${[10, 20, 30].map((d) => `<g class="out-busy-paw" transform="translate(${n(xOf(d) - 7)} ${n(yOn(busy, d) - 7)}) scale(.58)"><title>${esc(formatPhp(busy.on(d)))} if you spend like your busiest week</title>${BUD_PAW}</g>`).join('')}
      ` : ''}
      <path class="out-line" d="${pathOf(usual)}" fill="none"/>
      ${boxes.filter((b) => yOn(usual, b.day) - b.y - boxH > 22).map((b) => `<line class="out-stem" x1="${n(xOf(b.day))}" y1="${n(b.y + boxH)}" x2="${n(xOf(b.day))}" y2="${n(yOn(usual, b.day))}"/>`).join('')}
      ${boxes.map((b) => {
        const date = shortDate(shiftIso(today, { days: b.day }));
        const label = b.day ? `+${b.day} Days` : size.small ? 'Today' : `Today (${date})`;
        const x = xOf(b.day);
        const y = yOn(usual, b.day);
        const labelX = b.day === 30 && size.small ? x + 4 : x;
        const anchor = b.day === 0 ? 'start' : b.day === 30 ? 'end' : 'middle';
        return `
          <circle cx="${n(x)}" cy="${n(y)}" r="${size.dot}" class="out-dot ${b.day === 30 ? 'is-last' : ''}"><title>${esc(label)}: ${esc(b.text)}</title></circle>
          <g class="out-box ${b.day === 30 && b.tag ? 'is-low' : ''}">
            <rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(boxH)}" rx="7"/>
            <text x="${n(b.x + 9.5)}" y="${n(b.y + boxH / 2 + font * 0.35)}" font-size="${font}">${esc(b.text)}</text>
            ${b.tag ? `
              <rect class="out-tag" x="${n(b.x + b.textW + 15.5)}" y="${n(b.y + 5)}" width="${n(b.tagW)}" height="${n(boxH - 10)}" rx="${n((boxH - 10) / 2)}"/>
              <text class="out-tag-text" x="${n(b.x + b.textW + 15.5 + b.tagW / 2)}" y="${n(b.y + boxH / 2 + tagFont * 0.35)}" font-size="${tagFont}" text-anchor="middle">${b.tag}</text>
            ` : ''}
          </g>
          <text class="out-axis" x="${n(labelX)}" y="${height + 30}" font-size="${size.small ? font - 1 : font}" text-anchor="${anchor}">${esc(label)}</text>
          ${b.day || size.small ? `<text class="out-date" x="${n(labelX)}" y="${height + 45}" font-size="${font - 2}" text-anchor="${anchor}">${esc(date)}</text>` : ''}
        `;
      }).join('')}
    </svg>
  `;
}

function renderOutlook({ transactions, currentBalance }) {
  const today = todayLocal();
  const outlook = projectBalance({ transactions: transactions || [], currentBalance, today });
  const { perDay, busy, runsOut } = outlook;
  const [state, icon, text] = currentBalance <= 0
    ? ['is-warning', '!', currentBalance < 0 ? 'Balance Is Below ₱0' : 'No Money Left']
    : perDay === 0 ? ['', '', 'No Recent Spending']
      : runsOut ? ['is-warning', '!', `May Run Out Around ${shortDate(runsOut)}`]
        : ['', '✓', '30-Day Outlook Stable'];
  const card = (art, label, value, sub) => renderReportCard({ art, label: `${budPaw()}${label}`, text: value, sub });
  return `
    <div class="rep-cards out-cards ${Math.abs(currentBalance) >= 1e6 ? 'is-long' : ''}">
      ${card('outlook-cash', 'Cash Now', formatPhp(currentBalance), 'Current available balance')}
      ${card('outlook-lowest', 'Projected Lowest Point', formatPhp(outlook.lowest), 'Next 30 days estimate')}
      ${card('outlook-outflow', 'Est. Daily Outflow', formatPhp(perDay), 'Based on recent spending pace')}
    </div>
    <div class="fin-report-card out-card">
      <div class="out-head">
        <div>
          <div class="out-label">${budPaw()}Next 30 Days Balance Projection</div>
          <h3 class="out-title">Balance Projection Over Time</h3>
          <p class="out-sub">Estimated runway assuming current average daily spending pace.</p>
        </div>
        <div class="out-pills">
          <span class="out-pill is-pace"><i aria-hidden="true"></i>Runway Projection · ${esc(minusPhp(perDay))} / day</span>
          <span class="out-pill ${state}">${icon === '✓' ? budLine('<path d="M5 12.5l4.7 4.7L19 7.5"/>') : icon ? budLine('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.2v.1"/>') : ''}${esc(text)}</span>
        </div>
      </div>
      <div class="out-chart-wrap">
        ${OUTLOOK_SIZES.map((size) => renderOutlookChart(size, { outlook, currentBalance, today })).join('')}
      </div>
      ${busy ? `<p class="out-note"><span aria-hidden="true"></span>Dotted line: if you spend like your busiest week (${esc(formatPhp(busy.pace))} / day)</p>` : ''}
    </div>
  `;
}

export function renderReportsSection({ transactions, currentBalance, reportTab, reportRange, balances, balanceRange }) {
  const activeTx = (transactions || []).filter((t) => !t.is_void);
  const today = todayLocal();
  const daysAgo = (n) => shiftIso(today, { days: -n });
  const monthStart = `${today.slice(0, 7)}-01`;
  const firstDate = activeTx.reduce((min, t) => (t.tx_date < min ? t.tx_date : min), today);
  const daysSince = (iso) => Math.round((Date.parse(today) - Date.parse(iso)) / 86400000) + 1;
  // "days" is what the per-day averages divide by; "before" is the period to compare with
  const period = {
    all: { start: firstDate, days: daysSince(firstDate) },
    today: { start: today, days: 1, before: [daysAgo(1), daysAgo(1)] },
    '7d': { start: daysAgo(6), days: 7, before: [daysAgo(13), daysAgo(7)] },
    '30d': { start: daysAgo(29), days: 30, before: [daysAgo(59), daysAgo(30)] },
    month: {
      start: monthStart,
      days: daysSince(monthStart),
      before: [shiftIso(monthStart, { months: -1 }), shiftIso(monthStart, { days: -1 })]
    }
  }[reportRange];
  const daysCount = period.days;

  const periodTx = reportRange === 'all' ? activeTx : activeTx.filter((t) => t.tx_date >= period.start && t.tx_date <= today);
  const prevTx = period.before ? activeTx.filter((t) => t.tx_date >= period.before[0] && t.tx_date <= period.before[1]) : [];

  const sumOf = (list, type) => list.filter((t) => t.tx_type === type).reduce((a, t) => a + Number(t.amount_php || 0), 0);
  const periodInc = sumOf(periodTx, 'Income');
  const periodExp = sumOf(periodTx, 'Expense');
  const cashMargin = periodInc - periodExp;
  const incPerDay = periodInc / Math.max(1, daysCount);
  const expPerDay = periodExp / Math.max(1, daysCount);
  const avgText = `Avg across ${daysCount} day${daysCount === 1 ? '' : 's'}`;

  // Category comparison table
  const buildCatRows = (type) => {
    const map = new Map();
    for (const t of periodTx.filter((x) => x.tx_type === type)) {
      const cur = map.get(t.category) || { entries: 0, cur: 0, prev: 0 };
      cur.entries += 1;
      cur.cur += Number(t.amount_php || 0);
      map.set(t.category, cur);
    }
    for (const t of prevTx.filter((x) => x.tx_type === type)) {
      const cur = map.get(t.category) || { entries: 0, cur: 0, prev: 0 };
      cur.prev += Number(t.amount_php || 0);
      map.set(t.category, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].cur - a[1].cur);
  };

  return `
    <section style="padding:20px 0;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap; margin-bottom:18px;">
        <div class="rep-tabs">
          ${[
            ['cashflow', 'Cash Flow'],
            ['balances', 'Account Balances'],
            ['outlook', 'Planned Outlook']
          ].map(([k, lbl]) => `
            <button type="button" class="rep-tab ${reportTab === k ? 'active' : ''}" aria-pressed="${reportTab === k}" data-rep-tab="${k}">${lbl}</button>
          `).join('')}
        </div>
        ${reportTab === 'cashflow' ? `
          <div class="rep-ranges">
            ${[
              ['all', 'All Dates'],
              ['today', 'Today'],
              ['7d', 'Last 7 Days'],
              ['30d', 'Last 30 Days'],
              ['month', 'This Month']
            ].map(([k, lbl]) => `
              <button type="button" class="rep-range ${reportRange === k ? 'active' : ''}" aria-pressed="${reportRange === k}" data-rep-range="${k}">${lbl}</button>
            `).join('')}
          </div>
        ` : reportTab === 'balances' ? `
          <div class="rep-ranges">
            ${BALANCE_RANGES.map(([k, lbl]) => `
              <button type="button" class="rep-range ${balanceRange === k ? 'active' : ''}" aria-pressed="${balanceRange === k}" data-bal-range="${k}">${lbl}</button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      ${reportTab === 'cashflow' ? `
        <div class="rep-cards">
          ${renderReportCard({
            art: 'report-margin',
            label: 'Cash Margin',
            value: cashMargin,
            sub: 'Net over selected period',
            badge: cashMargin === 0 ? '' : `<span class="rep-net ${cashMargin < 0 ? 'is-loss' : ''}">${cashMargin < 0 ? 'Net Loss' : 'Net Profit'}</span>`
          })}
          ${renderReportCard({ art: 'report-income', label: 'Income a Day', value: incPerDay, sub: avgText })}
          ${renderReportCard({ art: 'report-expenses', label: 'Expenses a Day', value: expPerDay, sub: avgText })}
        </div>

        <div class="rep-table-wrap">
          <table class="rep-table">
            <colgroup><col style="width:28%"><col style="width:12.5%"><col style="width:20%"><col style="width:24.6%"><col></colgroup>
            <thead>
              <tr><th>Category</th><th class="num-col">Entries</th><th class="num-col">This Period</th><th class="num-col">Period Before</th><th class="num-col">Change</th></tr>
            </thead>
            ${renderReportGroup({
              kind: 'income',
              title: 'Income',
              entries: periodTx.filter((t) => t.tx_type === 'Income').length,
              total: periodInc,
              before: sumOf(prevTx, 'Income'),
              rows: buildCatRows('Income')
            })}
            <tbody class="rep-gap" aria-hidden="true"><tr><td colspan="5"></td></tr></tbody>
            ${renderReportGroup({
              kind: 'expense',
              title: 'Expenses',
              entries: periodTx.filter((t) => t.tx_type === 'Expense').length,
              total: periodExp,
              before: sumOf(prevTx, 'Expense'),
              rows: buildCatRows('Expense')
            })}
          </table>
        </div>
      ` : reportTab === 'balances' ? renderBalancesSection({ balances, balanceRange, currentBalance }) : renderOutlook({ transactions, currentBalance })}
    </section>
  `;
}
