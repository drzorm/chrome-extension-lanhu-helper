const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { collapseCoveredBorderPaint } = require('../../src/core/conversion/rules/paint/border-equivalence.mts');

const border = '1px solid rgba(37,60,65,1)';
const block = (style = {}, rowDims = { left: 288, top: 401, width: 1340, height: 1 }, children = []) => ({
  type: 'lanhublock',
  rowDims,
  props: { style: { display: 'flex', flexDirection: 'column', ...style } },
  children,
});
const parse = (style, rowDims, children) =>
  buildTreeData(block(style, rowDims, children), null)[0];

test('a border that covers both axes paints the source box instead of a too-small CSS border box', () => {
  for (const height of [1, 2]) {
    const node = parse({ width: 1340, height, border }, { left: 288, top: 401, width: 1340, height });
    assert.equal(node.style.backgroundColor, 'rgba(37,60,65,1)', `height ${height}`);
    assert.equal(node.style.border, undefined);
    assert.equal(node.style.height, height);
    assert.equal(node.style.boxSizing, 'border-box');
  }
  const radius = parse({ width: 1340, height: 2, border, borderRadius: '1px' }, { left: 288, top: 401, width: 1340, height: 2 });
  assert.equal(radius.style.backgroundColor, 'rgba(37,60,65,1)');
  assert.equal(radius.style.borderRadius, '1px');
  const translucent = parse({ width: 1340, height: 1, border: '2px solid rgba(37, 60, 65, 0.5)' });
  assert.equal(translucent.style.backgroundColor, 'rgba(37, 60, 65, 0.5)');
});

test('borders that do not cover the box keep the CSS border', () => {
  for (const style of [
    { width: 1340, height: 3, border },
    { width: 1340, height: 1, border: '0.4px solid rgba(37,60,65,1)' },
    { width: 1340, height: 1, border: '1px dashed rgba(37,60,65,1)' },
    { width: 1340, height: 1, border: '1px solid rgba(37,60,65,1)', borderTop: '1px solid rgba(37,60,65,1)' },
    { width: 1340, height: 1, border, backgroundColor: 'rgba(0,0,0,0)' },
    { width: 1340, height: 1, border, background: 'linear-gradient(red, blue)' },
    { width: 1340, height: 1, border, boxShadow: '0 0 0 1px rgba(0,0,0,1)' },
    { width: 1340, height: 1, border, boxSizing: 'content-box' },
  ]) {
    const node = parse(style);
    assert.equal(node.style.border, style.border, JSON.stringify(style));
    assert.equal(node.style.backgroundColor, style.backgroundColor, JSON.stringify(style));
  }
});

test('unproven fixed sizes, mismatched design boxes and content keep the source border', () => {
  for (const style of [{ border }, { height: 1, border }, { width: 1340, border }]) {
    const node = parse(style);
    assert.equal(node.style.border, border, JSON.stringify(style));
  }
  const mismatch = parse({ width: 1340, height: 1, border }, { left: 288, top: 401, width: 1340, height: 2 });
  assert.equal(mismatch.style.border, border);
  assert.equal(mismatch.style.backgroundColor, undefined);
  const withContent = parse({ width: 1340, height: 1, border }, undefined, [
    { type: 'lanhutext', data: { value: '行' }, props: { style: { fontSize: 12 } } },
  ]);
  assert.equal(withContent.style.border, border);
  assert.equal(withContent.children.length, 1);
});

test('px strings are accepted for style and design boxes without changing the emitted lengths', () => {
  const node = parse({ width: '1340px', height: '1px', border });
  assert.equal(node.style.backgroundColor, 'rgba(37,60,65,1)');
  assert.equal(node.style.width, '1340px');
  assert.equal(node.style.height, '1px');
  assert.equal(node.style.border, undefined);
});

test('collapseCoveredBorderPaint reports whether it replaced the border', () => {
  const style = { width: 64, height: 2, boxSizing: 'border-box', border: '1px solid rgba(0,107,255,1)' };
  assert.equal(collapseCoveredBorderPaint(style, { width: 64, height: 28 }), false);
  assert.equal(style.border, '1px solid rgba(0,107,255,1)');
  assert.equal(collapseCoveredBorderPaint(style, { width: 64, height: 2 }), true);
  assert.equal(style.border, undefined);
  assert.equal(style.backgroundColor, 'rgba(0,107,255,1)');
});
