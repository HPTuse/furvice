import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import {
  VALID_EXPENSE_CATEGORIES,
  VALID_GROUPING_MODES,
  VALID_INCOME_CATEGORIES,
  addDaysIso,
  cleanText,
  isValidIsoDate,
  roundMoney,
  splitAmountEvenly,
  todayIso
} from '../validators.js';
import { resolvePaymentWallet } from './wallets.js';

// One transaction of the account in use, with the owner's own wallet name in place of the built-in method
function getTransaction(db, id, user) {
  const row = db.prepare(`
    SELECT t.*, w.name AS wallet_name FROM transactions t
    LEFT JOIN owner_wallets w ON w.id = t.wallet_id
    WHERE t.id = ? AND t.owner_id = ? AND t.sub_account_id IS ?
  `).get(id, user.id, user.account_id);
  if (!row) return row;
  const { wallet_name: walletName, ...tx } = row;
  return walletName ? { ...tx, payment_method: walletName } : tx;
}

function validateTxPayload(db, user, body, fallback = null) {
  const ownerId = user.id;
  const txType = body.tx_type !== undefined ? cleanText(body.tx_type, 16) : fallback?.tx_type;
  if (txType !== 'Income' && txType !== 'Expense') {
    return { error: 'Transaction type must be Income or Expense.' };
  }

  const amountPhp = body.amount_php !== undefined ? roundMoney(body.amount_php) : fallback?.amount_php;
  if (!Number.isFinite(amountPhp) || amountPhp <= 0) {
    return { error: 'Amount must be strictly positive.' };
  }

  const category = body.category !== undefined ? cleanText(body.category, 64) : fallback?.category;
  const allowedCats = txType === 'Income' ? VALID_INCOME_CATEGORIES : VALID_EXPENSE_CATEGORIES;
  if (!allowedCats.includes(category)) {
    return { error: `Invalid category "${category}" for ${txType}.` };
  }

  const rawMethod = body.payment_method !== undefined ? cleanText(body.payment_method, 32) : (fallback?.payment_method || '');
  const wallet = resolvePaymentWallet(db, user, rawMethod, fallback);
  if (!wallet) {
    return { error: 'Payment method must be GCash, Bank Transfer, Cash, or one of your wallets.' };
  }

  const txDate = body.tx_date !== undefined ? cleanText(body.tx_date, 20) : (fallback?.tx_date || todayIso());
  if (!isValidIsoDate(txDate) || txDate > todayIso()) {
    return { error: 'Transaction date must be a valid YYYY-MM-DD date on or before today.' };
  }

  const description = body.description !== undefined ? cleanText(body.description, 240) : (fallback?.description || '');
  const groupingMode = body.grouping_mode !== undefined ? cleanText(body.grouping_mode, 24) : (fallback?.grouping_mode || 'None');
  if (!VALID_GROUPING_MODES.includes(groupingMode)) {
    return { error: 'Grouping mode must be None, Litter, or Activity.' };
  }

  let litterId = body.litter_id !== undefined ? (body.litter_id ? Number(body.litter_id) : null) : (fallback?.litter_id ?? null);
  let activityLabel = body.activity_label !== undefined ? cleanText(body.activity_label, 80) : (fallback?.activity_label || '');
  let catId = body.cat_id !== undefined ? (body.cat_id ? Number(body.cat_id) : null) : (fallback?.cat_id ?? null);
  let targetCats = [];

  if (catId !== null) {
    if (!Number.isInteger(catId)) return { error: 'Invalid cat ID.' };
    const ownCat = db.prepare('SELECT id, litter_id FROM cats WHERE id = ? AND owner_id = ?').get(catId, ownerId);
    if (!ownCat) return { error: 'Selected cat not found in your records.', status: 404 };
    if (litterId === null && ownCat.litter_id) litterId = ownCat.litter_id;
  }

  if (groupingMode === 'Litter') {
    if (!Number.isInteger(litterId)) {
      return { error: 'Please select a litter for Litter grouping.' };
    }
    const litter = db.prepare('SELECT id FROM litters WHERE id = ? AND owner_id = ?').get(litterId, ownerId);
    if (!litter) return { error: 'Selected litter not found in your records.', status: 404 };
    targetCats = db.prepare('SELECT id, litter_id FROM cats WHERE litter_id = ? AND owner_id = ? ORDER BY id ASC').all(litterId, ownerId);
  } else if (groupingMode === 'Activity') {
    const rawIds = Array.isArray(body.cat_ids)
      ? body.cat_ids
      : (fallback
        ? db.prepare('SELECT cat_id FROM transaction_allocations WHERE transaction_id = ?').all(fallback.id).map((r) => r.cat_id)
        : []);
    const uniqueIds = [...new Set(rawIds.map((x) => Number(x)).filter((x) => Number.isInteger(x)))];
    if (uniqueIds.length === 0) {
      return { error: 'Please select at least one cat for Activity grouping.' };
    }
    if (!activityLabel) activityLabel = category;
    for (const cid of uniqueIds) {
      const ownCat = db.prepare('SELECT id, litter_id FROM cats WHERE id = ? AND owner_id = ?').get(cid, ownerId);
      if (!ownCat) {
        return { error: 'One or more selected cats do not belong to your account.', status: 403 };
      }
      targetCats.push(ownCat);
    }
    litterId = null;
  } else {
    if (litterId !== null) {
      if (!Number.isInteger(litterId)) return { error: 'Invalid litter ID.' };
      const litter = db.prepare('SELECT id FROM litters WHERE id = ? AND owner_id = ?').get(litterId, ownerId);
      if (!litter) return { error: 'Selected litter not found in your records.', status: 404 };
    }
  }

  return {
    value: {
      txType,
      amountPhp,
      category,
      ...wallet,
      txDate,
      description,
      groupingMode,
      litterId,
      activityLabel,
      catId,
      targetCats
    }
  };
}

