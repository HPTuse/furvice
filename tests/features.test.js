import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { evaluate, formatExpression, pressKey } from '../public/calc.js';
import { todayIso } from '../src/validators.js';
import { startApp } from './helpers.js';

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);

let app;
let api;
let login;

// Stands in for Google's token endpoint. Tests set what it should answer.
let googleServer;
let googleClaims;
let tokenRequests;

before(async () => {
  googleServer = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    tokenRequests.push(new URLSearchParams(raw));
    const payload = Buffer.from(JSON.stringify(googleClaims)).toString('base64url');
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ id_token: `header.${payload}.signature` }));
  });
  await new Promise((resolve) => googleServer.listen(0, '127.0.0.1', resolve));
  app = await startApp({
    google: {
      clientId: 'test-client',
      clientSecret: 'test-secret',
      publicBaseUrl: '',
      tokenUrl: `http://127.0.0.1:${googleServer.address().port}/token`
    }
  });
  ({ api, login } = app);
});

after(async () => {
  await app.close();
  googleServer.close();
});

/** Walks through the sign-in the way a browser would. */
async function googleSignIn({ intent, next = '', cookie = '', claims = {}, state }) {
  tokenRequests = [];
  const start = await api('GET', `/api/auth/google/start?intent=${intent}&next=${encodeURIComponent(next)}`, { cookie });
  assert.equal(start.status, 302);
  const consent = new URL(start.headers.get('location'));
  assert.equal(consent.host, 'accounts.google.com');
  googleClaims = {
    iss: 'https://accounts.google.com',
    aud: 'test-client',
    exp: Math.floor(Date.now() / 1000) + 600,
    nonce: consent.searchParams.get('nonce'),
    sub: 'google-1',
    email: 'cattery@example.com',
    email_verified: true,
    name: 'Mika Tan',
    ...claims
  };
  const pending = start.headers.getSetCookie()[0].split(';')[0];
  const back = await api('GET', `/api/auth/google/callback?code=abc&state=${state || consent.searchParams.get('state')}`, {
    cookie: [pending, cookie].filter(Boolean).join('; ')
  });
  assert.equal(back.status, 302);
  const session = back.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('furvice_sid='));
  return { location: back.headers.get('location'), session };
}

test('Google sign-in creates a separate cattery once, then signs back in to it', async () => {
  const first = await googleSignIn({ intent: 'owner' });
  assert.equal(first.location, '/owner/finances');
  assert.ok(tokenRequests[0].get('code_verifier'));
  const me = await api('GET', '/api/auth/me', { cookie: first.session });
  assert.equal(me.data.user.role, 'owner');
  assert.equal(me.data.user.cattery_name, "Mika Tan's Cattery");
  assert.equal(me.data.user.google_email, 'cattery@example.com');
  assert.deepEqual((await api('GET', '/api/owner/cats', { cookie: first.session })).data.cats, []);

  const second = await googleSignIn({ intent: 'owner' });
  assert.equal((await api('GET', '/api/auth/me', { cookie: second.session })).data.user.id, me.data.user.id);

  // The same Google account can also be a visitor, and returns to the card it came from
  const card = `/card/${'a'.repeat(32)}`;
  const visitor = await googleSignIn({ intent: 'visitor', next: card });
  assert.equal(visitor.location, card);
  assert.equal((await api('GET', '/api/auth/me', { cookie: visitor.session })).data.user.role, 'visitor');
  assert.equal((await googleSignIn({ intent: 'visitor', next: 'https://evil.example' })).location, '/collection');
});

test('Google sign-in rejects tokens that were not made for this request', async () => {
  for (const attempt of [
    { state: 'forged' },
    { claims: { nonce: 'other' } },
    { claims: { aud: 'another-app' } },
    { claims: { iss: 'https://evil.example' } },
    { claims: { exp: 1 } },
    { claims: { email_verified: false } }
  ]) {
    const res = await googleSignIn({ intent: 'owner', ...attempt });
    assert.equal(res.location, '/login?error=google_failed', JSON.stringify(attempt));
    assert.equal(res.session, undefined);
  }
});

