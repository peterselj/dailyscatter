// The real page, on the real clock, against Google's Firestore and Auth emulators
// with the real firestore.rules: a phone joins with the family code, picks a name,
// plays a card, and a second phone can't see the answers until its own card is done.
// Run: npm run test:live  (needs Java; downloads the emulators the first time)
import { createRequire } from 'node:module';
import { TEST_FAMILY_CODE } from './rules-codes.mjs';
import assert from 'node:assert/strict';
import { createServer } from './server.mjs';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.log('Skipped: run under the Firestore and Auth emulators (npm run test:live).');
  process.exit(0);
}
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const { defaultBrowserType, ...IPHONE } = devices['iPhone 13'];
const server = createServer();
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;
const browser = await chromium.launch();
const errors = [];
const owner = (path) => fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/dailyscatter-f0771/databases/(default)/documents/${path}`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());

async function phone(name) {
  const ctx = await browser.newContext({ ...IPHONE, baseURL: BASE });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text()}`); });
  await page.goto('/');
  await page.fill('#code', TEST_FAMILY_CODE);
  await page.click('text=Come on in');
  await page.fill('#name', name);
  await page.click('text=Let’s play');
  await page.waitForSelector('.main .card');
  return page;
}

try {
  const josh = await phone('Josh');
  console.log('  ✓ joined with the family code (checked by the rules) and picked a name');
  await josh.click('[data-act=start]');
  await josh.waitForSelector('.play .answers input', { timeout: 15000 });
  const letter = (await josh.innerText('.letter-tile')).trim();
  await josh.fill('.play .answers input >> nth=0', `${letter}ananas`);
  await josh.waitForSelector('.save[data-state=saved]', { timeout: 10000 });
  console.log(`  ✓ rolled ${letter}, started the card and saved an answer`);

  const zach = await phone('Zach');
  const days = await owner('days');
  const id = days.documents[0].name.split('/').pop();
  const peek = await zach.evaluate(async (path) => {
    const { getDoc } = await import('/js/db.js');
    try { await getDoc(path); return 'read'; } catch (e) { return e.status; }
  }, `days/${id}/answers/josh`);
  assert.equal(peek, 403, 'Zach can\'t read Josh\'s answers before playing');
  console.log('  ✓ a second phone was refused Josh\'s answers before playing');

  await josh.click('[data-act=done-early]');
  await josh.click('[data-act=done-early]');
  await josh.waitForSelector('.over-msg');
  await josh.waitForTimeout(1500);
  const card = await owner(`days/${id}/cards/josh`);
  assert.ok(card.fields.serverStartedAt?.timestampValue, 'start stamped by the database');
  assert.ok(card.fields.doneAt, 'locked in');
  console.log('  ✓ locked in; the start time was stamped by the database');
  assert.deepEqual(errors, []);
  console.log('\nLive check passed.');
} catch (e) {
  console.error('\nFAILED:', e.message, errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
