import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { createAppServer } from '../server.js';
import { applyCatFilters, barInk, emptyCatFilters, placeBeside } from '../public/views/ownerCats.js';
import {
  cardAge, cityFact, dewormFact, messengerUrl, paperFact, parentFact, personalityFacts, phoneUrl, vaccineFact
} from '../public/cardFacts.js';
import { linkedExpenseFields, shareLabel, summarizeBudgets, weekRange } from '../public/budgetMath.js';
import { projectBalance } from '../public/views/financeModules.js';
import { createDb } from '../src/db.js';
import { addDaysIso, splitAmountEvenly, todayIso } from '../src/validators.js';

let server;
let baseUrl;
let tempUploadsDir;

async function api(method, urlPath, { body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, data: json };
}

async function login(username, password) {
  const res = await api('POST', '/api/auth/login', { body: { username, password } });
  assert.equal(res.status, 200, `Expected login 200 for ${username}`);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('HttpOnly'), 'Session cookie must be HttpOnly');
  return setCookie.split(';')[0];
}

before(async () => {
  tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'furvice-test-uploads-'));
  server = createAppServer({ dbPath: ':memory:', uploadsDir: tempUploadsDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await server.closeAll();
  fs.rmSync(tempUploadsDir, { recursive: true, force: true });
});

test('1. Auth, session persistence, role lock, co-owner & superuser isolation', async () => {
  // Unauthenticated access blocked
  const unauthFin = await api('GET', '/api/owner/finances/summary');
  assert.equal(unauthFin.status, 401);
  const unauthAdmin = await api('GET', '/api/admin/owners');
  assert.equal(unauthAdmin.status, 401);

  // Invalid password rejected
  const badLogin = await api('POST', '/api/auth/login', { body: { username: 'hannah', password: 'wrong' } });
  assert.equal(badLogin.status, 401);

  const hannahCookie = await login('hannah', 'hannya2026');
  const claireCookie = await login('claire', 'hannya2026');
  const adminCookie = await login('admin', 'admin2026');

  // Role escalation denied
  const roleChange = await api('PATCH', '/api/owner/settings', {
    cookie: hannahCookie,
    body: { role: 'superuser' }
  });
  assert.equal(roleChange.status, 403);

  // Owner cannot hit admin endpoints
  const ownerAdmin = await api('GET', '/api/admin/owners', { cookie: hannahCookie });
  assert.equal(ownerAdmin.status, 403);

  // Superuser blocked from ALL owner-private routes (finances, cats, reservations, reminders)
  for (const route of [
    '/api/owner/finances/summary',
    '/api/owner/finances/transactions',
    '/api/owner/finances/profitability',
    '/api/owner/cats',
    '/api/owner/reservations',
    '/api/owner/reminders'
  ]) {
    const r = await api('GET', route, { cookie: adminCookie });
    assert.equal(r.status, 403, `Superuser must get 403 on ${route}`);
  }

  // Superuser CAN list & create co-owner accounts
  const listOwners = await api('GET', '/api/admin/owners', { cookie: adminCookie });
  assert.equal(listOwners.status, 200);
  assert.ok(listOwners.data.accounts.some((a) => a.username === 'hannah'));

  // Cross-owner isolation: Claire cannot read/edit Hannah's cats or pass Hannah's breed_id/litter_id
  const hannahCats = await api('GET', '/api/owner/cats', { cookie: hannahCookie });
  const pudding = hannahCats.data.cats.find((c) => c.name === 'Pudding');
  assert.ok(pudding);

  const claireEditPudding = await api('PATCH', `/api/owner/cats/${pudding.id}`, {
    cookie: claireCookie,
    body: { color: 'Tampered' }
  });
  assert.equal(claireEditPudding.status, 404);

  const claireCreateUsingHannahBreed = await api('POST', '/api/owner/cats', {
    cookie: claireCookie,
    body: {
      name: 'Intruder',
      breed_id: pudding.breed_id,
      birth_date: addDaysIso(todayIso(), -60),
      vaccination_summary: 'None'
    }
  });
  assert.equal(claireCreateUsingHannahBreed.status, 404);
});

test('2. Owner-only catalog, shared collectible cat card links, and price-excluded cat export', async () => {
  // Unauthenticated buyers CANNOT browse catalog or single kitten endpoints
  const unauthList = await api('GET', '/api/public/kittens');
  assert.equal(unauthList.status, 401);
  const unauthBreeds = await api('GET', '/api/public/breeds');
  assert.equal(unauthBreeds.status, 401);
  const unauthDetail = await api('GET', '/api/public/kittens/1');
  assert.equal(unauthDetail.status, 401);

  // Superuser cannot browse owner catalog either
  const adminCookie = await login('admin', 'admin2026');
  const adminCatalog = await api('GET', '/api/public/kittens', { cookie: adminCookie });
  assert.equal(adminCatalog.status, 403);

  // Authenticated co-owner sees ONLY her own cats in catalog (never another owner's cats), with prices & medical notes stripped
  const hannahCookie = await login('hannah', 'hannya2026');
  const claireCookie = await login('claire', 'hannya2026');

  const hannahCatalog = await api('GET', '/api/public/kittens', { cookie: hannahCookie });
  assert.equal(hannahCatalog.status, 200);
  assert.ok(hannahCatalog.data.kittens.length >= 4);
  assert.equal(hannahCatalog.data.kittens.some((k) => k.name === 'Misty'), false, 'Hannah must not see Claire cats');
  for (const k of hannahCatalog.data.kittens) {
    assert.ok(['Available', 'Reserved'].includes(k.status), `Unexpected default status ${k.status}`);
    assert.equal('price_php' in k, false, 'Catalog listing must never expose price_php');
    assert.equal('medical_notes' in k, false, 'Catalog listing must never expose medical_notes');
  }

  // Filter for Rehomed & Adult works for owner
  const pubRehomed = await api('GET', '/api/public/kittens?status=Rehomed', { cookie: hannahCookie });
  assert.equal(pubRehomed.status, 200);
  assert.ok(pubRehomed.data.kittens.some((k) => k.name === 'Sesame' && k.status === 'Rehomed'));

  const pubAdult = await api('GET', '/api/public/kittens?status=Adult', { cookie: hannahCookie });
  assert.equal(pubAdult.status, 200);
  assert.ok(pubAdult.data.kittens.some((k) => k.name === 'Kiki' && k.status === 'Adult'));

  // Detail endpoint hides price_php & medical_notes, and blocks cross-owner access
  const puddingPub = hannahCatalog.data.kittens.find((k) => k.name === 'Pudding');
  const detail = await api('GET', `/api/public/kittens/${puddingPub.id}`, { cookie: hannahCookie });
  assert.equal(detail.status, 200);
  assert.equal('price_php' in detail.data.kitten, false);
  assert.equal('medical_notes' in detail.data.kitten, false);

  const claireViewPudding = await api('GET', `/api/public/kittens/${puddingPub.id}`, { cookie: claireCookie });
  assert.equal(claireViewPudding.status, 404);

  // Unshared / unknown collectible card token returns 404
  const missingCard = await api('GET', '/api/shared/card/deadbeefdeadbeefdeadbeefdeadbeef');
  assert.equal(missingCard.status, 404);

  // Cross-owner share/revoke blocked
  const claireSharePudding = await api('POST', `/api/owner/cats/${puddingPub.id}/share`, { cookie: claireCookie, body: {} });
  assert.equal(claireSharePudding.status, 404);

  // Owner shares Pudding -> unauthenticated buyer can view ONLY Pudding's card (zero price, zero medical notes)
  const shareRes = await api('POST', `/api/owner/cats/${puddingPub.id}/share`, { cookie: hannahCookie, body: {} });
  assert.equal(shareRes.status, 200);
  const token1 = shareRes.data.share_token;
  assert.ok(token1 && shareRes.data.share_path === `/card/${token1}`);

  const cardRes = await api('GET', `/api/shared/card/${token1}`);
  assert.equal(cardRes.status, 200);
  assert.equal(cardRes.data.card.name, 'Pudding');
  assert.equal('price_php' in cardRes.data.card, false);
  assert.equal('medical_notes' in cardRes.data.card, false);
  assert.equal('share_token' in cardRes.data.card, false);

  // Regenerating invalidates old token and activates new token
  const regenRes = await api('POST', `/api/owner/cats/${puddingPub.id}/share`, {
    cookie: hannahCookie,
    body: { regenerate: true }
  });
  assert.equal(regenRes.status, 200);
  const token2 = regenRes.data.share_token;
  assert.notEqual(token2, token1);
  assert.equal((await api('GET', `/api/shared/card/${token1}`)).status, 404);
  assert.equal((await api('GET', `/api/shared/card/${token2}`)).status, 200);

  // Revoking disables share link
  const revokeRes = await api('DELETE', `/api/owner/cats/${puddingPub.id}/share`, { cookie: hannahCookie });
  assert.equal(revokeRes.status, 200);
  assert.equal((await api('GET', `/api/shared/card/${token2}`)).status, 404);

  // Owner export excludes price_php and medical_notes
  const exp = await api('GET', `/api/owner/cats/${puddingPub.id}/export`, { cookie: hannahCookie });
  assert.equal(exp.status, 200);
  assert.equal('price_php' in exp.data.export, false);
  assert.equal('medical_notes' in exp.data.export, false);
  assert.equal(exp.data.export.name, 'Pudding');
});

test('3. Cat, breed, health log, and file upload restrictions', async () => {
  const hannahCookie = await login('hannah', 'hannya2026');
  const today = todayIso();

  // Case-insensitive duplicate breed rejected
  const dupBreed = await api('POST', '/api/owner/breeds', {
    cookie: hannahCookie,
    body: { name: 'mUnChKiN' }
  });
  assert.equal(dupBreed.status, 409);

  // Add new custom breed (dynamic flair)
  const newBreed = await api('POST', '/api/owner/breeds', {
    cookie: hannahCookie,
    body: { name: 'Maine Coon' }
  });
  assert.equal(newBreed.status, 201);

  // Invalid calendar date (2026-02-30) and future birth date rejected
  const badDate = await api('POST', '/api/owner/cats', {
    cookie: hannahCookie,
    body: {
      name: 'GhostCat',
      breed_id: newBreed.data.breed.id,
      birth_date: '2026-02-30',
      vaccination_summary: 'Pending'
    }
  });
  assert.equal(badDate.status, 400);

  const futureDate = await api('POST', '/api/owner/cats', {
    cookie: hannahCookie,
    body: {
      name: 'FutureCat',
      breed_id: newBreed.data.breed.id,
      birth_date: addDaysIso(today, 2),
      vaccination_summary: 'Pending'
    }
  });
  assert.equal(futureDate.status, 400);

  const catsRes = await api('GET', '/api/owner/cats', { cookie: hannahCookie });
  const pudding = catsRes.data.cats.find((c) => c.name === 'Pudding');
  const kiki = catsRes.data.cats.find((c) => c.name === 'Kiki');

  // Cat cannot be its own parent; parent must be older
  const selfParent = await api('PATCH', `/api/owner/cats/${pudding.id}`, {
    cookie: hannahCookie,
    body: { mother_id: pudding.id }
  });
  assert.equal(selfParent.status, 400);

  const youngerParent = await api('PATCH', `/api/owner/cats/${kiki.id}`, {
    cookie: hannahCookie,
    body: { mother_id: pudding.id }
  });
  assert.equal(youngerParent.status, 400);

  // Health log cannot be before birth, in future, or carry weight
  const beforeBirthLog = await api('POST', `/api/owner/cats/${pudding.id}/health`, {
    cookie: hannahCookie,
    body: {
      log_type: 'Vaccination',
      title: 'Impossible early shot',
      administered_date: addDaysIso(pudding.birth_date, -1)
    }
  });
  assert.equal(beforeBirthLog.status, 400);

  const weightLog = await api('POST', `/api/owner/cats/${pudding.id}/health`, {
    cookie: hannahCookie,
    body: {
      log_type: 'Vet Checkup',
      title: 'Weight',
      administered_date: today,
      weight_kg: 1.2
    }
  });
  assert.equal(weightLog.status, 400);

  // File upload spoofing (.jpg with HTML bytes), oversized (>5MB), path traversal, and real PNG magic bytes
  const spoofedUpload = await api('POST', `/api/owner/cats/${pudding.id}/photo`, {
    cookie: hannahCookie,
    body: {
      filename: 'fake.jpg',
      data_base64: Buffer.from('<html>not an image</html>').toString('base64')
    }
  });
  assert.equal(spoofedUpload.status, 400);

  const over5Mb = await api('POST', `/api/owner/cats/${pudding.id}/photo`, {
    cookie: hannahCookie,
    body: {
      filename: 'huge.png',
      data_base64: Buffer.alloc(5 * 1024 * 1024 + 100, 0x41).toString('base64')
    }
  });
  assert.equal(over5Mb.status, 413);

  const validPng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
  ]);
  const goodUpload = await api('POST', `/api/owner/cats/${pudding.id}/photo`, {
    cookie: hannahCookie,
    body: {
      filename: 'real.png',
      data_base64: validPng.toString('base64')
    }
  });
  assert.equal(goodUpload.status, 200);
  assert.ok(goodUpload.data.photo_path.startsWith('/uploads/'));

  const traversalStatus = await new Promise((resolve, reject) => {
    const u = new URL(baseUrl);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      method: 'GET',
      path: '/uploads/../../package.json'
    }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(traversalStatus, 403);

  // Clean uploaded test photo back to placeholder
  const delPhoto = await api('DELETE', `/api/owner/cats/${pudding.id}/photo`, { cookie: hannahCookie });
  assert.equal(delPhoto.status, 200);
});

