import { BUILT_IN_WALLETS, UNASSIGNED, isWalletIcon, paymentName } from '../../public/walletLooks.js';
import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText, isValidIsoDate, roundMoney, todayIso } from '../validators.js';
import { listAccounts } from './accounts.js';

const RESERVED_NAMES = new Set([UNASSIGNED.toLowerCase(), ...BUILT_IN_WALLETS.flatMap((w) => [w.key.toLowerCase(), w.name.toLowerCase()])]);
const walletKey = (id) => `wallet:${id}`;

// Every wallet of the account in use, with its balance. Transfers move money between
// wallets, so the balances always add up to income minus expenses.
export function listWallets(db, { id: ownerId, account_id: accountId }) {
  const custom = db.prepare('SELECT * FROM owner_wallets WHERE owner_id = ? AND sub_account_id IS ? ORDER BY id ASC').all(ownerId, accountId);
  const wallets = [
    ...BUILT_IN_WALLETS.map((w) => ({ ...w, id: null, archived: 0 })),
    { key: UNASSIGNED, name: UNASSIGNED, icon: 'unassigned', id: null, archived: 0 },
    ...custom.map((w) => ({ key: walletKey(w.id), name: w.name, icon: w.icon, id: w.id, archived: w.archived }))
  ].map((w) => ({ ...w, income_php: 0, expense_php: 0, moved_in_php: 0, moved_out_php: 0 }));
  const byKey = new Map(wallets.map((w) => [w.key, w]));

  const totals = db.prepare(`
    SELECT payment_method, wallet_id, tx_type, SUM(amount_php) AS total
    FROM transactions WHERE owner_id = ? AND sub_account_id IS ? AND is_void = 0
    GROUP BY payment_method, wallet_id, tx_type
  `).all(ownerId, accountId);
  for (const t of totals) {
    const w = byKey.get(t.wallet_id ? walletKey(t.wallet_id) : t.payment_method);
    w[t.tx_type === 'Income' ? 'income_php' : 'expense_php'] += t.total;
  }
  for (const t of db.prepare('SELECT * FROM wallet_transfers WHERE owner_id = ? AND sub_account_id IS ?').all(ownerId, accountId)) {
    byKey.get(t.from_key).moved_out_php += t.amount_php;
    byKey.get(t.to_key).moved_in_php += t.amount_php;
  }

  return wallets
    .map((w) => ({
      ...w,
      income_php: roundMoney(w.income_php),
      expense_php: roundMoney(w.expense_php),
      moved_in_php: roundMoney(w.moved_in_php),
      moved_out_php: roundMoney(w.moved_out_php),
      balance_php: roundMoney(w.income_php - w.expense_php + w.moved_in_php - w.moved_out_php)
    }))
    // A removed wallet comes back if a later change leaves money in it
    .map((w) => ({ ...w, visible: w.balance_php !== 0 || (!w.archived && w.key !== UNASSIGNED) }));
}

// Turns the name sent by a form into what a transaction stores.
// No name means the money is not assigned to a wallet yet.
// "current" is the transaction being edited, which may keep a removed wallet.
export function resolvePaymentWallet(db, user, name, current = null) {
  if (!name || name === UNASSIGNED) return { paymentMethod: UNASSIGNED, walletId: null };
  const wallet = listWallets(db, user).find((w) => paymentName(w) === name);
  if (!wallet || (!wallet.visible && current?.wallet_id !== wallet.id)) return null;
  return wallet.id
    ? { paymentMethod: 'Cash', walletId: wallet.id }
    : { paymentMethod: wallet.key, walletId: null };
}

// Balance at the end of each day that had a transaction
function dailyTotals(db, ownerId, accountId) {
  let total = 0;
  return db.prepare(`
    SELECT tx_date, SUM(CASE WHEN tx_type = 'Income' THEN amount_php ELSE -amount_php END) AS net
    FROM transactions WHERE owner_id = ? AND sub_account_id IS ? AND is_void = 0
    GROUP BY tx_date ORDER BY tx_date ASC
  `).all(ownerId, accountId).map((r) => {
    total = roundMoney(total + r.net);
    return { date: r.tx_date, total_php: total };
  });
}

