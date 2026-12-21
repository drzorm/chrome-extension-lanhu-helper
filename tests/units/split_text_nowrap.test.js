const test = require('node:test');
const assert = require('node:assert/strict');
const { applySplitTextNowrap } = require('../../src/core/conversion/rules/typography/split-text-nowrap.mts');

const text = (width = 96, value = 'a') => ({ type: 'text', style: { display: 'inline', width }, text: value, children: [] });
const block = (children = [text(), text(), text()]) => ({
  type: 'block',
  style: { width: 96, height: 24, lineHeight: 24 },
  children,
});

test('split text runs at the parent width keep the parent line unwrapped', () => {
  const next = block();
  applySplitTextNowrap(next);
  assert.equal(next.style.whiteSpace, 'nowrap');
});

test('hard breaks matching the declared line count keep the parent unwrapped', () => {
  const next = block([text(96, '正在处理：'), text(96, '火点检测预警'), text(96, '·1号摄像头<br/>报警时间：2026/11/04 16:28:31')]);
  next.style.height = 42;
  next.style.lineHeight = 21;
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

test('multi-line wrapped text next to an inline action keeps wrapping', () => {
  const next = block([text(96, '语音识别出的内容，语音识别出的内容…'), text(96, '展开')]);
  next.style.height = 72;
  next.style.lineHeight = 24;
  applySplitTextNowrap(next);
  assert.equal(next.style.whiteSpace, undefined);
});

test('hard break with a taller than hard-line box keeps soft wrapping', () => {
  const next = block([text(96, '整改：'), text(96, '<br/>立即联系消防设备维保单位对灭火器进行充压或更换')]);
  next.style.height = 96;
  next.style.lineHeight = 24;
  applySplitTextNowrap(next);
  assert.equal(next.style.whiteSpace, undefined);
});

test('missing or mismatched line geometry stays unchanged', () => {
  const missingHeight = block();
  delete missingHeight.style.height;
  applySplitTextNowrap(missingHeight);
  assert.equal(missingHeight.style.whiteSpace, undefined);

  const missingLineHeight = block();
  delete missingLineHeight.style.lineHeight;
  applySplitTextNowrap(missingLineHeight);
  assert.equal(missingLineHeight.style.whiteSpace, undefined);

  const padded = block();
  padded.style.height = 36;
  applySplitTextNowrap(padded);
  assert.equal(padded.style.whiteSpace, undefined);
});
