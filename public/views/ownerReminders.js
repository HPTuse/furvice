import { apiFetch, esc, formatPhp, todayLocal } from '../api.js';
import { catIconSrc } from '../catIcons.js';
import { formatEditorialDate, mountEditorialCalendar, renderEditorialDateField } from '../calendarPicker.js';
import { bindNotice, renderNotice } from '../notice.js';
import { openPopup, savePopup } from '../popup.js';
import {
  CALENDAR_ICONS,
  REMINDER_TYPES,
  getTypeMeta,
  groupEventsByDate,
  icon,
  isoDate,
  renderDayBox,
  renderEventItem
} from '../reminderEvents.js';


const REM_ICONS = {
  ...CALENDAR_ICONS,
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  pencil: icon('<path d="M3 21h4.5L20.6 7.9a1.6 1.6 0 0 0 0-2.3l-2.2-2.2a1.6 1.6 0 0 0-2.3 0L3 16.5ZM14 5.5l4.5 4.5"/>'),
  close: icon('<path d="M5 5l14 14M19 5 5 19"/>'),
  warning: '<svg width="16" height="15" viewBox="0 0 24 22" aria-hidden="true"><path fill="currentColor" d="M9.9 1.7a2.4 2.4 0 0 1 4.2 0l8.7 15.6a2.4 2.4 0 0 1-2.1 3.6H3.3a2.4 2.4 0 0 1-2.1-3.6Z"/><path stroke="#FFF3E4" stroke-width="2.4" stroke-linecap="round" d="M12 7.5v5.5M12 16.8v.1"/></svg>',
  hourglass: '<svg width="12" height="14" viewBox="0 0 20 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 2h15M2.5 22h15M4.5 2.5v3.2c0 3 5.5 4.3 5.5 6.3s-5.5 3.3-5.5 6.3v3.2M15.5 2.5v3.2c0 3-5.5 4.3-5.5 6.3s5.5 3.3 5.5 6.3v3.2"/><path fill="currentColor" d="M7 20.5c.4-1.8 2-2.6 3-3.4 1 .8 2.6 1.6 3 3.4ZM7.2 6.2h5.6L10 8.6Z" stroke="none"/></svg>',
  arrow: '<svg class="rem-alert-arrow" width="15" height="10" viewBox="0 0 15 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="to"><path d="M1 5h12.5M9.8 1.3 13.5 5 9.8 8.7"/></svg>',
  pin: '<svg class="rem-alert-pin" width="9" height="15" viewBox="0 0 10 17" aria-hidden="true"><path stroke="#9A8F88" stroke-width="1.3" stroke-linecap="round" d="M5 8.5v7.7"/><circle cx="5" cy="4.9" r="4.4" fill="#D23B32"/><circle cx="3.6" cy="3.5" r="1.2" fill="#F2A29B"/></svg>'
};

// The cat's own picture: the photo, or the icon chosen in the Catalog. Without either, nothing.
function catPicture(row) {
  if (row.photo_path) return `<img class="rem-alert-pic" src="${esc(row.photo_path)}" alt="" />`;
  const iconSrc = catIconSrc(row.icon);
  return iconSrc ? `<img class="rem-alert-pic is-icon" src="${iconSrc}" alt="" />` : '';
}

const renderBuyerCell = (row) => `
  <div class="rem-alert-cat is-small">
    ${catPicture(row)}
    <span><strong>${esc(row.cat_name)}</strong> ${REM_ICONS.arrow} ${esc(row.buyer_name)}</span>
  </div>
`;

// A title with its cat drawing, which stands on the box below it
const renderAlertHead = (title, drawing) => `
  <div class="rem-alert-head">
    <h2>${REM_ICONS.paw}<span>${title}</span></h2>
    <img class="is-${drawing}" src="/assets/illustrations/alert-${drawing}.svg" alt="" />
  </div>
`;

