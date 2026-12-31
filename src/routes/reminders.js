import { requireOwner } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { addDaysIso, daysBetween, roundMoney, todayIso } from '../validators.js';

// An alert with an "alert" name can be closed. It stays closed while its "state" is the same.
function withoutClosed(ctx, alerts) {
  const closed = new Map(ctx.db.prepare('SELECT alert, state FROM closed_alerts WHERE owner_id = ?')
    .all(ctx.user.id).map((row) => [row.alert, row.state]));
  return alerts.filter(({ alert, state }) => {
    if (!closed.has(alert)) return true;
    // A refill alert needs a later refill, not only a voided or corrected one
    return alert.startsWith('supply:') ? state > closed.get(alert) : state !== closed.get(alert);
  });
}

export function registerReminderRoutes(router) {
  function findAlerts(ctx) {
    const today = todayIso();
    const weekAhead = addDaysIso(today, 7);

    // 1. Health Schedules (latest due date per cat + log_type + title)
    const healthRows = ctx.db.prepare(`
      SELECT h.id, h.cat_id, h.log_type, h.title, h.administered_date, h.next_due_date,
             c.name AS cat_name, c.cat_code, c.photo_path, c.icon, c.status AS cat_status
      FROM health_logs h
      JOIN cats c ON c.id = h.cat_id
      WHERE h.owner_id = ? AND h.next_due_date IS NOT NULL
        AND h.done_at IS NULL
        AND c.status NOT IN ('Rehomed', 'Passed Away')
        AND h.next_due_date <= ?
      ORDER BY h.next_due_date ASC
    `).all(ctx.user.id, weekAhead);

    const health = healthRows.map((h) => ({
      ...h,
      days_until: daysBetween(today, h.next_due_date),
      urgency: h.next_due_date < today ? 'Overdue' : 'Due Soon'
    }));

    // 2. Weekly Unpaid Reservations (first reminder at 7 days from reserved_at, then weekly)
    const resRows = ctx.db.prepare(`
      SELECT r.id, r.cat_id, r.buyer_name, r.buyer_contact, r.agreed_price_php,
             r.reserved_at, r.release_date, c.name AS cat_name, c.cat_code, c.photo_path, c.icon
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      WHERE r.owner_id = ? AND r.status = 'Confirmed'
      ORDER BY r.reserved_at ASC
    `).all(ctx.user.id);

    const unpaidReservations = [];
    for (const r of resRows) {
      const paidRow = ctx.db.prepare(`
        SELECT COALESCE(SUM(amount_php), 0) AS verified_paid
        FROM reservation_payments
        WHERE reservation_id = ? AND is_void = 0 AND verified = 1
      `).get(r.id);
      const balance = roundMoney(r.agreed_price_php - paidRow.verified_paid);
      const daysElapsed = daysBetween(r.reserved_at, today);
      if (balance > 0 && daysElapsed >= 7) {
        unpaidReservations.push({
          alert: `unpaid:${r.id}`,
          state: String(Math.floor(daysElapsed / 7)),
          reservation_id: r.id,
          cat_id: r.cat_id,
          cat_name: r.cat_name,
          cat_code: r.cat_code,
          photo_path: r.photo_path,
          icon: r.icon,
          buyer_name: r.buyer_name,
          buyer_contact: r.buyer_contact,
          reserved_at: r.reserved_at,
          days_elapsed: daysElapsed,
          week_number: Math.floor(daysElapsed / 7),
          remaining_balance_php: balance
        });
      }
    }

    // 3. Potty Litter & Food Refill Reminders
    const supplyRefills = [];
    const lastFood = ctx.db.prepare(`
      SELECT MAX(tx_date) AS last_date
      FROM transactions
      WHERE owner_id = ? AND is_void = 0 AND tx_type = 'Expense'
        AND category IN ('Food - Wet', 'Food - Dry', 'Food - Treats')
    `).get(ctx.user.id);

    if (!lastFood || !lastFood.last_date) {
      supplyRefills.push({
        supply: 'Cat Food',
        last_purchase_date: null,
        days_since: null,
        interval_days: ctx.user.food_refill_days,
        urgency: 'Due Soon',
        message: 'No food expense recorded yet. Log a food refill when purchased.'
      });
    } else {
      const daysSince = daysBetween(lastFood.last_date, today);
      if (daysSince >= ctx.user.food_refill_days) {
        supplyRefills.push({
          supply: 'Cat Food',
          last_purchase_date: lastFood.last_date,
          days_since: daysSince,
          interval_days: ctx.user.food_refill_days,
          urgency: daysSince > ctx.user.food_refill_days ? 'Overdue' : 'Due Soon',
          message: `Last food refill logged ${daysSince} days ago (${lastFood.last_date}).`
        });
      }
    }

    const lastLitter = ctx.db.prepare(`
      SELECT MAX(tx_date) AS last_date
      FROM transactions
      WHERE owner_id = ? AND is_void = 0 AND tx_type = 'Expense' AND category = 'Potty Litter'
    `).get(ctx.user.id);

    if (!lastLitter || !lastLitter.last_date) {
      supplyRefills.push({
        supply: 'Potty Litter',
        last_purchase_date: null,
        days_since: null,
        interval_days: ctx.user.litter_refill_days,
        urgency: 'Due Soon',
        message: 'No potty litter expense recorded yet.'
      });
    } else {
      const daysSince = daysBetween(lastLitter.last_date, today);
      if (daysSince >= ctx.user.litter_refill_days) {
        supplyRefills.push({
          supply: 'Potty Litter',
          last_purchase_date: lastLitter.last_date,
          days_since: daysSince,
          interval_days: ctx.user.litter_refill_days,
          urgency: daysSince > ctx.user.litter_refill_days ? 'Overdue' : 'Due Soon',
          message: `Last potty litter refill logged ${daysSince} days ago (${lastLitter.last_date}).`
        });
      }
    }

    // 4. Upcoming Meetup / Release Dates (within 7 days or overdue not yet completed)
    const releaseRows = ctx.db.prepare(`
      SELECT r.id AS reservation_id, r.cat_id, r.buyer_name, r.buyer_contact,
             r.release_date, r.release_time, r.meetup_location,
             c.name AS cat_name, c.cat_code, c.photo_path, c.icon
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      WHERE r.owner_id = ? AND r.status = 'Confirmed' AND r.release_date IS NOT NULL
        AND r.release_date <= ?
      ORDER BY r.release_date ASC
    `).all(ctx.user.id, weekAhead);

    const upcomingReleases = releaseRows.map((rel) => ({
      ...rel,
      alert: `release:${rel.reservation_id}`,
      state: `${rel.release_date} ${rel.release_time || ''}`,
      days_until: daysBetween(today, rel.release_date),
      urgency: rel.release_date < today ? 'Overdue' : rel.release_date === today ? 'Today' : 'Upcoming'
    }));

    return {
      health,
      unpaid_reservations: withoutClosed(ctx, unpaidReservations),
      supply_refills: withoutClosed(ctx, supplyRefills.map((sr) => ({
        ...sr,
        alert: `supply:${sr.supply}`,
        state: sr.last_purchase_date || ''
      }))),
      upcoming_releases: withoutClosed(ctx, upcomingReleases)
    };
  }

  router.add('GET', '/api/owner/reminders', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const found = findAlerts(ctx);
    sendJson(ctx.res, 200, {
      ...found,
      total_count: Object.values(found).reduce((sum, list) => sum + list.length, 0)
    });
  });

  // Closes one of the owner's own open alerts. Nothing it is about is changed.
  router.add('POST', '/api/owner/reminders/close', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { alert } = await readJsonBody(ctx.req);
    const { unpaid_reservations, supply_refills, upcoming_releases } = findAlerts(ctx);
    const open = [...unpaid_reservations, ...supply_refills, ...upcoming_releases].find((a) => a.alert === alert);
    if (!open) return sendError(ctx.res, 404, 'Alert not found.');
    ctx.db.prepare(`
      INSERT INTO closed_alerts (owner_id, alert, state, closed_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (owner_id, alert) DO UPDATE SET state = excluded.state, closed_at = excluded.closed_at
    `).run(ctx.user.id, open.alert, open.state, new Date().toISOString());
    sendJson(ctx.res, 200, { ok: true });
  });
}
