// Tests the WhatsApp posting job (tools/post-results.mjs) against the local
// fake database and a fake WhatsApp, through a week of scenarios.
// Run: npm run poster
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from './server.mjs';
import { encFields } from '../js/codec.js';

const run = promisify(execFile);
const server = createServer();
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;
const DB = `${BASE}/__mock/v1/projects/x/databases/(default)/documents`;
const ET = (date, hhmm) => new Date(`${date}T${hhmm}:00-05:00`).getTime();
let step = 0;
const ok = (msg) => console.log(`  ${String(++step).padStart(2)}. ${msg}`);

async function put(path, data) {
  const r = await fetch(`${DB}/${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: encFields(data) }) });
  assert.ok(r.ok, `seed ${path}`);
}
const dump = async () => (await fetch(`${BASE}/__mock/dump`)).json();
const sent = async () => (await fetch(`${BASE}/__mock/sent`)).json();

const WA = { GREEN_API_URL: `${BASE}/green`, GREEN_API_INSTANCE: '1101', GREEN_API_TOKEN: 'secret-token', WHATSAPP_CHAT_ID: '120363000000000000@g.us' };
// Every run signs in as a temporary admin member (firestore.rules lets only family in).
const SIGN_IN = { FAMILY_CODE: 'family', ADMIN_CODE: 'admin', AUTH_BASE: `${BASE}/__mock/auth/` };
async function job(now, { env = WA, flags = [] } = {}) {
  try {
    const { stdout } = await run('node', ['tools/post-results.mjs', ...flags], {
      env: { PATH: process.env.PATH, FIRESTORE_BASE: `${BASE}/__mock/v1/`, NOW: String(now), ...SIGN_IN, ...env },
    });
    return { out: stdout, code: 0 };
  } catch (e) {
    return { out: `${e.stdout}${e.stderr}`, code: e.code };
  }
}

const prompts = ['A fruit', 'An animal', 'A city', 'A movie', 'A name'];
const card = (name, start, answers, extra = {}) => ({ name, startedAt: start, answers, updatedAt: start, ...extra });
const done = (name, date, hhmm, L, extra = {}) => card(name, ET(date, hhmm), [`${L}1${name}`, `${L}2 ${L}x`, '', `${L}4${name}`, ''], { doneAt: ET(date, hhmm) + 60e3, ...extra });

try {
  await put('players/josh', { name: 'Josh' });
  await put('players/z', { name: 'Z' });
  await put('players/aly', { name: 'Aly' });
  await put('players/farm', { name: 'farm' });
  await put('meta/family', { members: ['josh', 'z', 'aly', 'kenny'] }); // Kenny is ignored: always optional

  // Mon: everyone finishes by 2:03pm; Kenny started but didn't finish (optional).
  await put('days/2026-11-09', {
    letter: 'G', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-09', '08:00'),
    cards: {
      josh: done('Josh', '2026-11-09', '08:00', 'G'),
      z: done('Z', '2026-11-09', '12:00', 'G'),
      aly: card('Aly', ET('2026-11-09', '14:00'), ['Grape', '', '', '', '']), // no "I'm done": timer ends 2:03pm
      kenny: { name: 'Kenny', assisted: true, startedAt: ET('2026-11-09', '13:00'), answers: ['Goat', '', '', '', ''] },
    },
  });
  let r = await job(ET('2026-11-09', '14:02'));
  assert.equal((await sent()).length, 0, 'nothing while Aly is still playing');
  assert.match(r.out, /2026-11-09: not revealed yet/);
  r = await job(ET('2026-11-09', '14:05'));
  let msgs = await sent();
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].chatId, WA.WHATSAPP_CHAT_ID);
  assert.match(msgs[0].message, /^🎲 \*Daily Scatter\* · Mon, Nov 9 · Letter \*G\*\n🎉 Everyone finished!/);
  assert.match(msgs[0].message, /Kenny: Goat \+1/, 'Kenny is included if he played');
  assert.match(msgs[0].message, /\*Week so far:\*/);
  ok('Everyone finished at 2:03pm: posted at the next check (2:05pm), with "Everyone finished!"');
  await job(ET('2026-11-09', '14:15'));
  await job(ET('2026-11-09', '23:59'));
  assert.equal((await sent()).length, 1, 'never posted twice');
  assert.equal((await dump())['posts/2026-11-09'].fields.status.stringValue, 'sent');
  ok('Later checks do not post it again');

  // Tue: the last person finishes at 9:31pm -> quiet hours -> 9am Wednesday.
  await put('days/2026-11-10', {
    letter: 'P', prompts, rolledBy: 'Z', rolledAt: ET('2026-11-10', '07:00'),
    cards: { josh: done('Josh', '2026-11-10', '09:00', 'P'), z: done('Z', '2026-11-10', '10:00', 'P'), aly: done('Aly', '2026-11-10', '21:30', 'P') },
  });
  r = await job(ET('2026-11-10', '21:40'));
  assert.match(r.out, /2026-11-10: revealed, waiting until 9:00am \(quiet hours\)/);
  await job(ET('2026-11-11', '08:55'));
  assert.equal((await sent()).length, 1, 'nothing overnight');
  await job(ET('2026-11-11', '09:05'));
  msgs = await sent();
  assert.equal(msgs.length, 2);
  assert.match(msgs[1].message, /Tue, Nov 10 · Letter \*P\*\n🎉 Everyone finished!/);
  ok('Finished at 9:31pm: held overnight, posted at 9:05am');

  // Wed: only Josh plays -> midnight reveal -> 9am Thursday, naming who didn't play.
  await put('days/2026-11-11', {
    letter: 'S', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-11', '10:00'),
    cards: { josh: done('Josh', '2026-11-11', '10:00', 'S') },
  });
  await job(ET('2026-11-11', '23:50'));
  await job(ET('2026-11-12', '00:10'));
  assert.equal((await sent()).length, 2, 'not before midnight, and not in the night');
  await job(ET('2026-11-12', '09:02'));
  msgs = await sent();
  assert.equal(msgs.length, 3);
  assert.match(msgs[2].message, /Wed, Nov 11 · Letter \*S\*\n😴 Didn't play: Z, Aly/);
  ok('Not everyone played: revealed at midnight, posted at 9am naming who didn’t play');

  // Thu: WhatsApp is down at first -> recorded as failed -> retried next check.
  await put('days/2026-11-12', {
    letter: 'B', prompts, rolledBy: 'Aly', rolledAt: ET('2026-11-12', '11:00'),
    cards: { josh: done('Josh', '2026-11-12', '11:00', 'B'), z: done('Z', '2026-11-12', '12:00', 'B'), aly: done('Aly', '2026-11-12', '15:00', 'B') },
  });
  await fetch(`${BASE}/__mock/fail-send?n=1`);
  r = await job(ET('2026-11-12', '15:10'));
  assert.equal(r.code, 1, 'the run is marked failed so it shows up in GitHub');
  const failed = (await dump())['posts/2026-11-12'].fields;
  assert.equal(failed.status.stringValue, 'failed');
  assert.match(failed.error.stringValue, /pretend WhatsApp is down/);
  await job(ET('2026-11-12', '15:20'));
  assert.equal((await sent()).length, 4);
  assert.equal((await dump())['posts/2026-11-12'].fields.status.stringValue, 'sent');
  ok('WhatsApp down: recorded as failed, then posted on the next check');

  // Everyone done at 8:31pm, but the check runs late (9:15pm): it waits for 9am instead of posting at night.
  await put('days/2026-11-14', {
    letter: 'L', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-14', '09:00'),
    cards: { josh: done('Josh', '2026-11-14', '09:00', 'L'), z: done('Z', '2026-11-14', '10:00', 'L'), aly: done('Aly', '2026-11-14', '20:30', 'L') },
  });
  r = await job(ET('2026-11-14', '21:15'));
  assert.match(r.out, /2026-11-14: due, but it's quiet hours; waiting until 9:00am/);
  assert.equal((await sent()).length, 4, 'nothing posted at 9:15pm');
  r = await job(ET('2026-11-15', '09:05'));
  assert.equal((await sent()).length, 5, 'posted at 9:05am');
  assert.match((await sent())[4].message, /Sat, Nov 14 · Letter \*L\*/);
  ok('A post that was running late waits out quiet hours too');

  // Fri: played, but the job was off until Sunday -> too old, skipped (no surprise spam).
  await put('days/2026-11-13', { letter: 'R', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-13', '09:00'), cards: { josh: done('Josh', '2026-11-13', '09:00', 'R') } });

  // Sun: everyone done by 4:01pm -> the day's results, then the week's winner.
  await put('days/2026-11-15', {
    letter: 'T', prompts, rolledBy: 'Z', rolledAt: ET('2026-11-15', '09:00'),
    cards: { josh: done('Josh', '2026-11-15', '09:00', 'T'), z: done('Z', '2026-11-15', '10:00', 'T'), aly: done('Aly', '2026-11-15', '16:00', 'T') },
  });
  r = await job(ET('2026-11-15', '16:10'));
  assert.match(r.out, /2026-11-13: too old to post now, skipping/);
  msgs = await sent();
  assert.equal(msgs.length, 7, 'Sunday results + the week');
  assert.match(msgs[5].message, /Sun, Nov 15 · Letter \*T\*/);
  assert.match(msgs[5].message, /\*Final for the week:\*/);
  assert.match(msgs[6].message, /^🏆 \*Daily Scatter · Week of Nov 9 – Nov 15\*\n\n.+ (wins|tie) the week with \d+ points!/);
  assert.match(msgs[6].message, /7 days played/);
  ok('Sunday: the day’s results, then the week’s winner and final standings');
  ok('An old unposted day (job was off) is skipped instead of posted late');
  await job(ET('2026-11-15', '16:20'));
  assert.equal((await sent()).length, 7, 'week message not repeated');

  // WhatsApp link dropped (phone offline 14+ days): no post attempts wasted; fails once a day at noon.
  await put('days/2026-11-16', { letter: 'M', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-16', '09:00'), cards: { josh: done('Josh', '2026-11-16', '09:00', 'M') } });
  await fetch(`${BASE}/__mock/wa-state?s=notAuthorized`);
  r = await job(ET('2026-11-17', '09:30'));
  assert.match(r.out, /The WhatsApp link is down \(Green API says "notAuthorized"\)/);
  assert.equal(r.code, 0, 'not every run fails (no email flood)');
  assert.equal((await dump())['posts/2026-11-16'], undefined, 'no post attempt recorded, retries not used up');
  r = await job(ET('2026-11-17', '12:05'));
  assert.equal(r.code, 1, 'the noon run fails, so GitHub emails the owner once a day');
  await fetch(`${BASE}/__mock/wa-state?s=authorized`);
  r = await job(ET('2026-11-17', '12:15'));
  assert.equal((await dump())['posts/2026-11-16'].fields.status.stringValue, 'sent', 'posts as soon as the link is back');
  ok('WhatsApp link down: no wasted retries, one failure email a day at noon, posts once it\u2019s fixed');

  // Green API hiccup on the link check (404 for a moment): the run doesn't fail, even at noon.
  await fetch(`${BASE}/__mock/wa-state?s=glitch`);
  r = await job(ET('2026-11-17', '12:25'));
  assert.equal(r.code, 0, 'a flaky status check is not a failure');
  assert.match(r.out, /Couldn't check the WhatsApp link just now/);
  r = await job(ET('2026-11-17', '12:05'));
  assert.equal(r.code, 0);
  await fetch(`${BASE}/__mock/wa-state?s=authorized`);
  ok('A momentary Green API error on the link check does not fail the run');

  // Dry run: no WhatsApp settings -> prints, changes nothing.
  await put('days/2026-11-17', { letter: 'N', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-17', '09:00'), cards: { josh: done('Josh', '2026-11-17', '09:00', 'N') } });
  const before = JSON.stringify(await dump());
  r = await job(ET('2026-11-18', '09:30'), { env: {} });
  assert.equal(r.code, 0);
  assert.match(r.out, /WhatsApp is not connected yet/);
  assert.match(r.out, /----- would post \(2026-11-17\) -----\n🎲 \*Daily Scatter\* · Tue, Nov 17/);
  assert.equal(JSON.stringify(await dump()), before, 'dry run changes nothing');
  assert.equal((await sent()).length, 8);
  assert.ok(!r.out.includes('secret-token'), 'token never printed');
  ok('Not connected yet: dry run prints the message and changes nothing');

  // Finding the group id.
  r = await job(ET('2026-11-17', '09:30'), { flags: ['--list-groups'] });
  assert.match(r.out, /Petersel Family {2}-> {2}120363000000000000@g\.us/);
  assert.ok(!r.out.includes('Someone'), 'only groups are listed');
  ok('--list-groups shows the family group’s id');

  // Playtest: separate data and markers, no quiet hours.
  await put('pt_meta/family', { members: ['josh', 'z'] });
  await put('pt_days/2026-11-17', {
    letter: 'C', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-17', '22:00'),
    cards: { josh: done('Josh', '2026-11-17', '22:00', 'C'), z: done('Z', '2026-11-17', '22:05', 'C') },
  });
  r = await job(ET('2026-11-17', '22:10'), { flags: ['--playtest'] });
  assert.match(r.out, /WHATSAPP_TEST_CHAT_ID is missing, so this is a dry run/);
  assert.equal((await sent()).length, 8, 'no test chat set: practice results are never sent to the family group');
  r = await job(ET('2026-11-17', '22:10'), { flags: ['--playtest'], env: { ...WA, WHATSAPP_TEST_CHAT_ID: '120363999@g.us' } });
  msgs = await sent();
  assert.equal(msgs.length, 9, 'playtest posts right away, even at 10pm');
  assert.equal(msgs[8].chatId, '120363999@g.us', 'to the test chat, not the family group');
  assert.match(msgs[8].message, /Letter \*C\*\n🎉 Everyone finished!/);
  assert.equal((await dump())['pt_posts/2026-11-17'].fields.status.stringValue, 'sent');
  assert.equal((await dump())['posts/2026-11-17'], undefined, 'real markers untouched');
  ok('Playtest mode posts practice results right away, kept separate from the real game');

  // Evening reminder: 6pm, someone still to play -> one nudge; never twice; none once everyone's done.
  await put('days/2026-11-18', { letter: 'D', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-18', '09:00'), cards: { josh: done('Josh', '2026-11-18', '09:00', 'D') } });
  await job(ET('2026-11-18', '17:45')); // clears anything else that was due
  let before6 = (await sent()).length;
  r = await job(ET('2026-11-18', '17:55'));
  assert.equal((await sent()).length, before6, 'no reminder before 6pm');
  r = await job(ET('2026-11-18', '18:05'));
  msgs = await sent();
  assert.equal(msgs.length, before6 + 1);
  assert.equal(msgs.at(-1).message.split('\n')[0], '⏳ *Daily Scatter* · still to play today: Z and Aly');
  assert.match(msgs.at(-1).message, /\n1 is in\. Results come out the moment everyone’s done, or at midnight\./);
  assert.ok(!msgs.at(-1).message.includes('D1Josh'), 'a reminder never reveals answers');
  await job(ET('2026-11-18', '18:15'));
  assert.equal((await sent()).length, before6 + 1, 'only one reminder a day');
  await put('days/2026-11-19', { letter: 'H', prompts, rolledBy: 'Josh', rolledAt: ET('2026-11-19', '09:00'),
    cards: { josh: done('Josh', '2026-11-19', '09:00', 'H'), z: done('Z', '2026-11-19', '10:00', 'H'), aly: done('Aly', '2026-11-19', '11:00', 'H') } });
  await job(ET('2026-11-19', '11:10')); // posts the 18th (9am slot, late) and the 19th's early results
  const n19 = (await sent()).length;
  await job(ET('2026-11-19', '18:05'));
  assert.equal((await sent()).length, n19, 'no reminder when everyone has played');
  await job(ET('2026-11-20', '21:05'));
  assert.equal((await sent()).filter((m) => /still to play/.test(m.message)).length, 1, 'no reminder during quiet hours');
  ok('Evening reminder: one at 6pm naming who’s left, none if everyone’s done or it’s late');

  // Watchdog: a GitHub-scheduled run checks that the Google clock is still starting runs.
  const GH = { ...WA, GITHUB_EVENT_NAME: 'schedule', GITHUB_TOKEN: 'gh-token', GITHUB_REPOSITORY: 'o/r', GITHUB_API_URL: `${BASE}/github` };
  const at = ET('2026-11-21', '09:43');
  await fetch(`${BASE}/__mock/last-dispatch?at=${new Date(at - 15 * 60e3).toISOString()}`);
  r = await job(at, { env: GH });
  assert.equal(r.code, 0, 'clock ran 15 minutes ago: fine');
  assert.ok(!/CLOCK HAS STOPPED/.test(r.out));
  await fetch(`${BASE}/__mock/last-dispatch?at=${new Date(at - 15.5 * 3600e3).toISOString()}`);
  r = await job(at, { env: GH });
  assert.equal(r.code, 1, 'clock silent for 15 hours: the run fails so GitHub emails');
  assert.match(r.out, /THE GOOGLE CLOCK HAS STOPPED: its last run was 15h 30m ago \(Fri, Nov 20, 6:13pm\)/);
  assert.match(r.out, /2026-11-19: /, 'and it still goes on to post what is due');
  r = await job(at, { env: { ...GH, GITHUB_EVENT_NAME: 'workflow_dispatch' } });
  assert.equal(r.code, 0, 'a run the clock started never raises the alarm');
  await fetch(`${BASE}/__mock/last-dispatch?at=glitch`);
  r = await job(at, { env: GH });
  assert.equal(r.code, 0, 'a GitHub hiccup on the check is not an alarm');
  assert.match(r.out, /Couldn't check on the Google clock just now/);
  ok('Watchdog: a scheduled run fails loudly if the Google clock has gone quiet');

  // Days since private answers: letter, cards and answers are kept separately; the job reads them all.
  await put('days/2026-11-22', { rolledBy: 'Josh', rolledAt: ET('2026-11-22', '09:00') });
  await put('days/2026-11-22/deal/card', { letter: 'K', prompts });
  for (const [pid, name, hhmm] of [['josh', 'Josh', '09:00'], ['z', 'Z', '10:00'], ['aly', 'Aly', '11:00']]) {
    const { answers, ...timing } = done(name, '2026-11-22', hhmm, 'K');
    await put(`days/2026-11-22/cards/${pid}`, timing);
    await put(`days/2026-11-22/answers/${pid}`, { answers, updatedAt: 1 });
  }
  const n22 = (await sent()).length;
  r = await job(ET('2026-11-22', '11:10'));
  const last = (await sent()).slice(n22).map((m) => m.message).join('\n');
  assert.match(last, /K1Josh/, `posted the new-layout day's answers:\n${r.out}`);
  assert.ok(!Object.keys(await dump()).some((k) => k.startsWith('members/')), 'the temporary member left after the run');
  ok('Days in the new layout (separate letter, cards and answers) post the same way, signed in');

  console.log('\nAll posting checks passed.');
} catch (e) {
  console.error('\nFAILED:', e.message);
  process.exitCode = 1;
} finally {
  server.close();
}