export async function renderOwnerReminders({ root, refreshAuth }) {
  let feedback = null;
  let activeSubtab = 'calendar'; // 'calendar' | 'alerts' | 'settings'
  const today = new Date();
  let viewYear = today.getFullYear();
  let viewMonth = today.getMonth();
  let selectedDate = isoDate(today);

  async function loadAndRender() {
    const [rem, customRes, settingsRes, termsRes] = await Promise.all([
      apiFetch('/api/owner/reminders'),
      apiFetch('/api/owner/custom-reminders').catch(() => ({ reminders: [] })),
      apiFetch('/api/owner/settings'),
      apiFetch('/api/public/terms')
    ]);

    const s = settingsRes.settings;
    const t = termsRes.terms;
    const customReminders = customRes.reminders || [];
    const eventsByDate = groupEventsByDate(rem, customReminders);

    const totalAutoAlerts =
      (rem.health || []).length +
      (rem.unpaid_reservations || []).length +
      (rem.supply_refills || []).length +
      (rem.upcoming_releases || []).length;

    // The same button as the tabs of the Catalog
    const tab = (key, label) => `
      <button type="button" class="cat-tab ${activeSubtab === key ? 'active' : ''}" data-rem-tab="${key}" aria-pressed="${activeSubtab === key}">${label}</button>
    `;

    root.innerHTML = `
      <div class="container section-compact rem-page">
        ${renderNotice(feedback)}

        <div class="rem-page-head">
          <div>
            <div class="cat-kicker">${REM_ICONS.paw}Cattery Management</div>
            <h1>Reminders &amp; Cattery Settings</h1>
            <p>Drag-and-drop scheduling calendar paired with live health, refill, and reservation alerts.</p>
          </div>
          <div class="rem-tabs">
            ${tab('calendar', 'Calendar &amp; Planner')}
            ${tab('alerts', `Automated Alerts <span class="rem-tab-count">(${totalAutoAlerts})</span>`)}
            ${tab('settings', 'Cattery Settings')}
          </div>
        </div>

        ${activeSubtab === 'calendar' ? renderCalendarView(eventsByDate, rem) : ''}
        ${activeSubtab === 'alerts' ? renderAlertsView(rem) : ''}
        ${activeSubtab === 'settings' ? renderSettingsView(s, t) : ''}
        <div id="rem-popup-slot"></div>
      </div>
    `;
    bindNotice(root, () => { feedback = null; });

    // Bind subtabs
    root.querySelectorAll('[data-rem-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSubtab = btn.dataset.remTab;
        loadAndRender();
      });
    });

    root.querySelectorAll('[data-health-done]').forEach((btn) => {
      btn.addEventListener('click', () => openDoneForm(rem.health.find((h) => h.id === Number(btn.dataset.healthDone))));
    });

    if (activeSubtab === 'calendar') {
      bindCalendarEvents(customReminders);
      bindCloseAlerts();
      runRemindersAnimations();
    } else if (activeSubtab === 'settings') {
      bindSettingsEvents();
      runRemindersAnimations();
    } else {
      runRemindersAnimations();
    }
  }

  function runRemindersAnimations() {
    root.querySelectorAll('.rem-drag-chip').forEach((chip, idx) => {
      if (typeof chip.animate === 'function') {
        chip.animate(
          [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 240, delay: idx * 35, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });

    const calCard = root.querySelector('.rem-cal-card');
    if (calCard && typeof calCard.animate === 'function') {
      calCard.animate(
        [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
      );
    }

    root.querySelectorAll('.rem-day-item').forEach((item, idx) => {
      if (typeof item.animate === 'function') {
        item.animate(
          [{ opacity: 0, transform: 'translateX(8px)' }, { opacity: 1, transform: 'translateX(0)' }],
          { duration: 240, delay: idx * 45, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
        );
      }
    });
  }

  const closeAlertBtn = (alert, name) => `<button type="button" class="rem-icon-btn" data-close-alert="${esc(alert)}" title="Close this alert" aria-label="Close the alert: ${esc(name)}">${REM_ICONS.close}</button>`;

  function renderCalendarView(eventsByDate, rem) {
    const monthStart = new Date(viewYear, viewMonth, 1);
    const monthName = monthStart.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const startWeekday = monthStart.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const todayIso = isoDate(today);

    const cells = [];
    // Days of the months before and after, only to fill the first and the last week
    const padCell = (day) => cells.push(`<div class="rem-cal-cell is-pad" aria-hidden="true"><span class="rem-cal-day-num">${new Date(viewYear, viewMonth, day).getDate()}</span></div>`);
    for (let day = 1 - startWeekday; day < 1; day++) padCell(day);

    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push(renderDayBox(dateKey, eventsByDate[dateKey], { isToday: dateKey === todayIso, isSelected: dateKey === selectedDate }));
    }
    for (let day = daysInMonth + 1; cells.length % 7; day++) padCell(day);

    const selectedEvents = eventsByDate[selectedDate] || [];
    const selectedLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });

    return `
      <div class="rem-palette-bar">
        <div class="rem-palette-label">
          <strong>${REM_ICONS.paw}Drag onto Calendar</strong>
          <span>Hold-click &amp; drop an icon on any date, or click to add</span>
        </div>
        <div class="rem-palette-chips">
          ${REMINDER_TYPES.map((rt) => `
            <button
              type="button"
              class="rem-drag-chip rem-type-${rt.key}"
              draggable="true"
              data-drag-type="${rt.key}"
              title="Drag ${rt.label} onto a date or click to schedule"
            >
              <img src="/assets/illustrations/reminder-${rt.key}.svg" alt="" draggable="false">
              <span>${esc(rt.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="rem-workbench">
        <div class="rem-cal-card">
          <div class="rem-cal-toolbar">
            <button type="button" class="rem-nav-btn" id="rem-prev-month">${REM_ICONS.paw}${REM_ICONS.prev}Prev</button>
            <h2 class="rem-cal-month">${esc(monthName)}</h2>
            <button type="button" class="rem-nav-btn" id="rem-next-month">Next${REM_ICONS.next}${REM_ICONS.paw}</button>
            <button type="button" class="rem-nav-btn is-today-btn" id="rem-today-btn">Today</button>
          </div>

          <div class="rem-cal-weekdays">
            <span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
          </div>
          <div class="rem-cal-grid">
            ${cells.join('')}
          </div>
        </div>

        <aside class="rem-day-panel">
          <div class="rem-day-head">
            <div>
              <div class="rem-day-kicker">${REM_ICONS.paw}Selected Day</div>
              <h3 class="rem-day-title">${esc(selectedLabel)}</h3>
            </div>
            <button type="button" class="cat-tab active rem-add-btn" id="rem-quick-add-btn">${REM_ICONS.plus}Reminder</button>
          </div>

          <div class="rem-day-list">
            ${selectedEvents.length ? selectedEvents.map((ev) => renderEventItem(ev, `
                  ${ev.healthId ? `<button type="button" class="btn btn-outline btn-sm rem-done-btn" data-health-done="${ev.healthId}">Done</button>` : ''}
                  ${ev.source === 'custom' ? `
                    <button type="button" class="rem-icon-btn" data-edit-rem="${ev.id}" title="Edit reminder" aria-label="Edit reminder">${REM_ICONS.pencil}</button>
                    <button type="button" class="rem-icon-btn" data-del-rem="${ev.id}" title="Remove reminder" aria-label="Remove reminder">${REM_ICONS.close}</button>
                  ` : ''}
                  ${ev.alert ? closeAlertBtn(ev.alert, ev.title) : ''}
            `)).join('') : `
              <div class="rem-day-empty">
                <p>No reminders scheduled for this day.</p>
                <p>Drag any icon from the top bar onto this date to schedule one.</p>
              </div>
            `}
          </div>

          ${(rem.supply_refills || []).map((sr) => `
            <div class="rem-supply-box">
              <div class="rem-day-kicker">Supply Refill Watch ${REM_ICONS.warning}</div>
              <strong>${esc(sr.supply)}</strong>
              <p>${esc(sr.message).replace(/\(.*/, '<span>$&</span>')}</p>
              <img src="/assets/illustrations/reminder-cat-${sr.supply === 'Potty Litter' ? 'litter' : 'food'}.svg" alt="">
              ${closeAlertBtn(sr.alert, sr.supply)}
            </div>
          `).join('')}
        </aside>
      </div>
    `;
  }

  function bindCalendarEvents(customReminders) {
    document.getElementById('rem-prev-month')?.addEventListener('click', () => {
      viewMonth -= 1;
      if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
      loadAndRender();
    });
    document.getElementById('rem-next-month')?.addEventListener('click', () => {
      viewMonth += 1;
      if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
      loadAndRender();
    });
    document.getElementById('rem-today-btn')?.addEventListener('click', () => {
      viewYear = today.getFullYear();
      viewMonth = today.getMonth();
      selectedDate = isoDate(today);
      loadAndRender();
    });

    document.getElementById('rem-quick-add-btn')?.addEventListener('click', () => {
      openReminderModal('others', selectedDate);
    });

    // Click date cell to select
    root.querySelectorAll('.rem-cal-cell[data-cal-date]').forEach((cell) => {
      cell.addEventListener('click', () => {
        selectedDate = cell.dataset.calDate;
        loadAndRender();
      });
      cell.addEventListener('keydown', async (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        selectedDate = cell.dataset.calDate;
        await loadAndRender();
        root.querySelector('.rem-cal-cell.is-selected')?.focus({ preventScroll: true });
      });

      // Drag-and-drop targets
      cell.addEventListener('dragover', (e) => {
        e.preventDefault();
        cell.classList.add('is-drop-hover');
      });
      cell.addEventListener('dragleave', () => {
        cell.classList.remove('is-drop-hover');
      });
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        cell.classList.remove('is-drop-hover');
        const iconType = e.dataTransfer.getData('text/plain') || 'others';
        selectedDate = cell.dataset.calDate;
        openReminderModal(iconType, selectedDate);
      });
    });

    // Draggable palette chips
    root.querySelectorAll('.rem-drag-chip[data-drag-type]').forEach((chip) => {
      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', chip.dataset.dragType);
        e.dataTransfer.effectAllowed = 'copy';
        chip.classList.add('is-dragging');
      });
      chip.addEventListener('dragend', () => {
        chip.classList.remove('is-dragging');
        root.querySelectorAll('.rem-cal-cell.is-drop-hover').forEach((c) => c.classList.remove('is-drop-hover'));
      });
      chip.addEventListener('click', () => {
        openReminderModal(chip.dataset.dragType, selectedDate);
      });
    });

    root.querySelectorAll('[data-edit-rem]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const reminder = customReminders.find((r) => r.id === Number(btn.dataset.editRem));
        openReminderModal(reminder.icon_type, reminder.reminder_date, reminder);
      });
    });

    // Delete custom reminder
    root.querySelectorAll('[data-del-rem]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/owner/custom-reminders/${btn.dataset.delRem}`, { method: 'DELETE' });
          feedback = { ok: true, msg: 'Reminder removed.' };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await loadAndRender();
      });
    });
  }

  // Closes an automatic alert. It comes back by itself when there is something new to say.
  function bindCloseAlerts() {
    root.querySelectorAll('[data-close-alert]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const { closeAlert } = btn.dataset;
        btn.disabled = true;
        try {
          await apiFetch('/api/owner/reminders/close', { method: 'POST', body: { alert: closeAlert } });
          const again = closeAlert.startsWith('supply:') ? 'after your next refill is late'
            : closeAlert.startsWith('unpaid:') ? 'next week if the balance is still unpaid'
              : 'if the handover date or time changes';
          feedback = { ok: true, msg: `Alert closed. It comes back ${again}.` };
        } catch (err) {
          feedback = { ok: false, msg: err.message };
        }
        await refreshAuth();
        await loadAndRender();
      });
    });
  }

  // The vaccine or deworming was given
  function openDoneForm(h) {
    const slotEl = document.getElementById('rem-popup-slot');
    const $ = openPopup(slotEl, `${h.log_type} Done`, `
      <form id="health-done-form">
        <p class="bal-hint"><strong>${esc(h.cat_name)}</strong> &middot; ${esc(h.title)}, due ${esc(formatEditorialDate(h.next_due_date))}. This is added to the cat's health records and the alert goes away.</p>
        <div class="form-grid" style="margin-top:16px;">
          <div class="field"><label>Date Given</label>${renderEditorialDateField({ id: 'hd-given', value: todayLocal() })}</div>
          <div class="field"><label>Next Due Date <span class="muted" style="font-weight:400;">(Optional)</span></label>${renderEditorialDateField({ id: 'hd-next', placeholder: 'No next date' })}</div>
        </div>
        <div class="bal-error"></div>
        <div class="bud-form-foot"><button type="submit" class="btn btn-primary">Save</button></div>
      </form>
    `);
    mountEditorialCalendar({ id: 'hd-given', maxIso: todayLocal() });
    mountEditorialCalendar({ id: 'hd-next', minIso: todayLocal(), allowClear: true, placeholder: 'No next date' });
    $('#health-done-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const body = { administered_date: $('#hd-given').value, next_due_date: $('#hd-next').value };
      savePopup({
        slotEl,
        button: $('[type="submit"]'),
        request: () => apiFetch(`/api/owner/cats/${h.cat_id}/health/${h.id}/done`, { method: 'POST', body }),
        msg: `${h.title} for ${h.cat_name} is saved in the health records.`,
        onChanged: async (result) => {
          feedback = result;
          await refreshAuth();
          await loadAndRender();
        }
      });
    });
  }

  // Adds a reminder, or edits the one given
  function openReminderModal(defaultType, dateStr, reminder = null) {
    const existing = document.getElementById('rem-add-modal');
    if (existing) existing.remove();

    const meta = getTypeMeta(defaultType);
    const modal = document.createElement('div');
    modal.id = 'rem-add-modal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:460px;">
        <div class="modal-head">
          <div style="display:flex; align-items:center; gap:10px;">
            <span class="rem-day-item-ico rem-type-${meta.key}">${meta.icon}</span>
            <h2 style="margin:0; font-size:21px;">${reminder ? 'Edit Reminder' : `Schedule ${esc(meta.label)}`}</h2>
          </div>
          <button type="button" class="modal-close" id="rem-modal-close">&times;</button>
        </div>
        <form id="rem-add-form" class="form-grid" style="margin-top:14px;">
          <div class="field full">
            <label>Category</label>
            <div class="rem-modal-type-row">
              ${REMINDER_TYPES.map((rt) => `
                <button type="button" class="rem-modal-type-pill rem-type-${rt.key} ${rt.key === defaultType ? 'active' : ''}" data-pick-type="${rt.key}">
                  ${rt.icon} <span>${esc(rt.label)}</span>
                </button>
              `).join('')}
            </div>
            <input type="hidden" id="rem-m-type" value="${esc(defaultType)}" />
          </div>
          <div class="field full">
            <label>Reminder Title</label>
            <input type="text" id="rem-m-title" required placeholder="e.g., Deworming dose for Mochi & Matcha" value="${reminder ? esc(reminder.title) : `${esc(meta.label)} — `}" />
          </div>
          <div class="field">
            <label>Date</label>
            <input type="date" id="rem-m-date" required value="${esc(dateStr)}" />
          </div>
          <div class="field">
            <label>Time (optional)</label>
            <input type="time" id="rem-m-time" value="${esc(reminder?.reminder_time || '')}" />
          </div>
          <div class="field full">
            <label>Notes (optional)</label>
            <textarea id="rem-m-notes" rows="2" placeholder="Clinic name, kitten code, or buyer contact...">${esc(reminder?.notes || '')}</textarea>
          </div>
          <div class="field full" style="display:flex; justify-content:flex-end; gap:10px; margin-top:6px;">
            <button type="button" class="btn btn-outline btn-sm" id="rem-modal-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary btn-sm">${reminder ? 'Save Changes' : 'Save to Calendar'}</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    const card = modal.querySelector('.modal-card');
    if (card && typeof card.animate === 'function') {
      card.animate(
        [{ opacity: 0, transform: 'translateY(10px) scale(0.96)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }],
        { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
      );
    }

    const titleInput = modal.querySelector('#rem-m-title');
    titleInput.focus();
    titleInput.setSelectionRange(titleInput.value.length, titleInput.value.length);

    modal.querySelectorAll('[data-pick-type]').forEach((b) => {
      b.addEventListener('click', () => {
        modal.querySelectorAll('[data-pick-type]').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        modal.querySelector('#rem-m-type').value = b.dataset.pickType;
      });
    });

    const close = () => modal.remove();
    modal.querySelector('#rem-modal-close').addEventListener('click', close);
    modal.querySelector('#rem-modal-cancel').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

    modal.querySelector('#rem-add-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const chosenDate = modal.querySelector('#rem-m-date').value;
        await apiFetch(`/api/owner/custom-reminders${reminder ? `/${reminder.id}` : ''}`, {
          method: reminder ? 'PATCH' : 'POST',
          body: {
            icon_type: modal.querySelector('#rem-m-type').value,
            title: modal.querySelector('#rem-m-title').value.trim(),
            reminder_date: chosenDate,
            reminder_time: modal.querySelector('#rem-m-time').value,
            notes: modal.querySelector('#rem-m-notes').value.trim()
          }
        });
        selectedDate = chosenDate;
        const parsed = new Date(`${chosenDate}T00:00:00`);
        if (!Number.isNaN(parsed.getTime())) {
          viewYear = parsed.getFullYear();
          viewMonth = parsed.getMonth();
        }
        feedback = { ok: true, msg: reminder ? 'Reminder updated.' : 'Reminder pinned to calendar.' };
        close();
        await loadAndRender();
      } catch (err) {
        feedback = { ok: false, msg: err.message };
        close();
        await loadAndRender();
      }
    });
  }

  function renderAlertsView(rem) {
    return `
      <section style="padding:24px 0;">
        <div class="split-50-50">
          <div class="rem-alert">
            ${renderAlertHead('Health &amp; Vaccination Schedules', 'health')}
            <div class="table-wrap rem-alert-box">
              <table class="is-health">
                <thead><tr><th>Cat</th><th>Treatment</th><th>Due Date</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  ${(rem.health || []).map((h) => `
                    <tr>
                      <td>
                        <div class="rem-alert-cat">
                          ${catPicture(h)}
                          <span><strong>${esc(h.cat_name)}</strong><small>(${esc(h.cat_code)})</small></span>
                        </div>
                      </td>
                      <td>${esc(h.log_type)}: ${esc(h.title)}</td>
                      <td class="tabular">${esc(h.next_due_date)}</td>
                      <td><span class="rem-alert-tag ${h.urgency === 'Overdue' ? 'is-late' : 'is-soon'}">${h.urgency === 'Overdue' ? REM_ICONS.warning : REM_ICONS.hourglass}${esc(h.urgency)}</span></td>
                      <td><button type="button" class="btn btn-outline btn-sm rem-done-btn" data-health-done="${h.id}">Done</button></td>
                    </tr>
                  `).join('') || '<tr><td colspan="5" class="muted">No vaccinations or dewormings due within 7 days.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>

          <div class="rem-alert">
            ${renderAlertHead('Weekly Unpaid Reservations (Day&nbsp;7+)', 'unpaid')}
            <div class="table-wrap rem-alert-box">
              <table class="is-unpaid">
                <thead><tr><th>Kitten &amp; Buyer</th><th>Reserved</th><th>Age</th><th class="num-col">Unpaid Balance</th></tr></thead>
                <tbody>
                  ${(rem.unpaid_reservations || []).map((u) => `
                    <tr>
                      <td>${renderBuyerCell(u)}</td>
                      <td class="tabular">${esc(u.reserved_at)}</td>
                      <td><span class="rem-alert-tag">Week ${u.week_number} (${u.days_elapsed}d)</span></td>
                      <td class="num-col negative"><strong>${esc(formatPhp(u.remaining_balance_php))}</strong></td>
                    </tr>
                  `).join('') || '<tr><td colspan="4" class="muted">No unpaid reservations aged 7+ days.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="split-50-50" style="margin-top:32px;">
          <div class="rem-alert">
            ${renderAlertHead('Food &amp; Potty Litter Refill Alerts', 'refill')}
            <div class="table-wrap rem-alert-box">
              <table class="is-refill">
                <thead><tr><th>Supply</th><th>Interval</th><th>Details</th></tr></thead>
                <tbody>
                  ${(rem.supply_refills || []).map((sr) => `
                    <tr>
                      <td><strong>${esc(sr.supply)}</strong></td>
                      <td class="tabular">${sr.interval_days}d</td>
                      <td class="${sr.urgency === 'Overdue' ? 'negative' : ''}">${esc(sr.message)}</td>
                    </tr>
                  `).join('') || '<tr><td colspan="3" class="muted">Food and potty litter refills are within schedule.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>

          <div class="rem-alert">
            ${renderAlertHead('Upcoming Meetup &amp; Release Dates', 'meetup')}
            <div class="table-wrap rem-alert-box">
              <table class="is-meetup">
                <thead><tr><th>Kitten &amp; Buyer</th><th>Release Date</th><th>Location</th></tr></thead>
                <tbody>
                  ${(rem.upcoming_releases || []).map((rel) => `
                    <tr>
                      <td>${renderBuyerCell(rel)}</td>
                      <td class="tabular ${rel.urgency === 'Overdue' ? 'negative' : ''}"><strong>${esc(rel.release_date)} <span class="rem-alert-time">${esc(rel.release_time)}</span></strong></td>
                      <td>${rel.meetup_location ? `<span class="rem-alert-place">${REM_ICONS.pin}<span>${esc(rel.meetup_location)}</span></span>` : '—'}</td>
                    </tr>
                  `).join('') || '<tr><td colspan="3" class="muted">No handovers scheduled within the next 7 days.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function renderSettingsView(s, t) {
    return `
      <section style="padding:24px 0;">
        <div class="split-50-50">
          <form id="owner-settings-form" class="form-panel">
            <h2 style="font-size:22px; margin-bottom:14px;">Your Co-Owner Settings</h2>
            <div class="form-grid">
              <div class="field">
                <label>Display Name</label>
                <input type="text" id="set-display" required value="${esc(s.display_name)}" />
              </div>
              <div class="field">
                <label>Pickup Area Note</label>
                <input type="text" id="set-area" value="${esc(s.pickup_area_note)}" />
              </div>
              <div class="field">
                <label>Messenger Contact</label>
                <input type="text" id="set-msg" value="${esc(s.contact_messenger)}" />
              </div>
              <div class="field">
                <label>Phone Contact</label>
                <input type="text" id="set-phone" value="${esc(s.contact_phone)}" />
              </div>
              <div class="field">
                <label>Min Rehoming Age (Days)</label>
                <input type="number" min="30" max="365" id="set-rehome" value="${s.rehoming_min_days}" />
              </div>
              <div class="field">
                <label>Food / Litter Refill Alert (Days)</label>
                <div style="display:flex; gap:8px;">
                  <input type="number" min="1" max="180" id="set-food" value="${s.food_refill_days}" title="Food interval" />
                  <input type="number" min="1" max="180" id="set-litter" value="${s.litter_refill_days}" title="Potty litter interval" />
                </div>
              </div>
              <div class="field full">
                <label style="display:inline-flex; align-items:center; gap:8px; font-weight:500;">
                  <input type="checkbox" id="set-strict" style="width:auto;" ${s.strict_rehoming_age ? 'checked' : ''} />
                  Strictly block scheduling/completing handovers before minimum rehoming age
                </label>
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm" style="margin-top:14px;">Save Owner Settings</button>
          </form>

          <form id="terms-form" class="form-panel">
            <h2 style="font-size:22px; margin-bottom:14px;">Shared Meetup &amp; Delivery Terms</h2>
            <div class="form-grid">
              <div class="field full">
                <label>Meetup Hours</label>
                <input type="text" id="trm-hours" required value="${esc(t.meetup_hours)}" />
              </div>
              <div class="field full">
                <label>Meetup Days</label>
                <input type="text" id="trm-days" required value="${esc(t.meetup_days)}" />
              </div>
              <div class="field full">
                <label>Service Areas</label>
                <input type="text" id="trm-areas" required value="${esc(t.service_areas)}" />
              </div>
              <div class="field full">
                <label>Delivery Fee Notes</label>
                <textarea id="trm-fees" required>${esc(t.delivery_fee_notes)}</textarea>
              </div>
              <div class="field full">
                <label>Rescheduling &amp; Third-Party Pickup</label>
                <textarea id="trm-resched" required>${esc(t.rescheduling_policy)}</textarea>
              </div>
              <div class="field full">
                <label>Handover Checklist</label>
                <textarea id="trm-check" required>${esc(t.handover_checklist)}</textarea>
              </div>
            </div>
            <button type="submit" class="btn btn-outline btn-sm" style="margin-top:14px;">Update Public Terms</button>
          </form>
        </div>
      </section>
    `;
  }

  function bindSettingsEvents() {
    document.getElementById('owner-settings-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/owner/settings', {
          method: 'PATCH',
          body: {
            display_name: document.getElementById('set-display').value.trim(),
            pickup_area_note: document.getElementById('set-area').value.trim(),
            contact_messenger: document.getElementById('set-msg').value.trim(),
            contact_phone: document.getElementById('set-phone').value.trim(),
            rehoming_min_days: Number(document.getElementById('set-rehome').value),
            food_refill_days: Number(document.getElementById('set-food').value),
            litter_refill_days: Number(document.getElementById('set-litter').value),
            strict_rehoming_age: document.getElementById('set-strict').checked
          }
        });
        await refreshAuth();
        feedback = { ok: true, msg: 'Owner settings updated.' };
      } catch (err) {
        feedback = { ok: false, msg: err.message };
      }
      await loadAndRender();
    });

    document.getElementById('terms-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/terms', {
          method: 'PATCH',
          body: {
            meetup_hours: document.getElementById('trm-hours').value.trim(),
            meetup_days: document.getElementById('trm-days').value.trim(),
            service_areas: document.getElementById('trm-areas').value.trim(),
            delivery_fee_notes: document.getElementById('trm-fees').value.trim(),
            rescheduling_policy: document.getElementById('trm-resched').value.trim(),
            handover_checklist: document.getElementById('trm-check').value.trim()
          }
        });
        feedback = { ok: true, msg: 'Public meetup & delivery terms updated.' };
      } catch (err) {
        feedback = { ok: false, msg: err.message };
      }
      await loadAndRender();
    });
  }

  await loadAndRender();
}
