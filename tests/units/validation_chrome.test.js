const test = require('node:test');
const assert = require('node:assert/strict');
const { findValidationChrome } = require('../helpers/validation-chrome');

test('validation browser uses only the Chromium executable resolved by Playwright', () => {
  const calls = [];
  assert.equal(findValidationChrome({
    playwrightExecutable: () => { calls.push('resolve Playwright'); return '/playwright/chrome'; },
    isFile: file => { calls.push(file); return true; },
  }), '/playwright/chrome');
  assert.deepEqual(calls, ['resolve Playwright', '/playwright/chrome']);
});

test('missing Playwright Chromium does not fall back to another browser', () => {
  const checked = [];
  assert.equal(findValidationChrome({
    playwrightExecutable: () => '/playwright/missing',
    isFile: file => { checked.push(file); return file !== '/playwright/missing'; },
  }), null);
  assert.deepEqual(checked, ['/playwright/missing']);
});

test('empty or unavailable Playwright resolution reports no browser without searching paths', () => {
  for (const playwrightExecutable of [() => '', () => { throw new Error('not installed'); }]) {
    const checked = [];
    assert.equal(findValidationChrome({ playwrightExecutable,
      isFile: file => { checked.push(file); return true; },
    }), null);
    assert.deepEqual(checked, []);
  }
});
