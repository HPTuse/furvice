import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Rules that became looser after the first release. SQLite cannot change a rule
// in place, so an older table is copied into a new one with the new rule.
const LOOSER_RULES = [
  ['cats', 'breed_id INTEGER NOT NULL REFERENCES', 'breed_id INTEGER REFERENCES'],
  ['cats', "'Rehomed', 'Adult')", "'Rehomed', 'Adult', 'Passed Away')"],
  ['transactions', "'Bank Transfer', 'Cash')", "'Bank Transfer', 'Cash', 'Unassigned')"],
  ['reservation_payments', "'Bank Transfer', 'Cash')", "'Bank Transfer', 'Cash', 'Unassigned')"]
];

function loosenRules(db) {
  const sqlOf = (table) => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table).sql;
  const todo = LOOSER_RULES.filter(([table, from]) => sqlOf(table).includes(from));
  if (todo.length === 0) return;

  // Must be off while a table is replaced, or its linked rows would be deleted
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    withTransaction(db, () => {
      for (const [table, from, to] of todo) {
        const temp = `${table}_wider`;
        const indexes = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL").all(table);
        const lastId = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(table);
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).join(', ');
        db.exec(sqlOf(table).replace(from, to).replace(/^CREATE TABLE\s+"?\w+"?/i, `CREATE TABLE ${temp}`));
        db.exec(`INSERT INTO ${temp} (${cols}) SELECT ${cols} FROM ${table};`);
        db.exec(`DROP TABLE ${table};`);
        db.exec(`ALTER TABLE ${temp} RENAME TO ${table};`);
        for (const { sql } of indexes) db.exec(sql);
        if (lastId) db.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(lastId.seq, table);
      }
      if (db.prepare('PRAGMA foreign_key_check').all().length > 0) {
        throw new Error('The saved data could not be updated safely, so nothing was changed.');
      }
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
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      cattery_name TEXT NOT NULL DEFAULT 'Hannya Cattery',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner', 'superuser')),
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

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS breeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_breeds_owner_name
      ON breeds(owner_id, LOWER(name));

    CREATE TABLE IF NOT EXISTS litters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      litter_name TEXT NOT NULL,
      litter_date TEXT NOT NULL,
      parent_breeds TEXT NOT NULL,
      mother_id INTEGER REFERENCES cats(id) ON DELETE SET NULL,
      father_id INTEGER REFERENCES cats(id) ON DELETE SET NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cat_code TEXT UNIQUE NOT NULL,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      litter_id INTEGER REFERENCES litters(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      breed_id INTEGER REFERENCES breeds(id), -- empty means Unassigned
      color TEXT NOT NULL DEFAULT '',
      sex TEXT NOT NULL DEFAULT '' CHECK(sex IN ('', 'Male', 'Female')),
      birth_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Available' CHECK(status IN ('Available', 'Reserved', 'Rehomed', 'Adult', 'Passed Away')),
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
      photo_path TEXT DEFAULT NULL,
      placeholder_label TEXT NOT NULL,
      share_token TEXT DEFAULT NULL,
      share_enabled INTEGER NOT NULL DEFAULT 0 CHECK(share_enabled IN (0, 1)),
      shared_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cats_owner_name_dob
      ON cats(owner_id, LOWER(name), birth_date);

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

    CREATE TABLE IF NOT EXISTS transactions (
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
      payment_method TEXT NOT NULL CHECK(payment_method IN ('GCash', 'Bank Transfer', 'Cash', 'Unassigned')),
      tx_date TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      grouping_mode TEXT NOT NULL DEFAULT 'None' CHECK(grouping_mode IN ('None', 'Litter', 'Activity')),
      litter_id INTEGER REFERENCES litters(id) ON DELETE SET NULL,
      activity_label TEXT NOT NULL DEFAULT '',
      cat_id INTEGER REFERENCES cats(id) ON DELETE SET NULL,
      is_void INTEGER NOT NULL DEFAULT 0 CHECK(is_void IN (0, 1)),
      void_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reservation_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      payment_kind TEXT NOT NULL CHECK(payment_kind IN ('Reservation Fee', 'Installment', 'Full Balance')),
      amount_php REAL NOT NULL CHECK(amount_php > 0),
      payment_method TEXT NOT NULL CHECK(payment_method IN ('GCash', 'Bank Transfer', 'Cash', 'Unassigned')),
      paid_date TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0, 1)),
      verified_at TEXT DEFAULT NULL,
      linked_transaction_id INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
      is_void INTEGER NOT NULL DEFAULT 0 CHECK(is_void IN (0, 1)),
      void_reason TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transaction_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      cat_id INTEGER NOT NULL REFERENCES cats(id) ON DELETE CASCADE,
      litter_id INTEGER REFERENCES litters(id) ON DELETE SET NULL,
      allocated_amount_php REAL NOT NULL CHECK(allocated_amount_php >= 0)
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

    CREATE TABLE IF NOT EXISTS cattery_terms (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      meetup_hours TEXT NOT NULL,
      meetup_days TEXT NOT NULL,
      service_areas TEXT NOT NULL,
      delivery_fee_notes TEXT NOT NULL,
      rescheduling_policy TEXT NOT NULL,
      handover_checklist TEXT NOT NULL,
      off_platform_contact TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Idempotent column migration for existing databases
  const addColumn = (table, name, type) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type};`);
    }
  };
  const catCols = new Set(db.prepare('PRAGMA table_info(cats)').all().map((c) => c.name));
  if (!catCols.has('share_token')) {
    db.exec('ALTER TABLE cats ADD COLUMN share_token TEXT DEFAULT NULL;');
  }
  if (!catCols.has('share_enabled')) {
    db.exec('ALTER TABLE cats ADD COLUMN share_enabled INTEGER NOT NULL DEFAULT 0;');
  }
  if (!catCols.has('shared_at')) {
    db.exec('ALTER TABLE cats ADD COLUMN shared_at TEXT DEFAULT NULL;');
  }
  if (!catCols.has('icon')) {
    db.exec("ALTER TABLE cats ADD COLUMN icon TEXT NOT NULL DEFAULT '';");
  }
  const litterCols = new Set(db.prepare('PRAGMA table_info(litters)').all().map((c) => c.name));
  if (!litterCols.has('icon')) {
    db.exec("ALTER TABLE litters ADD COLUMN icon TEXT NOT NULL DEFAULT '';");
  }
  // The owner's own wallet, if the money is not in GCash, a bank or cash.
  // payment_method stays filled in because the column only accepts the built-in ones.
  addColumn('transactions', 'wallet_id', 'INTEGER DEFAULT NULL');
  // Set when a due vaccine or deworming was given, so its alert goes away
  addColumn('health_logs', 'done_at', 'TEXT DEFAULT NULL');
  // Catalog > By Litter: the color of a bar (empty is the normal color) and the places the owner
  // chose by dragging. No place yet: litters show by date and cats newest first.
  addColumn('litters', 'color', "TEXT NOT NULL DEFAULT ''");
  addColumn('litters', 'sort_order', 'INTEGER DEFAULT NULL');
  addColumn('cats', 'sort_order', 'INTEGER DEFAULT NULL');
  addColumn('users', 'adults_color', "TEXT NOT NULL DEFAULT ''"); // the bar of cats without a litter

  // Extra accounts of one owner. Money is kept per account; an empty
  // sub_account_id is the owner's main account. Everything else is shared.
  db.exec(`
    CREATE TABLE IF NOT EXISTS sub_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      photo_path TEXT DEFAULT NULL,
      created_at TEXT NOT NULL
    );
  `);
  addColumn('sessions', 'sub_account_id', 'INTEGER DEFAULT NULL REFERENCES sub_accounts(id) ON DELETE SET NULL');
  addColumn('transactions', 'sub_account_id', 'INTEGER DEFAULT NULL REFERENCES sub_accounts(id)');
  // Budget and goal picture and card color. NULL = never chosen, '' = no picture.
  for (const table of ['owner_budgets', 'owner_goals']) {
    const planCols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const col of ['image', 'color']) {
      if (planCols.size > 0 && !planCols.has(col)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} TEXT DEFAULT NULL;`);
      }
    }
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cats_share_token
      ON cats(share_token) WHERE share_token IS NOT NULL;

    CREATE TABLE IF NOT EXISTS visitors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visitor_sessions (
      token_hash TEXT PRIMARY KEY,
      visitor_id INTEGER NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS visitor_saved_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_id INTEGER NOT NULL REFERENCES visitors(id) ON DELETE CASCADE,
      cat_id INTEGER NOT NULL REFERENCES cats(id) ON DELETE CASCADE,
      share_token TEXT NOT NULL,
      saved_at TEXT NOT NULL,
      UNIQUE(visitor_id, cat_id)
    );

    CREATE TABLE IF NOT EXISTS owner_budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      categories_json TEXT NOT NULL DEFAULT '["ALL"]',
      limit_php REAL NOT NULL CHECK(limit_php > 0),
      period TEXT NOT NULL DEFAULT 'Monthly',
      created_at TEXT NOT NULL,
      image TEXT DEFAULT NULL,
      color TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS owner_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      target_php REAL NOT NULL CHECK(target_php > 0),
      target_date TEXT DEFAULT NULL,
      categories_json TEXT NOT NULL DEFAULT '["ALL"]',
      manual_saved_php REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      image TEXT DEFAULT NULL,
      color TEXT DEFAULT NULL
    );

    -- Extra places an owner keeps money. GCash, Bank and Cash on Hand are built in.
    CREATE TABLE IF NOT EXISTS owner_wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      created_at TEXT NOT NULL
    );

    -- Money moved between an owner's wallets. Never income or an expense.
    -- A key is 'GCash', 'Bank Transfer', 'Cash' or 'wallet:<owner_wallets.id>'.
    CREATE TABLE IF NOT EXISTS wallet_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_key TEXT NOT NULL,
      to_key TEXT NOT NULL CHECK(to_key <> from_key),
      amount_php REAL NOT NULL CHECK(amount_php > 0),
      transfer_date TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    -- No longer used. Kept so nothing saved before is lost.
    CREATE TABLE IF NOT EXISTS balance_shares (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, viewer_id)
    );

    CREATE TABLE IF NOT EXISTS custom_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reminder_date TEXT NOT NULL,
      icon_type TEXT NOT NULL DEFAULT 'others',
      title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    -- Automatic alerts the owner closed. "state" is what the alert was about when it was closed,
    -- so the same alert comes back when that changes (a new refill, a new week, a new handover date).
    CREATE TABLE IF NOT EXISTS closed_alerts (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      alert TEXT NOT NULL,
      state TEXT NOT NULL,
      closed_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, alert)
    );

    -- A cat is on the Pregnant list while born_at is empty
    CREATE TABLE IF NOT EXISTS pregnancies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cat_id INTEGER NOT NULL REFERENCES cats(id) ON DELETE CASCADE,
      born_at TEXT DEFAULT NULL,
      litter_id INTEGER DEFAULT NULL REFERENCES litters(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_one_pregnancy_per_cat
      ON pregnancies(cat_id) WHERE born_at IS NULL;
  `);
  // Who a budget is for: 'all' (whole cattery), 'litters' or 'cats', with the chosen ids
  addColumn('owner_budgets', 'scope', "TEXT NOT NULL DEFAULT 'all'");
  addColumn('owner_budgets', 'scope_ids_json', "TEXT NOT NULL DEFAULT '[]'");
  addColumn('owner_wallets', 'sub_account_id', 'INTEGER DEFAULT NULL REFERENCES sub_accounts(id)');
  addColumn('wallet_transfers', 'sub_account_id', 'INTEGER DEFAULT NULL REFERENCES sub_accounts(id)');
  addColumn('custom_reminders', 'reminder_time', "TEXT NOT NULL DEFAULT ''");
  loosenRules(db);
  // "Unassigned" is now the app's own wallet, so a wallet an owner gave that name needs another
  db.exec("UPDATE owner_wallets SET name = name || ' (mine)' WHERE LOWER(name) = 'unassigned';");
  // The same for breeds: "Unassigned" now means that a cat has no breed
  db.exec("UPDATE OR IGNORE breeds SET name = name || ' (mine)' WHERE LOWER(TRIM(name)) = 'unassigned';");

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
