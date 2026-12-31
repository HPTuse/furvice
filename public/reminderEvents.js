// The events of the calendar in Reminders and of the week in Finances > Overview.
// Both use this file, so a day always shows the same events in both places.
import { esc, formatPhp } from './api.js';
import { formatEditorialDate } from './calendarPicker.js';

export const icon = (body) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

// The colors of each type are in styles.css (.rem-type-...), the large drawings in assets/illustrations.
// These are the small icons for the calendar, the lists and the pop-up.
export const REMINDER_TYPES = [
  {
    key: 'deworming',
    label: 'Deworming',
    icon: icon('<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>')
  },
  {
    key: 'vaccine',
    label: 'Vaccine',
    icon: icon('<path d="m18 2 4 4"/><path d="m17 7 3-3"/><path d="M19 9 8.7 19.3c-1 1-2.5 1-3.4 0l-.6-.6c-1-1-1-2.5 0-3.4L15 5"/><path d="m9 11 4 4"/><path d="m5 19-3 3"/><path d="m14 4 6 6"/>')
  },
  {
    key: 'meetup',
    label: 'Meet-up',
    icon: icon('<path d="m3 11.5 3.5 2.3h4l3.5-2.3v6a3.5 3.5 0 0 1-3.5 3.5h-4A3.5 3.5 0 0 1 3 17.5Z"/><path d="M6.8 17.2h.01M10.2 17.2h.01"/><path d="M17.5 9.5C14 7.3 13.3 5.4 14.1 3.9c.8-1.4 2.7-1.2 3.4.4.7-1.6 2.6-1.8 3.4-.4.8 1.5.1 3.4-3.4 5.6Z"/>')
  },
  {
    key: 'vet',
    label: 'Vet Visit',
    icon: icon('<path d="M11 2a2 2 0 0 0-2 2v5H4a2 2 0 0 0-2 2v2c0 1.1.9 2 2 2h5v5c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2v-5h5a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2h-5V4a2 2 0 0 0-2-2h-2z"/>')
  },
  {
    key: 'payment',
    label: 'Payment',
    icon: icon('<path d="M18 7V5.5A1.5 1.5 0 0 0 16.5 4H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6"/><path d="M21 12h-4a2 2 0 0 0 0 4h4"/>')
  },
  {
    key: 'others',
    label: 'Others',
    icon: icon('<circle cx="10.5" cy="11" r="8"/><path d="M4 6.5c5 1 9.5 5 11.5 10.5M3 13.5c3.5.6 6 2.5 7.5 5.5M10 3.2c3.5 1 6.5 3.8 8 7.5"/><path d="M14 18.5c2.5 3 4-1 8 2"/>')
  }
];

export const CALENDAR_ICONS = {
  paw: '<svg class="cat-paw" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><ellipse cx="4.9" cy="11.2" rx="2.1" ry="2.8" transform="rotate(-24 4.9 11.2)"/><ellipse cx="9.2" cy="6" rx="2.2" ry="3.1" transform="rotate(-6 9.2 6)"/><ellipse cx="14.8" cy="6" rx="2.2" ry="3.1" transform="rotate(6 14.8 6)"/><ellipse cx="19.1" cy="11.2" rx="2.1" ry="2.8" transform="rotate(24 19.1 11.2)"/><path d="M12 11c-3.2 0-6.4 3.6-6.4 6.6 0 2 1.4 3.2 3.2 3.2 1.2 0 2.1-.6 3.2-.6s2 .6 3.2.6c1.8 0 3.2-1.2 3.2-3.2 0-3-3.2-6.6-6.4-6.6Z"/></svg>',
  prev: '<svg width="9" height="11" viewBox="0 0 9 11" fill="currentColor" aria-hidden="true"><path d="M8 .9v9.2a.7.7 0 0 1-1.1.6L.6 6.1a.7.7 0 0 1 0-1.2L6.9.3A.7.7 0 0 1 8 .9Z"/></svg>',
  next: '<svg width="9" height="11" viewBox="0 0 9 11" fill="currentColor" aria-hidden="true"><path d="M1 .9v9.2c0 .6.6.9 1.1.6l6.3-4.6a.7.7 0 0 0 0-1.2L2.1.3A.7.7 0 0 0 1 .9Z"/></svg>'
};

export function getTypeMeta(key) {
  return REMINDER_TYPES.find((t) => t.key === key) || REMINDER_TYPES[REMINDER_TYPES.length - 1];
}

