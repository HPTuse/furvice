import { sendError, sendJson } from '../http.js';
import { cleanText, computeAge, todayIso } from '../validators.js';

function mapPublicCat(row, refToday) {
  const age = computeAge(row.birth_date, refToday);
  return {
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
    placeholder_label: row.placeholder_label,
    owner_display_name: row.owner_display_name,
    cattery_name: row.cattery_name,
    pickup_area_note: row.pickup_area_note,
    contact_messenger: row.contact_messenger,
    contact_phone: row.contact_phone,
    rehoming_min_days: row.rehoming_min_days,
    release_ready: age.days >= row.rehoming_min_days
    // price_php and medical_notes are strictly NEVER exposed on public routes
  };
}

export function registerPublicRoutes(router) {
  router.add('GET', '/api/public/kittens', async (ctx) => {
    const statusParam = cleanText(ctx.query.get('status'), 32) || 'active';
    const breedParam = cleanText(ctx.query.get('breed'), 64).toLowerCase();
    const sexParam = cleanText(ctx.query.get('sex'), 16);
    const searchParam = cleanText(ctx.query.get('q'), 80).toLowerCase();

    const conditions = ['u.is_active = 1'];
    const args = [];

    if (statusParam === 'active') {
      conditions.push("c.status IN ('Available', 'Reserved')");
    } else if (['Available', 'Reserved', 'Rehomed', 'Adult'].includes(statusParam)) {
      conditions.push('c.status = ?');
      args.push(statusParam);
    } else if (statusParam !== 'all') {
      return sendError(ctx.res, 400, 'Invalid status filter.');
    }

    if (breedParam && breedParam !== 'all') {
      conditions.push('LOWER(b.name) = ?');
      args.push(breedParam);
    }

    if (sexParam && (sexParam === 'Male' || sexParam === 'Female')) {
      conditions.push('c.sex = ?');
      args.push(sexParam);
    }

    if (searchParam) {
      conditions.push('(LOWER(c.name) LIKE ? OR LOWER(b.name) LIKE ? OR LOWER(c.color) LIKE ? OR LOWER(c.cat_code) LIKE ?)');
      const like = `%${searchParam}%`;
      args.push(like, like, like, like);
    }

    const rows = ctx.db.prepare(`
      SELECT
        c.id, c.cat_code, c.name, c.color, c.sex, c.birth_date, c.status,
        c.mother_label, c.father_label, c.pedigree_info, c.personality,
        c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers,
        c.photo_path, c.placeholder_label,
        b.name AS breed_name,
        l.litter_name AS litter_name,
        u.display_name AS owner_display_name, u.cattery_name, u.pickup_area_note,
        u.contact_messenger, u.contact_phone, u.rehoming_min_days
      FROM cats c
      JOIN breeds b ON b.id = c.breed_id
      JOIN users u ON u.id = c.owner_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY
        CASE c.status WHEN 'Available' THEN 0 WHEN 'Reserved' THEN 1 WHEN 'Rehomed' THEN 2 ELSE 3 END,
        c.birth_date DESC, c.id DESC
    `).all(...args);

    const refToday = todayIso();
    sendJson(ctx.res, 200, {
      kittens: rows.map((r) => mapPublicCat(r, refToday))
    });
  });

  router.add('GET', '/api/public/kittens/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) return sendError(ctx.res, 400, 'Invalid kitten ID.');

    const row = ctx.db.prepare(`
      SELECT
        c.id, c.cat_code, c.name, c.color, c.sex, c.birth_date, c.status,
        c.mother_label, c.father_label, c.pedigree_info, c.personality,
        c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers,
        c.photo_path, c.placeholder_label,
        b.name AS breed_name,
        l.litter_name AS litter_name,
        u.display_name AS owner_display_name, u.cattery_name, u.pickup_area_note,
        u.contact_messenger, u.contact_phone, u.rehoming_min_days
      FROM cats c
      JOIN breeds b ON b.id = c.breed_id
      JOIN users u ON u.id = c.owner_id
      LEFT JOIN litters l ON l.id = c.litter_id
      WHERE c.id = ? AND u.is_active = 1
    `).get(id);

    if (!row) return sendError(ctx.res, 404, 'Cat profile not found.');

    const health = ctx.db.prepare(`
      SELECT log_type, title, administered_date
      FROM health_logs
      WHERE cat_id = ? AND log_type IN ('Vaccination', 'Deworming')
      ORDER BY administered_date DESC, id DESC
    `).all(id);

    const terms = ctx.db.prepare('SELECT off_platform_contact FROM cattery_terms WHERE id = 1').get();
    const kitten = mapPublicCat(row, todayIso());
    kitten.public_health_timeline = health;
    kitten.fallback_contact = terms ? terms.off_platform_contact : '';

    sendJson(ctx.res, 200, { kitten });
  });

  router.add('GET', '/api/public/breeds', async (ctx) => {
    const rows = ctx.db.prepare(`
      SELECT DISTINCT b.name
      FROM breeds b
      JOIN users u ON u.id = b.owner_id
      WHERE u.is_active = 1
      ORDER BY LOWER(b.name) ASC
    `).all();
    sendJson(ctx.res, 200, { breeds: rows.map((r) => r.name) });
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