test('An existing owner can link Google, but not one another cattery uses', async () => {
  const hannah = await login('hannah', 'hannya2026');
  const taken = await googleSignIn({ intent: 'link', cookie: hannah });
  assert.equal(taken.location, '/owner/reminders?error=google_in_use');

  const linked = await googleSignIn({ intent: 'link', cookie: hannah, claims: { sub: 'google-hannah', email: 'h@example.com' } });
  assert.equal(linked.location, '/owner/reminders?linked=google');
  const back = await googleSignIn({ intent: 'owner', claims: { sub: 'google-hannah', email: 'h@example.com' } });
  assert.equal((await api('GET', '/api/auth/me', { cookie: back.session })).data.user.username, 'hannah');
});

test('Without Google credentials the button explains itself', async () => {
  const plain = await startApp({ google: { clientId: '', clientSecret: '', publicBaseUrl: '' } });
  try {
    assert.equal((await plain.api('GET', '/api/auth/providers')).data.google, false);
    const res = await plain.api('GET', '/api/auth/google/start?intent=visitor');
    assert.equal(res.headers.get('location'), '/login/visitor?error=google_setup');
  } finally {
    await plain.close();
  }
});

test('A sign-in lasts until Log Out, and every visit renews it', async () => {
  const cookie = await login('claire', 'hannya2026');
  const me = await api('GET', '/api/auth/me', { cookie });
  const maxAge = Number(/Max-Age=(\d+)/.exec(me.headers.get('set-cookie'))[1]);
  assert.ok(maxAge >= 365 * 24 * 60 * 60);

  await api('POST', '/api/auth/logout', { cookie, body: {} });
  assert.equal((await api('GET', '/api/auth/me', { cookie })).data.user, null);
});

test('Visitors save cards and can do nothing else', async () => {
  const hannah = await login('hannah', 'hannya2026');
  const { cats } = (await api('GET', '/api/owner/cats', { cookie: hannah })).data;
  const biscuit = cats.find((c) => c.name === 'Biscuit');
  const token = biscuit.share_token;

  assert.equal((await api('GET', `/api/shared/card/${token}`)).status, 200, 'Seeing a card needs no account');
  assert.equal((await api('POST', '/api/visitor/cards', { body: { token } })).status, 401, 'Saving one does');
  assert.equal((await api('POST', '/api/visitor/cards', { cookie: hannah, body: { token } })).status, 403);

  assert.equal((await api('POST', '/api/auth/visitor/register', { body: { username: 'mia', password: 'short' } })).status, 400);
  assert.equal((await api('POST', '/api/auth/visitor/register', { body: { username: 'Hannah', password: 'long-enough' } })).status, 409);
  const created = await api('POST', '/api/auth/visitor/register', { body: { username: 'mia', password: 'long-enough' } });
  assert.equal(created.status, 201);
  const mia = created.headers.get('set-cookie').split(';')[0];

  const first = await api('POST', '/api/visitor/cards', { cookie: mia, body: { token } });
  const again = await api('POST', '/api/visitor/cards', { cookie: mia, body: { token } });
  assert.equal(first.data.id, again.data.id, 'Saving twice keeps one card');

  const other = await login('visitor', 'visitor2026');
  assert.deepEqual((await api('GET', '/api/visitor/cards', { cookie: other })).data.cards, []);
  assert.equal((await api('DELETE', `/api/visitor/cards/${first.data.id}`, { cookie: other })).status, 404);

  for (const route of ['/api/owner/cats', '/api/owner/finances/summary', '/api/owner/groups', '/api/public/kittens', '/api/admin/owners']) {
    assert.equal((await api('GET', route, { cookie: mia })).status, 403, route);
  }
  assert.equal((await api('PATCH', '/api/terms', { cookie: mia, body: { meetup_hours: 'x' } })).status, 403);

  // When the owner stops sharing, the card's details go away
  await api('DELETE', `/api/owner/cats/${biscuit.id}/share`, { cookie: hannah });
  const [card] = (await api('GET', '/api/visitor/cards', { cookie: mia })).data.cards;
  assert.equal(card.available, false);
  assert.equal('status' in card, false);
});

