import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { splitAmountEvenly } from './validators.js';

const SCHEMA_VERSION = 2;

// Tables whose shape changed in v2 are declared as functions so the migration can
// build the replacement under a temporary name before swapping it in.
const usersTable = (name) => `
  CREATE TABLE IF NOT EXISTS ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    cattery_name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL DEFAULT '',
    google_sub TEXT DEFAULT NULL,
    google_email TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('owner', 'superuser', 'visitor')),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
    rehoming_min_days INTEGER NOT NULL DEFAULT 90,
    strict_rehoming_age INTEGER NOT NULL DEFAULT 0 CHECK(strict_rehoming_age IN (0, 1)),
    food_refill_days INTEGER NOT NULL DEFAULT 14,
    litter_refill_days INTEGER NOT NULL DEFAULT 14,
    pickup_area_note TEXT NOT NULL DEFAULT '',
    contact_messenger TEXT NOT NULL DEFAULT '',
    contact_phone TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
`;

const catsTable = (name) => `
  CREATE TABLE IF NOT EXISTS ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cat_code TEXT UNIQUE NOT NULL,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    breed_name TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    sex TEXT NOT NULL DEFAULT '' CHECK(sex IN ('', 'Male', 'Female')),
    birth_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Available' CHECK(status IN ('Available', 'Reserved', 'Rehomed', 'Adult')),
    mother_id INTEGER REFERENCES cats(id) ON DELETE SET NULL,
    father_id INTEGER REFERENCES cats(id) ON DELETE SET NULL,
    mother_label TEXT NOT NULL DEFAULT 'Unknown',
    father_label TEXT NOT NULL DEFAULT 'Unknown',
    pedigree_info TEXT NOT NULL DEFAULT '',
    personality TEXT NOT NULL DEFAULT '',
    vaccination_summary TEXT NOT NULL DEFAULT '',
    deworming_summary TEXT NOT NULL DEFAULT '',
    diet TEXT NOT NULL DEFAULT '',
    registration_papers TEXT NOT NULL DEFAULT '',
    medical_notes TEXT NOT NULL DEFAULT '',
    price_php REAL CHECK(price_php IS NULL OR price_php >= 0),
    unknown_fields TEXT NOT NULL DEFAULT '[]',
    photo_path TEXT DEFAULT NULL,
    placeholder_label TEXT NOT NULL,
    share_token TEXT DEFAULT NULL,
    share_enabled INTEGER NOT NULL DEFAULT 0 CHECK(share_enabled IN (0, 1)),
    shared_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const transactionsTable = (name) => `
  CREATE TABLE IF NOT EXISTS ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tx_type TEXT NOT NULL CHECK(tx_type IN ('Income', 'Expense')),
    amount_php REAL NOT NULL CHECK(amount_php > 0),
    category TEXT NOT NULL CHECK(category IN (
      'Reservation Fee', 'Full Payment', 'Installment', 'Other Income',
      'Food - Wet', 'Food - Dry', 'Food - Treats', 'Potty Litter',
      'Vet Care', 'Cleaning Supplies', 'Grooming Items',
      'Registration Papers', 'Buyer Freebies', 'Refund', 'Other Expense'
    )),
    payment_method TEXT NOT NULL CHECK(payment_method IN ('GCash', 'Bank Transfer', 'Cash')),
    tx_date TEXT NOT NULL,
    tx_time TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    grouping_mode TEXT NOT NULL DEFAULT 'Unassigned'
      CHECK(grouping_mode IN ('Unassigned', 'One Cat', 'Group of Cats', 'All Cats')),
    group_id INTEGER REFERENCES cat_groups(id) ON DELETE SET NULL,
    is_void INTEGER NOT NULL DEFAULT 0 CHECK(is_void IN (0, 1)),
    void_reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

// One row per cat an entry relates to. The shares always add up to the entry amount.
const allocationsTable = (name) => `
  CREATE TABLE IF NOT EXISTS ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    cat_id INTEGER NOT NULL REFERENCES cats(id) ON DELETE CASCADE,
    allocated_amount_php REAL NOT NULL CHECK(allocated_amount_php >= 0),
    UNIQUE(transaction_id, cat_id)
  );
`;

