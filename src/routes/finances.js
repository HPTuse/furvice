import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson, sendStaticFile } from '../http.js';
import {
  VALID_EXPENSE_CATEGORIES,
  VALID_GROUPING_MODES,
  VALID_INCOME_CATEGORIES,
  VALID_PAYMENT_METHODS,
  addDaysIso,
  cleanText,
  decodeBase64Image,
  detectImageType,
  isAllowedExtension,
  isValidIsoDate,
  isValidTime,
  roundMoney,
  splitAmountEvenly,
  todayIso
} from '../validators.js';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const receiptsDir = (uploadsDir) => path.join(uploadsDir, 'receipts');

// Works out which cats an entry relates to. Returns { mode, groupId, catIds } or { error, status }.
function resolveGrouping(db, ownerId, body, txType, fallback) {
  if (body.grouping_mode === undefined) {
    if (!fallback || (txType === 'Income' && fallback.tx_type === 'Expense')) {
      return { mode: 'Unassigned', groupId: null, catIds: [] };
    }
    // Not mentioned in an edit: keep the same cats, even if the group has changed since
    const catIds = db.prepare('SELECT cat_id FROM transaction_allocations WHERE transaction_id = ? ORDER BY id')
      .all(fallback.id).map((r) => r.cat_id);
    return { mode: fallback.grouping_mode, groupId: fallback.group_id, catIds };
  }

  const mode = cleanText(body.grouping_mode, 24);
  if (!VALID_GROUPING_MODES.includes(mode)) {
    return { error: 'Grouping mode must be One Cat, Group of Cats, All Cats, or Unassigned.' };
  }
  if (mode === 'Unassigned') return { mode, groupId: null, catIds: [] };
  if (txType === 'Income') return { error: 'Only expenses can be split between cats.' };

  if (mode === 'One Cat') {
    const catId = Number(body.cat_id);
    const cat = db.prepare('SELECT id FROM cats WHERE id = ? AND owner_id = ?').get(Number.isInteger(catId) ? catId : 0, ownerId);
    if (!cat) return { error: 'Choose which cat this expense is for.', status: body.cat_id ? 404 : 400 };
    return { mode, groupId: null, catIds: [cat.id] };
  }

  if (mode === 'Group of Cats') {
    const groupId = Number(body.group_id);
    const group = db.prepare('SELECT id FROM cat_groups WHERE id = ? AND owner_id = ?').get(Number.isInteger(groupId) ? groupId : 0, ownerId);
    if (!group) return { error: 'Choose a group of cats for this expense.', status: body.group_id ? 404 : 400 };
    const catIds = db.prepare('SELECT cat_id FROM cat_group_members WHERE group_id = ? ORDER BY cat_id').all(group.id).map((r) => r.cat_id);
    if (catIds.length === 0) return { error: 'That group has no cats yet. Add cats to it first.' };
    return { mode, groupId: group.id, catIds };
  }

  const catIds = db.prepare('SELECT id FROM cats WHERE owner_id = ? ORDER BY id').all(ownerId).map((r) => r.id);
  if (catIds.length === 0) return { error: 'You have no cats yet, so there is nothing to split this between.' };
  return { mode, groupId: null, catIds };
}