test('4. Reservations, payments, verify, void, complete handover, and refund-cancel', async () => {
  const hannahCookie = await login('hannah', 'hannya2026');
  const today = todayIso();

  const catsRes = await api('GET', '/api/owner/cats', { cookie: hannahCookie });
  const pudding = catsRes.data.cats.find((c) => c.name === 'Pudding');
  const matcha = catsRes.data.cats.find((c) => c.name === 'Matcha');
  const kiki = catsRes.data.cats.find((c) => c.name === 'Kiki');
  const waffles = catsRes.data.cats.find((c) => c.name === 'Waffles');

  // Cannot reserve Reserved or Adult cats
  const resReserved = await api('POST', '/api/owner/reservations', {
    cookie: hannahCookie,
    body: { cat_id: matcha.id, buyer_name: 'Buyer X' }
  });
  assert.equal(resReserved.status, 409);

  const resAdult = await api('POST', '/api/owner/reservations', {
    cookie: hannahCookie,
    body: { cat_id: kiki.id, buyer_name: 'Buyer X' }
  });
  assert.equal(resAdult.status, 409);

  // One buyer can reserve multiple Available kittens (Pudding + Waffles) without buyer contact
  const resPudding = await api('POST', '/api/owner/reservations', {
    cookie: hannahCookie,
    body: {
      cat_id: pudding.id,
      buyer_name: 'Lia Santos',
      agreed_price_php: 19500,
      reservation_fee_php: 4500,
      payment_plan: 'Installment'
    }
  });
  assert.equal(resPudding.status, 201);
  const resId = resPudding.data.reservation.id;
  assert.equal(resPudding.data.reservation.remaining_balance_php, 19500);

  // Price locked on Confirmed reservation
  const mutatePrice = await api('PATCH', `/api/owner/cats/${pudding.id}`, {
    cookie: hannahCookie,
    body: { price_php: 25000 }
  });
  assert.equal(mutatePrice.status, 409);

  // Log payment exceeding balance rejected; negative rejected
  const overPay = await api('POST', `/api/owner/reservations/${resId}/payments`, {
    cookie: hannahCookie,
    body: { payment_kind: 'Installment', amount_php: 20000, payment_method: 'GCash', paid_date: today }
  });
  assert.equal(overPay.status, 400);

  const negPay = await api('POST', `/api/owner/reservations/${resId}/payments`, {
    cookie: hannahCookie,
    body: { payment_kind: 'Installment', amount_php: -500, payment_method: 'Cash', paid_date: today }
  });
  assert.equal(negPay.status, 400);

  // The ₱4,500 reservation fee is recorded and verified in one step (verify again -> 409)
  const p1 = await api('POST', `/api/owner/reservations/${resId}/payments`, {
    cookie: hannahCookie,
    body: { payment_kind: 'Reservation Fee', payment_method: 'GCash', paid_date: today }
  });
  assert.equal(p1.status, 201);
  const paymentId = p1.data.payment_id;
  assert.equal(p1.data.reservation.verified_paid_php, 4500);
  assert.equal(p1.data.reservation.remaining_balance_php, 15000);
  const linkedTxId = p1.data.reservation.payments[0].linked_transaction_id;

  const v2 = await api('POST', `/api/owner/reservations/${resId}/payments/${paymentId}/verify`, {
    cookie: hannahCookie,
    body: {}
  });
  assert.equal(v2.status, 409);

  // Direct edit/void of reservation-linked transaction in Finances blocked with 409
  const directVoid = await api('DELETE', `/api/owner/finances/transactions/${linkedTxId}`, {
    cookie: hannahCookie,
    body: { reason: 'Should fail' }
  });
  assert.equal(directVoid.status, 409);

  // Refund & Cancel creates Refund expense, restores Pudding to Available, blocks double refund
  const beforeSummary = await api('GET', '/api/owner/finances/summary', { cookie: hannahCookie });
  const cancelRes = await api('POST', `/api/owner/reservations/${resId}/refund-cancel`, {
    cookie: hannahCookie,
    body: { reason: 'Buyer backed out', payment_method: 'GCash' }
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.refunded_amount_php, 4500);
  assert.equal(cancelRes.data.reservation.status, 'Cancelled');

  const afterSummary = await api('GET', '/api/owner/finances/summary', { cookie: hannahCookie });
  assert.equal(afterSummary.data.current_balance_php, beforeSummary.data.current_balance_php - 4500);

  const doubleCancel = await api('POST', `/api/owner/reservations/${resId}/refund-cancel`, {
    cookie: hannahCookie,
    body: {}
  });
  assert.equal(doubleCancel.status, 409);

  // Now reserve Waffles (same buyer, multiple kittens) and test Void Payment + Complete Handover
  const resWaffles = await api('POST', '/api/owner/reservations', {
    cookie: hannahCookie,
    body: {
      cat_id: waffles.id,
      buyer_name: 'Lia Santos',
      agreed_price_php: 18000,
      reservation_fee_php: 3000,
      log_initial_fee_paid: true,
      verify_initial_fee: true,
      release_date: today
    }
  });
  assert.equal(resWaffles.status, 201);
  const wafflesResId = resWaffles.data.reservation.id;
  const wafflesPaymentId = resWaffles.data.reservation.payments[0].id;

  // Void that payment in Reservations -> voids linked tx & restores balance to 18000
  const voidPay = await api('DELETE', `/api/owner/reservations/${wafflesResId}/payments/${wafflesPaymentId}`, {
    cookie: hannahCookie,
    body: { reason: 'Wrong transfer reference' }
  });
  assert.equal(voidPay.status, 200);
  assert.equal(voidPay.data.reservation.verified_paid_php, 0);
  assert.equal(voidPay.data.reservation.remaining_balance_php, 18000);

  // Complete Handover transitions reservation -> Completed and cat -> Rehomed (unpaid needs the accepted warning)
  const complete = await api('POST', `/api/owner/reservations/${wafflesResId}/complete`, {
    cookie: hannahCookie,
    body: { release_date: today, accept_unpaid: true }
  });
  assert.equal(complete.status, 200);
  assert.equal(complete.data.reservation.status, 'Completed');
  assert.equal(complete.data.reservation.cat_status, 'Rehomed');
});

test('5. Finances: centavo splitting, negative balance/profit, duplicate guard, audit log & live reminders', async () => {
  // Verify exact centavo split helper on odd amount
  const split = splitAmountEvenly(400, 3);
  assert.deepEqual(split, [133.34, 133.33, 133.33]);
  assert.equal(split.reduce((a, b) => a + b, 0), 400);

  const claireCookie = await login('claire', 'hannya2026');
  const today = todayIso();

  // Claire currently has balance -3200 (negative profit allowed). Add a 400 Activity expense across her 2 kittens
  const claireCats = await api('GET', '/api/owner/cats', { cookie: claireCookie });
  const catIds = claireCats.data.cats.map((c) => c.id);
  assert.equal(catIds.length, 2);

  // Zero/negative amount rejected
  const badAmt = await api('POST', '/api/owner/finances/transactions', {
    cookie: claireCookie,
    body: { tx_type: 'Expense', amount_php: 0, category: 'Potty Litter', payment_method: 'Cash', tx_date: today }
  });
  assert.equal(badAmt.status, 400);

  const actTx = await api('POST', '/api/owner/finances/transactions', {
    cookie: claireCookie,
    body: {
      tx_type: 'Expense',
      amount_php: 400,
      category: 'Potty Litter',
      payment_method: 'GCash',
      tx_date: today,
      description: 'Shared litter test',
      grouping_mode: 'Activity',
      activity_label: 'Potty Litter',
      cat_ids: catIds
    }
  });
  assert.equal(actTx.status, 201);
  assert.equal(actTx.data.transaction.allocations.length, 2);

  // Rapid duplicate blocked with 409
  const dupTx = await api('POST', '/api/owner/finances/transactions', {
    cookie: claireCookie,
    body: {
      tx_type: 'Expense',
      amount_php: 400,
      category: 'Potty Litter',
      payment_method: 'GCash',
      tx_date: today,
      description: 'Shared litter test',
      grouping_mode: 'Activity',
      activity_label: 'Potty Litter',
      cat_ids: catIds
    }
  });
  assert.equal(dupTx.status, 409);

  // Edit transaction -> audit log captures before & after
  const txId = actTx.data.transaction.id;
  const editTx = await api('PATCH', `/api/owner/finances/transactions/${txId}`, {
    cookie: claireCookie,
    body: { amount_php: 500 }
  });
  assert.equal(editTx.status, 200);

  const auditRes = await api('GET', '/api/owner/finances/audit', { cookie: claireCookie });
  assert.equal(auditRes.status, 200);
  const updateLog = auditRes.data.audit_logs.find((l) => l.entity_id === txId && l.action === 'UPDATE');
  assert.ok(updateLog);
  assert.equal(JSON.parse(updateLog.before_json).amount_php, 400);
  assert.equal(JSON.parse(updateLog.after_json).amount_php, 500);

  // Per-litter profitability reflects Claire's 3200 + 500 = 3700 negative net profit accurately
  const prof = await api('GET', '/api/owner/finances/profitability', { cookie: claireCookie });
  assert.equal(prof.status, 200);
  assert.equal(prof.data.litters[0].total_costs_php, 3700);
  assert.equal(prof.data.litters[0].net_profit_php, -3700);

  // Hannah's live reminders include health due/overdue, weekly unpaid (>7 days), food refill (>14 days), and upcoming release
  const hannahCookie = await login('hannah', 'hannya2026');
  const rem = await api('GET', '/api/owner/reminders', { cookie: hannahCookie });
  assert.equal(rem.status, 200);
  assert.ok(rem.data.health.length >= 2, 'Expected due/overdue health reminders');
  assert.ok(rem.data.unpaid_reservations.some((u) => u.cat_name === 'Matcha' && u.week_number >= 1));
  assert.ok(rem.data.supply_refills.some((s) => s.supply === 'Cat Food'));
  assert.ok(rem.data.upcoming_releases.some((r) => r.cat_name === 'Matcha'));
});

test('6. Undo & Edit recovery: reservation edit, undo handover, undo void, health edit/delete, litter & cat delete', async () => {
  const hannahCookie = await login('hannah', 'hannya2026');
  const today = todayIso();

  // 1. Edit Completed reservation typo (e.g. price corrected) and Undo Handover (reopen)
  const resList = await api('GET', '/api/owner/reservations', { cookie: hannahCookie });
  const sesameRes = resList.data.reservations.find((r) => r.cat_name === 'Sesame' && r.status === 'Completed');
  assert.ok(sesameRes);

  // Reject agreed_price_php lower than logged payments (17500)
  const badPriceEdit = await api('PATCH', `/api/owner/reservations/${sesameRes.id}`, {
    cookie: hannahCookie,
    body: { agreed_price_php: 10000 }
  });
  assert.equal(badPriceEdit.status, 400);

  // Valid edit on Completed reservation succeeds & updates buyer_name / meetup_location
  const goodEdit = await api('PATCH', `/api/owner/reservations/${sesameRes.id}`, {
    cookie: hannahCookie,
    body: { buyer_name: 'Daniela M. Updated', agreed_price_php: 18000, meetup_location: 'Katipunan Hub' }
  });
  assert.equal(goodEdit.status, 200);
  assert.equal(goodEdit.data.reservation.buyer_name, 'Daniela M. Updated');
  assert.equal(goodEdit.data.reservation.agreed_price_php, 18000);

  // Undo Handover reopens Completed -> Confirmed and Sesame -> Reserved
  const reopen = await api('POST', `/api/owner/reservations/${sesameRes.id}/reopen`, {
    cookie: hannahCookie,
    body: {}
  });
  assert.equal(reopen.status, 200);
  assert.equal(reopen.data.reservation.status, 'Confirmed');
  assert.equal(reopen.data.reservation.cat_status, 'Reserved');

  // Cannot reopen twice
  const reopenTwice = await api('POST', `/api/owner/reservations/${sesameRes.id}/reopen`, {
    cookie: hannahCookie,
    body: {}
  });
  assert.equal(reopenTwice.status, 409);

  // 2. Undo Void restores voided non-linked transaction & balance
  const txCreate = await api('POST', '/api/owner/finances/transactions', {
    cookie: hannahCookie,
    body: {
      tx_type: 'Expense',
      amount_php: 750,
      category: 'Cleaning Supplies',
      payment_method: 'Cash',
      tx_date: today,
      description: 'Undo void test'
    }
  });
  assert.equal(txCreate.status, 201);
  const newTxId = txCreate.data.transaction.id;

  const beforeVoidSummary = await api('GET', '/api/owner/finances/summary', { cookie: hannahCookie });
  const voidRes = await api('DELETE', `/api/owner/finances/transactions/${newTxId}`, {
    cookie: hannahCookie,
    body: { reason: 'Accidental void' }
  });
  assert.equal(voidRes.status, 200);

  const afterVoidSummary = await api('GET', '/api/owner/finances/summary', { cookie: hannahCookie });
  assert.equal(afterVoidSummary.data.current_balance_php, beforeVoidSummary.data.current_balance_php + 750);

  const restoreRes = await api('POST', `/api/owner/finances/transactions/${newTxId}/restore`, {
    cookie: hannahCookie,
    body: {}
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.data.transaction.is_void, 0);

  const afterRestoreSummary = await api('GET', '/api/owner/finances/summary', { cookie: hannahCookie });
  assert.equal(afterRestoreSummary.data.current_balance_php, beforeVoidSummary.data.current_balance_php);

  // 3. Health log edit & delete, plus cat/litter delete guards
  const catsRes = await api('GET', '/api/owner/cats', { cookie: hannahCookie });
  const pudding = catsRes.data.cats.find((c) => c.name === 'Pudding');
  const hlCreate = await api('POST', `/api/owner/cats/${pudding.id}/health`, {
    cookie: hannahCookie,
    body: { log_type: 'Vet Checkup', title: 'Typo check', administered_date: today }
  });
  assert.equal(hlCreate.status, 201);
  const hlId = hlCreate.data.log.id;

  const hlEdit = await api('PATCH', `/api/owner/cats/${pudding.id}/health/${hlId}`, {
    cookie: hannahCookie,
    body: { title: 'Corrected checkup', notes: 'All clear' }
  });
  assert.equal(hlEdit.status, 200);
  assert.equal(hlEdit.data.log.title, 'Corrected checkup');

  const hlDel = await api('DELETE', `/api/owner/cats/${pudding.id}/health/${hlId}`, { cookie: hannahCookie });
  assert.equal(hlDel.status, 200);

  // Non-empty litter cannot be deleted (409), empty litter & clean cat can be deleted (200)
  const littersRes = await api('GET', '/api/owner/litters', { cookie: hannahCookie });
  const nonEmptyLitter = littersRes.data.litters.find((l) => l.cats.length > 0);
  const delNonEmpty = await api('DELETE', `/api/owner/litters/${nonEmptyLitter.id}`, { cookie: hannahCookie });
  assert.equal(delNonEmpty.status, 409);

  const tempLitter = await api('POST', '/api/owner/litters', {
    cookie: hannahCookie,
    body: { litter_name: 'Temp Mistake Litter', litter_date: today, parent_breeds: 'Munchkin' }
  });
  assert.equal(tempLitter.status, 201);

  const tempCat = await api('POST', '/api/owner/cats', {
    cookie: hannahCookie,
    body: {
      name: 'TempMistakeCat',
      breed_id: pudding.breed_id,
      litter_id: tempLitter.data.litter.id,
      birth_date: addDaysIso(today, -30),
      vaccination_summary: 'Pending'
    }
  });
  assert.equal(tempCat.status, 201);

  // Sesame has reservation history -> delete blocked (409)
  const sesame = catsRes.data.cats.find((c) => c.name === 'Sesame');
  const delSesame = await api('DELETE', `/api/owner/cats/${sesame.id}`, { cookie: hannahCookie });
  assert.equal(delSesame.status, 409);

  // Delete clean temp cat, then empty temp litter
  const delTempCat = await api('DELETE', `/api/owner/cats/${tempCat.data.cat.id}`, { cookie: hannahCookie });
  assert.equal(delTempCat.status, 200);
  const delTempLitter = await api('DELETE', `/api/owner/litters/${tempLitter.data.litter.id}`, { cookie: hannahCookie });
  assert.equal(delTempLitter.status, 200);
});

test('7. Optional cat and litter icons save, clear, and reject unknown values', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const breedId = (await api('GET', '/api/owner/cats', { cookie })).data.cats[0].breed_id;
  const litterBody = { litter_name: 'Icon Litter', litter_date: todayIso(), parent_breeds: 'Munchkin' };
  const catBody = { name: 'Icon Cat', breed_id: breedId, birth_date: addDaysIso(todayIso(), -20), vaccination_summary: 'Pending' };

  for (const [kind, base, body] of [['litter', '/api/owner/litters', litterBody], ['cat', '/api/owner/cats', catBody]]) {
    const bad = await api('POST', base, { cookie, body: { ...body, icon: '../logo' } });
    assert.equal(bad.status, 400);

    const made = await api('POST', base, { cookie, body: { ...body, icon: 'calico' } });
    assert.equal(made.status, 201);
    assert.equal(made.data[kind].icon, 'calico');
    const url = `${base}/${made.data[kind].id}`;

    // Leaving the icon out of an update keeps it
    const kept = await api('PATCH', url, { cookie, body: {} });
    assert.equal(kept.data[kind].icon, 'calico');
    assert.equal((await api('PATCH', url, { cookie, body: { icon: 'dog' } })).status, 400);
    const cleared = await api('PATCH', url, { cookie, body: { icon: '' } });
    assert.equal(cleared.data[kind].icon, '');

    assert.equal((await api('DELETE', url, { cookie })).status, 200);
  }
});

test('8. Budgets save a picture and color, can be edited, and stay private to their owner', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const other = await login('claire', 'hannya2026');
  const base = '/api/owner/budgets';
  const body = { name: 'Test Budget', limit_php: 1000, period: 'Weekly', categories: ['Vet Care'] };

  assert.equal((await api('POST', base, { cookie, body: { ...body, image: '../logo' } })).status, 400);
  assert.equal((await api('POST', base, { cookie, body: { ...body, color: 'red' } })).status, 400);

  const made = await api('POST', base, { cookie, body: { ...body, image: 'food', color: 'sky' } });
  assert.equal(made.status, 201);
  assert.equal(made.data.budget.image, 'food');
  assert.equal(made.data.budget.color, 'sky');
  const url = `${base}/${made.data.budget.id}`;

  // Only the sent fields change
  const edited = await api('PATCH', url, { cookie, body: { image: '', limit_php: 1500 } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.budget.image, '');
  assert.equal(edited.data.budget.limit_php, 1500);
  assert.equal(edited.data.budget.color, 'sky');
  assert.equal(edited.data.budget.period, 'Weekly');
  assert.deepEqual(edited.data.budget.categories, ['Vet Care']);

  assert.equal((await api('PATCH', url, { cookie, body: { limit_php: 0 } })).status, 400);
  assert.equal((await api('PATCH', url, { cookie: other, body: { name: 'Taken' } })).status, 404);
  assert.equal((await api('DELETE', url, { cookie })).status, 200);
});

test('8b. Linked budgets count only the share of their own cats or litters', () => {
  const now = new Date(2026, 5, 15, 7);
  const cats = [
    { id: 1, name: 'Pudding', litter_id: 1 }, { id: 2, name: 'Matcha', litter_id: 1 }, { id: 3, name: 'Sesame', litter_id: 1 },
    { id: 4, name: 'Biscuit', litter_id: 2 }, { id: 5, name: 'Waffles', litter_id: 2 }, { id: 6, name: 'Kiki', litter_id: null }
  ];
  const litters = [{ id: 1, litter_name: 'Spring Fold Litter' }, { id: 2, litter_name: 'Velvet Coat Litter' }, { id: 3, litter_name: 'Empty Litter' }];
  const spend = (amount, { split = [], ...rest } = {}) => ({
    tx_type: 'Expense', category: 'Vet Care', tx_date: '2026-06-10', amount_php: amount, is_void: 0, litter_id: null, cat_id: null,
    allocations: splitAmountEvenly(amount, split.length || 1).slice(0, split.length)
      .map((share, i) => ({ cat_id: split[i], allocated_amount_php: share })),
    ...rest
  });
  const budget = (scope, ids, extra = {}) => ({ categories: ['ALL'], limit_php: 1000, period: 'Monthly', scope, scope_ids: ids, ...extra });
  const sum = (b, tx, lists = { cats, litters }) => summarizeBudgets([b], tx, { ...lists, now })[0];
  const spent = (b, tx, lists) => sum(b, tx, lists).spent;

  // Split: each budget gets only its own shares, and the litters together give the full price once
  const shared = [spend(1400, { split: [1, 2, 3, 4, 5] })];
  assert.equal(spent(budget('all', []), shared), 1400);
  assert.equal(spent(budget('litters', [1]), shared), 840);
  assert.equal(spent(budget('litters', [2]), shared), 560);
  assert.equal(spent(budget('litters', [1, 2]), shared), 1400);
  assert.equal(spent(budget('litters', [1, 1]), shared), 840);
  assert.equal(spent(budget('cats', [2]), shared), 280);
  assert.equal(spent(budget('cats', [2, 4]), shared), 560);
  assert.equal(spent(budget('cats', [6]), shared), 0);
  assert.deepEqual(sum(budget('cats', [2]), shared).expenses.map((t) => [t.counted_php, t.amount_php, t.shareOf]), [[280, 1400, ['Matcha']]]);

  // Tagged to one cat (its litter is saved with it), to a litter only, and to nobody
  const tagged = [spend(500, { cat_id: 2, litter_id: 1 }), spend(70, { litter_id: 1 }), spend(9, {})];
  assert.equal(spent(budget('cats', [2]), tagged), 500);
  assert.equal(spent(budget('cats', [1]), tagged), 0);
  assert.equal(spent(budget('litters', [1]), tagged), 570);
  assert.equal(spent(budget('litters', [2]), tagged), 0);
  assert.equal(spent(budget('all', []), tagged), 579);

  // Voided expenses, income, other categories and other months never count
  const ignored = [
    spend(50, { cat_id: 2, is_void: 1 }), spend(50, { cat_id: 2, tx_type: 'Income' }),
    spend(50, { cat_id: 2, category: 'Cleaning Supplies' }), spend(50, { cat_id: 2, tx_date: '2026-05-31' })
  ];
  assert.equal(spent(budget('cats', [2], { categories: ['Vet Care'] }), ignored), 0);
  assert.equal(spent(budget('cats', [2], { categories: ['Cleaning'] }), ignored), 50);

  // Uneven centavos add up exactly
  const uneven = [spend(100, { split: [1, 2, 3] }), spend(0.1, { cat_id: 1, litter_id: 1 }), spend(0.2, { cat_id: 1, litter_id: 1 })];
  assert.equal(spent(budget('cats', [1]), uneven), 33.64);
  assert.equal(spent(budget('cats', [2]), uneven), 33.33);
  assert.equal(spent(budget('litters', [1]), uneven), 100.3);

  // Shares follow a cat that moved to another litter, like Per-Litter Profit
  const moved = { cats: cats.map((c) => (c.id === 2 ? { ...c, litter_id: 2 } : c)), litters };
  assert.equal(spent(budget('litters', [1]), shared, moved), 560);
  assert.equal(spent(budget('litters', [2]), shared, moved), 840);
  assert.equal(spent(budget('cats', [2]), shared, moved), 280);

  // Deleted cats and litters: the others stay, and nobody left means nothing, not everything
  const without = { cats: cats.filter((c) => c.id !== 2), litters: litters.filter((l) => l.id !== 3) };
  assert.equal(spent(budget('cats', [2, 4]), shared, without), 280);
  for (const gone of [sum(budget('cats', [2]), shared, without), sum(budget('litters', [3]), shared, without), sum(budget('cats', []), shared)]) {
    assert.equal(gone.spent, 0);
    assert.equal(gone.whoMissing, true);
  }

  // Weekly budgets count exactly 7 local days, also before 8 AM in the Philippines
  assert.deepEqual(weekRange(now), { from: '2026-06-09', to: '2026-06-15' });
  assert.deepEqual(weekRange(new Date(2026, 2, 3, 0, 5)), { from: '2026-02-25', to: '2026-03-03' });
  const days = Array.from({ length: 10 }, (_, i) => spend(1, { tx_date: `2026-06-${String(i + 7).padStart(2, '0')}` }));
  assert.equal(spent(budget('all', [], { period: 'Weekly' }), days), 7);

  // The new expense opened from a card is linked to the same cats or litters
  const link = (scope, ids) => linkedExpenseFields(sum(budget(scope, ids), []), cats);
  assert.equal(link('all', []), null);
  assert.deepEqual(link('cats', [2]), { grouping_mode: 'None', cat_id: 2 });
  assert.deepEqual(link('cats', [2, 4]), { grouping_mode: 'Activity', cat_ids: [2, 4] });
  assert.deepEqual(link('litters', [1]), { grouping_mode: 'Litter', litter_id: 1 });
  assert.deepEqual(link('litters', [1, 2]), { grouping_mode: 'Activity', cat_ids: [1, 2, 3, 4, 5] });
  assert.deepEqual(link('litters', [3]), { grouping_mode: 'None', litter_id: 3 });

  assert.equal(shareLabel(['Matcha'], 'cats'), "Matcha's share");
  assert.equal(shareLabel(['Matcha', 'Waffles'], 'cats'), "Matcha and Waffles' share");
  assert.equal(shareLabel(['A', 'B', 'C'], 'cats'), "3 cats' share");
});

test('8c. Budgets can only be linked to the own cats or litters, and deleted ones leave the list', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const other = await login('claire', 'hannya2026');
  const base = '/api/owner/budgets';
  const body = { name: 'Linked Budget', limit_php: 1000, period: 'Monthly', categories: ['ALL'] };
  const send = (extra, as = cookie) => api('POST', base, { cookie: as, body: { ...body, ...extra } });

  const cats = (await api('GET', '/api/owner/cats', { cookie })).data.cats;
  const litter = (await api('GET', '/api/owner/litters', { cookie })).data.litters[0];

  // Whole cattery when nothing is chosen
  const plain = await send({});
  assert.equal(plain.data.budget.scope, 'all');
  assert.deepEqual(plain.data.budget.scope_ids, []);

  assert.equal((await send({ scope: 'dogs', scope_ids: [1] })).status, 400);
  assert.equal((await send({ scope: 'constructor', scope_ids: [1] })).status, 400);
  for (const scope_ids of [undefined, [], 'x']) assert.equal((await send({ scope: 'cats', scope_ids })).status, 400);
  assert.equal((await send({ scope: 'cats', scope_ids: [cats[0].id, 999999] })).status, 404);
  assert.equal((await send({ scope: 'cats', scope_ids: [cats[0].id] }, other)).status, 404);
  assert.equal((await send({ scope: 'litters', scope_ids: [litter.id] }, other)).status, 404);

  const made = await send({ scope: 'litters', scope_ids: [litter.id, litter.id] });
  assert.equal(made.status, 201);
  assert.deepEqual([made.data.budget.scope, made.data.budget.scope_ids], ['litters', [litter.id]]);
  const url = `${base}/${made.data.budget.id}`;

  // Saving without the choice keeps it; another owner never sees or changes it
  const kept = await api('PATCH', url, { cookie, body: { name: 'Renamed' } });
  assert.deepEqual([kept.data.budget.scope, kept.data.budget.scope_ids], ['litters', [litter.id]]);
  assert.equal((await api('PATCH', url, { cookie: other, body: { scope: 'all' } })).status, 404);
  assert.ok(!(await api('GET', base, { cookie: other })).data.budgets.some((b) => b.id === made.data.budget.id));

  // Deleted cats leave the list, and the budget never turns into whole cattery
  const newCat = async (name) => (await api('POST', '/api/owner/cats', {
    cookie, body: { name, breed_id: cats[0].breed_id, birth_date: '2026-01-01', vaccination_summary: 'None', status: 'Adult' }
  })).data.cat.id;
  const [a, b] = [await newCat('Budget Cat A'), await newCat('Budget Cat B')];
  const changed = await api('PATCH', url, { cookie, body: { scope: 'cats', scope_ids: [a, b] } });
  assert.deepEqual([changed.data.budget.scope, changed.data.budget.scope_ids], ['cats', [a, b]]);
  const now = async () => {
    const found = (await api('GET', base, { cookie })).data.budgets.find((x) => x.id === made.data.budget.id);
    return [found.scope, found.scope_ids];
  };
  assert.equal((await api('DELETE', `/api/owner/cats/${a}`, { cookie })).status, 200);
  assert.deepEqual(await now(), ['cats', [b]]);
  assert.equal((await api('DELETE', `/api/owner/cats/${b}`, { cookie })).status, 200);
  assert.deepEqual(await now(), ['cats', []]);
  assert.equal((await api('PATCH', url, { cookie, body: { limit_php: 5 } })).data.budget.scope, 'cats');

  const back = await api('PATCH', url, { cookie, body: { scope: 'all' } });
  assert.deepEqual([back.data.budget.scope, back.data.budget.scope_ids], ['all', []]);
  for (const id of [plain.data.budget.id, made.data.budget.id]) assert.equal((await api('DELETE', `${base}/${id}`, { cookie })).status, 200);
});

