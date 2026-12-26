import { getUserById, requireAuth, requireOwner } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { TERM_FIELDS, getTermsRow } from '../terms.js';
import { cleanText } from '../validators.js';

export function registerSettingRoutes(router) {
  router.add('GET', '/api/owner/settings', async (ctx) => {
    if (!requireOwner(ctx)) return;
    sendJson(ctx.res, 200, { settings: ctx.user });
  });

  router.add('PATCH', '/api/owner/settings', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);

    if (body.role !== undefined && body.role !== ctx.user.role) {
      return sendError(ctx.res, 403, 'Users cannot change their own role.');
    }

    const displayName = body.display_name !== undefined ? cleanText(body.display_name, 100) : ctx.user.display_name;
    if (!displayName) return sendError(ctx.res, 400, 'Display name cannot be blank.');
    const catteryName = body.cattery_name !== undefined ? cleanText(body.cattery_name, 100) : ctx.user.cattery_name;
    if (!catteryName) return sendError(ctx.res, 400, 'Cattery name cannot be blank.');

    const rehomingMinDays = body.rehoming_min_days !== undefined ? Number(body.rehoming_min_days) : ctx.user.rehoming_min_days;
    const foodRefillDays = body.food_refill_days !== undefined ? Number(body.food_refill_days) : ctx.user.food_refill_days;
    const litterRefillDays = body.litter_refill_days !== undefined ? Number(body.litter_refill_days) : ctx.user.litter_refill_days;

    if (!Number.isInteger(rehomingMinDays) || rehomingMinDays < 30 || rehomingMinDays > 365) {
      return sendError(ctx.res, 400, 'Minimum rehoming age must be between 30 and 365 days.');
    }
    if (!Number.isInteger(foodRefillDays) || foodRefillDays < 1 || foodRefillDays > 180) {
      return sendError(ctx.res, 400, 'Food refill interval must be between 1 and 180 days.');
    }
    if (!Number.isInteger(litterRefillDays) || litterRefillDays < 1 || litterRefillDays > 180) {
      return sendError(ctx.res, 400, 'Potty litter refill interval must be between 1 and 180 days.');
    }

    const strictRehomingAge = body.strict_rehoming_age !== undefined
      ? (body.strict_rehoming_age ? 1 : 0)
      : ctx.user.strict_rehoming_age;
    const pickupAreaNote = body.pickup_area_note !== undefined ? cleanText(body.pickup_area_note, 160) : ctx.user.pickup_area_note;
    const contactMessenger = body.contact_messenger !== undefined ? cleanText(body.contact_messenger, 160) : ctx.user.contact_messenger;
    const contactPhone = body.contact_phone !== undefined ? cleanText(body.contact_phone, 64) : ctx.user.contact_phone;

    ctx.db.prepare(`
      UPDATE users SET
        display_name = ?, cattery_name = ?, rehoming_min_days = ?, strict_rehoming_age = ?,
        food_refill_days = ?, litter_refill_days = ?,
        pickup_area_note = ?, contact_messenger = ?, contact_phone = ?
      WHERE id = ?
    `).run(
      displayName,
      catteryName,
      rehomingMinDays,
      strictRehomingAge,
      foodRefillDays,
      litterRefillDays,
      pickupAreaNote,
      contactMessenger,
      contactPhone,
      ctx.user.id
    );

    sendJson(ctx.res, 200, { settings: getUserById(ctx.db, ctx.user.id) });
  });

  router.add('PATCH', '/api/terms', async (ctx) => {
    if (!requireAuth(ctx)) return;
    if (ctx.user.role === 'visitor') return sendError(ctx.res, 403, 'Visitors cannot change meetup terms.');
    const existing = getTermsRow(ctx.db, ctx.user.role === 'owner' ? ctx.user.id : null);
    if (!existing) return sendError(ctx.res, 404, 'Terms record missing.');

    const body = await readJsonBody(ctx.req);
    const values = [];
    for (const field of TERM_FIELDS) {
      const val = body[field] !== undefined ? cleanText(body[field], 500) : existing[field];
      if (body[field] !== undefined && !val) return sendError(ctx.res, 400, `Field ${field} cannot be empty.`);
      values.push(val);
    }

    ctx.db.prepare(`
      UPDATE cattery_terms SET ${TERM_FIELDS.map((f) => `${f} = ?`).join(', ')}, updated_by = ?, updated_at = ?
      WHERE id = ?
    `).run(...values, ctx.user.id, new Date().toISOString(), existing.id);

    const updated = ctx.db.prepare('SELECT * FROM cattery_terms WHERE id = ?').get(existing.id);
    sendJson(ctx.res, 200, { terms: updated });
  });
}
