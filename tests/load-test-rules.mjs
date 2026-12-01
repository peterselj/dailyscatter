// Loads firestore.rules into the running emulator with the test codes' hashes
// (tests/rules.test.mjs), so the real codes never appear in tests.
import fs from 'node:fs';
import { rulesForTests } from './rules-codes.mjs';
const host = process.env.FIRESTORE_EMULATOR_HOST;
const rules = rulesForTests(fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'));
const r = await fetch(`http://${host}/emulator/v1/projects/dailyscatter-f0771:securityRules`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: rules }] } }),
});
if (!r.ok) { console.error('Could not load the rules:', r.status, await r.text()); process.exit(1); }