test('9. Goals save a picture and color, can be edited, and stay private to their owner', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const other = await login('claire', 'hannya2026');
  const base = '/api/owner/goals';
  const body = { name: 'Test Goal', target_php: 1000, target_date: '2030-01-31', manual_saved_php: 200, categories: ['Stud Fee'] };

  assert.equal((await api('POST', base, { cookie, body: { ...body, image: 'food' } })).status, 400);
  assert.equal((await api('POST', base, { cookie, body: { ...body, color: 'red' } })).status, 400);

  const made = await api('POST', base, { cookie, body: { ...body, image: 'playpen', color: 'sky' } });
  assert.equal(made.status, 201);
  assert.equal(made.data.goal.image, 'playpen');
  assert.equal(made.data.goal.color, 'sky');
  const url = `${base}/${made.data.goal.id}`;

  // Only the sent fields change
  const edited = await api('PATCH', url, { cookie, body: { image: '', target_php: 1500 } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.goal.image, '');
  assert.equal(edited.data.goal.target_php, 1500);
  assert.equal(edited.data.goal.color, 'sky');
  assert.equal(edited.data.goal.target_date, '2030-01-31');
  assert.equal(edited.data.goal.manual_saved_php, 200);
  assert.deepEqual(edited.data.goal.categories, ['Stud Fee']);

  assert.equal((await api('PATCH', url, { cookie, body: { target_php: 0 } })).status, 400);
  assert.equal((await api('PATCH', url, { cookie: other, body: { name: 'Taken' } })).status, 404);
  assert.equal((await api('DELETE', url, { cookie })).status, 200);
});

