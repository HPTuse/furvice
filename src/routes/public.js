import { requireOwner } from '../auth.js';
import { sendError, sendJson } from '../http.js';
import { getTermsRow } from '../terms.js';
import { UNKNOWN_FIELD_COLUMNS, cleanText, computeAge, parseUnknownFields, todayIso } from '../validators.js';

const CAT_COLUMNS = `
  c.id, c.owner_id, c.name, c.breed_name, c.color, c.sex, c.birth_date, c.status,
  c.mother_label, c.father_label, c.pedigree_info, c.personality,
  c.vaccination_summary, c.deworming_summary, c.diet, c.registration_papers, c.unknown_fields,
  c.photo_path, c.placeholder_label, c.share_token, c.share_enabled, c.shared_at,
  u.display_name AS owner_display_name, u.cattery_name, u.pickup_area_note,
  u.contact_messenger, u.contact_phone, u.rehoming_min_days
`;

function mapSanitizedCat(row, refToday, { includeShareMeta = false } = {}) {
  const age = computeAge(row.birth_date, refToday);
  const out = {
    id: row.id,
    name: row.name,
    breed_name: row.breed_name,
    color: row.color,
    sex: row.sex,
    birth_date: row.birth_date,
    age_days: age.days,
    age_label: age.label,
    status: row.status,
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
    unknown_fields: parseUnknownFields(row.unknown_fields),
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
    } else if (['Available', 'Reserved', 'Rehomed', 'Adult'].includes(statusParam)) {
      conditions.push('c.status = ?');
      args.push(statusParam);
    } else if (statusParam !== 'all') {
      return sendError(ctx.res, 400, 'Invalid status filter.');
    }

    if (breedParam && breedParam !== 'all') {
      conditions.push('LOWER(c.breed_name) = ?');
      args.push(breedParam);
    }

    if (sexParam && (sexParam === 'Male' || sexParam === 'Female')) {
      conditions.push('c.sex = ?');
      args.push(sexParam);
    }

    if (searchParam) {
      conditions.push('(LOWER(c.name) LIKE ? OR LOWER(c.breed_name) LIKE ? OR LOWER(c.color) LIKE ?)');
      const like = `%${searchParam}%`;
      args.push(like, like, like);
    }

    const rows = ctx.db.prepare(`
      SELECT ${CAT_COLUMNS}
      FROM cats c
      JOIN users u ON u.id = c.owner_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY
        CASE c.status WHEN 'Available' THEN 0 WHEN 'Reserved' THEN 1 WHEN 'Rehomed' THEN 2 ELSE 3 END,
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
      SELECT ${CAT_COLUMNS}
      FROM cats c
      JOIN users u ON u.id = c.owner_id
      WHERE c.id = ? AND c.owner_id = ? AND u.is_active = 1
    `).get(id, ctx.user.id);

    if (!row) return sendError(ctx.res, 404, 'Cat profile not found.');

    const health = ctx.db.prepare(`
      SELECT log_type, title, administered_date
      FROM health_logs
      WHERE cat_id = ? AND log_type IN ('Vaccination', 'Deworming')
      ORDER BY administered_date DESC, id DESC
    `).all(id);

    const terms = getTermsRow(ctx.db, row.owner_id);
    const kitten = mapSanitizedCat(row, todayIso(), { includeShareMeta: true });
    kitten.public_health_timeline = health;
    kitten.fallback_contact = terms ? terms.off_platform_contact : '';

    sendJson(ctx.res, 200, { kitten });
  });

  // Breeds for the filter: whatever the owner's cats are, in any status
  router.add('GET', '/api/public/breeds', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const rows = ctx.db.prepare(`
      SELECT DISTINCT breed_name AS name
      FROM cats
      WHERE owner_id = ? AND breed_name != ''
      ORDER BY LOWER(breed_name) ASC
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
      SELECT ${CAT_COLUMNS}
      FROM cats c
      JOIN users u ON u.id = c.owner_id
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

    const terms = getTermsRow(ctx.db, row.owner_id);
    const { id: _id, unknown_fields: unknown, ...card } = mapSanitizedCat(row, todayIso());
    // Anything the owner marked Unknown is left off the card entirely
    for (const key of unknown) delete card[UNKNOWN_FIELD_COLUMNS[key]];
    card.public_health_timeline = health.filter((h) => !unknown.includes(h.log_type.toLowerCase()));
    card.fallback_contact = terms ? terms.off_platform_contact : '';

    sendJson(ctx.res, 200, { card });
  });

  // Terms of the cattery behind ?card=, else the signed-in owner's, else the shared default
  router.add('GET', '/api/public/terms', async (ctx) => {
    const token = cleanText(ctx.query.get('card'), 80).toLowerCase();
    const card = token
      ? ctx.db.prepare('SELECT owner_id FROM cats WHERE share_token = ? AND share_enabled = 1').get(token)
      : null;
    const ownerId = card ? card.owner_id : (ctx.user && ctx.user.role === 'owner' ? ctx.user.id : null);
    const { id: _id, owner_id: _owner, updated_by: _by, ...terms } = getTermsRow(ctx.db, ownerId);
    sendJson(ctx.res, 200, { terms });
  });
}
