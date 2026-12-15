const test = require('node:test');
const assert = require('node:assert/strict');
const { compileLabelLayer } = require('../../src/core/source/label-layer.mts');
const { applyLabelLayer } = require('../../src/core/conversion/rules/layout/label-layer.mts');

const frame = (left, top, width, height) => ({ left, top, width, height });
const outer = (overrides = {}) => ({
  id: 'outer',
  type: 'shape',
  left: 271,
  top: 156,
  width: 72,
  height: 28,
  borders: [{ isEnabled: true, thickness: 1 }],
  fills: [{ isEnabled: true, fillType: 0, opacity: 1, color: { r: 255, g: 255, b: 255, a: 1 } }],
  ...overrides,
});
const inner = (overrides = {}) => ({
  id: 'inner',
  type: 'shape',
  left: 299,
  top: 160,
  width: 44,
  height: 20,
  fills: [{ isEnabled: true, fillType: 0, opacity: 1, color: { r: 242, g: 243, b: 245, a: 1 } }],
  points: [{ cornerRadius: 2 }, { cornerRadius: 2 }, { cornerRadius: 2 }, { cornerRadius: 2 }],
  ...overrides,
});
const text = (overrides = {}) => ({
  id: 'text',
  type: 'text',
  left: 303,
  top: 163,
  width: 36,
  height: 14,
  font: { content: '已结束', size: 12, line: 14, font: 'PingFangSC-Regular', align: 'center', color: { r: 78, g: 89, b: 105, a: 1 } },
  ...overrides,
});
const fact = () => compileLabelLayer(inner(), [outer(), inner(), text()]);

test('label layer evidence records the inner 44x20 fill/radius and 12px text', () => {
  const value = fact();
  assert.deepEqual(value, {
    labelId: 'inner',
    frame: { x: 299, y: 160, width: 44, height: 20 },
    fill: 'rgba(242,243,245,1)',
    radius: 2,
    text: {
      frame: { x: 303, y: 163, width: 36, height: 14 },
      content: '已结束',
      fontSize: 12,
      lineHeight: 14,
      fontFamily: 'PingFangSC-Regular',
      color: 'rgba(78,89,105,1)',
      align: 'center',
    },
  });
});

test('label evidence rejects non-label shapes, non-centered text, or missing font metrics', () => {
  assert.equal(compileLabelLayer(outer({ points: undefined }), [outer({ points: undefined }), inner(), text()]), null);
  assert.equal(compileLabelLayer(inner(), [inner(), text({ font: { ...text().font, align: 'left' } })]), null);
  assert.equal(compileLabelLayer(inner(), [inner(), text({ font: { ...text().font, size: undefined } })]), null);
});

const ruleNode = () => ({
  layerId: 'outer',
  rowDims: frame(271, 156, 72, 28),
  children: [{}],
});
const ruleNext = () => ({
  type: 'block',
  bounds: frame(271, 156, 72, 28),
  style: { width: 72, height: 28, border: '1px solid rgba(0,107,255,1)', borderRadius: '14px', marginLeft: 191, background: 'rgba(242,243,245,1)' },
  children: [{ type: 'text', text: '已结束', style: { width: 56, height: 22, fontSize: 14, lineHeight: 22, marginTop: 3 } }],
});

test('the rule rewrites the outer button to the 44x20 label and 12px text', () => {
  const next = ruleNext();
  applyLabelLayer(next, 0, { 'labelLayer:outer': fact() });
  assert.equal(next.style.width, 44);
  assert.equal(next.style.height, 20);
  assert.equal(next.style.backgroundColor, 'rgba(242,243,245,1)');
  assert.equal(next.style.borderRadius, '2px');
  assert.equal(next.style.border, undefined);
  assert.equal(next.style.marginLeft, 219);
  assert.equal(next.children[0].style.width, 36);
  assert.equal(next.children[0].style.height, 14);
  assert.equal(next.children[0].style.fontSize, 12);
  assert.equal(next.children[0].style.lineHeight, 14);
  assert.equal(next.children[0].style.fontFamily, 'PingFangSC-Regular');
  assert.equal(next.children[0].style.color, 'rgba(78,89,105,1)');
});

test('the rule rejects text mismatch, frame mismatch, extra children or missing fact', () => {
  const mismatch = ruleNext();
  mismatch.children[0].text = '结束参与';
  applyLabelLayer(mismatch, 0, { 'labelLayer:outer': fact() });
  assert.equal(mismatch.style.width, 72);
  const shifted = ruleNext();
  shifted.bounds = frame(270, 156, 72, 28);
  applyLabelLayer(shifted, 0, { 'labelLayer:outer': fact() });
  assert.equal(shifted.style.width, 72);
  const extra = ruleNext();
  extra.children.push({ type: 'image', style: {} });
  applyLabelLayer(extra, 0, { 'labelLayer:outer': fact() });
  assert.equal(extra.style.width, 72);
  const noFact = ruleNext();
  applyLabelLayer(noFact, 0, {});
  assert.equal(noFact.style.width, 72);
});