test('10. Wallets and transfers stay private and never change income, expenses or the balance', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const other = await login('claire', 'hannya2026');
  const admin = await login('admin', 'admin2026');
  const base = '/api/owner/finances';
  const summary = async () => (await api('GET', `${base}/summary`, { cookie })).data;
  const wallets = async (who = cookie) => (await api('GET', `${base}/balances`, { cookie: who })).data.wallets;
  const balanceOf = async (name) => (await wallets()).find((w) => w.name === name)?.balance_php;
  const move = (from, to, amount, who = cookie) => api('POST', `${base}/transfers`, { cookie: who, body: { from_key: from, to_key: to, amount_php: amount } });
  const record = (type, category, method, amount) => api('POST', `${base}/transactions`, {
    cookie, body: { tx_type: type, category, payment_method: method, amount_php: amount, description: `wallet test ${method}` }
  });

  assert.equal((await api('GET', `${base}/balances`, { cookie: admin })).status, 403);
  assert.deepEqual((await wallets()).map((w) => w.name), ['GCash', 'Bank', 'Cash on Hand']);
  assert.equal((await record('Income', 'Other Income', 'GCash', 1000)).status, 201);

  // Names: required, unique, and not one of the built-in wallets
  for (const name of ['', 'cash on hand', 'GCASH']) {
    assert.equal((await api('POST', `${base}/wallets`, { cookie, body: { name, icon: 'phone' } })).status, 400);
  }
  const made = await api('POST', `${base}/wallets`, { cookie, body: { name: 'Maya', icon: 'phone' } });
  assert.equal(made.status, 201);
  assert.equal((await api('POST', `${base}/wallets`, { cookie, body: { name: 'maya', icon: 'phone' } })).status, 400);
  const key = `wallet:${made.data.id}`;
  const url = `${base}/wallets/${made.data.id}`;

  // A transfer moves money between wallets and changes nothing else
  const before = await summary();
  const gcash = await balanceOf('GCash');
  const moved = await move('GCash', key, 300.5);
  assert.equal(moved.status, 201);
  assert.equal(await balanceOf('Maya'), 300.5);
  assert.equal(await balanceOf('GCash'), Math.round((gcash - 300.5) * 100) / 100);
  assert.deepEqual(await summary(), before);
  assert.equal((await move('GCash', 'GCash', 1)).status, 400);
  assert.equal((await move(key, 'Cash', 300.51)).status, 400);
  assert.equal((await move(key, 'Cash', -5)).status, 400);

  // The new wallet can be chosen for a transaction, and an edit keeps it
  const tx = await record('Expense', 'Vet Care', 'Maya', 100);
  assert.equal(tx.data.transaction.payment_method, 'Maya');
  const txUrl = `${base}/transactions/${tx.data.transaction.id}`;
  assert.equal((await api('PATCH', txUrl, { cookie, body: { amount_php: 50.5 } })).data.transaction.payment_method, 'Maya');
  assert.equal(await balanceOf('Maya'), 250);
  assert.equal((await record('Expense', 'Vet Care', 'Unknown', 5)).status, 400);

  // Another owner cannot see, use, change or undo any of it
  assert.equal((await wallets(other)).some((w) => w.name === 'Maya'), false);
  assert.equal((await move(key, 'Cash', 1, other)).status, 400);
  assert.equal((await api('PATCH', url, { cookie: other, body: { name: 'Taken', icon: 'box' } })).status, 404);
  assert.equal((await api('DELETE', url, { cookie: other })).status, 404);
  assert.equal((await api('DELETE', `${base}/transfers/${moved.data.id}`, { cookie: other })).status, 404);

  // Only an empty wallet can be removed, and old transactions keep its name
  assert.equal((await api('DELETE', url, { cookie })).status, 409);
  assert.equal((await move(key, 'Cash', 250)).status, 201);
  assert.equal((await api('DELETE', url, { cookie })).status, 200);
  assert.equal(await balanceOf('Maya'), undefined);
  assert.equal((await record('Expense', 'Vet Care', 'Maya', 5)).status, 400);
  const listed = (await api('GET', `${base}/transactions`, { cookie })).data.transactions;
  assert.equal(listed.find((t) => t.id === tx.data.transaction.id).payment_method, 'Maya');

  // Money left in a removed wallet brings it back, so the wallets always add up
  assert.equal((await api('DELETE', txUrl, { cookie, body: {} })).status, 200);
  assert.equal(await balanceOf('Maya'), 50.5);
  const total = (await wallets()).reduce((sum, w) => sum + w.balance_php, 0);
  assert.equal(Math.round(total * 100) / 100, (await summary()).current_balance_php);
});

// Small helpers for the tests below
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const F = '/api/owner/finances';
const as = (cookie) => async (method, url, body, expected = method === 'POST' ? 201 : 200) => {
  const res = await api(method, url, { cookie, body });
  assert.equal(res.status, expected, `${method} ${url}: ${JSON.stringify(res.data)}`);
  return res.data;
};
async function addCat(call, name, extra = {}) {
  const { breeds } = await call('GET', '/api/owner/breeds');
  return (await call('POST', '/api/owner/cats', {
    name, breed_id: breeds[0].id, birth_date: addDaysIso(todayIso(), -400), status: 'Available', price_php: 10000, vaccination_summary: 'None', ...extra
  })).cat;
}
const record = (call, type, amount, extra = {}) => call('POST', `${F}/transactions`, {
  tx_type: type, amount_php: amount, category: type === 'Income' ? 'Other Income' : 'Other Expense',
  tx_date: todayIso(), grouping_mode: 'None', ...extra
});
const wallet = async (call, key) => (await call('GET', `${F}/balances`)).wallets.find((w) => w.key === key);

test('11. Owners cannot switch to, or see the total of, another owner', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  for (const [method, url] of [['GET', '/api/auth/accounts'], ['POST', '/api/auth/switch-account'], ['POST', '/api/auth/create-account'], ['PUT', `${F}/balance-shares`]]) {
    await hannah(method, url, method === 'GET' ? undefined : { user_id: 2, viewer_ids: [2], username: 'x', display_name: 'x' }, 404);
  }
  const { people } = await hannah('GET', `${F}/balances`);
  assert.equal(people.length, 1);
  assert.equal(people[0].is_me, true);
});

test('12. Five wrong passwords block that username for a while, whether it exists or not', async () => {
  const admin = as(await login('admin', 'admin2026'));
  await admin('POST', '/api/admin/owners', { username: 'locktest', password: 'locktest123', display_name: 'Lock', cattery_name: 'Lock Cattery' });
  const attempt = (url, username, password) => api('POST', url, { body: { username, password } });

  // A correct password starts the count again
  for (let i = 0; i < 4; i++) assert.equal((await attempt('/api/auth/login', 'locktest', 'no')).status, 401);
  assert.equal((await attempt('/api/auth/login', 'locktest', 'locktest123')).status, 200);

  for (const [url, name] of [['/api/auth/login', 'locktest'], ['/api/auth/login', 'nobody-here'], ['/api/visitor/login', 'nobody-here']]) {
    const answers = [];
    for (let i = 0; i < 5; i++) answers.push(await attempt(url, name, 'no'));
    assert.deepEqual(answers.map((a) => a.status), [401, 401, 401, 401, 429]);
    assert.equal(answers[4].data.error, 'Too many wrong passwords. Try again in 5 minutes.');
  }
  assert.equal((await attempt('/api/auth/login', 'locktest', 'locktest123')).status, 429, 'blocked even with the right password');
  await login('hannah', 'hannya2026'); // other usernames still work
});

test('13. Marking a health alert as done keeps the old record and clears the alert', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const claire = as(await login('claire', 'hannya2026'));
  const cat = await addCat(hannah, 'Done Tester');
  const today = todayIso();
  const url = `/api/owner/cats/${cat.id}/health`;
  const { log } = await hannah('POST', url, { log_type: 'Deworming', title: 'Dose 1', administered_date: addDaysIso(today, -14), next_due_date: today });
  const alerts = async () => (await hannah('GET', '/api/owner/reminders')).health.filter((h) => h.cat_id === cat.id);
  assert.equal((await alerts()).length, 1);

  await claire('POST', `${url}/${log.id}/done`, {}, 404);
  await hannah('POST', `${url}/${log.id}/done`, { administered_date: addDaysIso(today, 1) }, 400);
  await hannah('POST', `${url}/${log.id}/done`, { administered_date: today, next_due_date: today }, 400);
  await hannah('POST', `${url}/${log.id}/done`, { administered_date: today, next_due_date: addDaysIso(today, 5) });
  await hannah('POST', `${url}/${log.id}/done`, {}, 409);

  assert.deepEqual((await alerts()).map((h) => h.next_due_date), [addDaysIso(today, 5)]);
  const { logs } = await hannah('GET', url);
  assert.equal(logs.length, 2);
  assert.equal(logs.find((l) => l.id === log.id).next_due_date, today);

  // A new due date on the old record starts a new alert
  await hannah('PATCH', `${url}/${log.id}`, { next_due_date: addDaysIso(today, 2) });
  assert.equal((await alerts()).length, 2);
});

