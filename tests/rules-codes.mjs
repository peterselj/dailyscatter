// The codes the tests use. tests/load-test-rules.mjs swaps their hashes into
// firestore.rules before loading it into the emulator, so the real codes never
// appear in tests.
import crypto from 'node:crypto';

export const TEST_FAMILY_CODE = 'test family code';
export const TEST_ADMIN_CODE = 'test admin code';

export function rulesForTests(rules) {
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  return rules
    .replace(/function familyHash\(\) \{ return '[0-9a-f]{64}'; \}/, `function familyHash() { return '${h(TEST_FAMILY_CODE)}'; }`)
    .replace(/function adminHash\(\) \{ return '[0-9a-f]{64}'; \}/, `function adminHash() { return '${h(TEST_ADMIN_CODE)}'; }`);
}

/** js/config.js with the test codes' hashes: tests/server.mjs serves this, so the
 *  browser tests type the test codes and the real ones never appear in tests. */
export function configForTests(config) {
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  return config
    .replace(/FAMILY_CODE_SHA256 = '[0-9a-f]{64}'/, `FAMILY_CODE_SHA256 = '${h(TEST_FAMILY_CODE)}'`)
    .replace(/ADMIN_CODE_SHA256 = '[0-9a-f]{64}'/, `ADMIN_CODE_SHA256 = '${h(TEST_ADMIN_CODE)}'`);
}
