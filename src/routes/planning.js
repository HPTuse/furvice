import { isBudgetColor, isBudgetImage } from '../../public/budgetLooks.js';
import { isGoalImage } from '../../public/goalLooks.js';
import { requireOwner } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText, isValidIsoDate, roundMoney } from '../validators.js';

function parseCategories(raw) {
  if (!raw) return ['ALL'];
  if (Array.isArray(raw)) {
    const cleaned = raw.map((x) => cleanText(x, 60)).filter(Boolean);
    return cleaned.length > 0 ? cleaned : ['ALL'];
  }
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore
  }
  return ['ALL'];
}

// Picture and card color: null when never chosen, '' for no picture
function readLook(body, isKnownImage) {
  const image = body.image ?? null;
  const color = body.color ?? null;
  if (image !== null && image !== '' && !isKnownImage(image)) {
    return { error: 'Choose a picture from the list, or no picture.' };
  }
  if (color !== null && !isBudgetColor(color)) {
    return { error: 'Choose a card color from the list.' };
  }
  return { image, color };
}

// Who a budget is for. The table and the word used in messages; whole cattery has no list.
const BUDGET_SCOPES = {
  litters: { table: 'litters', word: 'litter' },
  cats: { table: 'cats', word: 'cat' }
};

const parseIds = (json) => {
  try {
    const ids = JSON.parse(json);
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
};

const ownIds = (db, ownerId, scope) => new Set(
  db.prepare(`SELECT id FROM ${BUDGET_SCOPES[scope].table} WHERE owner_id = ?`).all(ownerId).map((r) => r.id)
);

// The chosen cats or litters must be the owner's own
function readBudgetScope(db, ownerId, body, existing) {
  if (body.scope === undefined && body.scope_ids === undefined) {
    return { scope: existing?.scope || 'all', scopeIdsJson: existing?.scope_ids_json || '[]' };
  }
  const scope = body.scope ?? existing?.scope ?? 'all';
  if (scope === 'all') return { scope, scopeIdsJson: '[]' };
  if (!Object.hasOwn(BUDGET_SCOPES, scope)) {
    return { error: 'Choose who the budget is for: Whole Cattery, Litters, or Cats.' };
  }
  const { word } = BUDGET_SCOPES[scope];
  const ids = Array.isArray(body.scope_ids) ? [...new Set(body.scope_ids)] : [];
  if (ids.length === 0) return { error: `Choose at least one ${word}, or choose Whole Cattery.` };
  const own = ownIds(db, ownerId, scope);
  if (!ids.every((id) => own.has(id))) {
    return { error: `One of the chosen ${word}s was not found in your records.`, status: 404 };
  }
  return { scope, scopeIdsJson: JSON.stringify(ids) };
}

// A deleted cat or litter leaves the list. The budget never becomes whole cattery by itself.
function sendableBudget(db, { scope_ids_json: savedIds, ...row }) {
  const own = BUDGET_SCOPES[row.scope] ? ownIds(db, row.owner_id, row.scope) : null;
  return {
    ...row,
    categories: parseCategories(row.categories_json),
    scope_ids: own ? parseIds(savedIds).filter((id) => own.has(id)) : []
  };
}

function readBudgetFields(body) {
  const name = cleanText(body.name, 80);
  const limitPhp = roundMoney(body.limit_php);
  if (!name || !Number.isFinite(limitPhp) || limitPhp <= 0) {
    return { error: 'Budget name and positive limit amount are required.' };
  }
  const look = readLook(body, isBudgetImage);
  if (look.error) return look;
  return {
    values: {
      name,
      limitPhp,
      period: body.period === 'Weekly' ? 'Weekly' : 'Monthly',
      categories: parseCategories(body.categories),
      ...look
    }
  };
}

function readGoalFields(body) {
  const name = cleanText(body.name, 80);
  const targetPhp = roundMoney(body.target_php);
  const targetDate = body.target_date ? cleanText(body.target_date, 20) : null;
  if (!name || !Number.isFinite(targetPhp) || targetPhp <= 0) {
    return { error: 'Goal name and positive target amount are required.' };
  }
  if (targetDate && !isValidIsoDate(targetDate)) {
    return { error: 'Invalid target date.' };
  }
  const look = readLook(body, isGoalImage);
  if (look.error) return look;
  return {
    values: {
      name,
      targetPhp,
      targetDate,
      categories: parseCategories(body.categories),
      manualSaved: Number.isFinite(Number(body.manual_saved_php)) ? roundMoney(Math.max(0, Number(body.manual_saved_php))) : 0,
      notes: cleanText(body.notes, 240),
      ...look
    }
  };
}

function ensureDemoPlanningSeeds(db, user) {
  if (!user || user.username !== 'hannah') return;
  const now = new Date().toISOString();

  const bCount = db.prepare('SELECT COUNT(*) AS c FROM owner_budgets WHERE owner_id = ?').get(user.id).c;
  if (bCount === 0) {
    const insB = db.prepare(`
      INSERT INTO owner_budgets (owner_id, name, categories_json, limit_php, period, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insB.run(user.id, 'Cat Food', JSON.stringify(['Food - Wet', 'Food - Dry', 'Food - Treats']), 6500, 'Monthly', now);
    insB.run(user.id, 'Vet Care', JSON.stringify(['Vet Care']), 6000, 'Monthly', now);
    insB.run(user.id, 'Litter & Cleaning', JSON.stringify(['Potty Litter', 'Cleaning']), 4000, 'Monthly', now);
  }

  const gCount = db.prepare('SELECT COUNT(*) AS c FROM owner_goals WHERE owner_id = ?').get(user.id).c;
  if (gCount === 0) {
    const insG = db.prepare(`
      INSERT INTO owner_goals (owner_id, name, target_php, target_date, categories_json, manual_saved_php, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insG.run(user.id, 'Vet Emergency Fund', 40000, '2027-05-27', JSON.stringify(['Reservation Fee', 'Full Payment']), 5500, 'Reserve buffer for emergency diagnostics & surgery', now);
    insG.run(user.id, 'Bigger Playpen & Grooming Table', 9000, '2027-03-01', JSON.stringify(['Installment', 'Stud Fee']), 4000, 'Expand nursery enclosure for upcoming litter', now);
  }

  const rCount = db.prepare('SELECT COUNT(*) AS c FROM custom_reminders WHERE owner_id = ?').get(user.id).c;
  if (rCount === 0) {
    const insR = db.prepare(`
      INSERT INTO custom_reminders (owner_id, reminder_date, icon_type, title, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    insR.run(user.id, '2026-12-28', 'payment', 'Balance Follow-up — Matcha', 'Remaining reservation balance before handover', now);
    insR.run(user.id, '2026-12-29', 'vaccine', '4-in-1 Core Vaccine — Bean', 'Dr. Santos Vet Clinic · 2:00 PM', now);
    insR.run(user.id, '2026-12-30', 'deworming', 'Deworming Dose — Mochi & Matcha', '2nd dose Pyrantel suspension', now);
    insR.run(user.id, '2026-12-31', 'others', 'Potty Litter & Wet Food Restock', 'Order 3 bags tofu litter + 24 cans wet food', now);
    insR.run(user.id, '2027-01-02', 'vet', 'Annual Wellness Check — Nori', 'Weight & booster review', now);
    insR.run(user.id, '2027-01-03', 'meetup', 'Buyer Meet-up — Joana Reyes', 'BGC High Street handover · 3:30 PM', now);
  }
}

function readReminder(body) {
  const reminder = {
    date: cleanText(body.reminder_date, 20),
    time: cleanText(body.reminder_time, 5),
    iconType: cleanText(body.icon_type, 32) || 'others',
    title: cleanText(body.title, 120),
    notes: cleanText(body.notes, 240)
  };
  if (!isValidIsoDate(reminder.date) || !reminder.title) return { error: 'Valid date and reminder title are required.' };
  if (reminder.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminder.time)) return { error: 'The time must look like 14:30, or be left blank.' };
  return { reminder };
}

export function registerPlanningRoutes(router) {
  // ---- BUDGETS ----
  router.add('GET', '/api/owner/budgets', async (ctx) => {
    if (!requireOwner(ctx)) return;
    ensureDemoPlanningSeeds(ctx.db, ctx.user);
    const rows = ctx.db.prepare(`
      SELECT * FROM owner_budgets WHERE owner_id = ? ORDER BY id DESC
    `).all(ctx.user.id);
    sendJson(ctx.res, 200, {
      budgets: rows.map((b) => sendableBudget(ctx.db, b))
    });
  });

  router.add('POST', '/api/owner/budgets', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const { error, values } = readBudgetFields(body);
    if (error) return sendError(ctx.res, 400, error);
    const who = readBudgetScope(ctx.db, ctx.user.id, body);
    if (who.error) return sendError(ctx.res, who.status || 400, who.error);

    const res = ctx.db.prepare(`
      INSERT INTO owner_budgets (owner_id, name, categories_json, limit_php, period, image, color, scope, scope_ids_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ctx.user.id, values.name, JSON.stringify(values.categories), values.limitPhp, values.period,
      values.image, values.color, who.scope, who.scopeIdsJson, new Date().toISOString()
    );

    const row = ctx.db.prepare('SELECT * FROM owner_budgets WHERE id = ?').get(res.lastInsertRowid);
    sendJson(ctx.res, 201, { budget: sendableBudget(ctx.db, row) });
  });

  router.add('PATCH', '/api/owner/budgets/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const existing = ctx.db.prepare('SELECT * FROM owner_budgets WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Budget not found.');
    const body = await readJsonBody(ctx.req);
    const { error, values } = readBudgetFields({
      ...existing,
      categories: parseCategories(existing.categories_json),
      ...body
    });
    if (error) return sendError(ctx.res, 400, error);
    const who = readBudgetScope(ctx.db, ctx.user.id, body, existing);
    if (who.error) return sendError(ctx.res, who.status || 400, who.error);

    ctx.db.prepare(`
      UPDATE owner_budgets
      SET name = ?, categories_json = ?, limit_php = ?, period = ?, image = ?, color = ?, scope = ?, scope_ids_json = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      values.name, JSON.stringify(values.categories), values.limitPhp, values.period,
      values.image, values.color, who.scope, who.scopeIdsJson, id, ctx.user.id
    );
    const row = ctx.db.prepare('SELECT * FROM owner_budgets WHERE id = ?').get(id);
    sendJson(ctx.res, 200, { budget: sendableBudget(ctx.db, row) });
  });

  router.add('DELETE', '/api/owner/budgets/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    ctx.db.prepare('DELETE FROM owner_budgets WHERE id = ? AND owner_id = ?').run(id, ctx.user.id);
    sendJson(ctx.res, 200, { ok: true });
  });

  // ---- GOALS ----
  router.add('GET', '/api/owner/goals', async (ctx) => {
    if (!requireOwner(ctx)) return;
    ensureDemoPlanningSeeds(ctx.db, ctx.user);
    const rows = ctx.db.prepare(`
      SELECT * FROM owner_goals WHERE owner_id = ? ORDER BY id DESC
    `).all(ctx.user.id);
    sendJson(ctx.res, 200, {
      goals: rows.map((g) => ({ ...g, categories: parseCategories(g.categories_json) }))
    });
  });

  router.add('POST', '/api/owner/goals', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const { error, values } = readGoalFields(body);
    if (error) return sendError(ctx.res, 400, error);

    const res = ctx.db.prepare(`
      INSERT INTO owner_goals (owner_id, name, target_php, target_date, categories_json, manual_saved_php, notes, image, color, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ctx.user.id, values.name, values.targetPhp, values.targetDate, JSON.stringify(values.categories),
      values.manualSaved, values.notes, values.image, values.color, new Date().toISOString()
    );

    const row = ctx.db.prepare('SELECT * FROM owner_goals WHERE id = ?').get(res.lastInsertRowid);
    sendJson(ctx.res, 201, { goal: { ...row, categories: parseCategories(row.categories_json) } });
  });

  router.add('PATCH', '/api/owner/goals/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const existing = ctx.db.prepare('SELECT * FROM owner_goals WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Goal not found.');
    const body = await readJsonBody(ctx.req);
    const { error, values } = readGoalFields({
      ...existing,
      categories: parseCategories(existing.categories_json),
      ...body
    });
    if (error) return sendError(ctx.res, 400, error);

    ctx.db.prepare(`
      UPDATE owner_goals
      SET name = ?, target_php = ?, target_date = ?, categories_json = ?, manual_saved_php = ?, notes = ?, image = ?, color = ?
      WHERE id = ? AND owner_id = ?
    `).run(
      values.name, values.targetPhp, values.targetDate, JSON.stringify(values.categories),
      values.manualSaved, values.notes, values.image, values.color, id, ctx.user.id
    );
    const row = ctx.db.prepare('SELECT * FROM owner_goals WHERE id = ?').get(id);
    sendJson(ctx.res, 200, { goal: { ...row, categories: parseCategories(row.categories_json) } });
  });

  router.add('PATCH', '/api/owner/goals/:id/contribute', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    const body = await readJsonBody(ctx.req);
    const addPhp = roundMoney(body.amount_php);
    if (!Number.isFinite(addPhp) || addPhp <= 0) {
      return sendError(ctx.res, 400, 'Contribution amount must be positive.');
    }
    const existing = ctx.db.prepare('SELECT * FROM owner_goals WHERE id = ? AND owner_id = ?').get(id, ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Goal not found.');
    const nextSaved = roundMoney((existing.manual_saved_php || 0) + addPhp);
    ctx.db.prepare('UPDATE owner_goals SET manual_saved_php = ? WHERE id = ? AND owner_id = ?').run(nextSaved, id, ctx.user.id);
    const row = ctx.db.prepare('SELECT * FROM owner_goals WHERE id = ?').get(id);
    sendJson(ctx.res, 200, { goal: { ...row, categories: parseCategories(row.categories_json) } });
  });

  router.add('DELETE', '/api/owner/goals/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    ctx.db.prepare('DELETE FROM owner_goals WHERE id = ? AND owner_id = ?').run(id, ctx.user.id);
    sendJson(ctx.res, 200, { ok: true });
  });

  // ---- CUSTOM CALENDAR REMINDERS ----
  router.add('GET', '/api/owner/custom-reminders', async (ctx) => {
    if (!requireOwner(ctx)) return;
    ensureDemoPlanningSeeds(ctx.db, ctx.user);
    const rows = ctx.db.prepare(`
      SELECT * FROM custom_reminders WHERE owner_id = ? ORDER BY reminder_date ASC, id ASC
    `).all(ctx.user.id);
    sendJson(ctx.res, 200, { reminders: rows });
  });

  router.add('POST', '/api/owner/custom-reminders', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { error, reminder: r } = readReminder(await readJsonBody(ctx.req));
    if (error) return sendError(ctx.res, 400, error);

    const res = ctx.db.prepare(`
      INSERT INTO custom_reminders (owner_id, reminder_date, reminder_time, icon_type, title, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(ctx.user.id, r.date, r.time, r.iconType, r.title, r.notes, new Date().toISOString());

    const row = ctx.db.prepare('SELECT * FROM custom_reminders WHERE id = ?').get(res.lastInsertRowid);
    sendJson(ctx.res, 201, { reminder: row });
  });

  router.add('PATCH', '/api/owner/custom-reminders/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const find = ctx.db.prepare('SELECT * FROM custom_reminders WHERE id = ? AND owner_id = ?');
    const existing = find.get(Number(ctx.params.id), ctx.user.id);
    if (!existing) return sendError(ctx.res, 404, 'Reminder not found.');
    const { error, reminder: r } = readReminder({ ...existing, ...await readJsonBody(ctx.req) });
    if (error) return sendError(ctx.res, 400, error);

    ctx.db.prepare(`
      UPDATE custom_reminders SET reminder_date = ?, reminder_time = ?, icon_type = ?, title = ?, notes = ? WHERE id = ?
    `).run(r.date, r.time, r.iconType, r.title, r.notes, existing.id);
    sendJson(ctx.res, 200, { reminder: find.get(existing.id, ctx.user.id) });
  });

  router.add('DELETE', '/api/owner/custom-reminders/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    ctx.db.prepare('DELETE FROM custom_reminders WHERE id = ? AND owner_id = ?').run(id, ctx.user.id);
    sendJson(ctx.res, 200, { ok: true });
  });
}