test('Unknown details never reach the shared card, and cat IDs never reach the browser', async () => {
  const cookie = await login('hannah', 'hannya2026');
  const { cats } = (await api('GET', '/api/owner/cats', { cookie })).data;
  assert.equal(JSON.stringify(cats).includes('CAT-'), false);

  const pudding = cats.find((c) => c.name === 'Pudding');
  const share = await api('POST', `/api/owner/cats/${pudding.id}/share`, { cookie, body: {} });
  const url = `/api/shared/card/${share.data.share_token}`;
  const all = {
    breed: 'breed_name', color: 'color', mother: 'mother_label', father: 'father_label', vaccination: 'vaccination_summary',
    deworming: 'deworming_summary', diet: 'diet', pedigree: 'pedigree_info', papers: 'registration_papers'
  };
  const before = (await api('GET', url)).data.card;
  for (const column of Object.values(all)) assert.ok(before[column], column);

  const saved = await api('PATCH', `/api/owner/cats/${pudding.id}`, { cookie, body: { unknown_fields: [...Object.keys(all), 'price'] } });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.cat.price_php, null);
  const card = (await api('GET', url)).data.card;
  for (const column of [...Object.values(all), 'price_php', 'unknown_fields', 'id']) assert.equal(column in card, false, column);
  assert.deepEqual(card.public_health_timeline, []);
});

test('Expenses are split between cats, never multiplied', async () => {
  const cookie = await login('claire', 'hannya2026');
  const { cats } = (await api('GET', '/api/owner/cats', { cookie })).data;
  const post = (body) => api('POST', '/api/owner/finances/transactions', {
    cookie,
    body: { tx_type: 'Expense', category: 'Vet Care', payment_method: 'Cash', tx_date: todayIso(), ...body }
  });
  const before = (await api('GET', '/api/owner/finances/summary', { cookie })).data;

  const { group } = (await api('POST', '/api/owner/groups', { cookie, body: { group_name: 'Pair', cat_ids: cats.map((c) => c.id) } })).data;
  const split = await post({ amount_php: 100.01, grouping_mode: 'Group of Cats', group_id: group.id, tx_time: '14:30', place: 'Clinic' });
  assert.equal(split.status, 201);
  assert.deepEqual(split.data.transaction.allocations.map((a) => a.allocated_amount_php), [50.01, 50]);
  assert.equal(split.data.transaction.place, 'Clinic');

  const one = await post({ amount_php: 40, grouping_mode: 'One Cat', cat_id: cats[0].id });
  assert.deepEqual(one.data.transaction.allocations.map((a) => a.cat_id), [cats[0].id]);
  const none = await post({ amount_php: 7 });
  assert.equal(none.data.transaction.grouping_mode, 'Unassigned');

  const now = (await api('GET', '/api/owner/finances/summary', { cookie })).data;
  const total = (s, view) => s.expense_structure[view].reduce((sum, r) => sum + r.total_php, 0);
  for (const view of ['by_category', 'by_cat']) {
    assert.equal(Math.round((total(now, view) - total(before, view)) * 100) / 100, 147.01, view);
  }
  assert.equal(now.expense_structure.by_cat.find((r) => r.cat_id === null).total_php, 7);
  const month = await api('GET', `/api/owner/finances/breakdown?month=${todayIso().slice(0, 7)}`, { cookie });
  assert.ok(month.data.total_php >= 147.01);

  // Changing the group later leaves the recorded split alone
  await api('PATCH', `/api/owner/groups/${group.id}`, { cookie, body: { cat_ids: [cats[0].id] } });
  const edited = await api('PATCH', `/api/owner/finances/transactions/${split.data.transaction.id}`, { cookie, body: { description: 'Checkup' } });
  assert.equal(edited.data.transaction.allocations.length, 2);

  assert.equal((await post({ amount_php: 5, grouping_mode: 'Activity' })).status, 400);
  assert.equal((await post({ amount_php: 5, grouping_mode: 'One Cat' })).status, 400);
  assert.equal((await post({ amount_php: 5, grouping_mode: 'Group of Cats', group_id: 1 })).status, 404, "Another owner's group");
  assert.equal((await post({ amount_php: 5, tx_type: 'Income', category: 'Other Income', grouping_mode: 'All Cats' })).status, 400);
});

