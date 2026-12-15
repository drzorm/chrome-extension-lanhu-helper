const test = require('node:test');
const assert = require('node:assert/strict');
const { applyDateTimeBreak } = require('../../src/core/conversion/rules/typography/date-time-break.mts');

const node = (text, height = 44, lineHeight = 22) => ({
  type: 'text',
  text,
  style: { height, lineHeight },
});

test('an unseparated date and time in a two-line box gets a hard break', () => {
  const value = node('2026-08-3109:33:32');
  applyDateTimeBreak(value);
  assert.equal(value.text, '2026-08-31<br/>09:33:32');
});

test('single-line boxes, already separated strings and other content are unchanged', () => {
  const single = node('2026-08-3109:33:32', 22);
  applyDateTimeBreak(single);
  assert.equal(single.text, '2026-08-3109:33:32');
  const separated = node('2026-08-31 09:33:32');
  applyDateTimeBreak(separated);
  assert.equal(separated.text, '2026-08-31 09:33:32');
  const other = node('2026-08-31');
  applyDateTimeBreak(other);
  assert.equal(other.text, '2026-08-31');
  const missing = { type: 'text', text: '2026-08-3109:33:32', style: {} };
  applyDateTimeBreak(missing);
  assert.equal(missing.text, '2026-08-3109:33:32');
});