export function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// "14:30" -> "2:30 PM"
function clockTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':');
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? 'AM' : 'PM'}`;
}

// The automatic alerts and the owner's own reminders of each date (YYYY-MM-DD)
export function groupEventsByDate(rem, customReminders) {
  const eventsByDate = {};
  function pushEvent(dateStr, ev) {
    if (!dateStr || dateStr.length < 10) return;
    const key = dateStr.slice(0, 10);
    if (!eventsByDate[key]) eventsByDate[key] = [];
    eventsByDate[key].push(ev);
  }

  (rem.health || []).forEach((h) => {
    const isDeworm = String(h.log_type || '').toLowerCase().includes('deworm');
    pushEvent(h.next_due_date, {
      source: 'auto',
      type: isDeworm ? 'deworming' : 'vaccine',
      title: `${h.cat_name} — ${h.title}`,
      time: '',
      note: `${h.log_type} (${h.urgency})`,
      healthId: h.id,
      urgency: h.urgency
    });
  });

  (rem.upcoming_releases || []).forEach((rel) => {
    pushEvent(rel.release_date, {
      source: 'auto',
      alert: rel.alert,
      type: 'meetup',
      title: `Handover: ${rel.cat_name} → ${rel.buyer_name}`,
      time: rel.release_time || '',
      note: rel.meetup_location || 'Scheduled release',
      urgency: rel.urgency
    });
  });

  (rem.unpaid_reservations || []).forEach((u) => {
    pushEvent(u.reserved_at, {
      source: 'auto',
      alert: u.alert,
      type: 'payment',
      title: `Unpaid: ${u.cat_name} (${formatPhp(u.remaining_balance_php)})`,
      time: '',
      note: `Buyer: ${u.buyer_name} · Week ${u.week_number}`,
      urgency: 'Overdue'
    });
  });

  customReminders.forEach((cr) => {
    pushEvent(cr.reminder_date, {
      source: 'custom',
      id: cr.id,
      type: cr.icon_type || 'others',
      title: cr.title,
      time: clockTime(cr.reminder_time),
      note: cr.notes || ''
    });
  });

  return eventsByDate;
}

export function renderDayBox(dateKey, dayEvents = [], { isToday, isSelected }) {
  return `
    <div
      class="rem-cal-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}"
      data-cal-date="${dateKey}"
      role="button"
      tabindex="0"
      aria-pressed="${isSelected}"
      aria-label="${esc(formatEditorialDate(dateKey))}${dayEvents.length ? `, ${dayEvents.length} reminder${dayEvents.length === 1 ? '' : 's'}` : ''}"
    >
      <div class="rem-cal-cell-head">
        <span class="rem-cal-day-num">${Number(dateKey.slice(8))}</span>
        ${dayEvents.length ? `<span class="rem-cal-count">${dayEvents.length}</span>` : ''}
      </div>
      <div class="rem-cal-events ${dayEvents.length === 1 ? 'is-single' : ''}">
        ${dayEvents.slice(0, 3).map((ev) => {
          const meta = getTypeMeta(ev.type);
          return `
            <div class="rem-cal-chip rem-type-${meta.key}" title="${esc(ev.title)}">
              <span class="rem-cal-chip-ico">${meta.icon}</span>
              <span class="rem-cal-chip-txt">${esc(ev.title)}</span>
            </div>
          `;
        }).join('')}
        ${dayEvents.length > 3 ? `<div class="rem-cal-more">+${dayEvents.length - 3} more</div>` : ''}
      </div>
    </div>
  `;
}

// One event of the selected day. "buttons" is what the owner can do with it.
export function renderEventItem(ev, buttons = '') {
  const meta = getTypeMeta(ev.type);
  return `
    <div class="rem-day-item rem-type-${meta.key}">
      <span class="rem-day-item-circle">${meta.icon}</span>
      <div class="rem-day-item-body">
        <div class="rem-day-item-title">${esc(ev.title)}</div>
        <div class="rem-day-item-meta">
          <span class="rem-type-tag">${esc(meta.label)}</span>
          ${ev.time ? `<span>${esc(ev.time)}</span>` : ''}
          ${ev.source === 'auto' ? `<span class="rem-auto-tag">Auto</span>` : ''}
        </div>
        ${ev.note ? `<div class="rem-day-item-note">${esc(ev.note)}</div>` : ''}
      </div>
      ${buttons}
    </div>
  `;
}