// owner_id NULL is the shared default. Catteries that register themselves get their own row.
const termsTable = (name) => `
  CREATE TABLE IF NOT EXISTS ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    meetup_hours TEXT NOT NULL DEFAULT '',
    meetup_days TEXT NOT NULL DEFAULT '',
    service_areas TEXT NOT NULL DEFAULT '',
    delivery_fee_notes TEXT NOT NULL DEFAULT '',
    rescheduling_policy TEXT NOT NULL DEFAULT '',
    handover_checklist TEXT NOT NULL DEFAULT '',
    off_platform_contact TEXT NOT NULL DEFAULT '',
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL
  );
`;

const GROUP_TABLES = `
  CREATE TABLE IF NOT EXISTS cat_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_name TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cat_group_members (
    group_id INTEGER NOT NULL REFERENCES cat_groups(id) ON DELETE CASCADE,
    cat_id INTEGER NOT NULL REFERENCES cats(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, cat_id)
  );
`;

const SCHEMA = `
  ${usersTable('users')}
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_role
    ON users(google_sub, role) WHERE google_sub IS NOT NULL;

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  ${catsTable('cats')}
  CREATE UNIQUE INDEX IF NOT EXISTS idx_cats_owner_name_dob
    ON cats(owner_id, LOWER(name), birth_date);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_cats_share_token
    ON cats(share_token) WHERE share_token IS NOT NULL;

  ${GROUP_TABLES}

  CREATE TABLE IF NOT EXISTS health_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cat_id INTEGER NOT NULL REFERENCES cats(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    log_type TEXT NOT NULL CHECK(log_type IN ('Vaccination', 'Deworming', 'Vet Checkup')),
    title TEXT NOT NULL,
    administered_date TEXT NOT NULL,
    next_due_date TEXT DEFAULT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cat_id INTEGER NOT NULL REFERENCES cats(id) ON DELETE RESTRICT,
    buyer_name TEXT NOT NULL,
    buyer_contact TEXT NOT NULL DEFAULT '',
    agreed_price_php REAL NOT NULL CHECK(agreed_price_php >= 0),
    reservation_fee_php REAL NOT NULL CHECK(reservation_fee_php >= 0),
    payment_plan TEXT NOT NULL DEFAULT 'Installment' CHECK(payment_plan IN ('Full', 'Installment')),
    status TEXT NOT NULL DEFAULT 'Confirmed' CHECK(status IN ('Confirmed', 'Completed', 'Cancelled')),
    reserved_at TEXT NOT NULL,
    release_date TEXT DEFAULT NULL,
    release_time TEXT NOT NULL DEFAULT '',
    meetup_location TEXT NOT NULL DEFAULT '',
    meetup_notes TEXT NOT NULL DEFAULT '',
    cancelled_at TEXT DEFAULT NULL,
    cancellation_reason TEXT NOT NULL DEFAULT '',
    refunded_amount_php REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_res_per_cat
    ON reservations(cat_id) WHERE status = 'Confirmed';

  ${transactionsTable('transactions')}

  CREATE TABLE IF NOT EXISTS reservation_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    payment_kind TEXT NOT NULL CHECK(payment_kind IN ('Reservation Fee', 'Installment', 'Full Balance')),
    amount_php REAL NOT NULL CHECK(amount_php > 0),
    payment_method TEXT NOT NULL CHECK(payment_method IN ('GCash', 'Bank Transfer', 'Cash')),
    paid_date TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0, 1)),
    verified_at TEXT DEFAULT NULL,
    linked_transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
    is_void INTEGER NOT NULL DEFAULT 0 CHECK(is_void IN (0, 1)),
    void_reason TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  ${allocationsTable('transaction_allocations')}

  CREATE TABLE IF NOT EXISTS transaction_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    stored_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS saved_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    share_token TEXT NOT NULL,
    cat_name TEXT NOT NULL,
    saved_at TEXT NOT NULL,
    UNIQUE(user_id, share_token)
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    action TEXT NOT NULL CHECK(action IN (
      'CREATE', 'UPDATE', 'VOID', 'DELETE',
      'REFUND_CANCEL', 'VERIFY_PAYMENT', 'VOID_PAYMENT', 'COMPLETE_HANDOVER'
    )),
    before_json TEXT DEFAULT NULL,
    after_json TEXT DEFAULT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  ${termsTable('cattery_terms')}
`;

