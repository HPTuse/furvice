import { UNASSIGNED } from '../../public/walletLooks.js';
import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import {
  VALID_PAYMENT_KINDS,
  VALID_PAYMENT_METHODS,
  cleanText,
  daysBetween,
  isValidIsoDate,
  roundMoney,
  todayIso
} from '../validators.js';
import { resolvePaymentWallet } from './wallets.js';

function mapPaymentKindToCategory(kind) {
  if (kind === 'Reservation Fee') return 'Reservation Fee';
  if (kind === 'Full Balance') return 'Full Payment';
  return 'Installment';
}

const php = (amount) => `₱${amount.toFixed(2)}`;

// What can still be recorded for a reservation. Pending payments are already recorded, so they
// count as "logged" even though the balance only goes down once they are confirmed.
function paymentsLeft(db, resRow) {
  const { logged, verified, fees } = db.prepare(`
    SELECT COALESCE(SUM(amount_php), 0) AS logged,
           COALESCE(SUM(CASE WHEN verified = 1 THEN amount_php END), 0) AS verified,
           COUNT(CASE WHEN payment_kind = 'Reservation Fee' THEN 1 END) AS fees
    FROM reservation_payments WHERE reservation_id = ? AND is_void = 0
  `).get(resRow.id);
  const unlogged = roundMoney(Math.max(0, resRow.agreed_price_php - logged));
  return {
    unpaid: roundMoney(Math.max(0, resRow.agreed_price_php - verified)),
    unlogged,
    feeRecorded: fees > 0,
    feeDue: fees === 0 && resRow.reservation_fee_php <= unlogged ? resRow.reservation_fee_php : 0
  };
}

function enrichReservation(db, resRow, minDays, refToday) {
  const payments = db.prepare(`
    SELECT p.*, COALESCE(w.name, t.payment_method, p.payment_method) AS payment_method
    FROM reservation_payments p
    LEFT JOIN transactions t ON t.id = p.linked_transaction_id
    LEFT JOIN owner_wallets w ON w.id = t.wallet_id
    WHERE p.reservation_id = ?
    ORDER BY p.paid_date ASC, p.id ASC
  `).all(resRow.id);

  let verifiedPaid = 0;
  let pendingPaid = 0;
  for (const p of payments) {
    if (p.is_void === 1) continue;
    if (p.verified === 1) verifiedPaid += p.amount_php;
    else pendingPaid += p.amount_php;
  }

  verifiedPaid = roundMoney(verifiedPaid);
  pendingPaid = roundMoney(pendingPaid);
  const totalLogged = roundMoney(verifiedPaid + pendingPaid);
  const remainingBalance = roundMoney(Math.max(0, resRow.agreed_price_php - verifiedPaid));
  const ageDays = daysBetween(resRow.cat_birth_date, refToday);
  const { unlogged, feeDue } = paymentsLeft(db, resRow);

  return {
    ...resRow,
    payments,
    verified_paid_php: verifiedPaid,
    kept_php: resRow.status === 'Cancelled' ? roundMoney(verifiedPaid - resRow.refunded_amount_php) : 0,
    pending_paid_php: pendingPaid,
    total_active_logged_php: totalLogged,
    remaining_balance_php: remainingBalance,
    unlogged_php: unlogged,
    fee_due_php: feeDue,
    paid_in_full: remainingBalance === 0 && resRow.agreed_price_php >= 0,
    days_since_reserved: Math.max(0, daysBetween(resRow.reserved_at, refToday)),
    cat_age_days: ageDays,
    release_ready: ageDays >= minDays
  };
}

