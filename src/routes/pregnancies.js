import { requireOwner } from '../auth.js';
import { logAudit, withTransaction } from '../db.js';
import { readJsonBody, sendError, sendJson } from '../http.js';
import { cleanText, isValidIsoDate, todayIso } from '../validators.js';
import { generateUniqueCatCode, photoLabel } from './cats.js';
import { topLitterPlace } from './litters.js';

const MAX_KITTENS = 15;
const CAN_BE_PREGNANT = "c.sex = 'Female' AND c.status NOT IN ('Rehomed', 'Passed Away')";

const currentPregnancy = (ctx) => ctx.db.prepare(`
  SELECT p.id, p.cat_id, c.name, c.breed_id, c.birth_date, b.name AS breed_name
  FROM pregnancies p
  JOIN cats c ON c.id = p.cat_id
  LEFT JOIN breeds b ON b.id = c.breed_id
  WHERE p.id = ? AND p.owner_id = ? AND p.born_at IS NULL AND ${CAN_BE_PREGNANT}
`).get(Number(ctx.params.id), ctx.user.id);

// "Kiki's Litter", then "Kiki's Litter 2" and so on
function newLitterName(db, ownerId, motherName) {
  const base = `${motherName}'s Litter`;
  const taken = db.prepare('SELECT 1 FROM litters WHERE owner_id = ? AND LOWER(litter_name) = LOWER(?)');
  let name = base;
  for (let n = 2; taken.get(ownerId, name); n++) name = `${base} ${n}`;
  return name;
}