test('14. Cancelling can give back everything, part of it, or nothing', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const cat = await addCat(hannah, 'Refund Tester');
  const book = async (paid) => {
    const { reservation: r } = await hannah('POST', '/api/owner/reservations', {
      cat_id: cat.id, buyer_name: 'Buyer', agreed_price_php: 10000, reservation_fee_php: 3000, payment_plan: 'Installment'
    });
    if (paid) await hannah('POST', `/api/owner/reservations/${r.id}/payments`, { payment_kind: 'Installment', amount_php: paid, payment_method: 'GCash', verify_now: true });
    return `/api/owner/reservations/${r.id}/refund-cancel`;
  };
  const refunds = async () => (await hannah('GET', `${F}/transactions`)).transactions.filter((t) => t.category === 'Refund' && t.cat_id === cat.id);

  let url = await book(5000);
  for (const bad of [-1, 5000.01, 'abc', null]) await hannah('POST', url, { refund_amount_php: bad }, 400);
  await hannah('POST', url, { refund_amount_php: 100, payment_method: 'No Such Wallet' }, 400);
  let { reservation } = await hannah('POST', url, { refund_amount_php: 2000, payment_method: 'Bank Transfer' }, 200);
  assert.deepEqual([reservation.status, reservation.refunded_amount_php, reservation.kept_php], ['Cancelled', 2000, 3000]);
  assert.deepEqual((await refunds()).map((t) => [t.amount_php, t.payment_method]), [[2000, 'Bank Transfer']]);

  ({ reservation } = await hannah('POST', await book(3000), { refund_amount_php: 0 }, 200));
  assert.deepEqual([reservation.refunded_amount_php, reservation.kept_php], [0, 3000]);
  assert.equal((await refunds()).length, 1, 'a refund of 0 records no expense');

  ({ reservation } = await hannah('POST', await book(3000), {}, 200));
  assert.equal(reservation.refunded_amount_php, 3000);
  assert.deepEqual((await refunds()).map((t) => t.payment_method).sort(), ['Bank Transfer', 'Unassigned']);
});

test('15. A cat that passed away keeps its records but cannot be reserved, shared or alerted', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const cat = await addCat(hannah, 'Angel Tester');
  const url = `/api/owner/cats/${cat.id}`;
  await hannah('POST', `${url}/health`, { log_type: 'Vaccination', title: 'Shot', administered_date: addDaysIso(todayIso(), -9), next_due_date: todayIso() });
  await hannah('POST', `${url}/share`, {}, 200);
  const booking = { cat_id: cat.id, buyer_name: 'Buyer', agreed_price_php: 100, reservation_fee_php: 0, payment_plan: 'Full' };

  const { reservation } = await hannah('POST', '/api/owner/reservations', booking);
  await hannah('PATCH', url, { status: 'Passed Away' }, 409);
  await hannah('POST', `/api/owner/reservations/${reservation.id}/refund-cancel`, {}, 200);

  const { cat: gone } = await hannah('PATCH', url, { status: 'Passed Away' });
  assert.deepEqual([gone.status, gone.share_token], ['Passed Away', null]);
  await hannah('POST', '/api/owner/reservations', booking, 409);
  await hannah('POST', `${url}/share`, {}, 409);
  assert.ok(!(await hannah('GET', '/api/owner/reminders')).health.some((h) => h.cat_id === cat.id));
  assert.equal((await hannah('GET', `${url}/health`)).logs.length, 1);
  assert.equal((await hannah('PATCH', url, { status: 'Available' })).cat.status, 'Available');
});

test('16. Calendar reminders save their time and can be edited by their owner', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const claire = as(await login('claire', 'hannya2026'));
  const base = '/api/owner/custom-reminders';
  const { reminder } = await hannah('POST', base, { reminder_date: todayIso(), reminder_time: '14:30', icon_type: 'vet', title: 'Vet' });
  assert.equal(reminder.reminder_time, '14:30');
  await claire('PATCH', `${base}/${reminder.id}`, { title: 'Hijack' }, 404);
  await hannah('PATCH', `${base}/${reminder.id}`, { reminder_time: '25:00' }, 400);
  await hannah('PATCH', `${base}/${reminder.id}`, { title: ' ' }, 400);
  const { reminder: edited } = await hannah('PATCH', `${base}/${reminder.id}`, { title: 'Vet moved', reminder_time: '', notes: 'Bring card' });
  assert.deepEqual([edited.title, edited.reminder_time, edited.notes, edited.icon_type], ['Vet moved', '', 'Bring card', 'vet']);
});

test('17. Money without a payment method stays Unassigned until a wallet is chosen', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const claire = as(await login('claire', 'hannya2026'));
  const cat = await addCat(hannah, 'Wallet Tester');
  const { reservation: r } = await hannah('POST', '/api/owner/reservations', {
    cat_id: cat.id, buyer_name: 'Buyer', agreed_price_php: 9000, reservation_fee_php: 1000, payment_plan: 'Installment', log_initial_fee_paid: true, verify_initial_fee: true
  });
  assert.equal(r.payments[0].payment_method, 'Unassigned');
  const { transaction: a } = await record(hannah, 'Expense', 111);
  const { transaction: b } = await record(hannah, 'Income', 222, { payment_method: '' });
  assert.deepEqual([a.payment_method, b.payment_method], ['Unassigned', 'Unassigned']);

  const open = async () => (await hannah('GET', `${F}/transactions`)).transactions.filter((t) => t.payment_method === 'Unassigned');
  assert.equal((await wallet(hannah, 'Unassigned')).name, 'Unassigned');
  const assign = `${F}/assign-wallet`;
  await claire('POST', assign, { transaction_ids: [a.id], payment_method: 'GCash' }, 409);
  await hannah('POST', assign, { transaction_ids: [a.id], payment_method: 'Unassigned' }, 400);
  await hannah('POST', assign, { transaction_ids: [], payment_method: 'GCash' }, 409);
  await hannah('POST', `${F}/transfers`, { from_key: 'Unassigned', to_key: 'GCash', amount_php: 1, transfer_date: todayIso() }, 400);
  await hannah('POST', `${F}/wallets`, { name: 'unassigned', icon: 'box' }, 400);

  // Reservation payments can be assigned here, and Reservations shows the wallet too
  await hannah('POST', `${F}/wallets`, { name: 'Maya Assign', icon: 'phone' });
  const fee = (await open()).find((t) => t.cat_id === cat.id && t.tx_type === 'Income');
  await hannah('POST', assign, { transaction_ids: [fee.id], payment_method: 'Maya Assign' }, 200);
  await hannah('POST', assign, { transaction_ids: [fee.id], payment_method: 'Cash' }, 409);
  const saved = (await hannah('GET', '/api/owner/reservations')).reservations.find((x) => x.id === r.id);
  assert.equal(saved.payments[0].payment_method, 'Maya Assign');

  await hannah('POST', assign, { transaction_ids: (await open()).map((t) => t.id), payment_method: 'Cash' }, 200);
  assert.equal((await open()).length, 0);
  assert.equal(await wallet(hannah, 'Unassigned'), undefined, 'the card is hidden at 0');
});

test('18. Each account of an owner has its own money, and shares everything else', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const hannah = as(cookie);
  const claire = as(await login('claire', 'hannya2026'));
  const base = '/api/owner/accounts';
  const balance = async () => (await hannah('GET', `${F}/summary`)).current_balance_php;
  const use = (id, who = hannah, expected = 200) => who('POST', `${base}/use`, { account_id: id }, expected);
  const mainBalance = await balance();
  const mainWallets = (await hannah('GET', `${F}/balances`)).wallets;

  await hannah('POST', base, { name: '  ' }, 400);
  await hannah('POST', base, { name: 'Bad', photo: { filename: 'x.png', data_base64: Buffer.from('not a picture').toString('base64') } }, 400);
  const { id } = await hannah('POST', base, { name: 'Side Fund', photo: { filename: 'x.png', data_base64: TINY_PNG } });
  await hannah('POST', base, { name: 'side fund' }, 400);
  const list = (await hannah('GET', base)).accounts;
  assert.deepEqual(list.map((a) => [a.is_main, a.is_current]), [[true, true], [false, false]]);
  assert.match(list[1].photo_path, /^\/uploads\//);

  // Another owner cannot see, use, change or remove it
  assert.equal((await claire('GET', base)).accounts.length, 1);
  await use(id, claire, 404);
  await claire('PATCH', `${base}/${id}`, { name: 'Mine' }, 404);
  await claire('DELETE', `${base}/${id}`, undefined, 404);

  await use(id);
  assert.equal((await hannah('GET', '/api/auth/me')).user.account_name, 'Side Fund');
  assert.equal(await balance(), 0);
  assert.ok((await hannah('GET', `${F}/balances`)).wallets.every((w) => w.id === null), 'wallets are separate');
  const cats = (await hannah('GET', '/api/owner/cats')).cats;
  assert.ok(cats.length > 0, 'cats are shared');
  const { transaction } = await record(hannah, 'Expense', 640, { category: 'Food - Dry', payment_method: 'GCash' });
  assert.equal(await balance(), -640);

  // A verified reservation payment goes to the account being used
  const cat = await addCat(hannah, 'Account Tester');
  await hannah('POST', '/api/owner/reservations', {
    cat_id: cat.id, buyer_name: 'Buyer', agreed_price_php: 9000, reservation_fee_php: 1000, payment_plan: 'Installment', log_initial_fee_paid: true, verify_initial_fee: true
  });
  assert.equal(await balance(), 360);
  await hannah('DELETE', `${base}/${id}`, undefined, 409);

  await use(null);
  assert.equal(await balance(), mainBalance);
  assert.deepEqual((await hannah('GET', `${F}/balances`)).wallets, mainWallets);
  await hannah('PATCH', `${F}/transactions/${transaction.id}`, { amount_php: 1 }, 404);
  await hannah('DELETE', `${F}/transactions/${transaction.id}`, { reason: 'x' }, 404);
  const ids = async (query) => (await hannah('GET', `${F}/transactions${query}`)).transactions.map((t) => t.id);
  assert.ok(!(await ids('')).includes(transaction.id));
  assert.ok((await ids('?accounts=all')).includes(transaction.id), 'budgets and goals count every account');
  const people = (await hannah('GET', `${F}/balances`)).people;
  assert.deepEqual(people.map((p) => p.daily_totals.at(-1).total_php), [mainBalance, 360]);

  // Signing in again starts with the main account; an unused account can be removed
  await use(id);
  assert.equal((await as(await login('hannah', 'hannya2026'))('GET', '/api/auth/me')).user.account_id, null);
  await use(null);
  const { id: spare } = await hannah('POST', base, { name: 'Spare' });
  await hannah('PATCH', `${base}/${spare}`, { name: 'Spare Two' });
  await use(spare);
  await hannah('DELETE', `${base}/${spare}`);
  assert.equal((await hannah('GET', '/api/auth/me')).user.account_id, null);
});

test('19. A pregnant cat gives birth: a new litter with all the kittens, or nothing at all', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const claire = as(await login('claire', 'hannya2026'));
  const base = '/api/owner/pregnancies';
  const mother = await addCat(hannah, 'Mama', { sex: 'Female' });
  const father = await addCat(hannah, 'Papa', { sex: 'Male' });
  const gone = await addCat(hannah, 'Gone', { sex: 'Female', status: 'Passed Away' });
  for (const id of [father.id, gone.id, 9999]) await hannah('POST', base, { cat_id: id }, 400);
  await claire('POST', base, { cat_id: mother.id }, 400);
  const { id } = await hannah('POST', base, { cat_id: mother.id });
  await hannah('POST', base, { cat_id: mother.id }, 409);
  assert.equal((await claire('GET', base)).pregnancies.length, 0);

  const count = async () => [(await hannah('GET', '/api/owner/cats')).cats.length, (await hannah('GET', '/api/owner/litters')).litters.length];
  const before = await count();
  const birth = `${base}/${id}/birth`;
  const kittens = [{ name: 'Bean', sex: 'Male' }, { name: 'Pea' }];
  await claire('POST', birth, { kittens }, 404);
  for (const bad of [
    { kittens: [] },
    { kittens: [{ name: 'Bean' }, { name: '' }] },
    { kittens: [{ name: 'Bean' }, { name: 'bean' }] },
    { kittens: [{ name: 'Bean', sex: 'Cat' }] },
    { kittens, father_id: mother.id },
    { kittens, birth_date: addDaysIso(todayIso(), 1) },
    { kittens, birth_date: mother.birth_date }
  ]) {
    const res = await api('POST', birth, { cookie: await login('hannah', 'hannya2026'), body: bad });
    assert.ok([400, 409].includes(res.status), JSON.stringify(bad));
  }
  assert.deepEqual(await count(), before, 'nothing is saved after a mistake');

  const born = await hannah('POST', birth, { father_id: father.id, kittens });
  assert.equal(born.litter_name, "Mama's Litter");
  const babies = (await hannah('GET', '/api/owner/cats')).cats.filter((c) => c.litter_id === born.litter_id);
  assert.deepEqual(babies.map((c) => [c.name, c.sex, c.status, c.mother_id, c.father_id, c.breed_id, c.birth_date, c.vaccination_summary]).sort(), [
    ['Bean', 'Male', 'Available', mother.id, father.id, mother.breed_id, todayIso(), 'Not yet vaccinated'],
    ['Pea', '', 'Available', mother.id, father.id, mother.breed_id, todayIso(), 'Not yet vaccinated']
  ]);
  assert.ok(!(await hannah('GET', base)).pregnancies.some((p) => p.cat_id === mother.id));
  await hannah('POST', birth, { kittens }, 404);

  // She can be added again later, and taken off the list
  const { id: again } = await hannah('POST', base, { cat_id: mother.id });
  await hannah('DELETE', `${base}/${again}`);
});