function validateTxPayload(db, ownerId, body, fallback = null) {
  const pick = (field, maxLen, dflt = '') => (body[field] !== undefined ? cleanText(body[field], maxLen) : (fallback ? fallback[field] : dflt));

  const txType = pick('tx_type', 16);
  if (txType !== 'Income' && txType !== 'Expense') {
    return { error: 'Transaction type must be Income or Expense.' };
  }

  const amountPhp = body.amount_php !== undefined ? roundMoney(body.amount_php) : fallback?.amount_php;
  if (!Number.isFinite(amountPhp) || amountPhp <= 0) {
    return { error: 'Amount must be greater than zero.' };
  }

  const category = pick('category', 64);
  const allowed = txType === 'Income' ? VALID_INCOME_CATEGORIES : VALID_EXPENSE_CATEGORIES;
  if (!allowed.includes(category)) {
    return { error: `Invalid category "${category}" for ${txType}.` };
  }

  const paymentMethod = pick('payment_method', 32);
  if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
    return { error: 'Payment method must be GCash, Bank Transfer, or Cash.' };
  }

  const txDate = pick('tx_date', 20, todayIso());
  if (!isValidIsoDate(txDate) || txDate > todayIso()) {
    return { error: 'Transaction date must be a valid date on or before today.' };
  }
  const txTime = pick('tx_time', 5);
  if (txTime && !isValidTime(txTime)) {
    return { error: 'Transaction time must look like 14:30.' };
  }

  const grouping = resolveGrouping(db, ownerId, body, txType, fallback);
  if (grouping.error) return grouping;

  return {
    catIds: grouping.catIds,
    value: {
      tx_type: txType,
      amount_php: amountPhp,
      category,
      payment_method: paymentMethod,
      tx_date: txDate,
      tx_time: txTime,
      place: pick('place', 160),
      description: pick('description', 240),
      grouping_mode: grouping.mode,
      group_id: grouping.groupId
    }
  };
}

// Splits the amount evenly, to the centavo, so the shares always add up to the total.
export function writeAllocations(db, transactionId, amountPhp, catIds) {
  db.prepare('DELETE FROM transaction_allocations WHERE transaction_id = ?').run(transactionId);
  if (catIds.length === 0) return;
  const shares = splitAmountEvenly(amountPhp, catIds.length);
  const stmt = db.prepare(`
    INSERT INTO transaction_allocations (transaction_id, cat_id, allocated_amount_php) VALUES (?, ?, ?)
  `);
  catIds.forEach((catId, i) => stmt.run(transactionId, catId, shares[i]));
}

// Expense totals by category and by cat, for all time or one YYYY-MM month
function expenseStructure(db, ownerId, month = null) {
  const where = `t.owner_id = ? AND t.is_void = 0 AND t.tx_type = 'Expense'${month ? " AND substr(t.tx_date, 1, 7) = ?" : ''}`;
  const args = month ? [ownerId, month] : [ownerId];

  const byCategory = db.prepare(`
    SELECT t.category AS label, ROUND(SUM(t.amount_php), 2) AS total_php
    FROM transactions t WHERE ${where}
    GROUP BY t.category ORDER BY total_php DESC, label ASC
  `).all(...args);
  const byCat = db.prepare(`
    SELECT c.name AS label, c.id AS cat_id, ROUND(SUM(a.allocated_amount_php), 2) AS total_php
    FROM transaction_allocations a
    JOIN transactions t ON t.id = a.transaction_id
    JOIN cats c ON c.id = a.cat_id
    WHERE ${where}
    GROUP BY c.id ORDER BY total_php DESC, label ASC
  `).all(...args);

  const sum = (rows) => roundMoney(rows.reduce((acc, r) => acc + r.total_php, 0));
  const total = sum(byCategory);
  const unassigned = roundMoney(total - sum(byCat));
  if (unassigned > 0) byCat.push({ label: 'Unassigned', cat_id: null, total_php: unassigned });
  return { total_php: total, by_category: byCategory, by_cat: byCat };
}

function loadTransactionExtras(db, txId) {
  return {
    allocations: db.prepare(`
      SELECT a.cat_id, a.allocated_amount_php, c.name AS cat_name
      FROM transaction_allocations a JOIN cats c ON c.id = a.cat_id
      WHERE a.transaction_id = ? ORDER BY a.id ASC
    `).all(txId),
    attachments: db.prepare(`
      SELECT id, original_name, size_bytes FROM transaction_attachments WHERE transaction_id = ? ORDER BY id ASC
    `).all(txId)
  };
}

