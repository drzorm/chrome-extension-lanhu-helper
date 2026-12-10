const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { discoverTests } = require('../../scripts/test.js');

const fixture = (t, files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-test-discovery-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of files) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '// synthetic test\n');
  }
  return root;
};

test('Node discovery includes live unit tests, not fixtures, browser tests or validation archives', (t) => {
  const root = fixture(t, [
    'adhoc.test.js',
    'tests/units/z.test.js',
    'tests/units/nested/a.test.js',
    'tests/archive/2026/example.test.js',
    'tests/fixtures/example.test.js',
    'tests/browser/browser.test.js',
    'tests/rules/vitest.test.ts',
    'validation/2026/source/tests/example.test.js',
  ]);
  assert.deepEqual(discoverTests(root), [
    'adhoc.test.js',
    path.join('tests', 'units', 'nested', 'a.test.js'),
    path.join('tests', 'units', 'z.test.js'),
  ]);
});

test('Node discovery handles a missing units directory without falling back to all tests', (t) => {
  const root = fixture(t, ['tests/archive/example.test.js']);
  assert.deepEqual(discoverTests(root), []);
});