test('20. An older database is updated safely, without losing anything', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'furvice-test-db-'));
  const file = path.join(dir, 'old.db');
  const first = createAppServer({ dbPath: file, uploadsDir: dir });
  await first.closeAll();

  // Put the three tables back to the rules they had before
  const old = new DatabaseSync(file);
  old.exec('PRAGMA foreign_keys = OFF;');
  const tables = ['cats', 'transactions', 'reservation_payments'];
  const sqlOf = (db, t) => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t).sql;
  for (const t of tables) {
    const sql = sqlOf(old, t).replace(", 'Passed Away')", ')').replace(", 'Unassigned')", ')')
      .replace('breed_id INTEGER REFERENCES', 'breed_id INTEGER NOT NULL REFERENCES');
    assert.notEqual(sql, sqlOf(old, t));
    old.exec(`${sql.replace(/^CREATE TABLE\s+"?\w+"?/i, 'CREATE TABLE old_copy')}; INSERT INTO old_copy SELECT * FROM ${t}; DROP TABLE ${t}; ALTER TABLE old_copy RENAME TO ${t};`);
  }
  assert.throws(() => old.exec("UPDATE cats SET status = 'Passed Away' WHERE id = 1"));
  assert.throws(() => old.exec('UPDATE cats SET breed_id = NULL WHERE id = 1'));
  const names = old.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((x) => x.name);
  const dump = (db) => names.map((n) => [n, db.prepare(`SELECT * FROM ${n}`).all().map((row) => JSON.stringify(row)).sort()]);
  const before = dump(old);
  assert.ok(before.find(([n]) => n === 'transactions')[1].length > 0);
  old.close();

  for (let start = 0; start < 3; start++) {
    const db = createDb(file);
    assert.deepEqual(dump(db), before);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    db.close();
  }
  const db = createDb(file);
  db.exec("UPDATE cats SET status = 'Passed Away' WHERE id = 1; UPDATE transactions SET payment_method = 'Unassigned' WHERE id = 1;");
  assert.throws(() => db.exec("UPDATE cats SET status = 'Something' WHERE id = 1"));
  db.exec('UPDATE cats SET breed_id = NULL WHERE id = 1');
  assert.throws(() => db.exec('UPDATE cats SET breed_id = 9999 WHERE id = 1'));

  // A breed an owner named "Unassigned" gets another name and keeps its cats
  db.exec("UPDATE breeds SET name = 'unassigned' WHERE id = 1;");
  db.close();
  for (let start = 0; start < 2; start++) {
    const again = createDb(file);
    assert.equal(again.prepare('SELECT name FROM breeds WHERE id = 1').get().name, 'unassigned (mine)');
    again.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('21. Planned Outlook subtracts every day of spending and never promises too much', () => {
  const today = '2026-12-30';
  const spend = (amount_php, daysAgo, extra = {}) => ({ tx_type: 'Expense', amount_php, tx_date: addDaysIso(today, -daysAgo), is_void: 0, ...extra });
  const round = (v) => Math.round(v * 100) / 100;
  const outlook = (currentBalance, transactions) => projectBalance({ currentBalance, transactions, today });

  // Old, voided, future and income records do not count
  const o = outlook(14000, [
    spend(3900, 0), spend(1000, 6), spend(1000, 29),
    spend(999, 30), spend(999, -1), spend(999, 1, { is_void: 1 }), spend(999, 1, { tx_type: 'Income' })
  ]);
  assert.equal(round(o.perDay), 196.67);
  assert.deepEqual([0, 10, 20, 30].map((d) => round(o.usual.on(d))), [14000, 12033.33, 10066.67, 8100]);
  assert.equal(round(o.lowest), 8100);
  assert.equal(o.runsOut, null);
  assert.equal(o.busy.pace, 700, 'the busiest 7 days');

  // ₱100 a day: the last peso is gone on day 14, and the amount stops at zero
  const low = outlook(1350, [spend(3000, 3)]);
  assert.equal(low.runsOut, addDaysIso(today, 14));
  assert.equal(low.lowest, 0);
  assert.equal(outlook(3000, [spend(3000, 3)]).runsOut, addDaysIso(today, 30));
  assert.equal(outlook(3001, [spend(3000, 3)]).runsOut, null);

  const none = outlook(500, []);
  assert.deepEqual([none.perDay, none.lowest, none.busy, none.runsOut], [0, 500, null, null]);
  const below = outlook(-500, [spend(3000, 3)]);
  assert.deepEqual([below.lowest, below.busy], [-500, null]);
});

test('22. Breeds are optional, stay private, and a cat without one never disappears', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const hannah = as(cookie);
  const claire = as(await login('claire', 'hannya2026'));

  // Litters
  const { litter } = await hannah('POST', '/api/owner/litters', { litter_name: 'No Breed Litter', litter_date: todayIso() });
  assert.equal(litter.parent_breeds, '');
  await hannah('PATCH', `/api/owner/litters/${litter.id}`, { parent_breeds: 'Munchkin' });
  assert.equal((await hannah('PATCH', `/api/owner/litters/${litter.id}`, { parent_breeds: '' })).litter.parent_breeds, '');

  // Breeds
  await hannah('POST', '/api/owner/breeds', { name: ' uNassigned ' }, 400);
  const { breed } = await hannah('POST', '/api/owner/breeds', { name: 'Toyger' });
  await hannah('POST', '/api/owner/breeds', { name: 'TOYGER' }, 409);
  await claire('DELETE', `/api/owner/breeds/${breed.id}`, undefined, 404);
  assert.equal((await claire('GET', '/api/owner/breeds')).breeds.some((b) => b.id === breed.id), false);
  const theirs = await addCat(claire, 'Their Cat');
  await claire('PATCH', `/api/owner/cats/${theirs.id}`, { breed_id: breed.id }, 404);

  // Cats: with a breed, then without
  const birth = { birth_date: addDaysIso(todayIso(), -500), sex: 'Female', litter_id: litter.id };
  const cat = await addCat(hannah, 'Plain', { ...birth, breed_id: breed.id });
  await hannah('DELETE', `/api/owner/breeds/${breed.id}`, undefined, 409);
  await hannah('PATCH', `/api/owner/cats/${cat.id}`, { breed_id: 'abc' }, 404);
  const { cat: plain } = await hannah('PATCH', `/api/owner/cats/${cat.id}`, { breed_id: null });
  assert.deepEqual([plain.breed_id, plain.breed_name, plain.placeholder_label], [null, null, 'Photo Placeholder — Plain']);
  await hannah('DELETE', `/api/owner/breeds/${breed.id}`);
  assert.equal((await addCat(hannah, 'Plain Too', { breed_id: undefined })).breed_id, null);

  // Lists, search and litter
  const inList = async (url, key) => (await hannah('GET', url))[key].some((c) => c.id === cat.id);
  assert.ok(await inList('/api/owner/cats', 'cats'));
  assert.ok(await inList('/api/public/kittens?q=unassigned', 'kittens'));
  assert.ok(await inList('/api/public/kittens?breed=unassigned', 'kittens'));
  assert.equal((await hannah('GET', `/api/public/kittens/${cat.id}`)).kitten.name, 'Plain');
  assert.equal((await hannah('GET', '/api/owner/litters')).litters.find((l) => l.id === litter.id).cats.length, 1);

  // Shared card, saved card and exported file leave the breed out
  const { share_token: token } = await hannah('POST', `/api/owner/cats/${cat.id}/share`, {}, 200);
  const { card } = await hannah('GET', `/api/shared/card/${token}`);
  assert.equal(card.breed_name, null);
  assert.doesNotMatch(JSON.stringify(card), /unassigned/i);
  const visitor = as((await api('POST', '/api/visitor/login', { body: { username: 'visitor', password: 'visitor2026' } })).headers.get('set-cookie').split(';')[0]);
  await visitor('POST', '/api/visitor/cards', { share_token: token });
  assert.equal((await visitor('GET', '/api/visitor/cards')).cards.find((c) => c.cat_id === cat.id).breed_name, null);
  assert.equal('breed' in (await hannah('GET', `/api/owner/cats/${cat.id}/export`)).export, false);
  assert.doesNotMatch(await hannah('GET', `/api/owner/cats/${cat.id}/export?format=html`), /Breed<|unassigned|undefined|null/i);

  // Pregnant list and kittens: the litter uses the breed of the parent that has one
  const father = await addCat(hannah, 'Known Dad', { sex: 'Male', birth_date: birth.birth_date });
  for (const [name, father_id, parentBreeds] of [['Kit One', null, ''], ['Kit Two', father.id, father.breed_name]]) {
    const { id } = await hannah('POST', '/api/owner/pregnancies', { cat_id: cat.id });
    const born = await hannah('POST', `/api/owner/pregnancies/${id}/birth`, { father_id, kittens: [{ name }] });
    const saved = (await hannah('GET', '/api/owner/litters')).litters.find((l) => l.id === born.litter_id);
    assert.equal(saved.parent_breeds, parentBreeds);
    assert.deepEqual(saved.cats.map((c) => [c.name, c.breed_name]), [[name, null]]);
  }

  // Reservation, from start to handover
  const { reservation } = await hannah('POST', '/api/owner/reservations', { cat_id: cat.id, buyer_name: 'Buyer', agreed_price_php: 1000 });
  assert.ok((await hannah('GET', '/api/owner/reservations')).reservations.some((r) => r.id === reservation.id && r.breed_name === null));
  assert.equal((await hannah('PATCH', `/api/owner/reservations/${reservation.id}`, { buyer_name: 'New Buyer' })).reservation.buyer_name, 'New Buyer');
});

test('23. The All Cats filters work alone and together, and every sort order is right', () => {
  const cat = (id, name, extra) => ({
    id, name, cat_code: `CAT-${id}`, breed_id: null, breed_name: null, status: 'Available', sex: '', litter_id: null,
    birth_date: addDaysIso('2026-12-30', -extra.age_days), release_ready: extra.age_days >= 90, price_php: null, ...extra
  });
  const cats = [
    cat(5, 'milo', { age_days: 20, breed_id: 1, breed_name: 'Munchkin', sex: 'Male', price_php: 500 }),
    cat(4, 'Zoe', { age_days: 365, sex: 'Female', litter_id: 7 }),
    cat(3, 'Ash', { age_days: 366, status: 'Adult', sex: 'Female', price_php: 9000 }),
    cat(2, 'Bo', { age_days: 90, breed_id: 2, breed_name: 'Ragdoll', price_php: 0 }),
    cat(1, 'Old', { age_days: 5000, status: 'Passed Away' })
  ];
  const ids = (chosen) => {
    const filters = emptyCatFilters();
    for (const [key, val] of Object.entries(chosen)) filters[key] = Array.isArray(val) ? new Set(val) : val;
    return applyCatFilters(cats, filters).map((c) => c.id);
  };
  const cases = [
    [{}, [5, 4, 3, 2, 1]],
    [{ breed: [''] }, [4, 3, 1]],
    [{ breed: ['1', '2'] }, [5, 2]],
    [{ status: ['Adult', 'Passed Away'] }, [3, 1]],
    [{ sex: [''] }, [2, 1]],
    [{ age: ['young'] }, [5]],
    [{ age: ['ready'] }, [4, 2]],
    [{ age: ['overYear'] }, [3]],
    [{ litter: ['7'] }, [4]],
    [{ litter: [''] }, [5, 3, 2, 1]],
    [{ search: ' UNASSIGNED ' }, [4, 3, 1]],
    [{ search: 'null' }, []],
    [{ breed: [''], sex: ['Female'], age: ['ready', 'overYear'], sort: 'nameAz' }, [3, 4]],
    [{ sort: 'youngest' }, [5, 2, 4, 3, 1]],
    [{ sort: 'oldest' }, [1, 3, 4, 2, 5]],
    [{ sort: 'nameAz' }, [3, 2, 5, 1, 4]],
    [{ sort: 'nameZa' }, [4, 1, 5, 2, 3]],
    [{ sort: 'priceLow' }, [2, 5, 3, 4, 1]],
    [{ sort: 'priceHigh' }, [3, 5, 2, 4, 1]]
  ];
  for (const [chosen, expected] of cases) assert.deepEqual(ids(chosen), expected, JSON.stringify(chosen));
  assert.deepEqual(cats.map((c) => c.id), [5, 4, 3, 2, 1], 'the list itself is not changed');
});

// Reservation payments: the balance, Finances and the wallets must always tell the same story
async function paymentTools(user) {
  const owner = as(await login(user, 'hannya2026'));
  const cat = await addCat(owner, `Payer ${user} ${Math.random()}`, { birth_date: addDaysIso(todayIso(), -200) });
  let id;
  return {
    owner,
    cat,
    async book(fields = {}) {
      const { reservation } = await owner('POST', '/api/owner/reservations', {
        cat_id: cat.id, buyer_name: 'Buyer', agreed_price_php: 23000, reservation_fee_php: 5000, ...fields
      });
      id = reservation.id;
      return reservation;
    },
    url: (rest = '') => `/api/owner/reservations/${id}${rest}`,
    pay: (payment_kind, fields = {}, status = 201) => owner('POST', `/api/owner/reservations/${id}/payments`, { payment_kind, ...fields }, status),
    async check(paid, total = 23000) {
      const r = (await owner('GET', '/api/owner/reservations')).reservations.find((x) => x.id === id);
      const { transactions } = await owner('GET', `${F}/transactions`);
      const income = transactions.filter((t) => t.cat_id === cat.id && t.tx_type === 'Income' && !t.is_void);
      assert.equal(r.verified_paid_php, paid);
      assert.equal(r.remaining_balance_php, Math.round((total - paid) * 100) / 100);
      assert.equal(Math.round(income.reduce((sum, t) => sum + t.amount_php, 0) * 100) / 100, paid, 'Finances matches');
      return r;
    }
  };
}
const walletBalances = async (owner) => Object.fromEntries((await owner('GET', `${F}/balances`)).wallets.map((w) => [w.name, w.balance_php]));

