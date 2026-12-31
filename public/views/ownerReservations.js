import { apiFetch, breedLabel, esc, formatPhp, todayLocal } from '../api.js';
import { catIconSrc, catThumb } from '../catIcons.js';
import { mountEditorialCalendar, renderEditorialDateField } from '../calendarPicker.js';
import { bindNotice, renderNotice } from '../notice.js';
import { openPopup, savePopup } from '../popup.js';
import { showReceiptAnimation } from '../receipt.js';
import { playSound } from '../sounds.js';
import { UNASSIGNED, paymentName, walletIconSvg } from '../walletLooks.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME_SLOTS = ['9:00 AM', '10:00 AM', '11:00 AM', '1:00 PM', '2:00 PM', '3:00 PM', '4:00 PM'];

const ICONS = {
  paw: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><g transform="rotate(30 12 12)"><ellipse cx="4.9" cy="11.2" rx="2.1" ry="2.8" transform="rotate(-24 4.9 11.2)"/><ellipse cx="9.2" cy="6" rx="2.2" ry="3.1" transform="rotate(-6 9.2 6)"/><ellipse cx="14.8" cy="6" rx="2.2" ry="3.1" transform="rotate(6 14.8 6)"/><ellipse cx="19.1" cy="11.2" rx="2.1" ry="2.8" transform="rotate(24 19.1 11.2)"/><path d="M12 11c-3.2 0-6.4 3.6-6.4 6.6 0 2 1.4 3.2 3.2 3.2 1.2 0 2.1-.6 3.2-.6s2 .6 3.2.6c1.8 0 3.2-1.2 3.2-3.2 0-3-3.2-6.6-6.4-6.6Z"/></g></svg>',
  pawUpright: '<svg class="res-paw-upright" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><ellipse cx="4.9" cy="11.2" rx="2.1" ry="2.8" transform="rotate(-24 4.9 11.2)"/><ellipse cx="9.2" cy="6" rx="2.2" ry="3.1" transform="rotate(-6 9.2 6)"/><ellipse cx="14.8" cy="6" rx="2.2" ry="3.1" transform="rotate(6 14.8 6)"/><ellipse cx="19.1" cy="11.2" rx="2.1" ry="2.8" transform="rotate(24 19.1 11.2)"/><path d="M12 11c-3.2 0-6.4 3.6-6.4 6.6 0 2 1.4 3.2 3.2 3.2 1.2 0 2.1-.6 3.2-.6s2 .6 3.2.6c1.8 0 3.2-1.2 3.2-3.2 0-3-3.2-6.6-6.4-6.6Z"/></svg>',
  whiskers: '<svg class="res-whiskers" viewBox="0 0 372 160" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" aria-hidden="true"><path d="M28 38Q86 35 138 60M6 90Q70 73 140 80M44 136Q80 104 136 99M344 38Q286 35 224 60M366 90Q300 73 224 77M328 140Q280 104 224 99"/></svg>',
  chevLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 5 8 12 15 19"/></svg>',
  chevRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 5 16 12 9 19"/></svg>',
  arrow: '<svg viewBox="0 0 24 12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="to"><path d="M1.5 6h20"/><path d="m16.5 1.5 5 4.5-5 4.5"/></svg>',
  cat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7 1.39-.58 4.72.23 6.5 2.23A9.04 9.04 0 0 1 12 5Z"/><path d="M8 14v.5"/><path d="M16 14v.5"/><path d="M11.25 16.25h1.5L12 17l-.75-.75Z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
  card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',


  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  chevDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>'
};

const PAYMENT_NAMES = { 'Full Balance': 'Full Payment' };
const kindName = (kind) => PAYMENT_NAMES[kind] || kind;

