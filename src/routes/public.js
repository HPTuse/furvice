import { requireOwner } from '../auth.js';
import { sendError, sendJson } from '../http.js';
import { VALID_CAT_STATUSES, cleanText, computeAge, todayIso } from '../validators.js';

// For the owner's own filters. Cards for visitors leave a missing breed out.
const BREED = "LOWER(COALESCE(b.name, 'Unassigned'))";

function mapSanitizedCat(row, refToday, { includeShareMeta = false } = {}) {
  const age = computeAge(row.birth_date, refToday);
  const out = {
    id: row.id,
    cat_code: row.cat_code,
    name: row.name,
    breed_name: row.breed_name,
    color: row.color,
    sex: row.sex,
    birth_date: row.birth_date,
    age_days: age.days,
    age_label: age.label,
    status: row.status,
    litter_name: row.litter_name || '',
    mother_label: row.mother_label || 'Unknown',
    father_label: row.father_label || 'Unknown',
    pedigree_info: row.pedigree_info,
    personality: row.personality,
    vaccination_summary: row.vaccination_summary,
    deworming_summary: row.deworming_summary,
    diet: row.diet,
    registration_papers: row.registration_papers,
    photo_path: row.photo_path,
    icon: row.icon,
    placeholder_label: row.placeholder_label,
    owner_display_name: row.owner_display_name,
    cattery_name: row.cattery_name,
    pickup_area_note: row.pickup_area_note,
    contact_messenger: row.contact_messenger,
    contact_phone: row.contact_phone,
    rehoming_min_days: row.rehoming_min_days,
    release_ready: age.days >= row.rehoming_min_days
    // price_php and medical_notes are strictly NEVER exposed
  };
  if (includeShareMeta) {
    out.share_token = row.share_token || null;
    out.share_enabled = row.share_enabled === 1 ? 1 : 0;
    out.shared_at = row.shared_at || null;
  }
  return out;
}

