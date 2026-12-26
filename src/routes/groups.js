import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText } from '../validators.js';

export function loadGroupMembers(db, groupId) {
  return db.prepare(`
    SELECT c.id, c.name, c.status, c.breed_name, c.photo_path
    FROM cat_group_members m
    JOIN cats c ON c.id = m.cat_id
    WHERE m.group_id = ?
    ORDER BY c.id ASC
  `).all(groupId);
}

// Returns { ids } or { error, status }. Every cat must belong to the owner.
function parseCatIds(db, ownerId, raw) {
  if (!Array.isArray(raw)) return { error: 'Cats must be sent as a list.', status: 400 };
  const ids = [...new Set(raw.map(Number))];
  const ownsCat = db.prepare('SELECT 1 FROM cats WHERE id = ? AND owner_id = ?');
  for (const id of ids) {
    if (!Number.isInteger(id) || !ownsCat.get(id, ownerId)) {
      return { error: 'One or more selected cats were not found in your records.', status: 404 };
    }
  }
  return { ids };
}

function replaceMembers(db, groupId, catIds) {
  db.prepare('DELETE FROM cat_group_members WHERE group_id = ?').run(groupId);
  const stmt = db.prepare('INSERT INTO cat_group_members (group_id, cat_id) VALUES (?, ?)');
  for (const catId of catIds) stmt.run(groupId, catId);
}

export function registerGroupRoutes(router) {
  const findGroup = (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return null;
    return ctx.db.prepare('SELECT * FROM cat_groups WHERE id = ? AND owner_id = ?').get(id, ctx.user.id) || null;
  };

  router.add('GET', '/api/owner/groups', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const groups = ctx.db.prepare('SELECT * FROM cat_groups WHERE owner_id = ? ORDER BY id ASC').all(ctx.user.id);
    sendJson(ctx.res, 200, {
      groups: groups.map((g) => ({ ...g, cats: loadGroupMembers(ctx.db, g.id) }))
    });
  });

  router.add('POST', '/api/owner/groups', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const groupName = cleanText(body.group_name, 100);
    if (!groupName) return sendError(ctx.res, 400, 'Group name is required.');

    const members = parseCatIds(ctx.db, ctx.user.id, body.cat_ids ?? []);
    if (members.error) return sendError(ctx.res, members.status, members.error);

    const groupId = withTransaction(ctx.db, () => {
      const res = ctx.db.prepare(`
        INSERT INTO cat_groups (owner_id, group_name, notes, created_at) VALUES (?, ?, ?, ?)
      `).run(ctx.user.id, groupName, cleanText(body.notes, 500), new Date().toISOString());
      const id = Number(res.lastInsertRowid);
      replaceMembers(ctx.db, id, members.ids);
      return id;
    });

    const group = ctx.db.prepare('SELECT * FROM cat_groups WHERE id = ?').get(groupId);
    sendJson(ctx.res, 201, { group: { ...group, cats: loadGroupMembers(ctx.db, groupId) } });
  });

  router.add('PATCH', '/api/owner/groups/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const existing = findGroup(ctx);
    if (!existing) return sendError(ctx.res, 404, 'Group not found.');

    const body = await readJsonBody(ctx.req);
    const groupName = body.group_name !== undefined ? cleanText(body.group_name, 100) : existing.group_name;
    const notes = body.notes !== undefined ? cleanText(body.notes, 500) : existing.notes;
    if (!groupName) return sendError(ctx.res, 400, 'Group name is required.');

    let members = null;
    if (body.cat_ids !== undefined) {
      members = parseCatIds(ctx.db, ctx.user.id, body.cat_ids);
      if (members.error) return sendError(ctx.res, members.status, members.error);
    }

    withTransaction(ctx.db, () => {
      ctx.db.prepare('UPDATE cat_groups SET group_name = ?, notes = ? WHERE id = ?').run(groupName, notes, existing.id);
      if (members) replaceMembers(ctx.db, existing.id, members.ids);
      logAudit(ctx.db, {
        ownerId: ctx.user.id,
        entityType: 'group',
        entityId: existing.id,
        action: 'UPDATE',
        beforeObj: { name: existing.group_name, notes: existing.notes },
        afterObj: { name: groupName, notes }
      });
    });

    const group = ctx.db.prepare('SELECT * FROM cat_groups WHERE id = ?').get(existing.id);
    sendJson(ctx.res, 200, { group: { ...group, cats: loadGroupMembers(ctx.db, existing.id) } });
  });

  // Deleting a group never deletes cats, and past expenses keep their split.
  router.add('DELETE', '/api/owner/groups/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const existing = findGroup(ctx);
    if (!existing) return sendError(ctx.res, 404, 'Group not found.');

    ctx.db.prepare('DELETE FROM cat_groups WHERE id = ?').run(existing.id);
    logAudit(ctx.db, {
      ownerId: ctx.user.id,
      entityType: 'group',
      entityId: existing.id,
      action: 'DELETE',
      beforeObj: { name: existing.group_name, notes: existing.notes }
    });
    sendJson(ctx.res, 200, { ok: true });
  });
}