function hasTable(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function swapTable(db, name) {
  db.exec(`DROP TABLE ${name}; ALTER TABLE ${name}_v2 RENAME TO ${name};`);
}

// Decide what a v1 entry looks like in the v2 grouping model.
function convertGrouping(tx, allocatedCatIds, groupMembers) {
  if (allocatedCatIds.length > 0) {
    return { mode: 'Group of Cats', groupId: tx.litter_id, catIds: allocatedCatIds };
  }
  if (tx.cat_id !== null) {
    return { mode: 'One Cat', groupId: null, catIds: [tx.cat_id] };
  }
  const members = tx.litter_id !== null ? groupMembers.get(tx.litter_id) || [] : [];
  if (members.length > 0) {
    return { mode: 'Group of Cats', groupId: tx.litter_id, catIds: members };
  }
  return { mode: 'Unassigned', groupId: null, catIds: [] };
}

/**
 * v1 -> v2
 *  - litters (name, date, parents, one per cat) become reusable cat_groups with members
 *  - breeds stop being a separate list and live on the cat itself
 *  - Single / Litter / Activity grouping becomes Unassigned / One Cat / Group of Cats / All Cats
 *  - users gain Google identities and the visitor role
 */
function migrateFromV1(db, dbPath) {
  if (dbPath !== ':memory:') {
    const backupPath = `${dbPath}.before-v2-${Date.now()}.bak`;
    db.exec(`VACUUM INTO '${backupPath.replaceAll("'", "''")}'`);
    console.log(`[Furvice] Upgrading the database. A copy of the old one was saved to ${backupPath}`);
  }

  // Columns that very old v1 files may be missing
  const catCols = new Set(db.prepare('PRAGMA table_info(cats)').all().map((c) => c.name));
  if (!catCols.has('share_token')) db.exec('ALTER TABLE cats ADD COLUMN share_token TEXT DEFAULT NULL;');
  if (!catCols.has('share_enabled')) db.exec('ALTER TABLE cats ADD COLUMN share_enabled INTEGER NOT NULL DEFAULT 0;');
  if (!catCols.has('shared_at')) db.exec('ALTER TABLE cats ADD COLUMN shared_at TEXT DEFAULT NULL;');

  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    withTransaction(db, () => {
      db.exec(usersTable('users_v2'));
      const userCols = `id, username, display_name, cattery_name, password_hash, role, is_active,
        rehoming_min_days, strict_rehoming_age, food_refill_days, litter_refill_days,
        pickup_area_note, contact_messenger, contact_phone, created_at`;
      db.exec(`INSERT INTO users_v2 (${userCols}) SELECT ${userCols} FROM users;`);
      swapTable(db, 'users');

      db.exec(GROUP_TABLES);
      db.exec(`
        INSERT INTO cat_groups (id, owner_id, group_name, notes, created_at)
          SELECT id, owner_id, litter_name, notes, created_at FROM litters;
        INSERT INTO cat_group_members (group_id, cat_id)
          SELECT litter_id, id FROM cats WHERE litter_id IS NOT NULL ORDER BY id;
      `);

      const groupMembers = new Map();
      for (const m of db.prepare('SELECT group_id, cat_id FROM cat_group_members ORDER BY cat_id').all()) {
        if (!groupMembers.has(m.group_id)) groupMembers.set(m.group_id, []);
        groupMembers.get(m.group_id).push(m.cat_id);
      }

      db.exec(catsTable('cats_v2'));
      const catColsKept = `cat_code, owner_id, name, color, sex, birth_date, status, mother_id, father_id,
        mother_label, father_label, pedigree_info, personality, vaccination_summary, deworming_summary,
        diet, registration_papers, medical_notes, price_php, photo_path, placeholder_label,
        share_token, share_enabled, shared_at, created_at, updated_at`;
      db.exec(`
        INSERT INTO cats_v2 (id, breed_name, unknown_fields, ${catColsKept})
          SELECT c.id, COALESCE(b.name, ''), '[]', ${catColsKept.split(',').map((c) => `c.${c.trim()}`).join(', ')}
          FROM cats c LEFT JOIN breeds b ON b.id = c.breed_id;
      `);
      swapTable(db, 'cats');
      const setUnknown = db.prepare('UPDATE cats SET unknown_fields = ? WHERE id = ?');
      for (const c of db.prepare('SELECT id, mother_id, father_id, mother_label, father_label FROM cats').all()) {
        const unknown = [];
        if (c.mother_id === null && c.mother_label === 'Unknown') unknown.push('mother');
        if (c.father_id === null && c.father_label === 'Unknown') unknown.push('father');
        if (unknown.length > 0) setUnknown.run(JSON.stringify(unknown), c.id);
      }
      // The v1 demo token was not a valid card token, so its link never opened
      db.exec("UPDATE cats SET share_token = 'de300000000000000000000000000001' WHERE share_token = 'demo0000000000000000000000000001';");

      const oldAllocations = new Map();
      for (const a of db.prepare('SELECT transaction_id, cat_id FROM transaction_allocations ORDER BY id').all()) {
        if (!oldAllocations.has(a.transaction_id)) oldAllocations.set(a.transaction_id, []);
        const list = oldAllocations.get(a.transaction_id);
        if (!list.includes(a.cat_id)) list.push(a.cat_id);
      }

      db.exec(transactionsTable('transactions_v2'));
      db.exec(allocationsTable('transaction_allocations_v2'));
      const insertTx = db.prepare(`
        INSERT INTO transactions_v2 (
          id, owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
          grouping_mode, group_id, is_void, void_reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertAlloc = db.prepare(`
        INSERT INTO transaction_allocations_v2 (transaction_id, cat_id, allocated_amount_php) VALUES (?, ?, ?)
      `);
      for (const t of db.prepare('SELECT * FROM transactions ORDER BY id').all()) {
        const g = convertGrouping(t, oldAllocations.get(t.id) || [], groupMembers);
        insertTx.run(
          t.id, t.owner_id, t.tx_type, t.amount_php, t.category, t.payment_method, t.tx_date, t.description,
          g.mode, g.groupId, t.is_void, t.void_reason, t.created_at, t.updated_at
        );
        if (g.catIds.length > 0) {
          const shares = splitAmountEvenly(t.amount_php, g.catIds.length);
          g.catIds.forEach((catId, i) => insertAlloc.run(t.id, catId, shares[i]));
        }
      }
      swapTable(db, 'transactions');
      swapTable(db, 'transaction_allocations');

      db.exec(termsTable('cattery_terms_v2'));
      const termCols = `id, meetup_hours, meetup_days, service_areas, delivery_fee_notes, rescheduling_policy,
        handover_checklist, off_platform_contact, updated_by, updated_at`;
      db.exec(`INSERT INTO cattery_terms_v2 (${termCols}) SELECT ${termCols} FROM cattery_terms;`);
      swapTable(db, 'cattery_terms');

      db.exec('DROP TABLE litters; DROP TABLE breeds;');

      const broken = db.prepare('PRAGMA foreign_key_check').all();
      if (broken.length > 0) {
        throw new Error(`Database upgrade stopped: ${broken.length} broken reference(s) found.`);
      }
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function createDb(dbPath = ':memory:') {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');

  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version < SCHEMA_VERSION && hasTable(db, 'litters')) {
    migrateFromV1(db, dbPath);
  }

  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  return db;
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors after failure
    }
    throw err;
  }
}

export function logAudit(db, { ownerId, entityType, entityId, action, beforeObj = null, afterObj = null, note = '' }) {
  db.prepare(`
    INSERT INTO audit_logs (owner_id, entity_type, entity_id, action, before_json, after_json, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ownerId,
    entityType,
    entityId,
    action,
    beforeObj !== null ? JSON.stringify(beforeObj) : null,
    afterObj !== null ? JSON.stringify(afterObj) : null,
    note || '',
    new Date().toISOString()
  );
}