export function registerPublicRoutes(router) {
  // Owner-only catalog (buyers may no longer browse a public catalog)
  router.add('GET', '/api/public/kittens', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const statusParam = cleanText(ctx.query.get('status'), 32) || 'active';
    const breedParam = cleanText(ctx.query.get('breed'), 64).toLowerCase();
    const sexParam = cleanText(ctx.query.get('sex'), 16);
    const searchParam = cleanText(ctx.query.get('q'), 80).toLowerCase();

    const conditions = ['c.owner_id = ?', 'u.is_active = 1'];
    const args = [ctx.user.id];

    if (statusParam === 'active') {
      conditions.push("c.status IN ('Available', 'Reserved')");
    } else if (VALID_CAT_STATUSES.includes(statusParam)) {
      conditions.push('c.status = ?');
      args.push(statusParam);
    } else if (statusParam !== 'all') {
      return sendError(ctx.res, 400, 'Invalid status filter.');
    }

    if (breedParam && breedParam !== 'all') {
      conditions.push(`${BREED} = ?`);
      args.push(breedParam);
    }

    if (sexParam && (sexParam === 'Male' || sexParam === 'Female')) {
      conditions.push('c.sex = ?');
      args.push(sexParam);
    }

    if (searchParam) {
      conditions.push(`(LOWER(c.name) LIKE ? OR ${BREED} LIKE ? OR LOWER(c.color) LIKE ? OR LOWER(c.cat_code) LIKE ?)`);
      const like = `%${searchParam}%`;
      args.push(like, like, like, like);
    }

    const rows = ctx.db.prepare(`
      SELECT
        c.id, c.cat_code, c.name, c.color, c.sex, c.birth_date, c.status,
        c.mother_label, c.father_label, c.pedigree_info, c.personality,
        c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers,
        c.photo_path, c.icon, c.placeholder_label, c.share_token, c.share_enabled, c.shared_at,
        b.name AS breed_name,
        l.litter_name AS litter_name,
        u.display_name AS owner_display_name, u.cattery_name, u.pickup_area_note,
        u.contact_messenger, u.contact_phone, u.rehoming_min_days
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      JOIN users u ON u.id = c.owner_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY
        CASE c.status WHEN 'Available' THEN 0 WHEN 'Reserved' THEN 1 WHEN 'Rehomed' THEN 2 WHEN 'Adult' THEN 3 ELSE 4 END,
        c.birth_date DESC, c.id DESC
    `).all(...args);

    const refToday = todayIso();
    sendJson(ctx.res, 200, {
      kittens: rows.map((r) => mapSanitizedCat(r, refToday, { includeShareMeta: true }))
    });
  });

  // Owner-only single kitten catalog preview
  router.add('GET', '/api/public/kittens/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid kitten ID.');

    const row = ctx.db.prepare(`
      SELECT
        c.id, c.cat_code, c.name, c.color, c.sex, c.birth_date, c.status,
        c.mother_label, c.father_label, c.pedigree_info, c.personality,
        c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers,
        c.photo_path, c.icon, c.placeholder_label, c.share_token, c.share_enabled, c.shared_at,
        b.name AS breed_name,
        l.litter_name AS litter_name,
        u.display_name AS owner_display_name, u.cattery_name, u.pickup_area_note,
        u.contact_messenger, u.contact_phone, u.rehoming_min_days
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      JOIN users u ON u.id = c.owner_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE c.id = ? AND c.owner_id = ? AND u.is_active = 1
    `).get(id, ctx.user.id);

    if (!row) return sendError(ctx.res, 404, 'Cat profile not found.');

    const health = ctx.db.prepare(`
      SELECT log_type, title, administered_date
      FROM health_logs
      WHERE cat_id = ? AND log_type IN ('Vaccination', 'Deworming')
      ORDER BY administered_date DESC, id DESC
    `).all(id);

    const terms = ctx.db.prepare('SELECT off_platform_contact FROM cattery_terms WHERE id = 1').get();
    const kitten = mapSanitizedCat(row, todayIso(), { includeShareMeta: true });
    kitten.public_health_timeline = health;
    kitten.fallback_contact = terms ? terms.off_platform_contact : '';

    sendJson(ctx.res, 200, { kitten });
  });

  // Owner-only catalog breed list
  router.add('GET', '/api/public/breeds', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const rows = ctx.db.prepare(`
      SELECT DISTINCT b.name
      FROM breeds b
      WHERE b.owner_id = ?
      ORDER BY LOWER(b.name) ASC
    `).all(ctx.user.id);
    sendJson(ctx.res, 200, { breeds: rows.map((r) => r.name) });
  });

  // Unauthenticated shared collectible card endpoint (single shared cat only, zero prices/medical notes)
  router.add('GET', '/api/shared/card/:token', async (ctx) => {
    const token = cleanText(ctx.params.token, 80).toLowerCase();
    if (!/^[a-f0-9]{16,64}$/.test(token)) {
      return sendError(ctx.res, 404, 'This cat card link is unavailable or has been revoked.');
    }

    const row = ctx.db.prepare(`
      SELECT
        c.id, c.cat_code, c.name, c.color, c.sex, c.birth_date, c.status,
        c.mother_label, c.father_label, c.pedigree_info, c.personality,
        c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers,
        c.photo_path, c.icon, c.placeholder_label,
        b.name AS breed_name,
        l.litter_name AS litter_name,
        u.display_name AS owner_display_name, u.cattery_name, u.pickup_area_note,
        u.contact_messenger, u.contact_phone, u.rehoming_min_days
      FROM cats c
      LEFT JOIN breeds b ON b.id = c.breed_id
      JOIN users u ON u.id = c.owner_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE c.share_token = ? AND c.share_enabled = 1 AND u.is_active = 1
    `).get(token);

    if (!row) {
      return sendError(ctx.res, 404, 'This cat card link is unavailable or has been revoked.');
    }

    const health = ctx.db.prepare(`
      SELECT log_type, title, administered_date
      FROM health_logs
      WHERE cat_id = ? AND log_type IN ('Vaccination', 'Deworming')
      ORDER BY administered_date DESC, id DESC
    `).all(row.id);

    const terms = ctx.db.prepare('SELECT off_platform_contact FROM cattery_terms WHERE id = 1').get();
    const card = mapSanitizedCat(row, todayIso(), { includeShareMeta: false });
    card.public_health_timeline = health;
    card.fallback_contact = terms ? terms.off_platform_contact : '';

    sendJson(ctx.res, 200, { card });
  });

  router.add('GET', '/api/public/terms', async (ctx) => {
    const terms = ctx.db.prepare(`
      SELECT meetup_hours, meetup_days, service_areas, delivery_fee_notes,
             rescheduling_policy, handover_checklist, off_platform_contact, updated_at
      FROM cattery_terms WHERE id = 1
    `).get();
    sendJson(ctx.res, 200, { terms });
  });
}