function readWalletFields(db, user, body, currentId = null) {
  const name = cleanText(body.name, 30);
  const icon = cleanText(body.icon, 16);
  if (!name) return { error: 'Please give the wallet a name.' };
  if (!isWalletIcon(icon)) return { error: 'Choose a wallet type from the list.' };
  if (RESERVED_NAMES.has(name.toLowerCase())) return { error: `You already have a "${name}" wallet.` };
  const twin = listWallets(db, user).find((w) => w.id && w.id !== currentId && w.name.toLowerCase() === name.toLowerCase());
  if (twin && (currentId || twin.visible)) return { error: `You already have a "${twin.name}" wallet.` };
  return { name, icon, removedTwin: twin || null };
}

const ownWallet = (ctx) => ctx.db.prepare('SELECT * FROM owner_wallets WHERE id = ? AND owner_id = ? AND sub_account_id IS ?')
  .get(Number(ctx.params.id), ctx.user.id, ctx.user.account_id);

export function registerWalletRoutes(router) {
  router.add('GET', '/api/owner/finances/balances', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { db, user } = ctx;
    const wallets = listWallets(db, user);
    const nameOf = new Map(wallets.map((w) => [w.key, w.name]));

    sendJson(ctx.res, 200, {
      people: listAccounts(db, user).map((a, i) => ({
        id: a.id ?? 'main',
        name: a.name,
        photo_path: a.photo_path,
        is_me: a.is_current,
        color_index: i, // the same whichever account is in use
        daily_totals: dailyTotals(db, user.id, a.id)
      })),
      wallets: wallets.filter((w) => w.visible),
      transfers: db.prepare(`
        SELECT id, from_key, to_key, amount_php, transfer_date, note FROM wallet_transfers
        WHERE owner_id = ? AND sub_account_id IS ? ORDER BY transfer_date DESC, id DESC
      `).all(user.id, user.account_id).map((t) => ({ ...t, from_name: nameOf.get(t.from_key), to_name: nameOf.get(t.to_key) }))
    });
  });

  router.add('POST', '/api/owner/finances/wallets', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const fields = readWalletFields(ctx.db, ctx.user, await readJsonBody(ctx.req));
    if (fields.error) return sendError(ctx.res, 400, fields.error);
    const { name, icon, removedTwin } = fields;
    const id = withTransaction(ctx.db, () => {
      let newId = removedTwin?.id;
      if (newId) {
        // Same name as a removed wallet: bring that one back with its history
        ctx.db.prepare('UPDATE owner_wallets SET name = ?, icon = ?, archived = 0 WHERE id = ?').run(name, icon, newId);
      } else {
        newId = Number(ctx.db.prepare('INSERT INTO owner_wallets (owner_id, sub_account_id, name, icon, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(ctx.user.id, ctx.user.account_id, name, icon, new Date().toISOString()).lastInsertRowid);
      }
      logAudit(ctx.db, {
        ownerId: ctx.user.id, entityType: 'wallet', entityId: newId, action: 'CREATE', afterObj: { name, icon }, note: `Added wallet "${name}"`
      });
      return newId;
    });
    sendJson(ctx.res, 201, { id });
  });

  router.add('PATCH', '/api/owner/finances/wallets/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const wallet = ownWallet(ctx);
    if (!wallet) return sendError(ctx.res, 404, 'Wallet not found.');
    const fields = readWalletFields(ctx.db, ctx.user, await readJsonBody(ctx.req), wallet.id);
    if (fields.error) return sendError(ctx.res, 400, fields.error);
    withTransaction(ctx.db, () => {
      ctx.db.prepare('UPDATE owner_wallets SET name = ?, icon = ? WHERE id = ?').run(fields.name, fields.icon, wallet.id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'wallet',
        entityId: wallet.id,
        action: 'UPDATE',
        beforeObj: { name: wallet.name, icon: wallet.icon },
        afterObj: { name: fields.name, icon: fields.icon }
      });
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('DELETE', '/api/owner/finances/wallets/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const wallet = ownWallet(ctx);
    if (!wallet) return sendError(ctx.res, 404, 'Wallet not found.');
    const key = walletKey(wallet.id);
    if (listWallets(ctx.db, ctx.user).find((w) => w.key === key).balance_php !== 0) {
      return sendError(ctx.res, 409, 'This wallet still has a balance. Bring it to ₱0.00 with a transfer first.');
    }
    withTransaction(ctx.db, () => {
      const used = ctx.db.prepare('SELECT 1 FROM transactions WHERE wallet_id = ? LIMIT 1').get(wallet.id)
        || ctx.db.prepare('SELECT 1 FROM wallet_transfers WHERE from_key = ? OR to_key = ? LIMIT 1').get(key, key);
      // A used wallet is only hidden, so old transactions keep its name
      ctx.db.prepare(used ? 'UPDATE owner_wallets SET archived = 1 WHERE id = ?' : 'DELETE FROM owner_wallets WHERE id = ?').run(wallet.id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id, entityType: 'wallet', entityId: wallet.id, action: 'DELETE', beforeObj: { name: wallet.name }, note: `Removed wallet "${wallet.name}"`
      });
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  // Put unassigned records in a wallet. Only the wallet changes, so this also
  // works for reservation payments, which cannot be edited in Finances.
  router.add('POST', '/api/owner/finances/assign-wallet', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { db, user } = ctx;
    const body = await readJsonBody(ctx.req);
    const ids = [...new Set((Array.isArray(body.transaction_ids) ? body.transaction_ids : []).map(Number))];
    const name = cleanText(body.payment_method, 32);
    const wallet = resolvePaymentWallet(db, user, name);
    if (!wallet || wallet.paymentMethod === UNASSIGNED) return sendError(ctx.res, 400, 'Choose one of your wallets.');
    const find = db.prepare(`
      SELECT id FROM transactions
      WHERE id = ? AND owner_id = ? AND sub_account_id IS ? AND is_void = 0 AND payment_method = ?
    `);
    if (ids.length === 0 || ids.some((id) => !find.get(id, user.id, user.account_id, UNASSIGNED))) {
      return sendError(ctx.res, 409, 'Some of these records are no longer unassigned. Please refresh the page.');
    }
    withTransaction(db, () => {
      const now = new Date().toISOString();
      for (const id of ids) {
        db.prepare('UPDATE transactions SET payment_method = ?, wallet_id = ?, updated_at = ? WHERE id = ?')
          .run(wallet.paymentMethod, wallet.walletId, now, id);
        logAudit(db, {
          ownerId: user.id, entityType: 'transaction', entityId: id, action: 'UPDATE',
          beforeObj: { payment_method: UNASSIGNED }, afterObj: { payment_method: name }, note: 'Wallet chosen'
        });
      }
    });
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('POST', '/api/owner/finances/transfers', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const wallets = listWallets(ctx.db, ctx.user).filter((w) => w.visible && w.key !== UNASSIGNED);
    const from = wallets.find((w) => w.key === body.from_key);
    const to = wallets.find((w) => w.key === body.to_key);
    const amount = roundMoney(body.amount_php);
    const date = body.transfer_date ? cleanText(body.transfer_date, 20) : todayIso();
    const note = cleanText(body.note, 120);
    if (!from || !to) return sendError(ctx.res, 400, 'Choose which wallets to move money between.');
    if (from === to) return sendError(ctx.res, 400, 'Choose two different wallets.');
    if (!Number.isFinite(amount) || amount <= 0) return sendError(ctx.res, 400, 'Amount must be more than zero.');
    if (!isValidIsoDate(date) || date > todayIso()) return sendError(ctx.res, 400, 'The date must be today or earlier.');
    if (amount > from.balance_php) return sendError(ctx.res, 400, `There is not enough money in ${from.name} for this transfer.`);
    const id = withTransaction(ctx.db, () => {
      const newId = Number(ctx.db.prepare(`
        INSERT INTO wallet_transfers (owner_id, sub_account_id, from_key, to_key, amount_php, transfer_date, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(ctx.user.id, ctx.user.account_id, from.key, to.key, amount, date, note, new Date().toISOString()).lastInsertRowid);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transfer',
        entityId: newId,
        action: 'CREATE',
        afterObj: { amount_php: amount, tx_date: date },
        note: `${from.name} to ${to.name}`
      });
      return newId;
    });
    sendJson(ctx.res, 201, { id });
  });

  router.add('DELETE', '/api/owner/finances/transfers/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const transfer = ctx.db.prepare('SELECT * FROM wallet_transfers WHERE id = ? AND owner_id = ? AND sub_account_id IS ?')
      .get(Number(ctx.params.id), ctx.user.id, ctx.user.account_id);
    if (!transfer) return sendError(ctx.res, 404, 'Transfer not found.');
    withTransaction(ctx.db, () => {
      ctx.db.prepare('DELETE FROM wallet_transfers WHERE id = ?').run(transfer.id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'transfer',
        entityId: transfer.id,
        action: 'DELETE',
        beforeObj: { amount_php: transfer.amount_php, tx_date: transfer.transfer_date },
        note: 'Transfer undone'
      });
    });
    sendJson(ctx.res, 200, { ok: true });
  });
}
