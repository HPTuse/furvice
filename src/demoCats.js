import crypto from 'node:crypto';
import { withTransaction } from './db.js';
import { generateUniqueCatCode, photoLabel } from './routes/cats.js';
import { addDaysIso, todayIso } from './validators.js';

const DEMO_ICONS = {
  Kiki: 'scottish-fold',
  Otis: 'bicolor',
  Pudding: 'munchkin',
  Matcha: 'russian-blue',
  Sesame: 'british-blue',
  Biscuit: 'calico',
  Waffles: 'ginger-tabby',
  Misty: 'ragdoll',
  Casper: 'birman'
};

// The first line that fits "breed color" wins: breeds with a look of their own,
// then special coats, then the other breeds, then plain colors.
const LOOKS = [
  [/siamese/, 'siamese'],
  [/birman/, 'birman'],
  [/ragdoll/, 'ragdoll'],
  [/persian|himalayan|exotic/, 'persian'],
  [/maine|coon|norwegian|siberian/, 'maine-coon'],
  [/abyssinian|somali/, 'abyssinian'],
  [/curl/, 'american-curl'],
  [/russian/, 'russian-blue'],
  [/turkish|angora/, 'turkish-angora'],
  [/bombay/, 'bombay-black'],
  [/tortie|tortoise/, 'tortoiseshell'],
  [/calico|tricolor/, 'calico'],
  [/tuxedo|black (&|and) white/, 'tuxedo'],
  [/black/, 'bombay-black'],
  [/(blue|gr[ae]y) (&|and) white/, 'bicolor'],
  [/fold/, 'scottish-fold'],
  [/munchkin/, 'munchkin'],
  [/bengal/, 'brown-tabby'],
  [/point/, 'siamese'],
  [/cream/, 'cream-tabby'],
  [/orange|ginger|golden|red\b|cinnamon/, 'ginger-tabby'],
  [/blue|gr[ae]y|silver|lilac/, 'british-blue'],
  [/bicolor/, 'bicolor'],
  [/white/, 'turkish-angora'],
  [/brown|tabby/, 'brown-tabby'],
  [/british/, 'british-blue']
];
const ANY_LOOK = ['brown-tabby', 'ginger-tabby', 'bicolor', 'cream-tabby'];

function iconFor({ id, cat_code: code, name, breed, color }) {
  if (/^CAT-200\d$/.test(code) && DEMO_ICONS[name]) return DEMO_ICONS[name];
  const look = `${breed || ''} ${color}`.toLowerCase();
  return LOOKS.find(([words]) => words.test(look))?.[1] || ANY_LOOK[id % ANY_LOOK.length];
}

// Never replaces a photo or an icon. updated_at stays, because the owner did not change the cat.
function giveIcons(db) {
  const cats = db.prepare(`
    SELECT c.id, c.cat_code, c.name, c.color, b.name AS breed
    FROM cats c LEFT JOIN breeds b ON b.id = c.breed_id
    WHERE c.icon = '' AND COALESCE(c.photo_path, '') = ''
  `).all();
  const save = db.prepare('UPDATE cats SET icon = ? WHERE id = ?');
  for (const cat of cats) save.run(iconFor(cat), cat.id);
}

function addMocha(db) {
  const hannah = db.prepare("SELECT id FROM users WHERE username = 'hannah' AND role = 'owner'").get();
  if (!hannah) return;
  const pregnant = db.prepare('SELECT 1 FROM pregnancies WHERE owner_id = ? AND born_at IS NULL').get(hannah.id);
  const named = db.prepare("SELECT 1 FROM cats WHERE owner_id = ? AND LOWER(name) = 'mocha'").get(hannah.id);
  if (pregnant || named) return;

  const now = new Date().toISOString();
  const breedName = 'British Shorthair';
  const breedId = db.prepare('SELECT id FROM breeds WHERE owner_id = ? AND LOWER(name) = LOWER(?)').get(hannah.id, breedName)?.id
    ?? db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannah.id, breedName, now).lastInsertRowid;
  const demoCode = 'CAT-2010';
  const code = db.prepare('SELECT 1 FROM cats WHERE cat_code = ?').get(demoCode) ? generateUniqueCatCode(db) : demoCode;
  const { lastInsertRowid: catId } = db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, name, breed_id, color, sex, birth_date, status, icon, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, 'Mocha', ?, 'Tortoiseshell', 'Female', ?, 'Adult', 'tortoiseshell', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    code, hannah.id, breedId, addDaysIso(todayIso(), -820),
    'British Shorthair Dam',
    'Sweet and sleepy, loves a warm blanket.',
    'Complete 4-in-1 + Anti-Rabies',
    'Quarterly deworming completed',
    'Royal Canin Mother & Babycat',
    'Clinic Vaccination Booklet',
    photoLabel('Mocha', breedName),
    now, now
  );
  db.prepare('INSERT INTO pregnancies (owner_id, cat_id, created_at) VALUES (?, ?, ?)').run(hannah.id, catId, now);
}

// Biscuit's first demo link never worked, because links only have the letters a to f.
// Biscuit gets a real one, also where a visitor saved the card.
function repairDemoLink(db) {
  const broken = 'demo0000000000000000000000000001';
  const token = crypto.randomBytes(16).toString('hex');
  withTransaction(db, () => {
    db.prepare('UPDATE cats SET share_token = ? WHERE share_token = ?').run(token, broken);
    db.prepare('UPDATE visitor_saved_cards SET share_token = ? WHERE share_token = ?').run(token, broken);
  });
}

// For the demo: an icon for every cat without a picture, and one pregnant cat.
// Runs once for each database, so what an owner changes or removes later stays that way.
export function prepareDemoCats(db) {
  repairDemoLink(db);
  if (db.prepare('PRAGMA user_version').get().user_version > 0) return;
  withTransaction(db, () => {
    giveIcons(db);
    addMocha(db);
    db.exec('PRAGMA user_version = 1;');
  });
}
