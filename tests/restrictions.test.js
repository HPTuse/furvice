import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createAppServer } from '../server.js';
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
    body: { payment_kind: 'Full Balance', amount_php: 20000, payment_method: 'GCash', paid_date: today }
  });
  assert.equal(overPay.status, 400);

  const negPay = await api('POST', `/api/owner/reservations/${resId}/payments`, {
    cookie: hannahCookie,
    body: { payment_kind: 'Installment', amount_php: -500, payment_method: 'Cash', paid_date: today }
  });
  assert.equal(negPay.status, 400);

  // Log ₱4,500 reservation fee and verify once (second verify -> 409)
  const p1 = await api('POST', `/api/owner/reservations/${resId}/payments`, {
    cookie: hannahCookie,
    body: { payment_kind: 'Reservation Fee', amount_php: 4500, payment_method: 'GCash', paid_date: today }
  });
  assert.equal(p1.status, 201);
  const paymentId = p1.data.payment_id;

  const v1 = await api('POST', `/api/owner/reservations/${resId}/payments/${paymentId}/verify`, {
    cookie: hannahCookie,
    body: {}
  });
  assert.equal(v1.status, 200);
  assert.equal(v1.data.reservation.verified_paid_php, 4500);
  assert.equal(v1.data.reservation.remaining_balance_php, 15000);
  const linkedTxId = v1.data.linked_transaction_id;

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

  // Complete Handover transitions reservation -> Completed and cat -> Rehomed
  const complete = await api('POST', `/api/owner/reservations/${wafflesResId}/complete`, {
    cookie: hannahCookie,
    body: { release_date: today }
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