test('24. The reservation fee and the full payment take one step, and the server sets the amounts', async () => {
  const t = await paymentTools('hannah');
  assert.equal((await t.book()).fee_due_php, 5000);

  // A sent amount is ignored, and the money is in Finances right away
  const fee = await t.pay('Reservation Fee', { amount_php: 1 });
  assert.deepEqual([fee.recorded_php, fee.reservation.fee_due_php, fee.reservation.unlogged_php], [5000, 0, 18000]);
  await t.check(5000);
  await t.pay('Reservation Fee', {}, 409);
  await t.check(5000);

  // Removing the fee takes it out of Finances, keeps the record, and the fee can be recorded again
  const removed = await t.owner('DELETE', t.url(`/payments/${fee.payment_id}`), {}, 200);
  assert.equal(removed.reservation.fee_due_php, 5000);
  assert.deepEqual(removed.reservation.payments.map((p) => p.is_void), [1]);
  await t.check(0);
  await t.pay('Reservation Fee');

  const full = await t.pay('Full Balance', { amount_php: 99999999 });
  assert.equal(full.recorded_php, 18000);
  assert.equal(full.reservation.paid_in_full, true);
  await t.check(23000);
  for (const kind of ['Full Balance', 'Reservation Fee', 'Installment']) await t.pay(kind, { amount_php: 1 }, 409);
  await t.check(23000);
});

test('25. Installments, small balances and edited prices never go past the agreed price', async () => {
  const t = await paymentTools('hannah');
  await t.book({ agreed_price_php: 1000.5, reservation_fee_php: 300 });
  for (const amount_php of [0, -5, 0.001, 'abc', null, undefined, 1000.51]) await t.pay('Installment', { amount_php }, 400);
  await t.pay('Unknown', { amount_php: 1 }, 400);
  await t.pay('Installment', { amount_php: 1, paid_date: addDaysIso(todayIso(), 1) }, 400);
  await t.check(0, 1000.5);

  await t.pay('Installment', { amount_php: 400.25 });
  assert.equal((await t.check(400.25, 1000.5)).fee_due_php, 300);
  await t.pay('Installment', { amount_php: 300.3 });
  assert.equal((await t.check(700.55, 1000.5)).fee_due_php, 0, 'less than the fee is left');
  await t.pay('Reservation Fee', {}, 409);

  await t.owner('PATCH', t.url(), { agreed_price_php: 700 }, 400);
  await t.owner('PATCH', t.url(), { agreed_price_php: 1200 }, 200);
  assert.equal((await t.pay('Full Balance')).recorded_php, 499.45);
  await t.check(1200, 1200);

  // No fee, and a free cat
  const noFee = await paymentTools('hannah');
  assert.equal((await noFee.book({ reservation_fee_php: 0 })).fee_due_php, 0);
  await noFee.pay('Reservation Fee', {}, 400);
  const free = await paymentTools('hannah');
  const reservation = await free.book({ agreed_price_php: 0, reservation_fee_php: 0 });
  assert.deepEqual([reservation.remaining_balance_php, reservation.fee_due_php], [0, 0]);
  await free.pay('Full Balance', {}, 409);
  await free.owner('POST', free.url('/complete'), { release_date: todayIso() }, 200);
});

test('26. Pending payments count once, and a full payment confirms them', async () => {
  const pending = { log_initial_fee_paid: true, payment_method: 'Cash' };
  const t = await paymentTools('hannah');
  let r = await t.book(pending);
  assert.deepEqual([r.remaining_balance_php, r.unlogged_php, r.fee_due_php], [23000, 18000, 0]);
  await t.pay('Reservation Fee', {}, 409);
  assert.match((await t.pay('Installment', { amount_php: 18000.01 }, 400)).error, /18000\.00.*5000\.00 is pending/);

  assert.equal((await t.pay('Full Balance', { payment_method: 'GCash' })).recorded_php, 23000);
  r = await t.check(23000);
  assert.deepEqual(r.payments.map((p) => [p.payment_kind, p.amount_php, p.payment_method, p.verified]), [
    ['Reservation Fee', 5000, 'Cash', 1], ['Full Balance', 18000, 'GCash', 1]
  ]);

  // Pending money that covers everything: the full payment only confirms it
  const all = await paymentTools('hannah');
  await all.book({ ...pending, reservation_fee_php: 23000 });
  assert.equal((await all.pay('Full Balance')).recorded_php, 23000);
  assert.equal((await all.check(23000)).payments.length, 1);

  // Confirm one, or remove it while it is still pending
  const one = await paymentTools('hannah');
  r = await one.book(pending);
  await one.owner('POST', one.url(`/payments/${r.payments[0].id}/verify`), {}, 200);
  await one.check(5000);
  const gone = await paymentTools('hannah');
  r = await gone.book(pending);
  await gone.owner('DELETE', gone.url(`/payments/${r.payments[0].id}`), {}, 200);
  assert.equal((await gone.check(0)).fee_due_php, 5000);
});

test('27. A payment goes to one of your own wallets, and never to those of another owner', async () => {
  const t = await paymentTools('hannah');
  const claire = await paymentTools('claire');
  await t.owner('POST', `${F}/wallets`, { name: 'Maya Savings', icon: 'savings' });
  await claire.owner('POST', `${F}/wallets`, { name: 'Claire Only', icon: 'box' });
  await t.book();
  const before = await walletBalances(t.owner);
  for (const payment_method of ['Claire Only', 'No Such Wallet']) await t.pay('Full Balance', { payment_method }, 400);
  assert.deepEqual(await walletBalances(t.owner), before);

  const first = await t.pay('Reservation Fee', { payment_method: 'Maya Savings' });
  await t.pay('Installment', { payment_method: 'Bank Transfer', amount_php: 1000 });
  await t.pay('Full Balance');
  const after = await walletBalances(t.owner);
  assert.deepEqual(
    ['Maya Savings', 'Bank', 'Unassigned', 'GCash', 'Cash on Hand'].map((n) => Math.round(((after[n] || 0) - (before[n] || 0)) * 100) / 100),
    [5000, 1000, 17000, 0, 0]
  );
  assert.deepEqual((await t.check(23000)).payments.map((p) => p.payment_method), ['Maya Savings', 'Bank Transfer', 'Unassigned']);
  await t.owner('DELETE', t.url(`/payments/${first.payment_id}`), {}, 200);
  assert.equal((await walletBalances(t.owner))['Maya Savings'], 0);

  // Another owner cannot see or change this reservation
  for (const [method, rest, body] of [
    ['POST', '/payments', { payment_kind: 'Full Balance' }],
    ['POST', `/payments/${first.payment_id}/verify`, {}],
    ['DELETE', `/payments/${first.payment_id}`, {}],
    ['POST', '/complete', { accept_unpaid: true, release_date: todayIso() }]
  ]) await claire.owner(method, t.url(rest), body, 404);
  await t.check(18000);
});

test('28. An unpaid handover needs the accepted warning, a paid one does not', async () => {
  const t = await paymentTools('hannah');
  await t.book({ release_date: todayIso(), log_initial_fee_paid: true });
  for (const accept_unpaid of [undefined, false, 'true', 1]) {
    assert.match((await t.owner('POST', t.url('/complete'), { accept_unpaid }, 409)).error, /23000\.00 is still unpaid/);
  }
  await t.owner('POST', t.url('/complete'), { accept_unpaid: true, release_date: '2020-01-01' }, 400);
  assert.equal((await t.owner('POST', t.url('/complete'), { accept_unpaid: true }, 200)).reservation.status, 'Completed');
  await t.pay('Full Balance', {}, 409);

  await t.owner('POST', t.url('/reopen'), {}, 200);
  await t.pay('Full Balance');
  assert.equal((await t.owner('POST', t.url('/complete'), {}, 200)).reservation.status, 'Completed');
  await t.check(23000);
});

test('Shared card facts: saved notes become short text, and nothing is made up', async () => {
  const today = '2026-12-30';
  const vacc = (text, logs = []) => vaccineFact(text, logs, today)?.short ?? null;
  const worm = (text) => dewormFact(text, [], today)?.short ?? null;
  const paper = (text) => paperFact(text)?.short ?? null;

  // Every demo cat has three short facts and a note that can be read
  const cookie = await login('hannah', 'hannya2026');
  const { cats } = (await api('GET', '/api/owner/cats', { cookie })).data;
  for (const cat of cats.filter((c) => c.vaccination_summary && c.personality && c.deworming_summary)) {
    for (const short of [vacc(cat.vaccination_summary), worm(cat.deworming_summary)]) assert.ok(short && short.length <= 13, `${cat.name}: ${short}`);
    const { nickname, traits } = personalityFacts(cat.personality);
    assert.ok(nickname || traits.length, cat.name);
    assert.ok(traits.length <= 3);
  }

  assert.equal(vacc('1st 4-in-1 completed; 2nd booster scheduled'), '1 of 2');
  assert.equal(vacc('2x 4-in-1 Core Vaccine completed'), '2 doses');
  assert.equal(vacc('Complete 4-in-1 + Anti-Rabies (Annual booster up to date)'), 'Up to date');
  assert.equal(vacc('4-in-1'), 'Done');
  assert.equal(vaccineFact('1st 4-in-1 completed; 2nd booster scheduled', [
    { log_type: 'Vaccination', title: '4-in-1 Core Booster #2', administered_date: '2026-12-12' }
  ], today).detail, 'Dose 1 done · booster Dec 12');
  assert.equal(worm('3x Dewormed (Pyrantel)'), '3×');
  assert.equal(worm('Quarterly deworming completed'), 'Done');
  assert.equal(paper('Clinic Vaccination Card + Pedigree Copy'), 'Pedigree');
  assert.deepEqual(paperFact('Official Clinic Vaccination Card (No registry papers)'), { short: 'Clinic card', items: ['Official clinic vaccine card'] });
  assert.equal(paper('CFA Slip Available'), 'CFA slip');

  // Not there, or not done yet
  for (const text of ['', null, 'None', 'N/A', '—', 'Unknown', 'Pending', 'not yet', 'Pending 1st dose', 'No vaccine yet', 'Unvaccinated']) {
    assert.equal(vacc(text), null, `vaccine: ${text}`);
    assert.equal(worm(text), null, `deworming: ${text}`);
  }
  for (const text of ['', 'none', 'No papers', 'No registry papers', 'Pending final booster before release', 'Papers to follow']) {
    assert.equal(paper(text), null, `papers: ${text}`);
  }

  const matcha = personalityFacts('Calm observer, enjoys afternoon window naps and gentle brushing.');
  assert.equal(matcha.nickname, 'Calm Observer Kitten');
  assert.deepEqual(matcha.traits.map((t) => t.title), ['Window nap', 'Gentle brush']);
  assert.deepEqual(personalityFacts(''), { nickname: '', traits: [] });
  // A "not" is never turned into a nice habit
  for (const text of ['Does not like brushing', 'Calm, but does not like naps, brushing or laps', 'Never sleeps near windows', 'Hates being picked up', "Doesn't purr", 'Not friendly']) {
    const { nickname, traits } = personalityFacts(text);
    assert.deepEqual(traits.map((t) => t.title), ['Good to know'], text);
    assert.doesNotMatch(nickname, /friendly/i);
    assert.match(traits[0].line, /not|never|hates|n't/i);
  }

  assert.deepEqual(parentFact('Kiki (Scottish Fold)'), { name: 'Kiki', breed: 'Scottish Fold' });
  assert.equal(parentFact('Unknown'), null);
  assert.equal(cityFact('Quezon City — Vertis North / Katipunan'), 'Quezon City');
  assert.deepEqual([5, 102, 400, 1100].map((d) => Object.values(cardAge(d)).join(' ')), ['5 days', '14 wk', '13 mo', '3 yrs']);

  // Only real Messenger, Facebook and phone links can open
  assert.equal(messengerUrl('m.me/hannyacattery.hannah'), 'https://m.me/hannyacattery.hannah');
  assert.equal(phoneUrl('+63 917 820 4110'), 'tel:+639178204110');
  for (const bad of ['javascript:alert(1)//m.me/x', 'https://evil.com/m.me/x', 'https://m.me@evil.com/x', 'm.me.evil.com/a', 'data:text/html,x', 'http://notfacebook.com/x']) {
    assert.equal(messengerUrl(bad), '', bad);
    assert.equal(phoneUrl(bad), '', bad);
  }
});

test('29. Automatic alerts can be closed, stay closed, and come back when there is something new', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const claire = as(await login('claire', 'hannya2026'));
  const today = todayIso();
  const url = '/api/owner/reminders';
  const close = (who, alert, status = 200) => who('POST', `${url}/close`, { alert }, status);
  const names = (rem) => [...rem.supply_refills, ...rem.unpaid_reservations, ...rem.upcoming_releases].map((a) => a.alert);
  const isOpen = async (who, alert) => names(await who('GET', url)).includes(alert);

  // Supplies: closed for good until a later refill is late too
  const litter = 'supply:Potty Litter';
  await hannah('PATCH', '/api/owner/settings', { litter_refill_days: 2 });
  const before = await hannah('GET', url);
  assert.ok(names(before).includes(litter));
  const claireBefore = names(await claire('GET', url));
  await close(hannah, litter);
  const after = await hannah('GET', url);
  assert.equal(after.total_count, before.total_count - 1);
  assert.ok(!names(after).includes(litter));
  assert.deepEqual(names(await claire('GET', url)), claireBefore, 'another owner keeps their own alerts');
  await close(hannah, litter, 404);
  assert.equal(await isOpen(as(await login('hannah', 'hannya2026')), litter), false, 'still closed after signing in again');
  const buyLitter = (daysAgo) => hannah('POST', '/api/owner/finances/transactions', {
    tx_type: 'Expense', category: 'Potty Litter', amount_php: 100, tx_date: addDaysIso(today, -daysAgo), notes: `Refill ${daysAgo}`
  });
  await buyLitter(1);
  assert.equal(await isOpen(hannah, litter), false, 'a new refill that is not late');
  await hannah('PATCH', '/api/owner/settings', { litter_refill_days: 1 });
  assert.equal(await isOpen(hannah, litter), true, 'the new refill is late');
  await hannah('PATCH', '/api/owner/settings', { litter_refill_days: 14 });

  // Unpaid balance and handover
  const cat = await addCat(hannah, 'Alert Tester');
  const { reservation: r } = await hannah('POST', '/api/owner/reservations', {
    cat_id: cat.id, buyer_name: 'Buyer', agreed_price_php: 9000, reservation_fee_php: 1000, payment_plan: 'Installment',
    reserved_at: addDaysIso(today, -8), release_date: addDaysIso(today, 2)
  });
  const paid = () => hannah('GET', '/api/owner/reservations');
  const saved = JSON.stringify((await paid()).reservations.find((x) => x.id === r.id));
  for (const alert of [`unpaid:${r.id}`, `release:${r.id}`]) {
    assert.equal(await isOpen(hannah, alert), true, alert);
    await close(claire, alert, 404);
    assert.equal(await isOpen(hannah, alert), true, 'another owner cannot close it');
    await close(hannah, alert);
    assert.equal(await isOpen(hannah, alert), false, alert);
  }
  assert.equal(JSON.stringify((await paid()).reservations.find((x) => x.id === r.id)), saved, 'the reservation is not changed');
  await hannah('PATCH', `/api/owner/reservations/${r.id}/schedule`, { release_date: addDaysIso(today, 3) });
  assert.equal(await isOpen(hannah, `release:${r.id}`), true, 'a new handover date');
  assert.equal(await isOpen(hannah, `unpaid:${r.id}`), false, 'the same week');

  for (const bad of [undefined, '', 'supply:Gold', 'unpaid:999999', { a: 1 }]) await close(hannah, bad, 404);
  const guest = await api('POST', `${url}/close`, { body: { alert: litter } });
  assert.equal(guest.status, 401);
});