test('Attachments are images up to 10 MB and stay private', async () => {
  const claire = await login('claire', 'hannya2026');
  const hannah = await login('hannah', 'hannya2026');
  const tx = (await api('GET', '/api/owner/finances/transactions', { cookie: claire })).data.transactions[0];
  const url = `/api/owner/finances/transactions/${tx.id}/attachments`;
  const send = (cookie, filename, buffer) => api('POST', url, { cookie, body: { filename, data_base64: buffer.toString('base64') } });

  const large = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024 - PNG.length)]);
  assert.equal((await send(claire, 'exactly-10mb.png', large)).status, 201);
  assert.equal((await send(claire, 'over.png', Buffer.concat([large, Buffer.alloc(1)]))).status, 413);
  assert.equal((await send(claire, 'page.png', Buffer.from('<html></html>'))).status, 400);
  assert.equal((await send(hannah, 'receipt.png', PNG)).status, 404);

  const { id } = (await send(claire, 'receipt.png', PNG)).data.attachment;
  const file = `/api/owner/finances/attachments/${id}`;
  assert.equal((await api('GET', file, { cookie: claire })).status, 200);
  assert.equal((await api('GET', file, { cookie: hannah })).status, 404);
  assert.equal((await api('GET', file)).status, 401);
  assert.equal((await api('DELETE', file, { cookie: claire })).status, 200);
  assert.equal((await api('GET', file, { cookie: claire })).status, 404);
});

test('A cattery added by the admin edits only its own terms', async () => {
  const admin = await login('admin', 'admin2026');
  const added = await api('POST', '/api/admin/owners', {
    cookie: admin,
    body: { username: 'newcat', display_name: 'Jo Cruz', cattery_name: 'Cruz Cattery', password: 'cruzcats' }
  });
  assert.equal(added.status, 201);
  const jo = await login('newcat', 'cruzcats');
  await api('PATCH', '/api/terms', { cookie: jo, body: { meetup_hours: 'Weekends only' } });
  assert.equal((await api('GET', '/api/public/terms', { cookie: jo })).data.terms.meetup_hours, 'Weekends only');
  assert.notEqual((await api('GET', '/api/public/terms')).data.terms.meetup_hours, 'Weekends only');
});

test('The keypad calculator', () => {
  const type = (keys) => keys.reduce(pressKey, { expr: '', done: false });
  assert.equal(evaluate('450+1200*2'), 2850);
  assert.equal(evaluate('10/4'), 2.5);
  assert.equal(evaluate('0.1+0.2'), 0.3);
  assert.equal(evaluate('5/0'), null);
  assert.equal(evaluate('12+'), 12);
  assert.equal(type(['5', '+', '-', '2']).expr, '5-2');
  assert.deepEqual(type(['6', '*', '7', '=']), { expr: '42', done: true });
  assert.equal(type(['6', '*', '7', '=', '9']).expr, '9');
  assert.equal(type(['1', '.', '2', '3', '4']).expr, '1.23');
  assert.equal(formatExpression('1250000+3.5'), '1,250,000 + 3.5');
});
