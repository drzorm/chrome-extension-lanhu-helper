const test = require('node:test');
const assert = require('node:assert/strict');
const { applyWrappedRowIndent } = require('../../src/core/conversion/rules/layout/wrapped-row-indent.mts');

const frame = (left, top, width, height) => ({ left, top, width, height });
const rawChild = (left, width) => ({
  type: 'lanhublock',
  rowDims: frame(left, 542, width, 138),
  style: { position: 'static' },
});
const convertedChild = (width, margin) => ({
  type: 'block',
  style: { width, margin },
  bounds: frame(0, 0, width, 138),
});
const rawParent = (lefts = [27, 233, 413, 593, 53, 233]) => ({
  type: 'lanhublock',
  rowDims: frame(27, 542, 670, 316),
  children: lefts.map((left, index) => rawChild(left, index === 0 ? 156 : 104)),
});
const convertedParent = (overrides = {}) => ({
  type: 'block',
  bounds: frame(27, 542, 670, 316),
  style: { display: 'flex', flexDirection: 'row', flexWrap: 'wrap', ...overrides },
  children: [
    convertedChild(156, '0 50px 40px 0'),
    convertedChild(104, '0 76px 40px 0'),
    convertedChild(104, '0 76px 40px 0'),
    convertedChild(104, '0 0 40px 0'),
    convertedChild(104, '0 76px 40px 0'),
    convertedChild(104, '0 0 40px 0'),
  ],
});

test('a wrapped line keeps the source first-item indent and shifts the line', () => {
  const raw = rawParent();
  const next = convertedParent();
  applyWrappedRowIndent(raw, next, 0);
  assert.equal(next.children[4].style.marginLeft, 26);
  assert.equal(next.children[5].style.marginLeft, undefined);
  assert.equal(next.children[0].style.marginLeft, undefined);
});

test('the indent is rejected when any item on the line does not match the source offset', () => {
  const raw = rawParent([27, 233, 413, 593, 53, 240]);
  const next = convertedParent();
  applyWrappedRowIndent(raw, next, 0);
  assert.equal(next.children[4].style.marginLeft, undefined);
});

test('the indent is rejected when the shifted line would overflow or the parent is not plain flex-start', () => {
  const raw = rawParent();
  const overflow = convertedParent();
  overflow.bounds = frame(27, 542, 300, 316);
  applyWrappedRowIndent(raw, overflow, 0);
  assert.equal(overflow.children[4].style.marginLeft, undefined);
  const spaced = convertedParent({ justifyContent: 'space-between' });
  applyWrappedRowIndent(raw, spaced, 0);
  assert.equal(spaced.children[4].style.marginLeft, undefined);
  const padded = convertedParent({ padding: '1px' });
  applyWrappedRowIndent(raw, padded, 0);
  assert.equal(padded.children[4].style.marginLeft, undefined);
});

test('the indent does not apply to a single line or non-fixed/absolute children', () => {
  const oneLine = rawParent([27, 233, 413, 593]);
  const oneLineNext = convertedParent();
  oneLineNext.children = oneLineNext.children.slice(0, 4);
  applyWrappedRowIndent(oneLine, oneLineNext, 0);
  assert.equal(oneLineNext.children[0].style.marginLeft, undefined);
  const absolute = rawParent();
  absolute.children[4].style.position = 'absolute';
  const absoluteNext = convertedParent();
  applyWrappedRowIndent(absolute, absoluteNext, 0);
  assert.equal(absoluteNext.children[4].style.marginLeft, undefined);
});
