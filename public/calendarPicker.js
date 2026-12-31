import { esc, todayLocal } from './api.js';

const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CAL_DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function formatEditorialDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${SHORT_MONTHS[m - 1]} ${d}, ${y}`;
}

export function renderEditorialDateField({ id, name = '', value = '', placeholder = 'Select date' }) {
  const display = value ? formatEditorialDate(value) : placeholder;
  return `
    <div class="fcal-wrap" data-fcal-wrap="${esc(id)}">
      <input type="hidden" id="${esc(id)}" ${name ? `name="${esc(name)}"` : ''} value="${esc(value || '')}" />
      <button type="button" class="fcal-trigger" id="${esc(id)}-trigger" aria-haspopup="dialog" aria-expanded="false">
        <span id="${esc(id)}-display" class="${value ? '' : 'muted'}">${esc(display)}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
        </svg>
      </button>
      <div class="fcal-popover" id="${esc(id)}-popover" hidden></div>
    </div>
  `;
}

export function mountEditorialCalendar({ id, maxIso = null, minIso = null, allowClear = false, placeholder = 'Select date' }) {
  const hiddenInput = document.getElementById(id);
  const triggerBtn = document.getElementById(`${id}-trigger`);
  const displayEl = document.getElementById(`${id}-display`);
  const popoverEl = document.getElementById(`${id}-popover`);
  if (!triggerBtn || !hiddenInput || !popoverEl) return;

  let open = false;
  let pickerView = 'days';
  const today = todayLocal();
  const maxYear = maxIso ? Number(maxIso.slice(0, 4)) : Number(today.slice(0, 4)) + 3;
  const maxMonth = maxIso ? Number(maxIso.slice(5, 7)) : 12;
  const minYear = minIso ? Number(minIso.slice(0, 4)) : maxYear - 10;

  const initIso = hiddenInput.value || today;
  let [viewYear, viewMonth] = initIso.split('-').map(Number);

  function setDateVal(iso) {
    hiddenInput.value = iso;
    if (displayEl) {
      displayEl.textContent = iso ? formatEditorialDate(iso) : placeholder;
      displayEl.classList.toggle('muted', !iso);
    }
  }

  function closeCal() {
    if (!open) return;
    open = false;
    pickerView = 'days';
    popoverEl.hidden = true;
    triggerBtn.classList.remove('is-open');
    triggerBtn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', handleOutsideClick);
  }

  function handleOutsideClick(e) {
    if (!popoverEl.contains(e.target) && !triggerBtn.contains(e.target)) {
      closeCal();
    }
  }

  function renderCalendar(slideDir = 0) {
    const selectedIso = hiddenInput.value || '';

    if (pickerView === 'months') {
      const years = [];
      const topY = Math.max(maxYear, viewYear);
      const botY = Math.min(minYear, topY - 5);
      for (let y = topY; y >= botY; y--) years.push(y);

      popoverEl.innerHTML = `
        <div class="fcal-head">
          <button type="button" class="fcal-nav" data-fcal-act="back-days" aria-label="Back to days">&lsaquo;</button>
          <div class="fcal-month-label">Jump to Month / Year</div>
          <span style="width:30px;"></span>
        </div>
        <div class="fcal-year-pills">
          ${years.map((y) => `
            <button type="button" class="fcal-year-pill ${y === viewYear ? 'is-selected' : ''}" data-yr="${y}">${y}</button>
          `).join('')}
        </div>
        <div class="fcal-month-grid" data-fcal-body>
          ${SHORT_MONTHS.map((mName, idx) => {
            const mNum = idx + 1;
            const tooLate = maxIso && (viewYear > maxYear || (viewYear === maxYear && mNum > maxMonth));
            const tooEarly = minIso && `${viewYear}-${String(mNum).padStart(2, '0')}` < minIso.slice(0, 7);
            return `
              <button type="button" class="fcal-month-btn ${mNum === viewMonth ? 'is-selected' : ''}" data-mo="${mNum}" ${tooLate || tooEarly ? 'disabled' : ''}>${mName}</button>
            `;
          }).join('')}
        </div>
        <div class="fcal-foot" style="display:flex; justify-content:space-between; align-items:center;">
          ${allowClear ? '<button type="button" class="fcal-today-btn" data-fcal-act="clear" style="color:var(--ink-muted);">Clear</button>' : '<span></span>'}
          <button type="button" class="fcal-today-btn" data-fcal-act="today">Jump to Today</button>
        </div>
      `;

      const bodyEl = popoverEl.querySelector('[data-fcal-body]');
      if (bodyEl && typeof bodyEl.animate === 'function') {
        bodyEl.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 170, easing: 'ease-out' });
      }

      popoverEl.querySelector('[data-fcal-act="back-days"]').addEventListener('click', (e) => {
        e.stopPropagation();
        pickerView = 'days';
        renderCalendar(0);
      });
      popoverEl.querySelectorAll('.fcal-year-pill').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          viewYear = Number(btn.dataset.yr);
          if (maxIso && viewYear === maxYear && viewMonth > maxMonth) viewMonth = maxMonth;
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
      const clearBtn = popoverEl.querySelector('[data-fcal-act="clear"]');
      if (clearBtn) {
        clearBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          setDateVal('');
          closeCal();
        });
      }
      popoverEl.querySelector('[data-fcal-act="today"]').addEventListener('click', (e) => {
        e.stopPropagation();
        const t = todayLocal();
        if ((!maxIso || t <= maxIso) && (!minIso || t >= minIso)) {
          setDateVal(t);
          closeCal();
        }
      });
      return;
    }

    const firstDow = new Date(viewYear, viewMonth - 1, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push('<span class="fcal-empty"></span>');
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isDisabled = Boolean((maxIso && iso > maxIso) || (minIso && iso < minIso));
      const isSelected = iso === selectedIso;
      const isToday = iso === today;
      cells.push(`
        <button type="button" class="fcal-day ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}" data-iso="${iso}" ${isDisabled ? 'disabled' : ''}>${day}</button>
      `);
    }

    const curYm = `${viewYear}-${String(viewMonth).padStart(2, '0')}`;
    const canGoNext = !maxIso || curYm < maxIso.slice(0, 7);
    const canGoPrev = !minIso || curYm > minIso.slice(0, 7);

    popoverEl.innerHTML = `
      <div class="fcal-head">
        <button type="button" class="fcal-nav" data-fcal-act="prev" aria-label="Previous month" ${canGoPrev ? '' : 'disabled'}>&lsaquo;</button>
        <button type="button" class="fcal-month-switch" data-fcal-act="open-months" title="Jump to any month or year">
          <span>${FULL_MONTHS[viewMonth - 1]} ${viewYear}</span>
          <span class="fcal-caret">&#9662;</span>
        </button>
        <button type="button" class="fcal-nav" data-fcal-act="next" aria-label="Next month" ${canGoNext ? '' : 'disabled'}>&rsaquo;</button>
      </div>
      <div class="fcal-weekdays">
        ${CAL_DAYS.map((d) => `<span>${d}</span>`).join('')}
      </div>
      <div class="fcal-grid" data-fcal-body>
        ${cells.join('')}
      </div>
      <div class="fcal-foot" style="display:flex; justify-content:space-between; align-items:center;">
        ${allowClear ? '<button type="button" class="fcal-today-btn" data-fcal-act="clear" style="color:var(--ink-muted);">Clear</button>' : '<span></span>'}
        <button type="button" class="fcal-today-btn" data-fcal-act="today">Jump to Today</button>
      </div>
    `;

    const gridBody = popoverEl.querySelector('[data-fcal-body]');
    if (gridBody && slideDir !== 0 && typeof gridBody.animate === 'function') {
      gridBody.animate(
        [
          { opacity: 0, transform: `translateX(${slideDir * 22}px)` },
          { opacity: 1, transform: 'translateX(0px)' }
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }

    popoverEl.querySelector('[data-fcal-act="open-months"]').addEventListener('click', (e) => {
      e.stopPropagation();
      pickerView = 'months';
      renderCalendar(0);
    });
    const prevBtn = popoverEl.querySelector('[data-fcal-act="prev"]');
    if (prevBtn) {
      prevBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canGoPrev) return;
        viewMonth -= 1;
        if (viewMonth < 1) { viewMonth = 12; viewYear -= 1; }
        renderCalendar(-1);
      });
    }
    const nextBtn = popoverEl.querySelector('[data-fcal-act="next"]');
    if (nextBtn) {
      nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canGoNext) return;
        viewMonth += 1;
        if (viewMonth > 12) { viewMonth = 1; viewYear += 1; }
        renderCalendar(1);
      });
    }
    popoverEl.querySelectorAll('.fcal-day:not(:disabled)').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setDateVal(btn.dataset.iso);
        closeCal();
      });
    });
    const clearBtn = popoverEl.querySelector('[data-fcal-act="clear"]');
    if (clearBtn) {
      clearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setDateVal('');
        closeCal();
      });
    }
    popoverEl.querySelector('[data-fcal-act="today"]').addEventListener('click', (e) => {
      e.stopPropagation();
      const t = todayLocal();
      if ((!maxIso || t <= maxIso) && (!minIso || t >= minIso)) {
        setDateVal(t);
        const [ty, tm] = t.split('-').map(Number);
        viewYear = ty;
        viewMonth = tm;
        closeCal();
      }
    });
  }

  triggerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (open) {
      closeCal();
      return;
    }
    open = true;
    pickerView = 'days';
    const cur = hiddenInput.value || todayLocal();
    [viewYear, viewMonth] = cur.split('-').map(Number);
    popoverEl.hidden = false;
    triggerBtn.classList.add('is-open');
    triggerBtn.setAttribute('aria-expanded', 'true');
    renderCalendar(0);
    if (typeof popoverEl.animate === 'function') {
      popoverEl.animate(
        [
          { opacity: 0, transform: 'translateY(-6px) scale(0.98)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' }
        ],
        { duration: 190, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }
    window.setTimeout(() => document.addEventListener('click', handleOutsideClick), 0);
  });
}