test('30. By Litter: colors and places are saved, moving a cat changes nothing else, and owners stay apart', async () => {
  const hannah = as(await login('hannah', 'hannya2026'));
  const claire = as(await login('claire', 'hannya2026'));
  const C = '/api/owner/catalog';
  const litters = async (call) => (await call('GET', '/api/owner/litters')).litters;
  const cats = async (call) => (await call('GET', '/api/owner/cats')).cats;
  const byPlace = (rows) => [...rows].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const inLitter = async (call, id) => byPlace((await cats(call)).filter((c) => c.litter_id === id)).map((c) => c.id);
  const newLitter = async (call, name, date) => (await call('POST', '/api/owner/litters', { litter_name: name, litter_date: date })).litter;

  // A new litter is on top, also when its date is older. The others keep their places.
  const before = byPlace(await litters(hannah)).map((l) => l.id);
  const a = await newLitter(hannah, 'Place A', '2024-01-01');
  const b = await newLitter(hannah, 'Place B', '2023-01-01');
  const now = byPlace(await litters(hannah)).map((l) => l.id);
  assert.deepEqual(now, [b.id, a.id, ...before]);
  assert.equal(a.color, '');

  // Litters move, and their normal order for the other pages stays by date
  const order = [...before, a.id, b.id];
  await hannah('PUT', `${C}/litters`, { litter_ids: order });
  assert.deepEqual(byPlace(await litters(hannah)).map((l) => l.id), order);
  const dates = (await litters(hannah)).map((l) => l.litter_date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  const other = await newLitter(claire, 'Place of Claire', '2024-01-01');
  for (const [ids, status] of [[order.slice(1), 409], [[...order, other.id], 409], [[...order, a.id], 400], ['x', 400], [undefined, 400]]) {
    await hannah('PUT', `${C}/litters`, { litter_ids: ids }, status);
  }
  await claire('PUT', `${C}/litters`, { litter_ids: order }, 409);
  assert.deepEqual(byPlace(await litters(hannah)).map((l) => l.id), order);

  // Colors
  await hannah('PUT', `${C}/color`, { litter_id: a.id, color: '#F0D8BE' });
  await hannah('PUT', `${C}/color`, { color: '#34506B' });
  const colored = await hannah('GET', '/api/owner/litters');
  assert.equal(colored.litters.find((l) => l.id === a.id).color, '#F0D8BE');
  assert.equal(colored.litters.find((l) => l.id === b.id).color, '');
  assert.equal(colored.adults_color, '#34506B');
  assert.equal((await claire('GET', '/api/owner/litters')).adults_color, '');
  await claire('PUT', `${C}/color`, { litter_id: a.id, color: '#000000' }, 404);
  for (const color of ['red', '#12345', '#000000;x', null, 5]) await hannah('PUT', `${C}/color`, { litter_id: a.id, color }, 400);
  await hannah('PUT', `${C}/color`, { litter_id: a.id, color: '' });

  // Cats: newest first until they are moved
  const made = [];
  for (const name of ['Place One', 'Place Two', 'Place Three']) made.push((await addCat(hannah, name, { litter_id: a.id })).id);
  const [one, two, three] = made;
  assert.deepEqual(await inLitter(hannah, a.id), [three, two, one]);
  await hannah('PUT', `${C}/cats`, { groups: [{ litter_id: a.id, cat_ids: [two, one, three] }] });
  assert.deepEqual(await inLitter(hannah, a.id), [two, one, three]);
  const listed = (await cats(hannah)).map((c) => c.id);
  assert.deepEqual(listed, [...listed].sort((x, y) => y - x), 'All Cats keeps its own order');

  // Moving: only the litter and the place change. Costs follow the cat, recorded income stays.
  await record(hannah, 'Expense', 300, { grouping_mode: 'Activity', cat_ids: [one], activity_label: 'Vet' });
  await record(hannah, 'Income', 1000, { cat_id: one, litter_id: a.id });
  const profit = async (id) => (await hannah('GET', `${F}/profitability`)).litters.find((l) => l.litter_id === id);
  const summary = JSON.stringify(await hannah('GET', `${F}/summary`));
  const cat = async (id) => (await cats(hannah)).find((c) => c.id === id);
  const was = await cat(one);
  assert.equal(was.has_money, 1);
  assert.equal((await cat(two)).has_money, 0);
  assert.deepEqual([(await profit(a.id)).total_costs_php, (await profit(a.id)).earnings_php], [300, 1000]);
  await hannah('PUT', `${C}/cats`, { groups: [{ litter_id: b.id, cat_ids: [one] }] });
  const { litter_id: litterId, litter_name: litterName, sort_order: _place, ...rest } = await cat(one);
  const { litter_id: _l, litter_name: _n, sort_order: _s, ...restBefore } = was;
  assert.deepEqual([litterId, litterName], [b.id, 'Place B']);
  assert.deepEqual(rest, restBefore);
  assert.deepEqual([(await profit(a.id)).total_costs_php, (await profit(a.id)).earnings_php], [0, 1000]);
  assert.deepEqual([(await profit(b.id)).total_costs_php, (await profit(b.id)).earnings_php], [300, 0]);
  assert.equal(JSON.stringify(await hannah('GET', `${F}/summary`)), summary, 'the money of the cattery is the same');

  // Out of its litter, and back
  const free = await inLitter(hannah, null);
  await hannah('PUT', `${C}/cats`, { groups: [{ litter_id: null, cat_ids: [one, ...free] }] });
  assert.equal((await cat(one)).litter_id, null);
  await hannah('PUT', `${C}/cats`, { groups: [{ litter_id: a.id, cat_ids: [two, one, three] }] });
  assert.deepEqual(await inLitter(hannah, a.id), [two, one, three]);

  // A litter chosen in the profile: on top there, as a new cat. Other changes keep the place.
  await hannah('PATCH', `/api/owner/cats/${one}`, { color: 'Cream' });
  assert.deepEqual(await inLitter(hannah, a.id), [two, one, three]);
  await hannah('PATCH', `/api/owner/cats/${one}`, { litter_id: b.id });
  assert.equal((await cat(one)).sort_order, null);

  // Nothing of another owner, no lost cats, and nothing is saved halfway
  const hers = (await addCat(claire, 'Cat of Claire', { litter_id: other.id })).id;
  const all = async () => JSON.stringify([await cats(hannah), await cats(claire)]);
  const saved = await all();
  for (const [call, groups, status] of [
    [hannah, [{ litter_id: a.id, cat_ids: [two, three, hers] }], 404],
    [hannah, [{ litter_id: other.id, cat_ids: [hers] }], 404],
    [claire, [{ litter_id: a.id, cat_ids: [hers] }], 404],
    [claire, [{ litter_id: other.id, cat_ids: [hers, one] }], 404],
    [hannah, [{ litter_id: a.id, cat_ids: [two] }], 409],
    [hannah, [{ litter_id: a.id, cat_ids: [two, two, three] }], 400],
    [hannah, [{ litter_id: a.id, cat_ids: [two, three] }, { litter_id: b.id, cat_ids: [one, two] }], 400],
    [hannah, [{ cat_ids: [two] }], 400],
    [hannah, [], 400],
    [hannah, undefined, 400]
  ]) await call('PUT', `${C}/cats`, { groups }, status);
  assert.equal(await all(), saved);
  for (const url of ['color', 'litters', 'cats']) assert.equal((await api('PUT', `${C}/${url}`, { body: {} })).status, 401);
});

test('31. Demo icons and the pregnant cat are added once, and never replace a choice of the owner', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'furvice-test-demo-'));
  const file = path.join(dir, 'old.db');
  const start = async () => (await createAppServer({ dbPath: file, uploadsDir: dir })).closeAll();
  const edit = (fn) => {
    const db = new DatabaseSync(file);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  const icons = () => edit((db) => Object.fromEntries(db.prepare('SELECT name, icon FROM cats').all().map((c) => [c.name, c.icon])));
  const mochas = () => edit((db) => db.prepare("SELECT COUNT(*) AS n FROM cats WHERE name = 'Mocha'").get().n);
  const demo = {
    Kiki: 'scottish-fold', Otis: 'bicolor', Pudding: 'munchkin', Matcha: 'russian-blue', Sesame: 'british-blue',
    Biscuit: 'calico', Waffles: 'ginger-tabby', Misty: 'ragdoll', Casper: 'birman', Mocha: 'tortoiseshell'
  };

  await start();
  assert.deepEqual(icons(), demo);
  assert.equal(edit((db) => db.prepare(`
    SELECT COUNT(*) AS n FROM pregnancies p JOIN cats c ON c.id = p.cat_id JOIN users u ON u.id = p.owner_id AND u.id = c.owner_id
    WHERE c.name = 'Mocha' AND c.sex = 'Female' AND u.username = 'hannah' AND p.born_at IS NULL
  `).get().n), 1);

  // Saved data from before: one cat has a photo, one has a chosen icon
  edit((db) => db.exec(`
    DELETE FROM cats WHERE name = 'Mocha';
    UPDATE cats SET icon = '';
    UPDATE cats SET photo_path = '/uploads/kiki.jpg' WHERE name = 'Kiki';
    UPDATE cats SET icon = 'persian' WHERE name = 'Otis';
    PRAGMA user_version = 0;
  `));
  await start();
  assert.deepEqual(icons(), { ...demo, Kiki: '', Otis: 'persian' });

  // Changed or removed later: it stays that way
  edit((db) => db.exec("DELETE FROM cats WHERE name = 'Mocha'; UPDATE cats SET icon = '' WHERE name = 'Biscuit';"));
  await start();
  assert.equal(icons().Biscuit, '');
  assert.equal(mochas(), 0);

  // Hannah already has a pregnant cat
  edit((db) => db.exec(`
    INSERT INTO pregnancies (owner_id, cat_id, created_at) SELECT owner_id, id, created_at FROM cats WHERE name = 'Kiki';
    PRAGMA user_version = 0;
  `));
  await start();
  assert.equal(mochas(), 0);

  // Biscuit's shared link: new data has a real one, and the old broken one is repaired, also for visitors
  const links = () => edit((db) => ({
    cat: db.prepare("SELECT share_token AS t FROM cats WHERE name = 'Biscuit'").get().t,
    saved: db.prepare('SELECT share_token AS t FROM visitor_saved_cards').get()?.t
  }));
  assert.match(links().cat, /^[a-f0-9]{32}$/);
  edit((db) => db.exec(`
    UPDATE cats SET share_token = 'demo0000000000000000000000000001' WHERE name = 'Biscuit';
    INSERT INTO visitors (username, display_name, password_hash, created_at) VALUES ('fan', 'Fan', 'x', '2026-01-01');
    INSERT INTO visitor_saved_cards (visitor_id, cat_id, share_token, saved_at)
      SELECT v.id, c.id, c.share_token, c.created_at FROM cats c, visitors v WHERE c.name = 'Biscuit' AND v.username = 'fan';
  `));
  await start();
  const repaired = links();
  assert.match(repaired.cat, /^[a-f0-9]{32}$/);
  assert.equal(repaired.saved, repaired.cat);
  await start();
  assert.deepEqual(links(), repaired);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('By Litter: hidden cats keep their places, and text on a bar is easy to read', () => {
  // Shown: 1, 3, 5. Hidden: 2, 4.
  assert.deepEqual(placeBeside([1, 2, 3, 4, 5], 5, { prevId: 1, nextId: 3 }), [1, 5, 2, 3, 4]);
  assert.deepEqual(placeBeside([1, 2, 3, 4, 5], 5, { prevId: null, nextId: 1 }), [5, 1, 2, 3, 4]);
  assert.deepEqual(placeBeside([1, 2, 3, 4, 5], 1, { prevId: 5, nextId: null }), [2, 3, 4, 5, 1]);
  assert.deepEqual(placeBeside([2, 4], 9, { prevId: null, nextId: null }), [2, 4, 9]);
  assert.equal(barInk('#1C432A'), '#FFFFFF');
  assert.equal(barInk('#F0D8BE'), '#1D1108');
  assert.equal(barInk('#FFFFFF'), '#1D1108');
  assert.equal(barInk('#000000'), '#FFFFFF');
});
