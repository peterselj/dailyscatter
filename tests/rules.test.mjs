// Checks firestore.rules against Google's Firestore emulator, with the real clock.
// Run: npm run test:rules  (needs Java; downloads the Firebase CLI and emulator the
// first time). Without the emulator these tests are skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { encFields, decFields } from '../js/codec.js';
import * as T from '../js/time.js';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = HOST ? false : 'set FIRESTORE_EMULATOR_HOST (run under the Firestore emulator)';
const PROJECT = 'dailyscatter-f0771';
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `http://${HOST}/v1/${ROOT}`;
const OWNER = { Authorization: 'Bearer owner' }; // the emulator's rules bypass, for setting up

import { TEST_FAMILY_CODE, TEST_ADMIN_CODE } from './rules-codes.mjs';

// A signed-in phone, as the emulator accepts it (an unsigned anonymous-account token).
function as(uid) {
  if (!uid) return {};
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const jwt = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, user_id: uid, iat: now, exp: now + 3600, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, firebase: { sign_in_provider: 'anonymous' } })}.`;
  return { Authorization: `Bearer ${jwt}` };
}
async function req(method, url, body, headers = {}) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
}
const seed = (path, fields) => req('PATCH', `${BASE}/${path}`, { fields }, OWNER);
const get = (uid, path) => req('GET', `${BASE}/${path}`, null, as(uid));
// One commit, as the app sends it: [{ path, data, mask?, exists?, stamp? }].
function commit(uid, writes) {
  return req('POST', `${BASE}:commit`, {
    writes: writes.map((w) => {
      const out = { update: { name: `${ROOT}/${w.path}`, fields: encFields(w.data) } };
      if (w.mask) out.updateMask = { fieldPaths: w.mask };
      if (w.exists !== undefined) out.currentDocument = { exists: w.exists };
      if (w.stamp) out.updateTransforms = w.stamp.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' }));
      return out;
    }),
  }, as(uid));
}
const ts = (minutesAgo) => ({ timestampValue: new Date(Date.now() - minutesAgo * 60_000).toISOString() });

const today = T.dayId();
const BLANK = ['', '', '', '', ''];
const join = (uid, pid, extra = {}) => commit(uid, [{ path: `members/${uid}`, data: { code: TEST_FAMILY_CODE, pid, at: 1, ...extra } }]);
const card = (pid) => ({ name: pid, startedAt: Date.now(), updatedAt: Date.now(), skipped: false });
// Start a card (and roll the day if `roll`), the way the app does.
function start(uid, pid, day, { roll = false, col = 'days' } = {}) {
  const w = [];
  if (roll) {
    w.push({ path: `${col}/${day}`, data: { rolledBy: pid, rolledAt: Date.now() }, exists: false });
    w.push({ path: `${col}/${day}/deal/card`, data: { letter: 'B', prompts: ['a', 'b', 'c', 'd', 'e'] }, exists: false });
  }
  w.push({ path: `${col}/${day}/cards/${pid}`, data: card(pid), exists: false, stamp: ['serverStartedAt'] });
  w.push({ path: `${col}/${day}/answers/${pid}`, data: { answers: BLANK, updatedAt: Date.now() } });
  return commit(uid, w);
}
const answer = (uid, pid, day, answers, extra = {}) => commit(uid, [
  { path: `days/${day}/answers/${pid}`, data: { answers, updatedAt: Date.now() } },
  ...(extra.done ? [{ path: `days/${day}/cards/${pid}`, data: { doneAt: Date.now(), updatedAt: Date.now() }, mask: ['doneAt', 'updatedAt'] }] : []),
]);

let n = 0;
const fresh = () => `${T.addDays(today, 0)}`; // today's id; each test uses its own players
const uniq = (s) => `${s}${++n}`;

test('joining needs the family code; admin needs the admin code', { skip }, async () => {
  assert.equal((await commit('p1', [{ path: 'members/p1', data: { code: 'wrong', at: 1 } }])).status, 403);
  assert.ok((await join('p1', 'josh')).ok);
  assert.equal((await commit('p1', [{ path: 'members/p2', data: { code: TEST_FAMILY_CODE, at: 1 } }])).status, 403, 'not for another phone');
  assert.ok((await get('p1', 'members/p1')).ok, 'reads its own');
  assert.equal((await get('p2', 'members/p1')).status, 403);
  assert.equal((await join('p1', 'josh', { admin: true, adminCode: 'wrong' })).status, 403);
  assert.ok((await join('p1', 'josh', { admin: true, adminCode: TEST_ADMIN_CODE })).ok);
  assert.equal((await req('DELETE', `${BASE}/members/p1`, null, as('p2'))).status, 403, 'only a phone can leave for itself');
  assert.ok((await req('DELETE', `${BASE}/members/p1`, null, as('p1'))).ok, 'the posting job leaves after each run');
});

test('strangers see nothing', { skip }, async () => {
  await seed(`days/${T.addDays(today, -3)}`, encFields({ rolledBy: 'x', rolledAt: 1, letter: 'B', prompts: ['a'], cards: {} }));
  for (const uid of [null, 'stranger']) {
    assert.equal((await get(uid, `days/${T.addDays(today, -3)}`)).status, 403);
    assert.equal((await get(uid, 'players/josh')).status, 403);
  }
});

test('rolling starts your card; the letter stays hidden until others start', { skip }, async () => {
  const day = T.addDays(today, 0);
  const [a, b] = [uniq('roller'), uniq('later')];
  await join(a, a); await join(b, b);
  // Fresh day for this test.
  const col = 'days';
  const id = day;
  await req('DELETE', `${BASE}/${col}/${id}`, null, OWNER);
  await req('DELETE', `${BASE}/${col}/${id}/deal/card`, null, OWNER);
  const noCard = await commit(a, [
    { path: `${col}/${id}`, data: { rolledBy: a, rolledAt: 1 }, exists: false },
    { path: `${col}/${id}/deal/card`, data: { letter: 'B', prompts: ['a', 'b', 'c', 'd', 'e'] }, exists: false },
  ]);
  assert.equal(noCard.status, 403, 'rolling without starting your own card');
  const r = await start(a, a, id, { roll: true });
  assert.ok(r.ok, JSON.stringify(r.json));
  assert.ok((await get(a, `${col}/${id}/deal/card`)).ok, 'the roller sees the letter');
  assert.equal((await get(b, `${col}/${id}/deal/card`)).status, 403, 'not before starting');
  assert.ok((await get(b, `${col}/${id}`)).ok, 'the day itself (who rolled) is visible');
  assert.ok((await start(b, b, id)).ok);
  assert.ok((await get(b, `${col}/${id}/deal/card`)).ok, 'after starting');
  const stamped = decFields((await get(b, `${col}/${id}/cards/${b}`)).json.fields).serverStartedAt;
  assert.ok(Math.abs(stamped - Date.now()) < 10_000, 'start stamped by the database');
});

test('answers stay private until your own card is locked', { skip }, async () => {
  const id = fresh();
  const [a, b] = [uniq('fast'), uniq('slow')];
  await join(a, a); await join(b, b);
  assert.ok((await start(a, a, id)).ok);
  assert.ok((await answer(a, a, id, ['Bear', '', '', '', ''], { done: true })).ok, 'lock in');
  assert.equal((await get(b, `days/${id}/answers/${a}`)).status, 403, 'before starting');
  assert.ok((await get(b, `days/${id}/cards/${a}`)).ok, 'but everyone sees who has played');
  assert.ok((await start(b, b, id)).ok);
  assert.equal((await get(b, `days/${id}/answers/${a}`)).status, 403, 'while still playing');
  assert.ok((await get(b, `days/${id}/answers/${b}`)).ok, 'your own, always');
  assert.ok((await answer(b, b, id, ['Bob', '', '', '', ''], { done: true })).ok);
  assert.ok((await get(b, `days/${id}/answers/${a}`)).ok, 'once you are done');
});

test('your answers lock with the timer (+3 min grace) and after "I\'m done"', { skip }, async () => {
  const id = fresh();
  const [a, b, c] = [uniq('intime'), uniq('late'), uniq('done')];
  for (const [uid, min] of [[a, 4], [b, 7], [c, 1]]) {
    await join(uid, uid);
    await seed(`days/${id}/cards/${uid}`, { ...encFields({ name: uid, startedAt: 1, updatedAt: 1, skipped: false }), serverStartedAt: ts(min) });
    await seed(`days/${id}/answers/${uid}`, encFields({ answers: BLANK, updatedAt: 1 }));
  }
  assert.ok((await answer(a, a, id, ['Bear', '', '', '', ''])).ok, '4 minutes in');
  assert.equal((await answer(b, b, id, ['Bear', '', '', '', ''])).status, 403, '7 minutes in');
  assert.ok((await answer(c, c, id, ['Bee', '', '', '', ''], { done: true })).ok);
  assert.equal((await answer(c, c, id, ['Bee', 'Bob', '', '', ''])).status, 403, 'after I\'m done');
  assert.ok((await answer(c, c, id, ['Bee', '', '', '', ''])).ok, 'resending the same answers is fine');
});

test('a phone can\'t pick its own start time, restart, or write someone else\'s card', { skip }, async () => {
  const id = fresh();
  const [a, b] = [uniq('honest'), uniq('other')];
  await join(a, a); await join(b, b);
  const forged = await commit(a, [{ path: `days/${id}/cards/${a}`, data: { ...card(a), serverStartedAt: Date.now() }, exists: false }]);
  assert.equal(forged.status, 403);
  assert.ok((await start(a, a, id)).ok);
  assert.equal((await commit(a, [{ path: `days/${id}/cards/${a}`, data: card(a), stamp: ['serverStartedAt'] }])).status, 403, 'restart');
  assert.equal((await commit(a, [{ path: `days/${id}/cards/${a}`, data: { skipped: true }, mask: ['skipped'] }])).status, 403, 'skip');
  assert.equal((await answer(a, b, id, ['x', '', '', '', ''])).status, 403, 'someone else\'s answers');
  assert.equal((await start(a, b, id)).status, 403, 'someone else\'s card');
});

test('helper players (Kenny): any family phone, no timer, can skip', { skip }, async () => {
  const id = fresh();
  const h = uniq('helper');
  await join(h, h);
  await req('DELETE', `${BASE}/days/${id}/cards/kenny`, null, OWNER);
  const r = await commit(h, [{ path: `days/${id}/cards/kenny`, data: { name: 'Kenny', assisted: true, skipped: true, updatedAt: 1 } }]);
  assert.ok(r.ok, JSON.stringify(r.json));
  assert.ok((await commit(h, [{ path: `days/${id}/cards/kenny`, data: { skipped: false, startedAt: Date.now() }, mask: ['skipped', 'startedAt'] }])).ok);
  assert.ok((await answer(h, 'kenny', id, ['Bear', '', '', '', ''])).ok);
});

test('after the day: answers open to the family, nothing changes', { skip }, async () => {
  const old = T.addDays(today, -2);
  const [a, b] = [uniq('player'), uniq('skipper')];
  await join(a, a); await join(b, b);
  await seed(`days/${old}`, encFields({ rolledBy: a, rolledAt: 1 }));
  await seed(`days/${old}/cards/${a}`, { ...encFields({ name: a, startedAt: 1, updatedAt: 1, skipped: false }), serverStartedAt: ts(2 * 24 * 60) });
  await seed(`days/${old}/answers/${a}`, encFields({ answers: ['Bear', '', '', '', ''], updatedAt: 1 }));
  assert.ok((await get(b, `days/${old}/answers/${a}`)).ok, 'someone who never played that day');
  assert.equal((await answer(a, a, old, ['Bob', '', '', '', ''])).status, 403);
  assert.equal((await start(b, b, old)).status, 403, 'no late starts');
});

test('challenges and merges for everyone; score fixes and the family list for the admin', { skip }, async () => {
  const id = T.addDays(today, -1);
  const [p, adm] = [uniq('player'), uniq('admin')];
  await join(p, p); await join(adm, adm, { admin: true, adminCode: TEST_ADMIN_CODE });
  await seed(`days/${id}`, encFields({ rolledBy: p, rolledAt: 1, letter: 'B', prompts: ['a', 'b', 'c', 'd', 'e'], cards: { old: { name: 'Old', answers: ['x'] } } }));
  const flag = { path: `days/${id}`, data: { flags: { zach__1__josh: { target: 'zach', idx: 1, by: 'josh', at: 1 } } }, mask: ['flags.zach__1__josh'] };
  assert.ok((await commit(p, [flag])).ok);
  const fix = { path: `days/${id}`, data: { overrides: { zach__1: { target: 'zach', idx: 1, points: 2, by: 'josh', at: 1 } } }, mask: ['overrides.zach__1'] };
  assert.equal((await commit(p, [fix])).status, 403);
  assert.ok((await commit(adm, [fix])).ok);
  assert.equal((await commit(adm, [{ path: `days/${id}`, data: { cards: { old: { name: 'Old', answers: ['y'] } } }, mask: ['cards.old.answers'] }])).status, 403, 'old cards are frozen');
  assert.ok((await get(p, `days/${id}`)).ok, 'old days (cards inside) still readable');
  assert.equal((await commit(p, [{ path: 'meta/family', data: { members: ['a'], updatedAt: 1 } }])).status, 403);
  assert.ok((await commit(adm, [{ path: 'meta/family', data: { members: ['a'], updatedAt: 1 } }])).ok);
});

test('practice: Reveal opens everyone\'s answers', { skip }, async () => {
  const id = T.addDays(today, 1);
  const [a, b] = [uniq('pa'), uniq('pb')];
  await join(a, a); await join(b, b);
  await req('DELETE', `${BASE}/pt_days/${id}`, null, OWNER);
  assert.ok((await start(a, a, id, { roll: true, col: 'pt_days' })).ok);
  assert.equal((await get(b, `pt_days/${id}/answers/${a}`)).status, 403);
  assert.ok((await commit(b, [{ path: `pt_days/${id}`, data: { revealedAt: Date.now() }, mask: ['revealedAt'] }])).ok);
  assert.ok((await get(b, `pt_days/${id}/answers/${a}`)).ok);
});