export function registerPregnancyRoutes(router) {
  router.add('GET', '/api/owner/pregnancies', async (ctx) => {
    if (!requireOwner(ctx)) return;
    sendJson(ctx.res, 200, {
      pregnancies: ctx.db.prepare(`
        SELECT p.id, p.cat_id, p.created_at
        FROM pregnancies p JOIN cats c ON c.id = p.cat_id
        WHERE p.owner_id = ? AND p.born_at IS NULL AND ${CAN_BE_PREGNANT}
        ORDER BY p.id DESC
      `).all(ctx.user.id)
    });
  });

  router.add('POST', '/api/owner/pregnancies', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const body = await readJsonBody(ctx.req);
    const cat = ctx.db.prepare(`SELECT c.id, c.name FROM cats c WHERE c.id = ? AND c.owner_id = ? AND ${CAN_BE_PREGNANT}`)
      .get(Number(body.cat_id), ctx.user.id);
    if (!cat) return sendError(ctx.res, 400, 'Choose one of your female cats.');
    if (ctx.db.prepare('SELECT 1 FROM pregnancies WHERE cat_id = ? AND born_at IS NULL').get(cat.id)) {
      return sendError(ctx.res, 409, `${cat.name} is already on the Pregnant list.`);
    }
    const res = ctx.db.prepare('INSERT INTO pregnancies (owner_id, cat_id, created_at) VALUES (?, ?, ?)')
      .run(ctx.user.id, cat.id, new Date().toISOString());
    sendJson(ctx.res, 201, { id: Number(res.lastInsertRowid) });
  });

  router.add('DELETE', '/api/owner/pregnancies/:id', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const pregnancy = currentPregnancy(ctx);
    if (!pregnancy) return sendError(ctx.res, 404, 'This cat is not on the Pregnant list.');
    ctx.db.prepare('DELETE FROM pregnancies WHERE id = ?').run(pregnancy.id);
    sendJson(ctx.res, 200, { ok: true });
  });

  // Adds the newborn kittens in a new litter: all of them, or none if anything is wrong
  router.add('POST', '/api/owner/pregnancies/:id/birth', async (ctx) => {
    if (!requireOwner(ctx)) return;
    const { db, user } = ctx;
    const mother = currentPregnancy(ctx);
    if (!mother) return sendError(ctx.res, 404, 'This cat is not on the Pregnant list.');

    const body = await readJsonBody(ctx.req);
    const birthDate = cleanText(body.birth_date, 20) || todayIso();
    if (!isValidIsoDate(birthDate) || birthDate > todayIso()) return sendError(ctx.res, 400, 'The birth date must be today or earlier.');
    if (mother.birth_date >= birthDate) return sendError(ctx.res, 400, `The birth date must be after ${mother.name}'s own birth date.`);

    let father = null;
    if (body.father_id) {
      father = db.prepare(`
        SELECT c.id, c.name, c.birth_date, b.name AS breed_name FROM cats c LEFT JOIN breeds b ON b.id = c.breed_id
        WHERE c.id = ? AND c.owner_id = ? AND c.sex = 'Male'
      `).get(Number(body.father_id), user.id);
      if (!father) return sendError(ctx.res, 400, 'Choose one of your male cats as the father.');
      if (father.birth_date >= birthDate) return sendError(ctx.res, 400, `${father.name} must be older than the kittens.`);
    }

    const kittens = (Array.isArray(body.kittens) ? body.kittens : [])
      .map((k) => ({ name: cleanText(k?.name, 80), sex: cleanText(k?.sex, 16) }));
    if (kittens.length === 0) return sendError(ctx.res, 400, 'Add at least one kitten.');
    if (kittens.length > MAX_KITTENS) return sendError(ctx.res, 400, `You can add up to ${MAX_KITTENS} kittens at a time.`);
    if (kittens.some((k) => !k.name)) return sendError(ctx.res, 400, 'Every kitten needs a name.');
    if (kittens.some((k) => !['', 'Male', 'Female'].includes(k.sex))) return sendError(ctx.res, 400, 'Gender must be Male, Female, or blank.');
    const names = kittens.map((k) => k.name.toLowerCase());
    const sameName = kittens.find((k, i) => names.indexOf(k.name.toLowerCase()) !== i)
      || kittens.find((k) => db.prepare('SELECT 1 FROM cats WHERE owner_id = ? AND LOWER(name) = LOWER(?) AND birth_date = ?').get(user.id, k.name, birthDate));
    if (sameName) return sendError(ctx.res, 409, `Another cat named "${sameName.name}" already has this birth date. Please use a different name.`);

    const result = withTransaction(db, () => {
      const now = new Date().toISOString();
      const litterName = newLitterName(db, user.id, mother.name);
      const breeds = [...new Set([mother.breed_name, father?.breed_name])].filter(Boolean).join(' x ');
      const litterId = Number(db.prepare(`
        INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, mother_id, father_id, notes, icon, sort_order, created_at)
        VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?)
      `).run(user.id, litterName, birthDate, breeds, mother.cat_id, father?.id ?? null, topLitterPlace(db, user.id), now).lastInsertRowid);
      for (const k of kittens) {
        const catId = Number(db.prepare(`
          INSERT INTO cats (
            cat_code, owner_id, litter_id, name, breed_id, sex, birth_date, status, mother_id, father_id,
            mother_label, father_label, vaccination_summary, placeholder_label, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, 'Not yet vaccinated', ?, ?, ?)
        `).run(
          generateUniqueCatCode(db), user.id, litterId, k.name, mother.breed_id, k.sex, birthDate, mother.cat_id, father?.id ?? null,
          mother.name, father?.name || 'Unknown', photoLabel(k.name, mother.breed_name), now, now
        ).lastInsertRowid);
        logAudit(db, {
          ownerId: user.id, entityType: 'cat', entityId: catId, action: 'CREATE', afterObj: { name: k.name, status: 'Available' }, note: `Born to ${mother.name}`
        });
      }
      db.prepare('UPDATE pregnancies SET born_at = ?, litter_id = ? WHERE id = ?').run(birthDate, litterId, mother.id);
      return { litter_id: litterId, litter_name: litterName, kitten_count: kittens.length };
    });
    sendJson(ctx.res, 201, result);
  });
}
