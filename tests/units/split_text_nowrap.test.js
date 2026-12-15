const test = require('node:test');
const assert = require('node:assert/strict');
const { applySplitTextNowrap } = require('../../src/core/conversion/rules/typography/split-text-nowrap.mts');

const text = (width = 96) => ({ type: 'text', style: { display: 'inline', width }, children: [] });
const block = (children = [text(), text(), text()]) => ({ type: 'block', style: { width: 96 }, children });

test('split text runs at the parent width keep the parent line unwrapped', () => {
  const next = block();
  applySplitTextNowrap(next);
  assert.equal(next.style.whiteSpace, 'nowrap');
});

test('non-run containers, width mismatch or an explicit whiteSpace stay unchanged', () => {
  const mismatch = block([text(), text(80), text()]);
  applySplitTextNowrap(mismatch);
  assert.equal(mismatch.style.whiteSpace, undefined);
  const one = block([text()]);
  applySplitTextNowrap(one);
  assert.equal(one.style.whiteSpace, undefined);
  const mixed = block([text(), { type: 'image', style: { display: 'inline', width: 96 }, children: [] }, text()]);
  applySplitTextNowrap(mixed);
  assert.equal(mixed.style.whiteSpace, undefined);
  const explicit = block();
  explicit.style.whiteSpace = 'pre-wrap';
  applySplitTextNowrap(explicit);
  assert.equal(explicit.style.whiteSpace, 'pre-wrap');
});