// The money goes to the account being used right now. walletId is only for wallets the owner made.
function verifyPaymentInTx(db, { id: ownerId, account_id: accountId }, resRow, payment, nowIso, walletId = null) {
  const cat = db.prepare('SELECT id, name, litter_id FROM cats WHERE id = ? AND owner_id = ?').get(resRow.cat_id, ownerId);
  const txCategory = mapPaymentKindToCategory(payment.payment_kind);
  const desc = `${payment.payment_kind} for ${cat ? cat.name : 'Kitten'} (${resRow.buyer_name})`;

  const txRes = db.prepare(`
    INSERT INTO transactions (
      owner_id, sub_account_id, tx_type, amount_php, category, payment_method, wallet_id, tx_date,
      description, grouping_mode, litter_id, activity_label, cat_id,
      is_void, void_reason, created_at, updated_at
    ) VALUES (?, ?, 'Income', ?, ?, ?, ?, ?, ?, 'None', ?, '', ?, 0, '', ?, ?)
  `).run(
    ownerId,
    accountId,
    payment.amount_php,
    txCategory,
    payment.payment_method,
    walletId,
    payment.paid_date,
    desc,
    cat ? cat.litter_id : null,
    resRow.cat_id,
    nowIso,
    nowIso
  );

  const txId = Number(txRes.lastInsertRowid);
  db.prepare(`
    UPDATE reservation_payments
    SET verified = 1, verified_at = ?, linked_transaction_id = ?
    WHERE id = ? AND owner_id = ?
  `).run(nowIso, txId, payment.id, ownerId);

  logAudit(db, {
    ownerId,
    entityType: 'reservation_payment',
    entityId: payment.id,
    action: 'VERIFY_PAYMENT',
    afterObj: { reservation_id: resRow.id, amount_php: payment.amount_php, linked_transaction_id: txId }
  });

  return txId;
}

