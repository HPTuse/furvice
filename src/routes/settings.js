import { requireAuth, requireOwner } from '../auth.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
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
        display_name = ?, rehoming_min_days = ?, strict_rehoming_age = ?,
        food_refill_days = ?, litter_refill_days = ?,
        pickup_area_note = ?, contact_messenger = ?, contact_phone = ?
      WHERE id = ?
    `).run(
      displayName,
      rehomingMinDays,
      strictRehomingAge,
      foodRefillDays,
      litterRefillDays,
      pickupAreaNote,
      contactMessenger,
      contactPhone,
      ctx.user.id
    );

    const updated = ctx.db.prepare(`
      SELECT id, username, display_name, cattery_name, role, is_active,
             rehoming_min_days, strict_rehoming_age, food_refill_days, litter_refill_days,
             pickup_area_note, contact_messenger, contact_phone, created_at
      FROM users WHERE id = ?
    `).get(ctx.user.id);

    sendJson(ctx.res, 200, { settings: updated });
  });

  router.add('PATCH', '/api/terms', async (ctx) => {
    if (!requireAuth(ctx)) return;
    const existing = ctx.db.prepare('SELECT * FROM cattery_terms WHERE id = 1').get();
    if (!existing) return sendError(ctx.res, 404, 'Terms record missing.');

    const body = await readJsonBody(ctx.req);
    const fields = {
      meetup_hours: body.meetup_hours !== undefined ? cleanText(body.meetup_hours, 200) : existing.meetup_hours,
      meetup_days: body.meetup_days !== undefined ? cleanText(body.meetup_days, 200) : existing.meetup_days,
      service_areas: body.service_areas !== undefined ? cleanText(body.service_areas, 400) : existing.service_areas,
      delivery_fee_notes: body.delivery_fee_notes !== undefined ? cleanText(body.delivery_fee_notes, 400) : existing.delivery_fee_notes,
      rescheduling_policy: body.rescheduling_policy !== undefined ? cleanText(body.rescheduling_policy, 500) : existing.rescheduling_policy,
      handover_checklist: body.handover_checklist !== undefined ? cleanText(body.handover_checklist, 500) : existing.handover_checklist,
      off_platform_contact: body.off_platform_contact !== undefined ? cleanText(body.off_platform_contact, 240) : existing.off_platform_contact
    };

    for (const [k, val] of Object.entries(fields)) {
      if (!val) return sendError(ctx.res, 400, `Field ${k} cannot be empty.`);
    }

    ctx.db.prepare(`
      UPDATE cattery_terms SET
        meetup_hours = ?, meetup_days = ?, service_areas = ?, delivery_fee_notes = ?,
        rescheduling_policy = ?, handover_checklist = ?, off_platform_contact = ?,
        updated_by = ?, updated_at = ?
      WHERE id = 1
    `).run(
      fields.meetup_hours,
      fields.meetup_days,
      fields.service_areas,
      fields.delivery_fee_notes,
      fields.rescheduling_policy,
      fields.handover_checklist,
      fields.off_platform_contact,
      ctx.user.id,
      new Date().toISOString()
    );

    const updated = ctx.db.prepare('SELECT * FROM cattery_terms WHERE id = 1').get();
    sendJson(ctx.res, 200, { terms: updated });
  });
}
