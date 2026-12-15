const test = require('node:test');
const assert = require('node:assert/strict');
const { applyFixedFlexShrink } = require('../../src/core/conversion/rules/layout/fixed-flex-shrink.mts');

const frame = (left, top, width, height) => ({ left, top, width, height });
const raw = (width = 3, overrides = {}) => ({ type: 'lanhublock', rowDims: frame(16, 186, width, 12), ...overrides });
const child = (overrides = {}) => ({ type: 'block', children: [], style: { width: 3, height: 12, backgroundColor: 'rgba(76,145,255,1)' }, ...overrides });
const parent = (overrides = {}) => ({ type: 'block', bounds: frame(16, 181, 343, 52), style: { display: 'flex', flexDirection: 'row' }, children: [child()], ...overrides });

test('a fixed self-painted vertical bar in a flex row gets shrink 0', () => {
  const next = parent();
  applyFixedFlexShrink({ children: [raw()] }, next, 0);
  assert.equal(next.children[0].style.flexShrink, 0);
});

test('non-bar, non-painted, nested or already-flexed children are unchanged', () => {
  for (const [rawNode, childNode] of [
    [raw(10), child({ style: { width: 10, height: 12, backgroundColor: 'blue' } })],
    [raw(), child({ style: { width: 3, height: 3, backgroundColor: 'blue' } })],
    [raw(), child({ style: { width: 3, height: 12 } })],
    [raw(), child({ children: [{}] })],
    [raw(), child({ style: { width: 3, height: 12, backgroundColor: 'blue', flexShrink: 1 } })],
    [raw(3, { styleObj: { color: 'red' } }), child()],
  ]) {
    const next = parent({ children: [childNode] });
    applyFixedFlexShrink({ children: [rawNode] }, next, 0);
    assert.equal(next.children[0].style.flexShrink, childNode.style.flexShrink);
  }
  const column = parent({ style: { display: 'flex', flexDirection: 'column' } });
  applyFixedFlexShrink({ children: [raw()] }, column, 0);
  assert.equal(column.children[0].style.flexShrink, undefined);
  const mismatch = parent();
  applyFixedFlexShrink({ children: [raw(4)] }, mismatch, 0);
  assert.equal(mismatch.children[0].style.flexShrink, undefined);
});
