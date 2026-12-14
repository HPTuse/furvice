import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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
      breed_id INTEGER NOT NULL REFERENCES breeds(id),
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
      payment_method TEXT NOT NULL CHECK(payment_method IN ('GCash', 'Bank Transfer', 'Cash')),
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
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cats_share_token
      ON cats(share_token) WHERE share_token IS NOT NULL;
  `);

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
