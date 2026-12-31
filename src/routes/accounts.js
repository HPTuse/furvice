import { requireOwner, setSessionAccount } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { MAX_UPLOAD_BODY_BYTES, deleteUploadedImage, saveUploadedImage } from '../uploads.js';
import { cleanText } from '../validators.js';

// The main account comes first. Its id is null, like the empty
// sub_account_id on everything that belongs to it.
export function listAccounts(db, user) {
  const subs = db.prepare('SELECT id, name, photo_path FROM sub_accounts WHERE owner_id = ? ORDER BY id ASC').all(user.id);
  return [{ id: null, name: user.display_name, photo_path: null }, ...subs]
    .map((a) => ({ ...a, is_main: a.id === null, is_current: a.id === user.account_id }));
}

const ownAccount = (ctx, id) => ctx.db.prepare('SELECT * FROM sub_accounts WHERE id = ? AND owner_id = ?')
  .get(Number(id), ctx.user.id);

function readName(ctx, body, currentId = undefined) {
  const name = cleanText(body.name, 40);
  if (!name) return { error: 'Please give the account a name.' };
  const twin = listAccounts(ctx.db, ctx.user).find((a) => a.id !== currentId && a.name.toLowerCase() === name.toLowerCase());
  return twin ? { error: `You already have an account named "${twin.name}".` } : { name };
}

export function registerAccountRoutes(router) {
  router.add('GET', '/api/owner/accounts', async (ctx) => {
    if (!requireOwner(ctx)) return;
    sendJson(ctx.res, 200, { accounts: listAccounts(ctx.db, ctx.user) });
  });

  router.add('POST', '/api/owner/accounts', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req, MAX_UPLOAD_BODY_BYTES);
    const { name, error } = readName(ctx, body);
    if (error) return sendError(ctx.res, 400, error);
    const photo = body.photo ? saveUploadedImage(ctx.uploadsDir, body.photo) : { url: null };
    if (photo.error) return sendError(ctx.res, photo.status, photo.error);

    const id = withTransaction(ctx.db, () => {
      const newId = Number(ctx.db.prepare('INSERT INTO sub_accounts (owner_id, name, photo_path, created_at) VALUES (?, ?, ?, ?)')
        .run(ctx.user.id, name, photo.url, new Date().toISOString()).lastInsertRowid);
      logAudit(ctx.db, { ownerId: ctx.user.id, entityType: 'account', entityId: newId, action: 'CREATE', afterObj: { name }, note: `Added account "${name}"` });
      return newId;
    });
    sendJson(ctx.res, 201, { id });
  });

  // Start using one of the owner's own accounts
  router.add('POST', '/api/owner/accounts/use', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { account_id: id } = await readJsonBody(ctx.req);
    if (id !== null && !ownAccount(ctx, id)) return sendError(ctx.res, 404, 'Account not found.');
    setSessionAccount(ctx.db, ctx.req, id === null ? null : Number(id));
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('PATCH', '/api/owner/accounts/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const account = ownAccount(ctx, ctx.params.id);
    if (!account) return sendError(ctx.res, 404, 'Account not found.');
    const body = await readJsonBody(ctx.req, MAX_UPLOAD_BODY_BYTES);
    const { name, error } = readName(ctx, body, account.id);
    if (error) return sendError(ctx.res, 400, error);
    let photoPath = body.remove_photo ? null : account.photo_path;
    if (body.photo) {
      const photo = saveUploadedImage(ctx.uploadsDir, body.photo);
      if (photo.error) return sendError(ctx.res, photo.status, photo.error);
      photoPath = photo.url;
    }

    withTransaction(ctx.db, () => {
      ctx.db.prepare('UPDATE sub_accounts SET name = ?, photo_path = ? WHERE id = ?').run(name, photoPath, account.id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id, entityType: 'account', entityId: account.id, action: 'UPDATE', beforeObj: { name: account.name }, afterObj: { name }
      });
    });
    if (photoPath !== account.photo_path) deleteUploadedImage(ctx.uploadsDir, account.photo_path);
    sendJson(ctx.res, 200, { ok: true });
  });

  router.add('DELETE', '/api/owner/accounts/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const account = ownAccount(ctx, ctx.params.id);
    if (!account) return sendError(ctx.res, 404, 'Account not found.');
    const used = ctx.db.prepare('SELECT 1 FROM transactions WHERE sub_account_id = ? LIMIT 1').get(account.id)
      || ctx.db.prepare('SELECT 1 FROM wallet_transfers WHERE sub_account_id = ? LIMIT 1').get(account.id);
    if (used) return sendError(ctx.res, 409, `${account.name} already has money records, so this account cannot be removed.`);

    withTransaction(ctx.db, () => {
      ctx.db.prepare('DELETE FROM owner_wallets WHERE sub_account_id = ?').run(account.id);
      // Anyone using it right now goes back to the main account
      ctx.db.prepare('DELETE FROM sub_accounts WHERE id = ?').run(account.id);
      logAudit(ctx.db, {
        ownerId: ctx.user.id, entityType: 'account', entityId: account.id, action: 'DELETE', beforeObj: { name: account.name }, note: `Removed account "${account.name}"`
      });
    });
    deleteUploadedImage(ctx.uploadsDir, account.photo_path);
    sendJson(ctx.res, 200, { ok: true });
  });
}