function writeAllocations(db, transactionId, amountPhp, targetCats) {
  db.prepare('DELETE FROM transaction_allocations WHERE transaction_id = ?').run(transactionId);
  if (!targetCats || targetCats.length === 0) return;
  const shares = splitAmountEvenly(amountPhp, targetCats.length);
  const stmt = db.prepare(`
    INSERT INTO transaction_allocations (transaction_id, cat_id, litter_id, allocated_amount_php)
    VALUES (?, ?, ?, ?)
  `);
  for (let i = 0; i < targetCats.length; i++) {
    stmt.run(transactionId, targetCats[i].id, targetCats[i].litter_id || null, shares[i]);
  }
}

export function registerFinanceRoutes(router) {
  router.add('GET', '/api/owner/finances/summary', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const today = todayIso();
    const weekStart = addDaysIso(today, -6);
    const monthStart = `${today.slice(0, 7)}-01`;

    const rows = ctx.db.prepare(`
      SELECT tx_type, amount_php, category, tx_date
      FROM transactions
      WHERE owner_id = ? AND sub_account_id IS ? AND is_void = 0
    `).all(ctx.user.id, ctx.user.account_id);

    let totalIncome = 0;
    let totalExpense = 0;
    const periods = {
      daily: { income: 0, expense: 0, net_profit: 0 },
      weekly: { income: 0, expense: 0, net_profit: 0 },
      monthly: { income: 0, expense: 0, net_profit: 0 }
    };
    const catTotals = new Map();
    const monthMap = new Map();

    // Seed last 6 calendar months
    const [curY, curM] = today.split('-').map(Number);
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(Date.UTC(curY, curM - 1 - offset, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      monthMap.set(key, { month: key, income: 0, expense: 0, net_profit: 0 });
    }

    for (const r of rows) {
      const amt = r.amount_php;
      const isInc = r.tx_type === 'Income';
      if (isInc) totalIncome += amt;
      else {
        totalExpense += amt;
        catTotals.set(r.category, roundMoney((catTotals.get(r.category) || 0) + amt));
      }

      if (r.tx_date === today) {
        if (isInc) periods.daily.income += amt;
        else periods.daily.expense += amt;
      }
      if (r.tx_date >= weekStart && r.tx_date <= today) {
        if (isInc) periods.weekly.income += amt;
        else periods.weekly.expense += amt;
      }
      if (r.tx_date >= monthStart && r.tx_date <= today) {
        if (isInc) periods.monthly.income += amt;
        else periods.monthly.expense += amt;
      }

      const ym = r.tx_date.slice(0, 7);
      if (monthMap.has(ym)) {
        const m = monthMap.get(ym);
        if (isInc) m.income += amt;
        else m.expense += amt;
      }
    }

    for (const p of Object.values(periods)) {
      p.income = roundMoney(p.income);
      p.expense = roundMoney(p.expense);
      p.net_profit = roundMoney(p.income - p.expense);
    }

    const monthOverMonth = [...monthMap.values()].map((m) => ({
      month: m.month,
      income: roundMoney(m.income),
      expense: roundMoney(m.expense),
      net_profit: roundMoney(m.income - m.expense)
    }));

    const expenseByCategory = [...catTotals.entries()]
      .map(([category, total_php]) => ({ category, total_php }))
      .sort((a, b) => b.total_php - a.total_php);

    sendJson(ctx.res, 200, {
      current_balance_php: roundMoney(totalIncome - totalExpense),
      total_income_php: roundMoney(totalIncome),
      total_expense_php: roundMoney(totalExpense),
      periods,
      expense_by_category: expenseByCategory,
      month_over_month: monthOverMonth
    });
  });

  router.add('GET', '/api/owner/finances/profitability', async (ctx) => {
    if (!requireOwner(ctx)) return;

    const litters = ctx.db.prepare(`
      SELECT l.id, l.litter_name, l.litter_date, l.parent_breeds, l.icon,
             (SELECT COUNT(*) FROM cats c WHERE c.litter_id = l.id AND c.owner_id = l.owner_id) AS cat_count
      FROM litters l
      WHERE l.owner_id = ?
      ORDER BY l.litter_date DESC, l.id DESC
    `).all(ctx.user.id);

    const results = [];
    for (const l of litters) {
      // Direct income linked to this litter (via reservation verification or direct litter entry)
      const incRow = ctx.db.prepare(`
        SELECT COALESCE(SUM(amount_php), 0) AS total
        FROM transactions
        WHERE owner_id = ? AND is_void = 0 AND tx_type = 'Income' AND litter_id = ?
      `).get(ctx.user.id, l.id);

      // Direct litter expenses without split allocations (e.g., pregnancy vet checkups, or litter with 0 cats)
      const directExpRow = ctx.db.prepare(`
        SELECT COALESCE(SUM(t.amount_php), 0) AS total
        FROM transactions t
        WHERE t.owner_id = ? AND t.is_void = 0 AND t.tx_type = 'Expense'
          AND t.litter_id = ?
          AND NOT EXISTS (SELECT 1 FROM transaction_allocations ta WHERE ta.transaction_id = t.id)
      `).get(ctx.user.id, l.id);

      // Split allocations attributed to cats in this litter (covers both Litter groups and Activity groups)
      const allocExpRow = ctx.db.prepare(`
        SELECT COALESCE(SUM(ta.allocated_amount_php), 0) AS total
        FROM transaction_allocations ta
        JOIN transactions t ON t.id = ta.transaction_id
        JOIN cats c ON c.id = ta.cat_id
        WHERE t.owner_id = ? AND t.is_void = 0 AND t.tx_type = 'Expense'
          AND c.litter_id = ?
      `).get(ctx.user.id, l.id);

      const earnings = roundMoney(incRow.total);
      const directCosts = roundMoney(directExpRow.total);
      const allocatedCosts = roundMoney(allocExpRow.total);
      const totalCosts = roundMoney(directCosts + allocatedCosts);

      results.push({
        litter_id: l.id,
        litter_name: l.litter_name,
        litter_date: l.litter_date,
        parent_breeds: l.parent_breeds,
        icon: l.icon,
        cat_count: l.cat_count,
        earnings_php: earnings,
        direct_costs_php: directCosts,
        allocated_costs_php: allocatedCosts,
        total_costs_php: totalCosts,
        net_profit_php: roundMoney(earnings - totalCosts)
      });
    }

    sendJson(ctx.res, 200, { litters: results });
  });

  router.add('GET', '/api/owner/finances/transactions', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const includeVoid = ctx.query.get('include_void') === '1';
    const txType = cleanText(ctx.query.get('tx_type'), 16);
    const category = cleanText(ctx.query.get('category'), 64);

    const conditions = ['t.owner_id = ?'];
    const args = [ctx.user.id];
    // Budgets, goals and litters are shared, so they need everyone's records
    if (ctx.query.get('accounts') !== 'all') {
      conditions.push('t.sub_account_id IS ?');
      args.push(ctx.user.account_id);
    }
    if (!includeVoid) conditions.push('t.is_void = 0');
    if (txType === 'Income' || txType === 'Expense') {
      conditions.push('t.tx_type = ?');
      args.push(txType);
    }
    if (category) {
      conditions.push('t.category = ?');
      args.push(category);
    }

    const rows = ctx.db.prepare(`
      SELECT
        t.*,
        l.litter_name,
        c.name AS cat_name,
        w.name AS wallet_name,
        w.icon AS wallet_icon,
        rp.id AS linked_payment_id,
        rp.reservation_id AS linked_reservation_id
      FROM transactions t
      LEFT JOIN litters l ON l.id = t.litter_id
      LEFT JOIN cats c ON c.id = t.cat_id
      LEFT JOIN owner_wallets w ON w.id = t.wallet_id
      LEFT JOIN reservation_payments rp ON rp.linked_transaction_id = t.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY t.tx_date DESC, t.id DESC
    `).all(...args);

    const allocStmt = ctx.db.prepare(`
      SELECT ta.cat_id, ta.litter_id, ta.allocated_amount_php, c.name AS cat_name
      FROM transaction_allocations ta
      JOIN cats c ON c.id = ta.cat_id
      WHERE ta.transaction_id = ?
      ORDER BY ta.id ASC
    `);

    sendJson(ctx.res, 200, {
      account_id: ctx.user.account_id,
      transactions: rows.map((r) => ({
        ...r,
        payment_method: r.wallet_name || r.payment_method,
        is_reservation_linked: Boolean(r.linked_payment_id),
        allocations: allocStmt.all(r.id)
      }))
    });
  });

  router.add('POST', '/api/owner/finances/transactions', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const parsed = validateTxPayload(ctx.db, ctx.user, body);
    if (parsed.error) return sendError(ctx.res, parsed.status || 400, parsed.error);

    const v = parsed.value;
    if (!body.allow_duplicate) {
      const cutoff = new Date(Date.now() - 10000).toISOString();
      const dup = ctx.db.prepare(`
        SELECT id FROM transactions
        WHERE owner_id = ? AND sub_account_id IS ? AND is_void = 0 AND tx_type = ? AND amount_php = ?
          AND category = ? AND tx_date = ? AND description = ? AND created_at >= ?
        LIMIT 1
      `).get(ctx.user.id, ctx.user.account_id, v.txType, v.amountPhp, v.category, v.txDate, v.description, cutoff);
      if (dup) {
        return sendError(ctx.res, 409, 'Duplicate transaction detected within 10 seconds.');
      }
    }

    const txId = withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      const ins = ctx.db.prepare(`
        INSERT INTO transactions (
          owner_id, sub_account_id, tx_type, amount_php, category, payment_method, tx_date,
          description, grouping_mode, litter_id, activity_label, cat_id,
          wallet_id, is_void, void_reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
      `).run(
        ctx.user.id,
        ctx.user.account_id,
        v.txType,
        v.amountPhp,
        v.category,
        v.paymentMethod,
        v.txDate,
        v.description,
        v.groupingMode,
        v.litterId,
        v.activityLabel,
        v.catId,
        v.walletId,
        now,
        now
      );

      const newId = Number(ins.lastInsertRowid);
      writeAllocations(ctx.db, newId, v.amountPhp, v.targetCats);

      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transaction',
        entityId: newId,
        action: 'CREATE',
        afterObj: {
          tx_type: v.txType,
          amount_php: v.amountPhp,
          category: v.category,
          tx_date: v.txDate,
          grouping_mode: v.groupingMode
        }
      });

      return newId;
    });

    const created = getTransaction(ctx.db, txId, ctx.user);
    const allocations = ctx.db.prepare('SELECT * FROM transaction_allocations WHERE transaction_id = ?').all(txId);
    sendJson(ctx.res, 201, { transaction: { ...created, allocations } });
  });

  router.add('PATCH', '/api/owner/finances/transactions/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid transaction ID.');

    const existing = getTransaction(ctx.db, id, ctx.user);
    if (!existing) return sendError(ctx.res, 404, 'Transaction not found.');
    if (existing.is_void === 1) return sendError(ctx.res, 400, 'Voided transactions cannot be edited.');

    const linked = ctx.db.prepare('SELECT id, reservation_id FROM reservation_payments WHERE linked_transaction_id = ?').get(id);
    if (linked) {
      return sendError(
        ctx.res,
        409,
        'Reservation-linked income cannot be edited in Finances. Manage or void this payment in Reservations.'
      );
    }

    const body = await readJsonBody(ctx.req);
    const parsed = validateTxPayload(ctx.db, ctx.user, body, existing);
    if (parsed.error) return sendError(ctx.res, parsed.status || 400, parsed.error);
    const v = parsed.value;

    // Preserve existing allocations if grouping unchanged and cat_ids not passed
    let targetCats = v.targetCats;
    if (v.groupingMode === 'Activity' && !Array.isArray(body.cat_ids)) {
      const existingAllocs = ctx.db.prepare('SELECT cat_id AS id, litter_id FROM transaction_allocations WHERE transaction_id = ?').all(id);
      if (existingAllocs.length === 0) {
        return sendError(ctx.res, 400, 'Please select cats for Activity grouping.');
      }
      targetCats = existingAllocs;
    }

    withTransaction(ctx.db, () => {
      const now = new Date().toISOString();
      ctx.db.prepare(`
        UPDATE transactions SET
          tx_type = ?, amount_php = ?, category = ?, payment_method = ?, tx_date = ?,
          description = ?, grouping_mode = ?, litter_id = ?, activity_label = ?, cat_id = ?, wallet_id = ?, updated_at = ?
        WHERE id = ? AND owner_id = ?
      `).run(
        v.txType,
        v.amountPhp,
        v.category,
        v.paymentMethod,
        v.txDate,
        v.description,
        v.groupingMode,
        v.litterId,
        v.activityLabel,
        v.catId,
        v.walletId,
        now,
        id,
        ctx.user.id
      );

      writeAllocations(ctx.db, id, v.amountPhp, targetCats);

      const after = getTransaction(ctx.db, id, ctx.user);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transaction',
        entityId: id,
        action: 'UPDATE',
        beforeObj: existing,
        afterObj: after
      });
    });

    const updated = getTransaction(ctx.db, id, ctx.user);
    const allocations = ctx.db.prepare('SELECT * FROM transaction_allocations WHERE transaction_id = ?').all(id);
    sendJson(ctx.res, 200, { transaction: { ...updated, allocations } });
  });

  router.add('DELETE', '/api/owner/finances/transactions/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid transaction ID.');

    const existing = getTransaction(ctx.db, id, ctx.user);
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

      const after = getTransaction(ctx.db, id, ctx.user);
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

    const existing = getTransaction(ctx.db, id, ctx.user);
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

      const after = getTransaction(ctx.db, id, ctx.user);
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

    const restored = getTransaction(ctx.db, id, ctx.user);
    sendJson(ctx.res, 200, { transaction: restored });
  });

  router.add('GET', '/api/owner/finances/audit', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const logs = ctx.db.prepare(`
      SELECT * FROM audit_logs WHERE owner_id = ? ORDER BY id DESC LIMIT 100
    `).all(ctx.user.id);
    sendJson(ctx.res, 200, { audit_logs: logs });
  });
}