export function registerReservationRoutes(router) {
  router.add('GET', '/api/owner/reservations', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const rows = ctx.db.prepare(`
      SELECT
        r.*,
        c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
        c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.owner_id = ?
      ORDER BY CASE r.status WHEN 'Confirmed' THEN 0 WHEN 'Completed' THEN 1 ELSE 2 END, r.id DESC
    `).all(ctx.user.id);

    const refToday = todayIso();
    sendJson(ctx.res, 200, {
      reservations: rows.map((r) => enrichReservation(ctx.db, r, ctx.user.rehoming_min_days, refToday))
    });
  });

  router.add('POST', '/api/owner/reservations', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);

    const catId = Number(body.cat_id);
    const buyerName = cleanText(body.buyer_name, 100);
    const buyerContact = cleanText(body.buyer_contact, 120);
    const paymentPlan = body.payment_plan === 'Full' ? 'Full' : 'Installment';
    const reservedAt = body.reserved_at ? cleanText(body.reserved_at, 20) : todayIso();
    const releaseDate = body.release_date ? cleanText(body.release_date, 20) : null;
    const releaseTime = cleanText(body.release_time, 40);
    const meetupLocation = cleanText(body.meetup_location, 160);
    const meetupNotes = cleanText(body.meetup_notes, 400);

    if (!Number.isInteger(catId) || !buyerName) {
      return sendError(ctx.res, 400, 'An available kitten and buyer name are required.');
    }
    if (!isValidIsoDate(reservedAt) || reservedAt > todayIso()) {
      return sendError(ctx.res, 400, 'Reserved date must be a valid date on or before today.');
    }

    const cat = ctx.db.prepare('SELECT * FROM cats WHERE id = ? AND owner_id = ?').get(catId, ctx.user.id);
    if (!cat) return sendError(ctx.res, 404, 'Cat profile not found in your records.');
    if (cat.status !== 'Available') {
      return sendError(ctx.res, 409, `Cannot reserve "${cat.name}" because status is ${cat.status}.`);
    }

    const existingActive = ctx.db.prepare(`
      SELECT id FROM reservations WHERE cat_id = ? AND status = 'Confirmed'
    `).get(catId);
    if (existingActive) {
      return sendError(ctx.res, 409, 'This kitten already has an active confirmed reservation.');
    }

    const rawPrice = body.agreed_price_php !== undefined && body.agreed_price_php !== '' && body.agreed_price_php !== null
      ? body.agreed_price_php
      : cat.price_php;
    const agreedPrice = roundMoney(rawPrice);
    if (!Number.isFinite(agreedPrice) || agreedPrice < 0) {
      return sendError(ctx.res, 400, 'Agreed price must be zero or positive.');
    }

    const rawFee = body.reservation_fee_php !== undefined && body.reservation_fee_php !== '' && body.reservation_fee_php !== null
      ? body.reservation_fee_php
      : Math.min(3000, agreedPrice);
    const reservationFee = roundMoney(rawFee);
    if (!Number.isFinite(reservationFee) || reservationFee < 0 || reservationFee > agreedPrice) {
      return sendError(ctx.res, 400, 'Reservation fee must be between ₱0 and the agreed price.');
    }

    if (releaseDate !== null) {
      if (!isValidIsoDate(releaseDate)) return sendError(ctx.res, 400, 'Invalid release date.');
      if (releaseDate < cat.birth_date || releaseDate < reservedAt) {
        return sendError(ctx.res, 400, 'Release date cannot be before birth date or reservation date.');
      }
      if (ctx.user.strict_rehoming_age === 1 && daysBetween(cat.birth_date, releaseDate) < ctx.user.rehoming_min_days) {
        return sendError(
          ctx.res,
          400,
          `Release date is before the ${ctx.user.rehoming_min_days}-day minimum rehoming age.`
        );
      }
    }

    const logInitialFee = Boolean(body.log_initial_fee_paid && reservationFee > 0);
    const verifyInitialFee = Boolean(body.verify_initial_fee && logInitialFee);
    const initialMethod = cleanText(body.payment_method, 32) || UNASSIGNED;
    if (logInitialFee && !VALID_PAYMENT_METHODS.includes(initialMethod)) {
      return sendError(ctx.res, 400, 'Invalid payment method.');
    }

    const createdId = withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      const resInsert = ctx.db.prepare(`
        INSERT INTO reservations (
          owner_id, cat_id, buyer_name, buyer_contact, agreed_price_php, reservation_fee_php,
          payment_plan, status, reserved_at, release_date, release_time, meetup_location,
          meetup_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Confirmed', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        ctx.user.id,
        catId,
        buyerName,
        buyerContact,
        agreedPrice,
        reservationFee,
        paymentPlan,
        reservedAt,
        releaseDate,
        releaseTime,
        meetupLocation,
        meetupNotes,
        now,
        now
      );

      const newResId = Number(resInsert.lastInsertRowid);
      ctx.db.prepare('UPDATE cats SET status = ?, price_php = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .run('Reserved', agreedPrice, now, catId, ctx.user.id);

      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'reservation',
        entityId: newResId,
        action: 'CREATE',
        afterObj: { cat_id: catId, buyer_name: buyerName, agreed_price_php: agreedPrice, reservation_fee_php: reservationFee }
      });

      if (logInitialFee) {
        const payRes = ctx.db.prepare(`
          INSERT INTO reservation_payments (
            reservation_id, owner_id, payment_kind, amount_php, payment_method,
            paid_date, verified, notes, created_at
          ) VALUES (?, ?, 'Reservation Fee', ?, ?, ?, 0, 'Initial reservation fee', ?)
        `).run(newResId, ctx.user.id, reservationFee, initialMethod, reservedAt, now);

        if (verifyInitialFee) {
          const payment = ctx.db.prepare('SELECT * FROM reservation_payments WHERE id = ?').get(payRes.lastInsertRowid);
          const freshRes = ctx.db.prepare('SELECT * FROM reservations WHERE id = ?').get(newResId);
          verifyPaymentInTx(ctx.db, ctx.user, freshRes, payment, now);
        }
      }

      return newResId;
    });

    const row = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(createdId);

    sendJson(ctx.res, 201, { reservation: enrichReservation(ctx.db, row, ctx.user.rehoming_min_days, todayIso()) });
  });

  router.add('PATCH', '/api/owner/reservations/:id/schedule', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid reservation ID.');

    const resRow = ctx.db.prepare(`
      SELECT r.*, c.birth_date AS cat_birth_date
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      WHERE r.id = ? AND r.owner_id = ?
    `).get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status !== 'Confirmed') {
      return sendError(ctx.res, 409, 'Only active confirmed reservations can be scheduled.');
    }

    const body = await readJsonBody(ctx.req);
    const releaseDate = cleanText(body.release_date, 20);
    if (!releaseDate || !isValidIsoDate(releaseDate)) {
      return sendError(ctx.res, 400, 'A valid release date (YYYY-MM-DD) is required when scheduling handover.');
    }
    if (releaseDate < resRow.cat_birth_date || releaseDate < resRow.reserved_at) {
      return sendError(ctx.res, 400, 'Release date cannot be before birth date or reservation date.');
    }
    if (ctx.user.strict_rehoming_age === 1 && daysBetween(resRow.cat_birth_date, releaseDate) < ctx.user.rehoming_min_days) {
      return sendError(
        ctx.res,
        400,
        `Release date violates your ${ctx.user.rehoming_min_days}-day minimum rehoming age setting.`
      );
    }

    const releaseTime = body.release_time !== undefined ? cleanText(body.release_time, 40) : resRow.release_time;
    const meetupLocation = body.meetup_location !== undefined ? cleanText(body.meetup_location, 160) : resRow.meetup_location;
    const meetupNotes = body.meetup_notes !== undefined ? cleanText(body.meetup_notes, 400) : resRow.meetup_notes;

    ctx.db.prepare(`
      UPDATE reservations
      SET release_date = ?, release_time = ?, meetup_location = ?, meetup_notes = ?, updated_at = ?
      WHERE id = ? AND owner_id = ?
    `).run(releaseDate, releaseTime, meetupLocation, meetupNotes, new Date().toISOString(), id, ctx.user.id);

    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'reservation',
      entityId: id,
      action: 'UPDATE',
      beforeObj: { release_date: resRow.release_date, release_time: resRow.release_time, meetup_location: resRow.meetup_location },
      afterObj: { release_date: releaseDate, release_time: releaseTime, meetup_location: meetupLocation }
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 200, { reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso()) });
  });

  // Records a payment and adds it to Finances in one step
  router.add('POST', '/api/owner/reservations/:id/payments', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid reservation ID.');

    // Read first: nothing else can change the reservation between the checks and the save
    const body = await readJsonBody(ctx.req);
    const resRow = ctx.db.prepare('SELECT * FROM reservations WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status !== 'Confirmed') {
      return sendError(ctx.res, 409, 'Payments can only be recorded on Confirmed reservations.');
    }

    const paymentKind = cleanText(body.payment_kind, 32) || 'Installment';
    const paidDate = body.paid_date ? cleanText(body.paid_date, 20) : todayIso();
    const notes = cleanText(body.notes, 240);
    if (!VALID_PAYMENT_KINDS.includes(paymentKind)) {
      return sendError(ctx.res, 400, 'Invalid payment kind.');
    }
    const wallet = resolvePaymentWallet(ctx.db, ctx.user, cleanText(body.payment_method, 32));
    if (!wallet) return sendError(ctx.res, 400, 'Choose one of your wallets.');
    if (!isValidIsoDate(paidDate) || paidDate > todayIso()) {
      return sendError(ctx.res, 400, 'Paid date must be a valid date on or before today.');
    }

    const left = paymentsLeft(ctx.db, resRow);
    if (left.unpaid === 0) return sendError(ctx.res, 409, 'This reservation is already paid in full.');

    // The amount of a new payment. Only an installment uses the amount that was sent.
    let amountPhp = left.unlogged;
    if (paymentKind === 'Reservation Fee') {
      if (left.feeRecorded) return sendError(ctx.res, 409, 'The reservation fee is already recorded.');
      if (resRow.reservation_fee_php === 0) return sendError(ctx.res, 400, 'This reservation has no reservation fee.');
      if (left.feeDue === 0) return sendError(ctx.res, 409, 'The unpaid balance is less than the reservation fee.');
      amountPhp = left.feeDue;
    } else if (paymentKind === 'Installment') {
      amountPhp = roundMoney(body.amount_php);
      if (!Number.isFinite(amountPhp) || amountPhp <= 0) {
        return sendError(ctx.res, 400, 'The amount must be more than ₱0.');
      }
      if (amountPhp > left.unlogged) {
        const pending = roundMoney(left.unpaid - left.unlogged);
        return sendError(
          ctx.res,
          400,
          `The amount is more than what is left to pay (${php(left.unlogged)}${pending > 0 ? `, because ${php(pending)} is pending` : ''}).`
        );
      }
    }

    const paymentId = withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      if (paymentKind === 'Full Balance') {
        const pending = ctx.db.prepare(`
          SELECT * FROM reservation_payments WHERE reservation_id = ? AND is_void = 0 AND verified = 0 ORDER BY id ASC
        `).all(id);
        for (const payment of pending) verifyPaymentInTx(ctx.db, ctx.user, resRow, payment, now);
        if (amountPhp === 0) return null;
      }
      const newPid = Number(ctx.db.prepare(`
        INSERT INTO reservation_payments (
          reservation_id, owner_id, payment_kind, amount_php, payment_method,
          paid_date, verified, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
      `).run(id, ctx.user.id, paymentKind, amountPhp, wallet.paymentMethod, paidDate, notes, now).lastInsertRowid);
      const payment = ctx.db.prepare('SELECT * FROM reservation_payments WHERE id = ?').get(newPid);
      verifyPaymentInTx(ctx.db, ctx.user, resRow, payment, now, wallet.walletId);
      return newPid;
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 201, {
      payment_id: paymentId,
      recorded_php: paymentKind === 'Full Balance' ? left.unpaid : amountPhp,
      reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso())
    });
  });

  router.add('POST', '/api/owner/reservations/:id/payments/:paymentId/verify', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const paymentId = Number(ctx.params.paymentId);
    if (!Number.isInteger(id) || !Number.isInteger(paymentId)) {
      return sendError(ctx.res, 400, 'Invalid reservation or payment ID.');
    }

    const resRow = ctx.db.prepare('SELECT * FROM reservations WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status !== 'Confirmed') {
      return sendError(ctx.res, 409, 'Only payments on Confirmed reservations can be verified.');
    }

    const payment = ctx.db.prepare(`
      SELECT * FROM reservation_payments WHERE id = ? AND reservation_id = ? AND owner_id = ?
    `).get(paymentId, id, ctx.user.id);
    if (!payment) return sendError(ctx.res, 404, 'Payment entry not found.');
    if (payment.is_void === 1) return sendError(ctx.res, 409, 'Cannot verify a voided payment.');
    if (payment.verified === 1) return sendError(ctx.res, 409, 'Payment is already verified.');

    const txId = withTransaction(ctx.db, () => {
      return verifyPaymentInTx(ctx.db, ctx.user, resRow, payment, new Date().toISOString());
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 200, {
      linked_transaction_id: txId,
      reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso())
    });
  });

  router.add('DELETE', '/api/owner/reservations/:id/payments/:paymentId', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const paymentId = Number(ctx.params.paymentId);
    if (!Number.isInteger(id) || !Number.isInteger(paymentId)) {
      return sendError(ctx.res, 400, 'Invalid reservation or payment ID.');
    }

    const resRow = ctx.db.prepare('SELECT * FROM reservations WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status !== 'Confirmed') {
      return sendError(ctx.res, 409, 'Payments can only be voided on active Confirmed reservations.');
    }

    const payment = ctx.db.prepare(`
      SELECT * FROM reservation_payments WHERE id = ? AND reservation_id = ? AND owner_id = ?
    `).get(paymentId, id, ctx.user.id);
    if (!payment) return sendError(ctx.res, 404, 'Payment entry not found.');
    if (payment.is_void === 1) return sendError(ctx.res, 409, 'Payment is already voided.');

    const body = await readJsonBody(ctx.req);
    const voidReason = cleanText(body.reason, 200) || 'Voided by owner in Reservations';

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      ctx.db.prepare(`
        UPDATE reservation_payments SET is_void = 1, void_reason = ? WHERE id = ? AND owner_id = ?
      `).run(voidReason, paymentId, ctx.user.id);

      if (payment.linked_transaction_id) {
        const linkedTx = ctx.db.prepare('SELECT * FROM transactions WHERE id = ? AND owner_id = ?')
          .get(payment.linked_transaction_id, ctx.user.id);
        if (linkedTx && linkedTx.is_void === 0) {
          ctx.db.prepare(`
            UPDATE transactions SET is_void = 1, void_reason = ?, updated_at = ? WHERE id = ? AND owner_id = ?
          `).run(voidReason, now, linkedTx.id, ctx.user.id);

          logAudit(ctx.db, {
            ownerId: ctx.user.id,
            entityType: 'transaction',
            entityId: linkedTx.id,
            action: 'VOID',
            beforeObj: linkedTx,
            afterObj: { ...linkedTx, is_void: 1, void_reason: voidReason },
            note: `Cascaded from voiding reservation payment #${paymentId}`
          });
        }
      }

      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'reservation_payment',
        entityId: paymentId,
        action: 'VOID_PAYMENT',
        beforeObj: { amount_php: payment.amount_php, verified: payment.verified },
        afterObj: { is_void: 1, void_reason: voidReason }
      });
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 200, { reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso()) });
  });

  router.add('POST', '/api/owner/reservations/:id/complete', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid reservation ID.');

    const body = await readJsonBody(ctx.req);
    const resRow = ctx.db.prepare(`
      SELECT r.*, c.birth_date AS cat_birth_date
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      WHERE r.id = ? AND r.owner_id = ?
    `).get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status !== 'Confirmed') {
      return sendError(ctx.res, 409, 'Only Confirmed reservations can complete handover.');
    }

    const releaseDate = body.release_date ? cleanText(body.release_date, 20) : resRow.release_date;
    if (!releaseDate || !isValidIsoDate(releaseDate)) {
      return sendError(ctx.res, 400, 'A valid release date is required before completing handover.');
    }
    if (releaseDate < resRow.cat_birth_date || releaseDate < resRow.reserved_at) {
      return sendError(ctx.res, 400, 'Release date cannot be before birth date or reservation date.');
    }
    if (ctx.user.strict_rehoming_age === 1 && daysBetween(resRow.cat_birth_date, releaseDate) < ctx.user.rehoming_min_days) {
      return sendError(
        ctx.res,
        400,
        `Cannot complete handover before the ${ctx.user.rehoming_min_days}-day minimum rehoming age.`
      );
    }
    const { unpaid } = paymentsLeft(ctx.db, resRow);
    if (unpaid > 0 && body.accept_unpaid !== true) {
      return sendError(ctx.res, 409, `${php(unpaid)} is still unpaid. Accept the warning to complete the handover anyway.`);
    }

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      ctx.db.prepare(`
        UPDATE reservations SET status = 'Completed', release_date = ?, updated_at = ? WHERE id = ? AND owner_id = ?
      `).run(releaseDate, now, id, ctx.user.id);
      ctx.db.prepare('UPDATE cats SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .run('Rehomed', now, resRow.cat_id, ctx.user.id);

      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'reservation',
        entityId: id,
        action: 'COMPLETE_HANDOVER',
        beforeObj: { status: 'Confirmed' },
        afterObj: { status: 'Completed', cat_status: 'Rehomed', release_date: releaseDate }
      });
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 200, { reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso()) });
  });

  router.add('POST', '/api/owner/reservations/:id/refund-cancel', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid reservation ID.');

    const resRow = ctx.db.prepare('SELECT * FROM reservations WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status !== 'Confirmed') {
      return sendError(ctx.res, 409, 'Only active Confirmed reservations can be cancelled/refunded.');
    }

    const body = await readJsonBody(ctx.req);
    const reason = cleanText(body.reason, 240) || 'Owner cancelled and refunded reservation';
    const wallet = resolvePaymentWallet(ctx.db, ctx.user, cleanText(body.payment_method, 32));
    if (!wallet) return sendError(ctx.res, 400, 'Choose one of your wallets for the refund.');

    const totalVerified = roundMoney(ctx.db.prepare(`
      SELECT COALESCE(SUM(amount_php), 0) AS total_verified
      FROM reservation_payments
      WHERE reservation_id = ? AND is_void = 0 AND verified = 1
    `).get(id).total_verified);
    // Everything goes back unless a smaller amount was chosen
    const refunded = body.refund_amount_php === undefined ? totalVerified : roundMoney(body.refund_amount_php);
    if (body.refund_amount_php === null || body.refund_amount_php === '' || !Number.isFinite(refunded) || refunded < 0 || refunded > totalVerified) {
      return sendError(ctx.res, 400, `The refund must be from ₱0.00 up to the ₱${totalVerified.toFixed(2)} that was paid.`);
    }

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      const today = todayIso();
      const cat = ctx.db.prepare('SELECT id, name, litter_id FROM cats WHERE id = ?').get(resRow.cat_id);
      let refundTxId = null;

      if (refunded > 0) {
        const txRes = ctx.db.prepare(`
          INSERT INTO transactions (
            owner_id, sub_account_id, tx_type, amount_php, category, payment_method, wallet_id, tx_date,
            description, grouping_mode, litter_id, activity_label, cat_id,
            is_void, void_reason, created_at, updated_at
          ) VALUES (?, ?, 'Expense', ?, 'Refund', ?, ?, ?, ?, 'None', ?, '', ?, 0, '', ?, ?)
        `).run(
          ctx.user.id,
          ctx.user.account_id,
          refunded,
          wallet.paymentMethod,
          wallet.walletId,
          today,
          `Reservation refund for ${cat ? cat.name : 'Kitten'} (${resRow.buyer_name})`,
          cat ? cat.litter_id : null,
          resRow.cat_id,
          now,
          now
        );
        refundTxId = Number(txRes.lastInsertRowid);
      }

      ctx.db.prepare(`
        UPDATE reservations
        SET status = 'Cancelled', cancelled_at = ?, cancellation_reason = ?,
            refunded_amount_php = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?
      `).run(now, reason, refunded, now, id, ctx.user.id);

      ctx.db.prepare('UPDATE cats SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .run('Available', now, resRow.cat_id, ctx.user.id);

      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'reservation',
        entityId: id,
        action: 'REFUND_CANCEL',
        beforeObj: { status: 'Confirmed', cat_status: 'Reserved' },
        afterObj: { status: 'Cancelled', cat_status: 'Available', refunded_amount_php: refunded, refund_tx_id: refundTxId },
        note: reason
      });
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 200, {
      refunded_amount_php: refunded,
      reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso())
    });
  });

  router.add('PATCH', '/api/owner/reservations/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid reservation ID.');

    const resRow = ctx.db.prepare(`
      SELECT r.*, c.birth_date AS cat_birth_date
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      WHERE r.id = ? AND r.owner_id = ?
    `).get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status === 'Cancelled') {
      return sendError(ctx.res, 409, 'Cancelled reservations cannot be edited.');
    }

    const body = await readJsonBody(ctx.req);
    const buyerName = body.buyer_name !== undefined ? cleanText(body.buyer_name, 100) : resRow.buyer_name;
    const buyerContact = body.buyer_contact !== undefined ? cleanText(body.buyer_contact, 120) : resRow.buyer_contact;
    const paymentPlan = body.payment_plan !== undefined
      ? (body.payment_plan === 'Full' ? 'Full' : 'Installment')
      : resRow.payment_plan;

    if (!buyerName) return sendError(ctx.res, 400, 'Buyer name cannot be blank.');

    const agreedPrice = body.agreed_price_php !== undefined
      ? roundMoney(body.agreed_price_php)
      : resRow.agreed_price_php;
    if (!Number.isFinite(agreedPrice) || agreedPrice < 0) {
      return sendError(ctx.res, 400, 'Agreed price must be zero or positive.');
    }

    const loggedRow = ctx.db.prepare(`
      SELECT COALESCE(SUM(amount_php), 0) AS logged_total
      FROM reservation_payments
      WHERE reservation_id = ? AND is_void = 0
    `).get(id);
    const loggedTotal = roundMoney(loggedRow.logged_total);
    if (agreedPrice < loggedTotal) {
      return sendError(
        ctx.res,
        400,
        `Agreed price cannot be lower than already logged active payments (₱${loggedTotal.toFixed(2)}). Void excess payments first.`
      );
    }

    const reservationFee = body.reservation_fee_php !== undefined
      ? roundMoney(body.reservation_fee_php)
      : Math.min(resRow.reservation_fee_php, agreedPrice);
    if (!Number.isFinite(reservationFee) || reservationFee < 0 || reservationFee > agreedPrice) {
      return sendError(ctx.res, 400, 'Reservation fee must be between ₱0 and the agreed price.');
    }

    let releaseDate = resRow.release_date;
    if (body.release_date !== undefined) {
      releaseDate = body.release_date ? cleanText(body.release_date, 20) : null;
    }
    if (resRow.status === 'Completed' && !releaseDate) {
      return sendError(ctx.res, 400, 'Completed reservations require a valid release date.');
    }
    if (releaseDate !== null) {
      if (!isValidIsoDate(releaseDate)) return sendError(ctx.res, 400, 'Invalid release date.');
      if (releaseDate < resRow.cat_birth_date || releaseDate < resRow.reserved_at) {
        return sendError(ctx.res, 400, 'Release date cannot be before birth date or reservation date.');
      }
      if (ctx.user.strict_rehoming_age === 1 && daysBetween(resRow.cat_birth_date, releaseDate) < ctx.user.rehoming_min_days) {
        return sendError(
          ctx.res,
          400,
          `Release date is before the ${ctx.user.rehoming_min_days}-day minimum rehoming age.`
        );
      }
    }

    const releaseTime = body.release_time !== undefined ? cleanText(body.release_time, 40) : resRow.release_time;
    const meetupLocation = body.meetup_location !== undefined ? cleanText(body.meetup_location, 160) : resRow.meetup_location;
    const meetupNotes = body.meetup_notes !== undefined ? cleanText(body.meetup_notes, 400) : resRow.meetup_notes;

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      ctx.db.prepare(`
        UPDATE reservations SET
          buyer_name = ?, buyer_contact = ?, agreed_price_php = ?, reservation_fee_php = ?,
          payment_plan = ?, release_date = ?, release_time = ?, meetup_location = ?,
          meetup_notes = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?
      `).run(
        buyerName, buyerContact, agreedPrice, reservationFee,
        paymentPlan, releaseDate, releaseTime, meetupLocation,
        meetupNotes, now, id, ctx.user.id
      );

      ctx.db.prepare('UPDATE cats SET price_php = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .run(agreedPrice, now, resRow.cat_id, ctx.user.id);

      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'reservation',
        entityId: id,
        action: 'UPDATE',
        beforeObj: {
          buyer_name: resRow.buyer_name,
          agreed_price_php: resRow.agreed_price_php,
          reservation_fee_php: resRow.reservation_fee_php,
          release_date: resRow.release_date
        },
        afterObj: {
          buyer_name: buyerName,
          agreed_price_php: agreedPrice,
          reservation_fee_php: reservationFee,
          release_date: releaseDate
        },
        note: 'Owner edited reservation details'
      });
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 200, { reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso()) });
  });

  router.add('POST', '/api/owner/reservations/:id/reopen', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid reservation ID.');

    const resRow = ctx.db.prepare('SELECT * FROM reservations WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!resRow) return sendError(ctx.res, 404, 'Reservation not found.');
    if (resRow.status !== 'Completed') {
      return sendError(ctx.res, 409, 'Only Completed handovers can be reopened.');
    }

    const activeOther = ctx.db.prepare(`
      SELECT id FROM reservations WHERE cat_id = ? AND status = 'Confirmed' AND id != ?
    `).get(resRow.cat_id, id);
    if (activeOther) {
      return sendError(ctx.res, 409, 'This kitten already has another active reservation.');
    }

    const cat = ctx.db.prepare('SELECT name, status FROM cats WHERE id = ?').get(resRow.cat_id);
    if (cat.status === 'Passed Away') {
      return sendError(ctx.res, 409, `${cat.name} is marked as Passed Away, so this handover cannot be undone.`);
    }

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      ctx.db.prepare(`
        UPDATE reservations SET status = 'Confirmed', updated_at = ? WHERE id = ? AND owner_id = ?
      `).run(now, id, ctx.user.id);
      ctx.db.prepare('UPDATE cats SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?')
        .run('Reserved', now, resRow.cat_id, ctx.user.id);

      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'reservation',
        entityId: id,
        action: 'UPDATE',
        beforeObj: { status: 'Completed', cat_status: 'Rehomed' },
        afterObj: { status: 'Confirmed', cat_status: 'Reserved' },
        note: 'Undo handover: reopened reservation'
      });
    });

    const updated = ctx.db.prepare(`
      SELECT r.*, c.name AS cat_name, c.cat_code, c.birth_date AS cat_birth_date, c.status AS cat_status,
             c.litter_id, b.name AS breed_name
      FROM reservations r
      JOIN cats c ON c.id = r.cat_id
      LEFT JOIN breeds b ON b.id = c.breed_id
      WHERE r.id = ?
    `).get(id);

    sendJson(ctx.res, 200, { reservation: enrichReservation(ctx.db, updated, ctx.user.rehoming_min_days, todayIso()) });
  });
}