export function registerFinanceRoutes(router) {
  router.add('GET', '/api/owner/finances/summary', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const today = todayIso();
    const periodStarts = { today, last_7_days: addDaysIso(today, -6), last_30_days: addDaysIso(today, -29) };

    const rows = ctx.db.prepare(`
      SELECT tx_type, amount_php, tx_date
      FROM transactions
      WHERE owner_id = ? AND is_void = 0
    `).all(ctx.user.id);

    let balance = 0;
    let totalIncome = 0;
    const profits = { today: 0, last_7_days: 0, last_30_days: 0 };

    // This month and the five before it
    const months = new Map();
    const [curY, curM] = today.split('-').map(Number);
    for (let offset = 5; offset >= 0; offset--) {
      const key = new Date(Date.UTC(curY, curM - 1 - offset, 1)).toISOString().slice(0, 7);
      months.set(key, { month: key, income: 0, expense: 0 });
    }

    for (const r of rows) {
      const isIncome = r.tx_type === 'Income';
      const signed = isIncome ? r.amount_php : -r.amount_php;
      balance += signed;
      if (isIncome) totalIncome += r.amount_php;
      for (const [key, start] of Object.entries(periodStarts)) {
        if (r.tx_date >= start && r.tx_date <= today) profits[key] += signed;
      }
      const m = months.get(r.tx_date.slice(0, 7));
      if (m) m[isIncome ? 'income' : 'expense'] += r.amount_php;
    }
    for (const key of Object.keys(profits)) profits[key] = roundMoney(profits[key]);

    const structure = expenseStructure(ctx.db, ctx.user.id);
    sendJson(ctx.res, 200, {
      current_balance_php: roundMoney(balance),
      total_income_php: roundMoney(totalIncome),
      total_expense_php: structure.total_php,
      profits,
      expense_structure: structure,
      month_over_month: [...months.values()].map((m) => ({
        month: m.month,
        income: roundMoney(m.income),
        expense: roundMoney(m.expense),
        net_profit: roundMoney(m.income - m.expense)
      }))
    });
  });

  router.add('GET', '/api/owner/finances/breakdown', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const month = cleanText(ctx.query.get('month'), 7);
    if (!isValidIsoDate(`${month}-01`)) return sendError(ctx.res, 400, 'Month must look like 2026-05.');
    sendJson(ctx.res, 200, { month, ...expenseStructure(ctx.db, ctx.user.id, month) });
  });

  router.add('GET', '/api/owner/finances/transactions', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const includeVoid = ctx.query.get('include_void') === '1';
    const rows = ctx.db.prepare(`
      SELECT
        t.*,
        g.group_name,
        rp.id AS linked_payment_id
      FROM transactions t
      LEFT JOIN cat_groups g ON g.id = t.group_id
      LEFT JOIN reservation_payments rp ON rp.linked_transaction_id = t.id
      WHERE t.owner_id = ? ${includeVoid ? '' : 'AND t.is_void = 0'}
      ORDER BY t.tx_date DESC, t.tx_time DESC, t.id DESC
    `).all(ctx.user.id);

    sendJson(ctx.res, 200, {
      transactions: rows.map((r) => ({
        ...r,
        is_reservation_linked: Boolean(r.linked_payment_id),
        ...loadTransactionExtras(ctx.db, r.id)
      }))
    });
  });

  router.add('POST', '/api/owner/finances/transactions', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const parsed = validateTxPayload(ctx.db, ctx.user.id, body);
    if (parsed.error) return sendError(ctx.res, parsed.status || 400, parsed.error);

    const v = parsed.value;
    if (!body.allow_duplicate) {
      const cutoff = new Date(Date.now() - 10000).toISOString();
      const dup = ctx.db.prepare(`
        SELECT id FROM transactions
        WHERE owner_id = ? AND is_void = 0 AND tx_type = ? AND amount_php = ?
          AND category = ? AND tx_date = ? AND description = ? AND created_at >= ?
        LIMIT 1
      `).get(ctx.user.id, v.tx_type, v.amount_php, v.category, v.tx_date, v.description, cutoff);
      if (dup) {
        return sendError(ctx.res, 409, 'The same entry was recorded less than 10 seconds ago.');
      }
    }

    const txId = withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      const row = { owner_id: ctx.user.id, ...v, created_at: now, updated_at: now };
      const cols = Object.keys(row);
      const ins = ctx.db.prepare(`
        INSERT INTO transactions (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
      `).run(...Object.values(row));

      const newId = Number(ins.lastInsertRowid);
      writeAllocations(ctx.db, newId, v.amount_php, parsed.catIds);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transaction',
        entityId: newId,
        action: 'CREATE',
        afterObj: v
      });
      return newId;
    });

    const created = ctx.db.prepare('SELECT * FROM transactions WHERE id = ?').get(txId);
    sendJson(ctx.res, 201, { transaction: { ...created, ...loadTransactionExtras(ctx.db, txId) } });
  });

  router.add('PATCH', '/api/owner/finances/transactions/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid transaction ID.');

    const existing = ctx.db.prepare('SELECT * FROM transactions WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Transaction not found.');
    if (existing.is_void === 1) return sendError(ctx.res, 400, 'Voided transactions cannot be edited.');

    const linked = ctx.db.prepare('SELECT id FROM reservation_payments WHERE linked_transaction_id = ?').get(id);
    if (linked) {
      return sendError(
        ctx.res,
        409,
        'Reservation-linked income cannot be edited in Finances. Manage or void this payment in Reservations.'
      );
    }

    const body = await readJsonBody(ctx.req);
    const parsed = validateTxPayload(ctx.db, ctx.user.id, body, existing);
    if (parsed.error) return sendError(ctx.res, parsed.status || 400, parsed.error);
    const v = parsed.value;

    withTransaction(ctx.db, () => {
      const row = { ...v, updated_at: new Date().toISOString() };
      ctx.db.prepare(`
        UPDATE transactions SET ${Object.keys(row).map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND owner_id = ?
      `).run(...Object.values(row), id, ctx.user.id);
      writeAllocations(ctx.db, id, v.amount_php, parsed.catIds);

      const after = ctx.db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transaction',
        entityId: id,
        action: 'UPDATE',
        beforeObj: existing,
        afterObj: after
      });
    });

    const updated = ctx.db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    sendJson(ctx.res, 200, { transaction: { ...updated, ...loadTransactionExtras(ctx.db, id) } });
  });

  // Receipts and photos, one image per request
  router.add('POST', '/api/owner/finances/transactions/:id/attachments', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const tx = ctx.db.prepare('SELECT id FROM transactions WHERE id = ? AND owner_id = ?').get(Number.isInteger(id) ? id : 0, ctx.user.id);
    if (!tx) return sendError(ctx.res, 404, 'Transaction not found.');

    const body = await readJsonBody(ctx.req, 15 * 1024 * 1024);
    const filename = cleanText(body.filename, 140);
    const buf = decodeBase64Image(body.data_base64);
    if (!filename || buf.length === 0) return sendError(ctx.res, 400, 'Choose an image to attach.');
    if (buf.length > MAX_ATTACHMENT_BYTES) return sendError(ctx.res, 413, 'Images can be up to 10 MB each.');
    const detected = detectImageType(buf);
    if (!detected || !isAllowedExtension(filename, detected)) {
      return sendError(ctx.res, 400, 'Only JPEG, PNG, or WebP images can be attached.');
    }
    const count = ctx.db.prepare('SELECT COUNT(*) AS cnt FROM transaction_attachments WHERE transaction_id = ?').get(id).cnt;
    if (count >= MAX_ATTACHMENTS) return sendError(ctx.res, 400, `An entry can have up to ${MAX_ATTACHMENTS} images.`);

    fs.mkdirSync(receiptsDir(ctx.uploadsDir), { recursive: true });
    const storedName = `${crypto.randomUUID()}.${detected}`;
    fs.writeFileSync(path.join(receiptsDir(ctx.uploadsDir), storedName), buf);
    const res = ctx.db.prepare(`
      INSERT INTO transaction_attachments (transaction_id, owner_id, stored_name, original_name, size_bytes, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, ctx.user.id, storedName, filename, buf.length, new Date().toISOString());

    sendJson(ctx.res, 201, {
      attachment: { id: Number(res.lastInsertRowid), original_name: filename, size_bytes: buf.length }
    });
  });

  const findAttachment = (ctx) => ctx.db.prepare('SELECT * FROM transaction_attachments WHERE id = ? AND owner_id = ?')
    .get(Number(ctx.params.id) || 0, ctx.user.id);

  router.add('GET', '/api/owner/finances/attachments/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const att = findAttachment(ctx);
    if (!att || !sendStaticFile(ctx.res, receiptsDir(ctx.uploadsDir), att.stored_name)) {
      sendError(ctx.res, 404, 'Attachment not found.');
    }
  });

  router.add('DELETE', '/api/owner/finances/attachments/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const att = findAttachment(ctx);
    if (!att) return sendError(ctx.res, 404, 'Attachment not found.');
    ctx.db.prepare('DELETE FROM transaction_attachments WHERE id = ?').run(att.id);
    fs.rmSync(path.join(receiptsDir(ctx.uploadsDir), att.stored_name), { force: true });
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('DELETE', '/api/owner/finances/transactions/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid transaction ID.');

    const existing = ctx.db.prepare('SELECT * FROM transactions WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Transaction not found.');
    if (existing.is_void === 1) return sendError(ctx.res, 400, 'Transaction is already void.');

    const linked = ctx.db.prepare('SELECT id FROM reservation_payments WHERE linked_transaction_id = ?').get(id);
    if (linked) {
      return sendError(
        ctx.res,
        409,
        'Reservation-linked income cannot be voided in Finances. Void the payment in Reservations instead.'
      );
    }

    const body = await readJsonBody(ctx.req);
    const reason = cleanText(body.reason, 200) || 'Voided by owner';

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      ctx.db.prepare(`
        UPDATE transactions SET is_void = 1, void_reason = ?, updated_at = ? WHERE id = ? AND owner_id = ?
      `).run(reason, now, id, ctx.user.id);

      const after = ctx.db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transaction',
        entityId: id,
        action: 'VOID',
        beforeObj: existing,
        afterObj: after,
        note: reason
      });
    });

    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/owner/finances/transactions/:id/restore', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid transaction ID.');

    const existing = ctx.db.prepare('SELECT * FROM transactions WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Transaction not found.');
    if (existing.is_void !== 1) return sendError(ctx.res, 400, 'Only voided transactions can be restored.');

    const linked = ctx.db.prepare('SELECT id FROM reservation_payments WHERE linked_transaction_id = ?').get(id);
    if (linked) {
      return sendError(
        ctx.res,
        409,
        'Reservation-linked transactions cannot be restored in Finances.'
      );
    }

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      ctx.db.prepare(`
        UPDATE transactions SET is_void = 0, void_reason = '', updated_at = ? WHERE id = ? AND owner_id = ?
      `).run(now, id, ctx.user.id);

      const after = ctx.db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transaction',
        entityId: id,
        action: 'UPDATE',
        beforeObj: existing,
        afterObj: after,
        note: 'Undo void: restored transaction'
      });
    });

    const restored = ctx.db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    sendJson(ctx.res, 200, { transaction: restored });
  });

  router.add('GET', '/api/owner/finances/audit', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const logs = ctx.db.prepare(`
      SELECT * FROM audit_logs WHERE owner_id = ? ORDER BY id DESC LIMIT 100
    `).all(ctx.user.id);
    // Cat codes are internal, so strip them from entries logged before they were hidden
    const clean = (json) => {
      if (!json) return null;
      const { cat_code: _hidden, ...rest } = JSON.parse(json);
      return rest;
    };
    sendJson(ctx.res, 200, {
      audit_logs: logs.map(({ before_json: before, after_json: after, ...log }) => ({
        ...log,
        before: clean(before),
        after: clean(after)
      }))
    });
  });
}
