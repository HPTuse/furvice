import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createDb } from '../src/db.js';

const NOW = '2026-01-01T00:00:00.000Z';

function insert(db, table, row) {
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(row));
}

test('A version 1 database is upgraded once, with a backup and the same totals', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'furvice-test-migration-'));
  const file = path.join(dir, 'furvice.db');
  try {
    const old = new DatabaseSync(file);
    old.exec(fs.readFileSync(new URL('./fixtures/v1-schema.sql', import.meta.url), 'utf8'));
    insert(old, 'users', { id: 1, username: 'ana', display_name: 'Ana', password_hash: 'x', role: 'owner', created_at: NOW });
    insert(old, 'breeds', { id: 1, owner_id: 1, name: 'Persian', created_at: NOW });
    insert(old, 'litters', { id: 7, owner_id: 1, litter_name: 'First Litter', litter_date: '2026-01-01', parent_breeds: 'Persian', notes: 'Kept', created_at: NOW });
    for (const [id, litterId] of [[1, 7], [2, 7], [3, null]]) {
      insert(old, 'cats', {
        id, cat_code: `CAT-${id}`, owner_id: 1, litter_id: litterId, name: `Cat ${id}`, breed_id: 1, birth_date: '2025-06-01',
        placeholder_label: 'x', created_at: NOW, updated_at: NOW
      });
    }
    const tx = (row) => insert(old, 'transactions', {
      owner_id: 1, tx_type: 'Expense', category: 'Vet Care', payment_method: 'Cash', tx_date: '2026-01-02', created_at: NOW, updated_at: NOW, ...row
    });
    tx({ id: 1, amount_php: 100, grouping_mode: 'Litter', litter_id: 7 });
    tx({ id: 2, amount_php: 30, grouping_mode: 'Activity', activity_label: 'Food' });
    tx({ id: 3, amount_php: 20, cat_id: 3 });
    tx({ id: 4, amount_php: 5 });
    tx({ id: 5, amount_php: 900, tx_type: 'Income', category: 'Other Income' });
    for (const [id, catId, share] of [[1, 1, 50], [1, 2, 50], [2, 1, 15], [2, 3, 15]]) {
      insert(old, 'transaction_allocations', { transaction_id: id, cat_id: catId, allocated_amount_php: share });
    }
    old.close();

    createDb(file).close();
    const db = createDb(file); // opening it again must not upgrade twice
    const all = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));

    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.bak')).length, 1);
    assert.deepEqual(all('SELECT tx_type, SUM(amount_php) AS total FROM transactions GROUP BY tx_type ORDER BY tx_type'), [
      { tx_type: 'Expense', total: 155 }, { tx_type: 'Income', total: 900 }
    ]);
    assert.deepEqual(all('SELECT id, grouping_mode AS mode, group_id FROM transactions ORDER BY id'), [
      { id: 1, mode: 'Group of Cats', group_id: 7 },
      { id: 2, mode: 'Group of Cats', group_id: null },
      { id: 3, mode: 'One Cat', group_id: null },
      { id: 4, mode: 'Unassigned', group_id: null },
      { id: 5, mode: 'Unassigned', group_id: null }
    ]);
    assert.deepEqual(all('SELECT transaction_id AS t, SUM(allocated_amount_php) AS total FROM transaction_allocations GROUP BY t'), [
      { t: 1, total: 100 }, { t: 2, total: 30 }, { t: 3, total: 20 }
    ]);
    assert.deepEqual(all('SELECT group_name, notes FROM cat_groups'), [{ group_name: 'First Litter', notes: 'Kept' }]);
    assert.deepEqual(all('SELECT cat_id FROM cat_group_members ORDER BY cat_id'), [{ cat_id: 1 }, { cat_id: 2 }]);
    assert.ok(all('SELECT breed_name FROM cats').every((c) => c.breed_name === 'Persian'));
    assert.deepEqual(all('PRAGMA foreign_key_check'), []);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