function parseIso(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function toIso(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso, days) {
  const dt = parseIso(iso);
  if (!dt) return null;
  dt.setDate(dt.getDate() + days);
  return toIso(dt);
}

function formatReadableDate(iso) {
  const dt = parseIso(iso);
  if (!dt) return '';
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatLongDate(iso) {
  const dt = parseIso(iso);
  if (!dt) return 'Date TBD';
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function animateEl(el, keyframes, opts) {
  if (!el || typeof el.animate !== 'function') return;
  try {
    el.animate(keyframes, opts);
  } catch {
    // ignore animation errors in unsupported environments
  }
}

function animatePhpCount(el, targetAmount, duration = 620) {
  if (!el) return;
  const target = Number(targetAmount || 0);
  if (!Number.isFinite(target) || target === 0) {
    el.textContent = formatPhp(target);
    return;
  }
  const start = performance.now();
  function frame(now) {
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = formatPhp(target * eased);
    if (p < 1) window.requestAnimationFrame(frame);
    else el.textContent = formatPhp(target);
  }
  window.requestAnimationFrame(frame);
}

export async function renderOwnerReservations({ root, state }) {
  let feedback = null;
  let activeTab = 'book'; // 'book' | 'active' | 'history'
  let editingReservation = null;
  let reschedulingResId = null;
  let paymentDraft = null; // what was typed for a payment that failed: { id, installment, amount, date }
  let cardNotice = null; // message shown inside one reservation card: { id, ok, msg }
  let clearHandoverWarning = () => {};
  let saving = false;
  let ignoreClicksUntil = 0;
  let kittenPickerOpen = false;
  let kittenSearch = '';

  const todayStr = todayLocal();
  const todayDate = parseIso(todayStr) || new Date();

  // Booking workbench persistent state
  const booker = {
    catId: null,
    buyerName: '',
    buyerContact: '',
    agreedPrice: '',
    reservationFee: '3000',
    paymentPlan: 'Installment',
    meetupLocation: 'Gateway Cubao',
    logFee: true,
    verifyFee: false,
    skipDate: false,
    selectedDate: '',
    selectedTime: '',
    viewYear: todayDate.getFullYear(),
    viewMonth: todayDate.getMonth()
  };

  let cachedReservations = [];
  let cachedCats = [];
  let cachedWallets = [];

  async function fetchData() {
    const [resData, catsData, balances] = await Promise.all([
      apiFetch('/api/owner/reservations'),
      apiFetch('/api/owner/cats'),
      apiFetch('/api/owner/finances/balances')
    ]);
    cachedWallets = balances.wallets || [];
    cachedReservations = resData.reservations || [];
    cachedCats = catsData.cats || [];
  }

  const activeReservation = (id) => cachedReservations.find((r) => r.id === id && r.status === 'Confirmed');

  function getAvailableCats() {
    return cachedCats.filter((c) => c.status === 'Available');
  }

  function syncDefaultCat() {
    if (reschedulingResId) return;
    const avail = getAvailableCats();
    if (avail.length === 0) {
      booker.catId = null;
      return;
    }
    const existing = avail.find((c) => c.id === booker.catId);
    if (!existing) {
      const first = avail[0];
      booker.catId = first.id;
      booker.agreedPrice = String(first.price_php ?? 0);
      booker.reservationFee = String(Math.min(3000, Number(first.price_php ?? 0)));
    }
  }

  // The day a cat reaches the minimum rehoming age, or today if it already did
  function getReadyDateForCat(cat, minDays) {
    const readyDate = cat && cat.birth_date ? addDaysIso(cat.birth_date, minDays) : '';
    return readyDate > todayStr ? readyDate : todayStr;
  }

  // The first day that can be picked. Only the strict setting blocks early dates.
  function getMinEligibleDateForCat(cat, minDays, strictAge) {
    return strictAge ? getReadyDateForCat(cat, minDays) : todayStr;
  }

  function getBookingsByDate() {
    const map = new Map();
    for (const r of cachedReservations) {
      if (r.status === 'Confirmed' && r.release_date) {
        if (!map.has(r.release_date)) map.set(r.release_date, []);
        map.get(r.release_date).push(r);
      }
    }
    return map;
  }

  function renderBookerWorkbench(minDays, strictAge) {
    const availCats = getAvailableCats();
    const reschedulingRes = reschedulingResId
      ? cachedReservations.find((r) => r.id === reschedulingResId)
      : null;

    const selectedCat = reschedulingRes
      ? cachedCats.find((c) => c.id === reschedulingRes.cat_id) || {
          id: reschedulingRes.cat_id,
          name: reschedulingRes.cat_name,
          cat_code: reschedulingRes.cat_code,
          birth_date: reschedulingRes.cat_birth_date,
          price_php: reschedulingRes.agreed_price_php
        }
      : availCats.find((c) => c.id === booker.catId) || null;

    const minDateIso = getMinEligibleDateForCat(selectedCat, minDays, strictAge);
    const readyDateIso = getReadyDateForCat(selectedCat, minDays);
    const isAgeReadyToday = readyDateIso <= todayStr;
    const ageDays = selectedCat ? Math.round((parseIso(todayStr) - parseIso(selectedCat.birth_date)) / 86400000) : 0;

    // Build calendar cells
    const year = booker.viewYear;
    const month = booker.viewMonth;
    const firstDayIdx = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const bookingsByDate = getBookingsByDate();

    const dayCells = [];
    for (let i = 0; i < firstDayIdx; i++) {
      dayCells.push('<span></span>');
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isDisabled = booker.skipDate || iso < minDateIso;
      const isSelected = !booker.skipDate && booker.selectedDate === iso;
      const isToday = iso === todayStr;
      const hasBooking = bookingsByDate.has(iso);

      const classes = [
        'res-cal-day',
        isDisabled ? 'disabled' : 'available',
        isSelected ? 'selected' : '',
        isToday ? 'today' : ''
      ].filter(Boolean).join(' ');

      dayCells.push(`
        <button type="button" class="${classes}" data-iso="${iso}" ${isDisabled ? 'disabled' : ''} title="${hasBooking ? 'Existing pickup scheduled' : iso}">
          ${d}
          ${hasBooking ? '<span class="res-booked-dot"></span>' : ''}
        </button>
      `);
    }

    const dayBookings = booker.selectedDate ? (bookingsByDate.get(booker.selectedDate) || []) : [];

    return `
      <form id="res-booker-form" class="res-booker-card">
        <!-- FULL-WIDTH DEEP FOREST PINE TOP BAR (Balances Both Columns) -->
        <div class="res-booker-topbar">
          <div class="res-topbar-left">
            ${ICONS.calendar}
            <span>${reschedulingRes ? `Reschedule Handover &middot; ${esc(reschedulingRes.cat_name)}` : 'Reservation &amp; Handover Scheduler'}</span>
            ${ICONS.pawUpright}
          </div>
          <div class="res-topbar-right">
            <span class="res-topbar-tz">
              ${ICONS.clock}
              <span>Handover window: <strong>Manila Time (9:00 AM – 4:00 PM)</strong></span>
            </span>
            ${!reschedulingRes ? `
              <button type="button" id="bk-skip-date" class="res-override-btn ${booker.skipDate ? 'active' : ''}">
                ${ICONS.calendar}
                ${booker.skipDate ? 'Date skipped (TBD)' : 'Skip date (TBD)'}
              </button>
            ` : ''}
          </div>
        </div>

        <div class="res-booker-body">
        <!-- CARD 1: Reservation & Buyer Details -->
        <section class="res-booker-left res-book-panel">
          <div class="res-eyebrow">${reschedulingRes ? 'Reschedule Handover' : 'Reservation Details &amp; Buyer'}</div>
          <div class="res-book-identity">
            ${selectedCat ? `<img class="res-book-avatar" src="${esc(selectedCat.photo_path || catIconSrc(selectedCat.icon) || '/assets/illustrations/cat-portrait-booking.svg')}" alt="" />` : ''}
            <div class="res-book-identity-text">
              <div class="res-left-title-row">
                <h2 class="res-left-title">
                  ${reschedulingRes
                    ? `${esc(reschedulingRes.cat_name)}`
                    : selectedCat
                      ? `${esc(selectedCat.name)} Reservation`
                      : 'No Kittens Available'}
                </h2>
                ${reschedulingRes ? `<button type="button" id="cancel-reschedule" class="btn btn-quiet btn-sm">Cancel</button>` : ''}
              </div>
              ${!reschedulingRes && availCats.length > 0 ? `
                <div class="res-picker-wrap">
                  <button type="button" id="bk-cat-trigger" class="res-picker-trigger ${kittenPickerOpen ? 'open' : ''}" aria-expanded="${kittenPickerOpen ? 'true' : 'false'}">
                    <span>${selectedCat ? `${esc(selectedCat.name)} (${esc(selectedCat.cat_code)}) — ${selectedCat.price_php !== null ? esc(formatPhp(selectedCat.price_php)) : 'Set price'}` : 'Select kitten'}</span>
                    ${ICONS.chevDown}
                  </button>
                  ${kittenPickerOpen ? `
                    <div class="res-picker-menu" id="bk-cat-menu">
                      <div class="res-picker-search">
                        <div class="res-input-icon-wrap">
                          ${ICONS.search}
                          <input type="text" id="bk-cat-search" placeholder="Search kitten name, breed, code..." value="${esc(kittenSearch)}" autocomplete="off" />
                        </div>
                      </div>
                      <div class="res-picker-list" id="bk-cat-list">
                        ${availCats
                          .filter((c) => {
                            if (!kittenSearch) return true;
                            const q = kittenSearch.toLowerCase();
                            return `${c.name} ${c.cat_code} ${breedLabel(c.breed_name)}`.toLowerCase().includes(q);
                          })
                          .map((c) => `
                            <button type="button" class="res-picker-option ${c.id === booker.catId ? 'active' : ''}" data-cat-id="${c.id}">
                              <span class="res-picker-thumb">
                                ${catThumb(c)}
                              </span>
                              <span class="res-picker-info">
                                <div class="res-picker-name">${esc(c.name)} <span class="muted" style="font-weight:400;">(${esc(c.cat_code)})</span></div>
                                <div class="res-picker-meta">${esc(breedLabel(c.breed_name))}</div>
                              </span>
                              <span class="res-picker-price">${c.price_php !== null ? esc(formatPhp(c.price_php)) : '—'}</span>
                            </button>
                          `).join('') || '<div class="muted" style="padding:12px; font-size:12.5px; text-align:center;">No matching kittens found.</div>'}
                      </div>
                    </div>
                  ` : ''}
                </div>
                <div class="res-plan-pills" role="group" aria-label="Payment plan">
                  <button type="button" class="res-plan-pill ${booker.paymentPlan === 'Installment' ? 'active' : ''}" data-plan="Installment">Installment</button>
                  <button type="button" class="res-plan-pill ${booker.paymentPlan === 'Full' ? 'active' : ''}" data-plan="Full">Full Payment</button>
                </div>
              ` : ''}
            </div>
          </div>

          ${selectedCat ? `
            <div class="res-callout ${isAgeReadyToday ? 'ready' : ''}">
              <span class="res-callout-icon">${isAgeReadyToday ? '✓' : '!'}</span>
              <div>
                ${isAgeReadyToday
                  ? `<strong>Age-ready for handover.</strong> Pick any highlighted date and time slot on the calendar.`
                  : `<strong>Under ${minDays}-day rehoming age.</strong> ${esc(selectedCat.name)} is ${ageDays} day${ageDays === 1 ? '' : 's'} old. ${strictAge
                    ? `Earliest release date is <strong>${esc(formatLongDate(readyDateIso))}</strong>, or toggle <em>Skip date (TBD)</em>.`
                    : `Ready on <strong>${esc(formatLongDate(readyDateIso))}</strong>. You can still pick an earlier date.`}`}
              </div>
            </div>
          ` : `
            <div class="res-callout">
              <span class="res-callout-icon">!</span>
              <div>No kittens are currently marked <strong>Available</strong>. Add or update a kitten in Cats &amp; Litters first.</div>
            </div>
          `}

          ${reschedulingRes ? `
            <div class="res-book-fields">
              <div class="res-compact-field is-wide">
                <label>Buyer</label>
                <div class="res-input-icon-wrap">
                  ${ICONS.user}
                  <input type="text" value="${esc(reschedulingRes.buyer_name)}" disabled />
                </div>
              </div>
              <div class="res-compact-field is-wide">
                <label for="bk-loc">Meetup / Delivery Location</label>
                <div class="res-input-icon-wrap">
                  ${ICONS.pin}
                  <input type="text" id="bk-loc" value="${esc(booker.meetupLocation)}" placeholder="e.g., Gateway Cubao" />
                </div>
              </div>
            </div>
            <button type="submit" class="res-book-submit" ${!booker.selectedDate ? 'disabled' : ''}>
              ${booker.selectedDate ? `Save Handover (${esc(formatReadableDate(booker.selectedDate))})` : 'Select a date to save'}
            </button>
          ` : `
            <div class="res-section-sub">Buyer details</div>
            <div class="res-book-fields">
              <div class="res-compact-field">
                <label for="bk-buyer">Name <span class="res-req">*</span></label>
                <div class="res-input-icon-wrap">
                  ${ICONS.user}
                  <input type="text" id="bk-buyer" required placeholder="Full name or Messenger handle" value="${esc(booker.buyerName)}" ${!selectedCat ? 'disabled' : ''} />
                </div>
              </div>
              <div class="res-compact-field">
                <label for="bk-contact">Contact / Messenger</label>
                <div class="res-input-icon-wrap">
                  ${ICONS.chat}
                  <input type="text" id="bk-contact" placeholder="Optional phone or m.me/handle" value="${esc(booker.buyerContact)}" ${!selectedCat ? 'disabled' : ''} />
                </div>
              </div>
              <div class="res-compact-field">
                <label for="bk-price">Agreed Price (₱) <span class="res-req">*</span></label>
                <div class="money-quick-row">
                  <input type="number" step="0.01" min="0" id="bk-price" required value="${esc(booker.agreedPrice)}" ${!selectedCat ? 'disabled' : ''} />
                  <button type="button" class="money-mult-btn" data-mult-target="bk-price" data-mult="100" ${!selectedCat ? 'disabled' : ''}>00</button>
                  <button type="button" class="money-mult-btn" data-mult-target="bk-price" data-mult="1000" ${!selectedCat ? 'disabled' : ''}>000</button>
                </div>
              </div>
              <div class="res-compact-field">
                <label for="bk-fee">Reservation Fee (₱)</label>
                <div class="money-quick-row">
                  <input type="number" step="0.01" min="0" id="bk-fee" required value="${esc(booker.reservationFee)}" ${!selectedCat ? 'disabled' : ''} />
                  <button type="button" class="money-mult-btn" data-mult-target="bk-fee" data-mult="100" ${!selectedCat ? 'disabled' : ''}>00</button>
                  <button type="button" class="money-mult-btn" data-mult-target="bk-fee" data-mult="1000" ${!selectedCat ? 'disabled' : ''}>000</button>
                </div>
              </div>
              <div class="res-compact-field is-wide">
                <label for="bk-loc">Meetup / Delivery Location</label>
                <div class="res-input-icon-wrap">
                  ${ICONS.pin}
                  <input type="text" id="bk-loc" placeholder="e.g., Gateway Cubao" value="${esc(booker.meetupLocation)}" ${!selectedCat ? 'disabled' : ''} />
                </div>
              </div>
            </div>
            <div class="res-check-row">
              <label>
                <input type="checkbox" id="bk-log-fee" ${booker.logFee ? 'checked' : ''} ${!selectedCat ? 'disabled' : ''} />
                Log reservation fee as paid now
              </label>
              <label>
                <input type="checkbox" id="bk-verify-fee" ${booker.verifyFee ? 'checked' : ''} ${!selectedCat ? 'disabled' : ''} />
                Verify &amp; auto-record income immediately
              </label>
            </div>
            <button type="submit" class="res-book-submit" ${!selectedCat ? 'disabled' : ''}>
              ${ICONS.pawUpright}
              Confirm Reservation
            </button>
          `}
        </section>

        <!-- CARD 2: Calendar -->
        <section class="res-book-panel">
          <div class="res-eyebrow">Select a date to book</div>
          <h3 class="res-right-title">Select a time to book</h3>
          <div class="res-cal-nav">
            <button type="button" id="bk-prev-month" class="res-cal-nav-btn" aria-label="Previous month">${ICONS.chevLeft}</button>
            <div class="res-cal-month-label" id="bk-month-label">${MONTH_NAMES[month]} ${year}</div>
            <button type="button" id="bk-next-month" class="res-cal-nav-btn" aria-label="Next month">${ICONS.chevRight}</button>
          </div>
          <div class="res-cal-weekdays">
            ${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}
          </div>
          <div class="res-cal-days" id="bk-cal-days">
            ${dayCells.join('')}
          </div>
          <div class="res-cal-legend">
            <span class="res-cal-legend-item">
              <span class="res-legend-swatch is-available"></span>
              Available
            </span>
            <span class="res-cal-legend-item">
              <span class="res-legend-swatch is-selected"></span>
              Selected
            </span>
            <span class="res-cal-legend-item">
              <span class="res-legend-dot"></span>
              Has pickup
            </span>
          </div>
        </section>

        <!-- CARD 3: Available Times -->
        <section class="res-book-panel">
          <div class="res-eyebrow">Available times</div>
          <div class="res-slots-col" id="bk-slots-col">
            ${booker.skipDate ? `
              <div class="res-slots-empty">
                <strong>Release date TBD</strong>
                <p style="margin:6px 0 0; font-size:12px;">You can schedule the meetup date &amp; time later from Active Reservations.</p>
              </div>
            ` : !booker.selectedDate ? `
              <div class="res-slots-empty">
                Select a date to book
              </div>
            ` : `
              <div class="res-slots-date-heading">${esc(formatReadableDate(booker.selectedDate))} ${ICONS.whiskers}</div>
              <div class="res-slots-list">
                ${TIME_SLOTS.map((slot) => `
                  <button type="button" class="res-slot-btn ${booker.selectedTime === slot ? 'selected' : ''}" data-slot="${slot}">
                    <span>${slot}</span>
                  </button>
                `).join('')}
              </div>
              <div class="res-slot-custom">
                <div class="res-input-icon-wrap">
                  ${ICONS.clock}
                  <input type="text" id="bk-custom-time" placeholder="Custom time (e.g. 1:30 PM)" value="${TIME_SLOTS.includes(booker.selectedTime) ? '' : esc(booker.selectedTime)}" />
                </div>
              </div>
              ${dayBookings.length > 0 ? `
                <div class="res-day-booked-box">
                  <strong>Scheduled this day</strong>
                  ${dayBookings.map((b) => `
                    <div class="res-day-booked-item">
                      <div class="res-day-booked-line">
                        ${ICONS.cat}
                        <span><strong>${esc(b.cat_name)}</strong></span>
                      </div>
                      <div class="res-day-booked-line muted-line">
                        ${ICONS.clock}
                        <span>${esc(b.release_time || 'Time TBD')}</span>
                      </div>
                      ${b.meetup_location ? `
                        <div class="res-day-booked-line muted-line">
                          ${ICONS.pin}
                          <span>${esc(b.meetup_location)}</span>
                        </div>
                      ` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            `}
          </div>
        </section>
        </div>
      </form>
    `;
  }

  // The wallet chosen last on this device, if this owner still has it
  const paidToKey = `furvice_paid_to_${state.user.id}`;
  let paidTo = '';
  try {
    paidTo = window.localStorage.getItem(paidToKey) || '';
  } catch {
    // ignore storage restrictions
  }

  const walletOf = (payment) => cachedWallets.find((w) => paymentName(w) === payment.payment_method)
    || { name: payment.payment_method, icon: payment.payment_method === UNASSIGNED ? 'unassigned' : 'box' };
  const paymentTitle = (payment) => `${kindName(payment.payment_kind)} of ${formatPhp(payment.amount_php)}`;
  const acceptedPayments = (r) => r.payments.filter((p) => p.verified && !p.is_void);
  const pendingPayments = (r) => r.payments.filter((p) => !p.verified && !p.is_void);

  // One recorded payment, on the card (pending) or in the Payment History window
  function renderPaymentItem(payment) {
    const wallet = walletOf(payment);
    const title = esc(paymentTitle(payment));
    return `
      <li class="res-money-item ${payment.verified ? '' : 'is-pending'}">
        ${walletIconSvg(wallet.icon)}
        <span class="res-money-text">
          <strong>${esc(kindName(payment.payment_kind))}</strong>
          <strong class="tabular">${esc(formatPhp(payment.amount_php))}</strong>
          <span>${esc(wallet.name)}</span>
          <span class="tabular">${esc(formatLongDate(payment.paid_date))}</span>
          ${payment.verified ? '' : '<em>Pending</em>'}
        </span>
        ${payment.verified ? '' : `<button type="button" class="res-money-confirm" data-confirm="${payment.id}" aria-label="Confirm ${title}">Confirm</button>`}
        <button type="button" class="res-money-x" data-remove="${payment.id}" aria-label="Remove ${title}" title="Remove">&times;</button>
      </li>
    `;
  }

  // Left half of the card: the payment buttons, then where the money goes and the history
  function renderPaymentHalf(r) {
    const draft = paymentDraft?.id === r.id ? paymentDraft : null;
    const choices = cachedWallets.filter((w) => w.key !== UNASSIGNED);
    const typing = Boolean(draft?.installment);
    const isPaid = r.remaining_balance_php === 0;

    return `
      <div class="res-half res-money" role="group" aria-label="Payment" tabindex="-1">
        <div class="res-row is-main">
          ${isPaid ? `<div class="res-money-done">${ICONS.check}<span>Paid in Full</span></div>` : `
            ${r.fee_due_php > 0 ? `
              <button type="button" class="res-money-btn" data-pay="Reservation Fee">
                <span>Reservation Fee</span><strong class="tabular">${esc(formatPhp(r.fee_due_php))}</strong>
              </button>
            ` : ''}
            ${r.unlogged_php > 0 ? `
              <button type="button" class="res-money-btn is-light" data-installment ${typing ? 'hidden' : ''}>
                <span>Installment</span><strong>Any amount</strong>
              </button>
              <form class="res-money-form" ${typing ? '' : 'hidden'}>
                <input type="number" step="0.01" min="0.01" max="${r.unlogged_php}" required placeholder="Amount" aria-label="Installment amount (PHP)" value="${esc(draft?.amount || '')}" />
                <button type="submit" class="res-money-btn">Save</button>
                <button type="button" class="res-money-btn is-light" data-installment-cancel>Cancel</button>
              </form>
            ` : ''}
            <button type="button" class="res-money-btn" data-pay="Full Balance">
              <span>Full Payment</span><strong class="tabular">${esc(formatPhp(r.remaining_balance_php))}</strong>
            </button>
          `}
        </div>
        <div class="res-row">
          ${isPaid ? '' : `
            <label class="res-money-field">
              <span>Paid To</span>
              <select data-paid-to>
                <option value="">Not chosen</option>
                ${choices.map((w) => `<option value="${esc(paymentName(w))}" ${paymentName(w) === paidTo ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}
              </select>
            </label>
            <div class="res-money-field">
              <span>Date</span>
              ${renderEditorialDateField({ id: `pay-date-${r.id}`, value: draft?.date || todayLocal() })}
            </div>
          `}
          <button type="button" class="res-outline-chip-btn res-action-btn" data-history aria-haspopup="dialog">
            ${ICONS.clock}
            <span>History (${acceptedPayments(r).length})</span>
          </button>
        </div>
      </div>
    `;
  }

  function renderActiveList(activeReservations, minDays) {
    if (activeReservations.length === 0) {
      return `<p class="muted" style="padding:28px 0;">No active confirmed reservations yet. Use <strong>Book &amp; Schedule</strong> to reserve a kitten.</p>`;
    }

    return `
      <section class="res-active-stack">
        ${activeReservations.map((r) => {
          const catObj = cachedCats.find((c) => c.id === r.cat_id);
          const photoSrc = catObj?.photo_path || '';
          // The cat's own picture. Without a photo or an icon the card shows no picture at all.
          const pictureSrc = photoSrc || catIconSrc(catObj?.icon);
          const pctPaid = r.agreed_price_php > 0
            ? Math.min(100, Math.round((Number(r.verified_paid_php || 0) / Number(r.agreed_price_php)) * 100))
            : 100;
          const isPaid = r.remaining_balance_php === 0;

          return `
              <article class="res-showcase-card" data-id="${r.id}">
                <div class="res-card-art" aria-hidden="true">
                  <img class="res-card-vine is-top-left" src="/assets/illustrations/vine-top-left.svg" alt="" />
                  <img class="res-card-vine is-bottom-right" src="/assets/illustrations/vine-bottom-right.svg" alt="" />
                </div>
                <div class="res-showcase-top">
                  <div class="res-showcase-identity">
                    ${pictureSrc ? `
                      <div class="res-cat-avatar-lg">
                        <img src="${esc(pictureSrc)}" alt="${photoSrc ? esc(r.cat_name) : ''}" />
                      </div>
                    ` : ''}
                    <div class="res-showcase-titles">
                      <div class="res-showcase-badges">
                        <span class="res-badge-confirmed">${ICONS.paw} Confirmed</span>
                        <span class="res-badge-pill">${esc(breedLabel(r.breed_name))}</span>
                        <span class="res-badge-pill tabular">${esc(r.cat_code)}</span>
                        ${!r.release_ready
                          ? `<span class="res-badge-pill is-warn">Under ${minDays}d (${r.cat_age_days}d)</span>`
                          : `<span class="res-badge-pill">Age Ready</span>`}
                      </div>
                      <h3 class="res-showcase-heading">${esc(r.cat_name)} <span class="res-arrow">${ICONS.arrow}</span> ${esc(r.buyer_name)}</h3>
                    </div>
                  </div>

                  <div class="res-showcase-balance">
                    <div class="res-bal-kicker">REMAINING BALANCE</div>
                    <div class="res-bal-amount res-bal-count tabular ${r.remaining_balance_php === 0 ? 'positive' : ''}" data-target-php="${Number(r.remaining_balance_php || 0)}">
                      ${esc(formatPhp(r.remaining_balance_php))}
                    </div>
                    <div class="res-paw-progress" title="${pctPaid}% verified">
                      <div class="res-paw-track">
                        <div class="res-progress-fill res-paw-fill" style="width:${pctPaid}%;"></div>
                      </div>
                      <span class="res-paw-dot" style="left:${pctPaid}%;">${ICONS.paw}</span>
                    </div>
                    <div class="res-bal-sub tabular">
                      ${esc(formatPhp(r.verified_paid_php))} / ${esc(formatPhp(r.agreed_price_php))} verified${r.pending_paid_php > 0 ? ` &middot; ${esc(formatPhp(r.pending_paid_php))} pending` : ''}
                    </div>
                  </div>
                </div>

                <!-- Warm Cream Rounded Info Strip -->
                <div class="res-info-band">
                  <span class="res-band-chip ${r.release_date ? '' : 'is-muted'}">
                    ${ICONS.calendar}
                    <span>${esc(formatLongDate(r.release_date))}</span>
                  </span>
                  <span class="res-band-chip ${r.release_time ? '' : 'is-muted'}">
                    ${ICONS.clock}
                    <span>${esc(r.release_time || 'Time TBD')}</span>
                  </span>
                  <span class="res-band-chip ${r.meetup_location ? '' : 'is-muted'}">
                    ${ICONS.pin}
                    <span>${esc(r.meetup_location || 'Location TBD')}</span>
                  </span>
                  <span class="res-band-chip ${r.buyer_contact ? '' : 'is-muted'}">
                    ${ICONS.chat}
                    <span>${esc(r.buyer_contact || 'No contact')}</span>
                  </span>
                  <span class="res-band-chip">
                    ${ICONS.card}
                    <span>${esc(r.payment_plan)}</span>
                  </span>
                  <img class="res-card-cat" src="/assets/illustrations/sleeping-cat.svg" alt="" aria-hidden="true" />
                </div>

                <div class="res-halves">
                  ${renderPaymentHalf(r)}
                  <div class="res-half res-handover" role="group" aria-label="Handover">
                    <div class="res-row is-main">
                      <button type="button" class="btn btn-primary res-action-main complete-res-btn ${isPaid ? '' : 'is-dim'}" data-id="${r.id}">
                        ${ICONS.check}
                        <span>Complete Handover</span>
                      </button>
                      ${isPaid ? '' : '<button type="button" class="res-outline-chip-btn res-action-btn res-warn-cancel" hidden>Cancel</button>'}
                    </div>
                    <div class="res-row">
                      <button type="button" class="res-outline-chip-btn res-action-btn reschedule-cal-btn" data-id="${r.id}">
                        ${ICONS.calendar}
                        <span>Reschedule</span>
                      </button>
                      <button type="button" class="res-outline-chip-btn res-action-btn edit-res-btn" data-id="${r.id}">
                        ${ICONS.edit}
                        <span>Edit Details</span>
                      </button>
                      <button type="button" class="res-outline-chip-btn res-action-btn res-refund-btn refund-cancel-btn" data-id="${r.id}">
                        ${ICONS.undo}
                        <span>Refund &amp; Cancel</span>
                      </button>
                    </div>
                  </div>
                </div>
                ${isPaid ? '' : `<p class="res-warn" role="alert" data-text="${esc(formatPhp(r.remaining_balance_php))} is still unpaid. After the handover you cannot record payments unless you press Undo Handover in the History tab."></p>`}
                ${pendingPayments(r).length > 0 ? `<ul class="res-money-list" aria-label="Pending payments">${pendingPayments(r).map(renderPaymentItem).join('')}</ul>` : ''}
                ${cardNotice?.id === r.id ? renderNotice(cardNotice) : ''}
              </article>
          `;
        }).join('')}
      </section>
    `;
  }

  function renderHistoryTable(pastReservations) {
    return `
      <section style="padding:24px 0;">
        <div class="mobile-scroll-hint">Swipe horizontally to view all columns.</div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Kitten</th><th>Buyer</th><th>Status</th><th class="num-col">Agreed Price</th><th class="num-col">Verified Collected</th><th class="num-col">Refunded</th><th class="num-col">Kept</th><th>Notes / Dates</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${pastReservations.map((r) => `
                <tr>
                  <td><strong>${esc(r.cat_name)}</strong> (${esc(r.cat_code)})</td>
                  <td>${esc(r.buyer_name)}</td>
                  <td><strong>${esc(r.status)}</strong></td>
                  <td class="num-col">${esc(formatPhp(r.agreed_price_php))}</td>
                  <td class="num-col">${esc(formatPhp(r.verified_paid_php))}</td>
                  <td class="num-col ${r.refunded_amount_php > 0 ? 'negative' : ''}">${esc(formatPhp(r.refunded_amount_php))}</td>
                  <td class="num-col">${r.status === 'Cancelled' ? esc(formatPhp(r.kept_php)) : '—'}</td>
                  <td class="muted" style="font-size:13px;">
                    ${r.status === 'Completed' ? `Released ${esc(r.release_date || '—')}` : `${esc(r.cancellation_reason || 'Cancelled')}`}
                  </td>
                  <td>
                    ${r.status === 'Completed'
                      ? `<div class="tx-actions">
                           <button type="button" class="btn btn-quiet btn-sm edit-res-btn" data-id="${r.id}">Edit</button>
                           <button type="button" class="btn btn-outline btn-sm reopen-res-btn" data-id="${r.id}">Undo Handover</button>
                         </div>`
                      : '<span class="muted" style="font-size:12px;">—</span>'}
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="9" class="muted">No completed or cancelled reservations yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  // Sends one change for a reservation and redraws the page. A msg or an error is shown inside
  // the card; "after" runs last, with what the server answered (or nothing if it failed).
  // Clicks are ignored while it is saving and for a moment after, because the buttons move:
  // the second click of a double click would press whatever is there then.
  async function changeReservation(id, request, { msg = '', after = () => {} }) {
    if (saving) return;
    saving = true;
    root.querySelector(`.res-showcase-card[data-id="${id}"]`)?.setAttribute('aria-busy', 'true');
    feedback = null;
    let result = null;
    try {
      result = await request();
      cardNotice = msg ? { id, ok: true, msg } : null;
      paymentDraft = null;
    } catch (err) {
      cardNotice = { id, ok: false, msg: err.message };
    }
    try {
      await fetchData();
    } catch {
      // The page keeps showing what it had
    }
    if (!activeReservation(id)) {
      feedback = cardNotice;
      cardNotice = null;
    }
    saving = false;
    ignoreClicksUntil = performance.now() + 500;
    render();
    root.querySelector(`.res-showcase-card[data-id="${id}"] .res-money`)?.focus({ preventScroll: true });
    after(result);
  }

  // The same receipt as in Finances. Pending payments that a full payment confirmed are listed on it.
  function printReceipt(r, { reservation: saved }, { kind, amount, paymentIds }) {
    const lines = saved.payments.filter((p) => paymentIds.includes(p.id)).sort((a, b) => a.id - b.id);
    const main = lines[lines.length - 1];
    const others = lines.slice(0, -1).map((p) => `${formatPhp(p.amount_php)} (${walletOf(p).name})`);
    const isPaid = saved.remaining_balance_php === 0;
    showReceiptAnimation({
      txType: 'Income',
      category: kindName(kind),
      amountPhp: amount,
      description: `${r.cat_name} · ${r.buyer_name}`,
      txDate: main.paid_date,
      paymentMethod: walletOf(main).name,
      splitText: others.length > 0 ? `Includes ${others.join(' and ')} that was pending` : '',
      newBalance: isPaid ? saved.verified_paid_php : saved.remaining_balance_php,
      balanceLabel: isPaid ? 'Paid in Full' : 'Still Unpaid'
    });
  }

  // A small window about one reservation: Escape closes it too, and onClose runs after closing
  function openCardPopup(title, body, onClose) {
    const slotEl = document.getElementById('res-modal-slot');
    const $ = openPopup(slotEl, title, body);
    const closeBtn = $('.bal-close');
    closeBtn.addEventListener('click', onClose);
    $('.modal-backdrop').addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      ignoreClicksUntil = 0;
      closeBtn.click();
    });
    closeBtn.focus();
    ignoreClicksUntil = performance.now() + 400;
    return $;
  }

  function openPaymentHistory(id, notice = null) {
    const r = activeReservation(id);
    const accepted = acceptedPayments(r).sort((a, b) => b.paid_date.localeCompare(a.paid_date) || b.id - a.id);
    const $ = openCardPopup('Payment History', `
      <p class="bal-hint"><strong>${esc(r.cat_name)}</strong> &middot; ${esc(r.buyer_name)}</p>
      ${renderNotice(notice)}
      ${accepted.length > 0
        ? `<ul class="res-money-list res-history-list">${accepted.map(renderPaymentItem).join('')}</ul>`
        : '<p class="res-history-empty">No payments yet.</p>'}
      <div class="bal-after">
        <div><span>Total paid</span><strong>${esc(formatPhp(r.verified_paid_php))}</strong></div>
        <div><span>Still unpaid</span><strong>${esc(formatPhp(r.remaining_balance_php))}</strong></div>
      </div>
    `, () => root.querySelector(`.res-showcase-card[data-id="${id}"] [data-history]`)?.focus({ preventScroll: true }));
    bindNotice($('.modal-box'));
    $('.modal-box').querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openRemovePayment(r, accepted.find((p) => p.id === Number(btn.dataset.remove)), (msg) => openPaymentHistory(id, msg));
      });
    });
  }

  // backTo opens the window this came from again, with a message about what happened
  function openRemovePayment(r, payment, backTo = null) {
    const opener = document.activeElement;
    const $ = openCardPopup('Remove Payment', `
      <p class="bal-hint">Remove the <strong>${esc(paymentTitle(payment))}</strong> from ${esc(r.cat_name)} &middot; ${esc(r.buyer_name)}? ${payment.verified
        ? 'It is also taken out of Finances, and the buyer owes this amount again.'
        : 'It was still pending, so the balance stays the same.'}</p>
      <div class="bud-form-foot"><button type="button" class="btn btn-danger" id="remove-payment-btn">Remove Payment</button></div>
    `, () => (backTo ? backTo(null) : opener?.focus({ preventScroll: true })));
    $('#remove-payment-btn').addEventListener('click', () => {
      document.getElementById('res-modal-slot').innerHTML = '';
      changeReservation(
        r.id,
        () => apiFetch(`/api/owner/reservations/${r.id}/payments/${payment.id}`, { method: 'DELETE', body: {} }),
        {
          msg: `${paymentTitle(payment)} removed.`,
          after: () => {
            if (!backTo || !activeReservation(r.id)) return;
            const notice = cardNotice;
            cardNotice = null;
            root.querySelector(`.res-showcase-card[data-id="${r.id}"] .notice`)?.remove();
            backTo(notice);
          }
        }
      );
    });
  }

  // The first click on an unpaid handover only warns. A click anywhere else takes the warning away.
  function showHandoverWarning(card) {
    clearHandoverWarning();
    const mainBtn = card.querySelector('.complete-res-btn');
    const cancelBtn = card.querySelector('.res-warn-cancel');
    const warning = card.querySelector('.res-warn');
    const show = (on) => {
      mainBtn.classList.toggle('is-dim', !on);
      mainBtn.querySelector('span').textContent = on ? 'Complete Anyway' : 'Complete Handover';
      cancelBtn.hidden = !on;
      warning.textContent = on ? warning.dataset.text : '';
    };
    const onClick = (e) => {
      // Cancel appears next to the button, maybe right under the second click of a double click
      if (performance.now() < ignoreClicksUntil) return;
      const path = e.composedPath();
      if (!path.includes(mainBtn) && !path.includes(warning)) clearHandoverWarning();
    };
    const onKey = (e) => { if (e.key === 'Escape') clearHandoverWarning(); };
    clearHandoverWarning = () => {
      clearHandoverWarning = () => {};
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey);
      const hadFocus = document.activeElement === cancelBtn;
      show(false);
      if (hadFocus) mainBtn.focus();
    };
    show(true);
    warning.scrollIntoView({ block: 'nearest' });
    ignoreClicksUntil = performance.now() + 500;
    // Capture: some buttons, such as the date, keep their click to themselves
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey);
  }

  function bindActiveCards() {
    const skipExtraClicks = (e) => {
      if (!saving && performance.now() >= ignoreClicksUntil) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    for (const area of [root.querySelector('.res-active-stack'), document.getElementById('res-modal-slot')]) {
      area?.addEventListener('click', skipExtraClicks, true);
      area?.addEventListener('submit', skipExtraClicks, true);
    }

    root.querySelectorAll('.res-showcase-card').forEach((card) => {
      const r = cachedReservations.find((x) => x.id === Number(card.dataset.id));
      const url = `/api/owner/reservations/${r.id}`;
      const $ = (sel) => card.querySelector(sel);
      const form = $('.res-money-form');
      const paymentOf = (btn, key) => r.payments.find((p) => p.id === Number(btn.dataset[key]));
      if (cardNotice?.id === r.id) bindNotice(card, () => { cardNotice = null; });

      const pay = (kind) => {
        const date = document.getElementById(`pay-date-${r.id}`).value;
        const amount = form?.querySelector('input').value || '';
        paymentDraft = { id: r.id, installment: Boolean(form && !form.hidden), amount, date };
        changeReservation(
          r.id,
          () => apiFetch(`${url}/payments`, {
            method: 'POST',
            body: {
              payment_kind: kind,
              payment_method: $('[data-paid-to]').value,
              paid_date: date,
              ...(kind === 'Installment' ? { amount_php: Number(amount) } : {})
            }
          }),
          {
            after: (result) => {
              if (!result) return;
              const confirmed = kind === 'Full Balance' ? pendingPayments(r).map((p) => p.id) : [];
              printReceipt(r, result, { kind, amount: result.recorded_php, paymentIds: [...confirmed, result.payment_id] });
            }
          }
        );
      };
      card.querySelectorAll('[data-pay]').forEach((btn) => btn.addEventListener('click', () => pay(btn.dataset.pay)));

      if ($('[data-paid-to]')) {
        mountEditorialCalendar({ id: `pay-date-${r.id}`, maxIso: todayLocal() });
        $('[data-paid-to]').addEventListener('change', (e) => {
          paidTo = e.target.value;
          root.querySelectorAll('[data-paid-to]').forEach((select) => { select.value = paidTo; });
          try {
            window.localStorage.setItem(paidToKey, paidTo);
          } catch {
            // ignore storage restrictions
          }
        });
      }

      if (form) {
        const openBtn = $('[data-installment]');
        const toggle = (open) => {
          form.hidden = !open;
          openBtn.hidden = open;
          if (open) form.querySelector('input').focus();
          else {
            form.reset();
            openBtn.focus();
          }
        };
        openBtn.addEventListener('click', () => toggle(true));
        $('[data-installment-cancel]').addEventListener('click', () => toggle(false));
        form.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          pay('Installment');
        });
      }

      card.querySelectorAll('[data-confirm]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const payment = paymentOf(btn, 'confirm');
          changeReservation(
            r.id,
            () => apiFetch(`${url}/payments/${payment.id}/verify`, { method: 'POST', body: {} }),
            {
              after: (result) => {
                if (result) printReceipt(r, result, { kind: payment.payment_kind, amount: payment.amount_php, paymentIds: [payment.id] });
              }
            }
          );
        });
      });
      card.querySelectorAll('[data-remove]').forEach((btn) => {
        btn.addEventListener('click', () => openRemovePayment(r, paymentOf(btn, 'remove')));
      });

      $('[data-history]').addEventListener('click', () => openPaymentHistory(r.id));

      $('.complete-res-btn').addEventListener('click', () => {
        const unpaid = r.remaining_balance_php > 0;
        if (unpaid && $('.res-warn-cancel').hidden) {
          showHandoverWarning(card);
          return;
        }
        changeReservation(
          r.id,
          () => apiFetch(`${url}/complete`, { method: 'POST', body: { accept_unpaid: unpaid } }),
          {
            msg: 'Handover completed and kitten marked Rehomed.',
            after: (result) => { if (result) playSound('handover'); }
          }
        );
      });
    });
  }

  async function openRefundForm(r) {
    const slotEl = document.getElementById('res-modal-slot');
    const paid = r.verified_paid_php;
    const deposit = Math.min(r.reservation_fee_php, paid);
    const { wallets } = paid > 0 ? await apiFetch('/api/owner/finances/balances') : { wallets: [] };
    const choice = (value, title, text) => `
      <label>
        <input type="radio" name="refund-choice" value="${value}" ${value === 'all' ? 'checked' : ''} />
        <span><strong>${title}</strong><small>${text}</small></span>
      </label>
    `;
    const $ = openPopup(slotEl, 'Refund & Cancel', `
      <form id="refund-form">
        <p class="bal-hint"><strong>${esc(r.cat_name)}</strong> &middot; ${esc(r.buyer_name)}. ${paid > 0
          ? `The buyer has paid ${esc(formatPhp(paid))}.`
          : 'No verified payment yet, so there is nothing to give back.'} ${esc(r.cat_name)} becomes Available again.</p>
        ${r.pending_paid_php > 0 ? `<p class="bal-hint res-refund-note">${esc(formatPhp(r.pending_paid_php))} is logged but not verified, so it is not counted here.</p>` : ''}
        ${paid > 0 ? `
          <fieldset class="res-refund-choices">
            <legend>How much to give back?</legend>
            ${choice('all', 'Give Back Everything', `The buyer gets ${esc(formatPhp(paid))}`)}
            ${deposit > 0 ? choice('deposit', 'Keep the Deposit', `You keep the ${esc(formatPhp(deposit))} reservation fee`) : ''}
            ${choice('other', 'Other Amount', 'Type how much to give back')}
          </fieldset>
          <div class="field" id="rf-amount-field" hidden>
            <label for="rf-amount">Amount to Give Back (PHP) *</label>
            <input type="number" id="rf-amount" step="0.01" min="0" max="${paid}" placeholder="0.00" />
          </div>
          <div class="field" id="rf-wallet-field">
            <label for="rf-wallet">Paid From</label>
            <select id="rf-wallet">
              <option value="">Not chosen</option>
              ${wallets.filter((w) => w.key !== UNASSIGNED).map((w) => `<option value="${esc(paymentName(w))}">${esc(w.name)} (${esc(formatPhp(w.balance_php))})</option>`).join('')}
            </select>
          </div>
        ` : ''}
        <div class="field">
          <label for="rf-reason">Reason</label>
          <input type="text" id="rf-reason" maxlength="240" value="Reservation cancelled by owner" autocomplete="off" />
        </div>
        ${paid > 0 ? `
          <div class="bal-after" aria-live="polite">
            <div><span>Given back to the buyer</span><strong id="rf-back"></strong></div>
            <div><span>Kept by you</span><strong id="rf-kept"></strong></div>
          </div>
        ` : ''}
        <div class="bal-error"></div>
        <div class="bud-form-foot"><button type="submit" class="btn btn-danger">Cancel Reservation</button></div>
      </form>
    `);

    const chosen = () => $('[name="refund-choice"]:checked')?.value;
    const refund = () => {
      if (paid <= 0) return 0;
      const typed = Number($('#rf-amount').value) || 0;
      return { all: paid, deposit: paid - deposit, other: typed }[chosen()];
    };
    const update = () => {
      const other = chosen() === 'other';
      $('#rf-amount-field').hidden = !other;
      $('#rf-amount').required = other;
      $('#rf-wallet-field').hidden = refund() <= 0;
      $('#rf-back').textContent = formatPhp(refund());
      $('#rf-kept').textContent = refund() <= paid ? formatPhp(paid - refund()) : 'More than what was paid';
    };
    if (paid > 0) {
      update();
      $('.res-refund-choices').addEventListener('change', () => {
        update();
        if (chosen() === 'other') $('#rf-amount').focus();
      });
      $('#rf-amount').addEventListener('input', update);
    }
    $('#refund-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = Math.round(refund() * 100) / 100;
      const body = {
        reason: $('#rf-reason').value.trim(),
        refund_amount_php: amount,
        payment_method: amount > 0 ? $('#rf-wallet').value : ''
      };
      savePopup({
        slotEl,
        button: $('[type="submit"]'),
        request: () => apiFetch(`/api/owner/reservations/${r.id}/refund-cancel`, { method: 'POST', body }),
        msg: `Reservation cancelled. ${paid > 0 ? `${formatPhp(amount)} given back, ${formatPhp(paid - amount)} kept. ` : ''}${r.cat_name} is Available again.`,
        onChanged: async (result) => {
          if (amount > 0) playSound('expense');
          feedback = result;
          await fetchData();
          render();
        }
      });
    });
  }

  function render({ animateDir = 0, animateSlots = false, animateTab = false } = {}) {
    clearHandoverWarning();
    syncDefaultCat();
    const availCats = getAvailableCats();
    const activeReservations = cachedReservations.filter((r) => r.status === 'Confirmed');
    const pastReservations = cachedReservations.filter((r) => r.status !== 'Confirmed');
    const minDays = state.user.rehoming_min_days || 90;
    const strictAge = state.user.strict_rehoming_age === 1;
    const totalCollectible = activeReservations.reduce((acc, r) => acc + Number(r.remaining_balance_php || 0), 0);

    root.innerHTML = `
      <div class="container section-compact res-page">
        ${renderNotice(feedback)}

        <div class="res-verdict-row">
          <div>
            <div class="res-collectible-kicker">
              ${ICONS.paw}
              <span>Collectible Balance</span>
            </div>
            <h1 id="res-collectible-headline" class="tabular" data-target-php="${totalCollectible}">${esc(formatPhp(totalCollectible))}</h1>
          </div>
          <button type="button" id="btn-jump-book" class="btn btn-primary res-new-btn">${ICONS.plus}<span>New Reservation</span></button>
        </div>

        <div class="res-subtabs">
          <div class="res-subtab-list">
            <button type="button" class="res-subtab-btn ${activeTab === 'book' ? 'active' : ''}" data-tab="book">
              ${reschedulingResId ? 'Reschedule Handover' : 'Book & Schedule'}
            </button>
            <button type="button" class="res-subtab-btn ${activeTab === 'active' ? 'active' : ''}" data-tab="active">
              Active Reservations (${activeReservations.length})
            </button>
            <button type="button" class="res-subtab-btn ${activeTab === 'history' ? 'active' : ''}" data-tab="history">
              History (${pastReservations.length})
            </button>
          </div>
        </div>

        ${activeTab === 'book'
          ? renderBookerWorkbench(minDays, strictAge)
          : activeTab === 'active'
            ? renderActiveList(activeReservations, minDays)
            : renderHistoryTable(pastReservations)}

        <div id="res-modal-slot"></div>
      </div>
    `;
    if (feedback) bindNotice(root, () => { feedback = null; });

    // Micro-animations (non-distracting WAAPI + Finances-consistent count-up)
    if (animateTab) {
      const headline = document.getElementById('res-collectible-headline');
      if (headline) {
        animatePhpCount(headline, Number(headline.dataset.targetPhp || 0), 620);
      }
      root.querySelectorAll('.res-bal-count').forEach((el) => {
        animatePhpCount(el, Number(el.dataset.targetPhp || 0), 560);
      });
      const bookCard = root.querySelector('.res-booker-card');
      if (bookCard) {
        animateEl(bookCard, [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
      root.querySelectorAll('.res-showcase-card, .res-active-card').forEach((card, i) => {
        animateEl(card, [
          { opacity: 0, transform: 'translateY(12px)' },
          { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 300, delay: Math.min(i * 60, 200), easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
      });
      root.querySelectorAll('.res-progress-fill').forEach((bar) => {
        const w = bar.style.width || '0%';
        animateEl(bar, [{ width: '0%' }, { width: w }], { duration: 540, delay: 100, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
      });
      root.querySelectorAll('.res-paw-dot').forEach((dot) => {
        const l = dot.style.left || '0%';
        animateEl(dot, [{ left: '0%', opacity: 0.4 }, { left: l, opacity: 1 }], { duration: 540, delay: 100, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
      });
    }
    if (animateDir !== 0) {
      const daysGrid = document.getElementById('bk-cal-days');
      animateEl(daysGrid, [
        { opacity: 0, transform: `translateX(${animateDir > 0 ? 18 : -18}px)` },
        { opacity: 1, transform: 'translateX(0)' }
      ], { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
    if (animateSlots) {
      const selectedDay = root.querySelector('.res-cal-day.selected');
      if (selectedDay) {
        animateEl(selectedDay, [
          { transform: 'scale(0.86)' },
          { transform: 'scale(1.08)' },
          { transform: 'scale(1)' }
        ], { duration: 200, easing: 'ease-out' });
      }
      const slotsCol = document.getElementById('bk-slots-col');
      animateEl(slotsCol, [
        { opacity: 0, transform: 'translateX(8px)' },
        { opacity: 1, transform: 'translateX(0)' }
      ], { duration: 210, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      root.querySelectorAll('.res-slot-btn').forEach((slotBtn, i) => {
        animateEl(slotBtn, [
          { opacity: 0, transform: 'translateY(5px)' },
          { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 190, delay: Math.min(i * 22, 150), easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
      });
    }

    // Header CTA & Tab Switching
    root.querySelectorAll('.money-mult-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.multTarget);
        if (!input) return;
        const mult = Number(btn.dataset.mult || 1);
        const cur = parseFloat(input.value);
        const nextVal = Number.isFinite(cur) && cur > 0 ? Math.round(cur * mult * 100) / 100 : mult;
        input.value = String(nextVal);
        input.focus();
        animateEl(input, [
          { transform: 'scale(1)' },
          { transform: 'scale(1.03)' },
          { transform: 'scale(1)' }
        ], { duration: 180, easing: 'ease-out' });
      });
    });

    document.getElementById('btn-jump-book').addEventListener('click', () => {
      reschedulingResId = null;
      activeTab = 'book';
      render({ animateTab: true });
    });

    root.querySelectorAll('.res-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        if (activeTab !== 'book') reschedulingResId = null;
        cardNotice = null;
        render({ animateTab: true });
      });
    });

    // Bind Booker Events
    if (activeTab === 'book') {
      const syncInputsToState = () => {
        const bBuyer = document.getElementById('bk-buyer');
        const bContact = document.getElementById('bk-contact');
        const bPrice = document.getElementById('bk-price');
        const bFee = document.getElementById('bk-fee');
        const bLoc = document.getElementById('bk-loc');
        const bLog = document.getElementById('bk-log-fee');
        const bVerify = document.getElementById('bk-verify-fee');
        if (bBuyer) booker.buyerName = bBuyer.value;
        if (bContact) booker.buyerContact = bContact.value;
        if (bPrice) booker.agreedPrice = bPrice.value;
        if (bFee) booker.reservationFee = bFee.value;
        if (bLoc) booker.meetupLocation = bLoc.value;
        if (bLog) booker.logFee = bLog.checked;
        if (bVerify) booker.verifyFee = bVerify.checked;
      };

      const catTrigger = document.getElementById('bk-cat-trigger');
      if (catTrigger) {
        catTrigger.addEventListener('click', (e) => {
          e.stopPropagation();
          syncInputsToState();
          kittenPickerOpen = !kittenPickerOpen;
          if (!kittenPickerOpen) kittenSearch = '';
          render();
          if (kittenPickerOpen) {
            const menu = document.getElementById('bk-cat-menu');
            animateEl(menu, [
              { opacity: 0, transform: 'translateY(-6px)' },
              { opacity: 1, transform: 'translateY(0)' }
            ], { duration: 170, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
            const sInput = document.getElementById('bk-cat-search');
            if (sInput) sInput.focus();
          }
        });
      }

      const catSearchInput = document.getElementById('bk-cat-search');
      if (catSearchInput) {
        catSearchInput.addEventListener('click', (e) => e.stopPropagation());
        catSearchInput.addEventListener('input', () => {
          kittenSearch = catSearchInput.value;
          const listEl = document.getElementById('bk-cat-list');
          if (!listEl) return;
          const q = kittenSearch.toLowerCase();
          const matches = availCats.filter((c) => !q || `${c.name} ${c.cat_code} ${breedLabel(c.breed_name)}`.toLowerCase().includes(q));
          listEl.innerHTML = matches.map((c) => `
            <button type="button" class="res-picker-option ${c.id === booker.catId ? 'active' : ''}" data-cat-id="${c.id}">
              <span class="res-picker-thumb">
                ${catThumb(c)}
              </span>
              <span class="res-picker-info">
                <div class="res-picker-name">${esc(c.name)} <span class="muted" style="font-weight:400;">(${esc(c.cat_code)})</span></div>
                <div class="res-picker-meta">${esc(breedLabel(c.breed_name))}</div>
              </span>
              <span class="res-picker-price">${c.price_php !== null ? esc(formatPhp(c.price_php)) : '—'}</span>
            </button>
          `).join('') || '<div class="muted" style="padding:12px; font-size:12.5px; text-align:center;">No matching kittens found.</div>';
          bindPickerOptions();
        });
      }

      function bindPickerOptions() {
        root.querySelectorAll('.res-picker-option').forEach((optBtn) => {
          optBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            syncInputsToState();
            const chosen = availCats.find((c) => c.id === Number(optBtn.dataset.catId));
            if (chosen) {
              booker.catId = chosen.id;
              booker.agreedPrice = String(chosen.price_php ?? 0);
              booker.reservationFee = String(Math.min(3000, Number(chosen.price_php ?? 0)));
              const minIso = getMinEligibleDateForCat(chosen, minDays, strictAge);
              if (booker.selectedDate && booker.selectedDate < minIso) {
                booker.selectedDate = '';
                booker.selectedTime = '';
              }
            }
            kittenPickerOpen = false;
            kittenSearch = '';
            render();
          });
        });
      }
      bindPickerOptions();

      if (kittenPickerOpen) {
        const closeOnOutside = (ev) => {
          if (!ev.target.closest('.res-picker-wrap')) {
            kittenPickerOpen = false;
            kittenSearch = '';
            document.removeEventListener('click', closeOnOutside);
            render();
          }
        };
        window.setTimeout(() => document.addEventListener('click', closeOnOutside), 0);
      }

      root.querySelectorAll('.res-plan-pill').forEach((pillBtn) => {
        pillBtn.addEventListener('click', () => {
          syncInputsToState();
          booker.paymentPlan = pillBtn.dataset.plan;
          render();
        });
      });

      const skipBtn = document.getElementById('bk-skip-date');
      if (skipBtn) {
        skipBtn.addEventListener('click', () => {
          syncInputsToState();
          booker.skipDate = !booker.skipDate;
          if (booker.skipDate) {
            booker.selectedDate = '';
            booker.selectedTime = '';
          }
          render({ animateSlots: true });
        });
      }

      const cancelRescheduleBtn = document.getElementById('cancel-reschedule');
      if (cancelRescheduleBtn) {
        cancelRescheduleBtn.addEventListener('click', () => {
          reschedulingResId = null;
          activeTab = 'active';
          render();
        });
      }

      document.getElementById('bk-prev-month').addEventListener('click', () => {
        syncInputsToState();
        booker.viewMonth -= 1;
        if (booker.viewMonth < 0) {
          booker.viewMonth = 11;
          booker.viewYear -= 1;
        }
        render({ animateDir: -1 });
      });

      document.getElementById('bk-next-month').addEventListener('click', () => {
        syncInputsToState();
        booker.viewMonth += 1;
        if (booker.viewMonth > 11) {
          booker.viewMonth = 0;
          booker.viewYear += 1;
        }
        render({ animateDir: 1 });
      });

      root.querySelectorAll('.res-cal-day:not(.disabled)').forEach((dayBtn) => {
        dayBtn.addEventListener('click', () => {
          syncInputsToState();
          booker.selectedDate = dayBtn.dataset.iso;
          if (!booker.selectedTime) booker.selectedTime = '2:00 PM';
          render({ animateSlots: true });
        });
      });

      root.querySelectorAll('.res-slot-btn').forEach((slotBtn) => {
        slotBtn.addEventListener('click', () => {
          syncInputsToState();
          booker.selectedTime = slotBtn.dataset.slot;
          render();
        });
      });

      const customTimeInput = document.getElementById('bk-custom-time');
      if (customTimeInput) {
        customTimeInput.addEventListener('input', () => {
          booker.selectedTime = customTimeInput.value.trim();
          root.querySelectorAll('.res-slot-btn.selected').forEach((b) => b.classList.remove('selected'));
        });
      }

      document.getElementById('res-booker-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        syncInputsToState();
        try {
          if (reschedulingResId) {
            if (!booker.selectedDate) {
              feedback = { ok: false, msg: 'Please select a release date on the calendar.' };
              render();
              return;
            }
            await apiFetch(`/api/owner/reservations/${reschedulingResId}/schedule`, {
              method: 'PATCH',
              body: {
                release_date: booker.selectedDate,
                release_time: booker.selectedTime,
                meetup_location: booker.meetupLocation.trim()
              }
            });
            feedback = { ok: true, msg: 'Handover date & time updated.' };
            reschedulingResId = null;
            activeTab = 'active';
          } else {
            await apiFetch('/api/owner/reservations', {
              method: 'POST',
              body: {
                cat_id: Number(booker.catId),
                buyer_name: booker.buyerName.trim(),
                buyer_contact: booker.buyerContact.trim(),
                agreed_price_php: Number(booker.agreedPrice),
                reservation_fee_php: Number(booker.reservationFee),
                payment_plan: booker.paymentPlan,
                release_date: booker.skipDate ? null : (booker.selectedDate || null),
                release_time: booker.skipDate ? '' : (booker.selectedTime || ''),
                meetup_location: booker.meetupLocation.trim(),
                log_initial_fee_paid: booker.logFee,
                verify_initial_fee: booker.verifyFee
              }
            });
            feedback = { ok: true, msg: 'Reservation confirmed!' };
            playSound('reservation');
            booker.buyerName = '';
            booker.buyerContact = '';
            booker.selectedDate = '';
            booker.selectedTime = '';
            booker.skipDate = false;
            booker.catId = null;
            activeTab = 'active';
          }
          await fetchData();
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        render();
      });
    }

    // Bind Active & History Events
    root.querySelectorAll('.reschedule-cal-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = cachedReservations.find((r) => r.id === Number(btn.dataset.id));
        if (!target) return;
        reschedulingResId = target.id;
        booker.skipDate = false;
        booker.selectedDate = target.release_date || '';
        booker.selectedTime = target.release_time || '2:00 PM';
        booker.meetupLocation = target.meetup_location || '';
        const dt = parseIso(target.release_date) || todayDate;
        booker.viewYear = dt.getFullYear();
        booker.viewMonth = dt.getMonth();
        activeTab = 'book';
        render({ animateSlots: Boolean(booker.selectedDate) });
      });
    });

    if (activeTab === 'active') bindActiveCards();

    root.querySelectorAll('.refund-cancel-btn').forEach((btn) => {
      btn.addEventListener('click', () => openRefundForm(cachedReservations.find((r) => r.id === Number(btn.dataset.id))));
    });

    function renderEditReservationModal() {
      const slot = document.getElementById('res-modal-slot');
      if (!slot) return;
      if (!editingReservation) {
        slot.innerHTML = '';
        return;
      }
      const r = editingReservation;
      slot.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-box">
            <div class="modal-header">
              <h2 style="font-size:24px;">Edit Reservation — ${esc(r.cat_name)}</h2>
              <button type="button" id="close-edit-res" class="btn btn-quiet btn-sm">Close</button>
            </div>
            <form id="edit-res-form">
              <div class="form-grid">
                <div class="field">
                  <label>Buyer Name *</label>
                  <input type="text" id="er-buyer" required value="${esc(r.buyer_name)}" />
                </div>
                <div class="field">
                  <label>Buyer Contact / Messenger</label>
                  <input type="text" id="er-contact" value="${esc(r.buyer_contact || '')}" />
                </div>
                <div class="field">
                  <label>Agreed Price (PHP) *</label>
                  <input type="number" step="0.01" min="${r.total_active_logged_php}" id="er-price" required value="${esc(r.agreed_price_php)}" />
                </div>
                <div class="field">
                  <label>Reservation Fee (PHP)</label>
                  <input type="number" step="0.01" min="0" id="er-fee" required value="${esc(r.reservation_fee_php)}" />
                </div>
                <div class="field">
                  <label>Payment Plan</label>
                  <select id="er-plan">
                    <option value="Installment" ${r.payment_plan === 'Installment' ? 'selected' : ''}>Installment</option>
                    <option value="Full" ${r.payment_plan === 'Full' ? 'selected' : ''}>Full Payment</option>
                  </select>
                </div>
                <div class="field">
                  <label>Release Date ${r.status === 'Completed' ? '*' : '(Optional)'}</label>
                  ${renderEditorialDateField({ id: 'er-release', value: r.release_date || '', placeholder: 'Optional release date' })}
                </div>
                <div class="field">
                  <label>Meetup Time</label>
                  <input type="text" id="er-time" value="${esc(r.release_time || '')}" />
                </div>
                <div class="field">
                  <label>Meetup Location</label>
                  <input type="text" id="er-loc" value="${esc(r.meetup_location || '')}" />
                </div>
                <div class="field full">
                  <label>Meetup Notes</label>
                  <textarea id="er-notes">${esc(r.meetup_notes || '')}</textarea>
                </div>
              </div>
              <div style="margin-top:18px; display:flex; gap:10px;">
                <button type="submit" class="btn btn-primary">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      `;

      animateEl(slot.querySelector('.modal-box'), [
        { opacity: 0, transform: 'translateY(8px) scale(0.98)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' }
      ], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });

      mountEditorialCalendar({ id: 'er-release', allowClear: r.status !== 'Completed', placeholder: 'Optional release date' });

      document.getElementById('close-edit-res').addEventListener('click', () => {
        editingReservation = null;
        renderEditReservationModal();
      });

      document.getElementById('edit-res-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiFetch(`/api/owner/reservations/${r.id}`, {
            method: 'PATCH',
            body: {
              buyer_name: document.getElementById('er-buyer').value.trim(),
              buyer_contact: document.getElementById('er-contact').value.trim(),
              agreed_price_php: Number(document.getElementById('er-price').value),
              reservation_fee_php: Number(document.getElementById('er-fee').value),
              payment_plan: document.getElementById('er-plan').value,
              release_date: document.getElementById('er-release').value || null,
              release_time: document.getElementById('er-time').value.trim(),
              meetup_location: document.getElementById('er-loc').value.trim(),
              meetup_notes: document.getElementById('er-notes').value.trim()
            }
          });
          editingReservation = null;
          feedback = { ok: true, msg: `Updated reservation for ${r.cat_name}.` };
          await fetchData();
        } catch (err) {
          editingReservation = null;
          feedback = { ok: false, msg: err.message };
        }
        render();
      });
    }

    root.querySelectorAll('.edit-res-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        editingReservation = cachedReservations.find((r) => r.id === Number(btn.dataset.id)) || null;
        renderEditReservationModal();
      });
    });

    root.querySelectorAll('.reopen-res-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/reservations/${btn.dataset.id}/reopen`, { method: 'POST', body: {} });
          feedback = { ok: true, msg: 'Handover undone. Reservation reopened as Confirmed and kitten marked Reserved.' };
          await fetchData();
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        render();
      });
    });
  }

  await fetchData();
  render({ animateTab: true });
}
