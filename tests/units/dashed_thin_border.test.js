const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const parse = (style) =>
  buildTreeData(
    { type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'column', ...style } } },
    null
  )[0];

test('a 1px-thick DDS dashed border becomes a non-layout repeating gradient', () => {
  const horizontal = parse({ width: 343, height: 1, border: '1px 3 rgba(229,230,236,1)' });
  assert.equal(horizontal.style.height, 1);
  assert.equal(horizontal.style.border, undefined);
  assert.equal(
    horizontal.style.background,
    'repeating-linear-gradient(90deg, rgba(229,230,236,1) 0 3px, transparent 3px 6px)'
  );
  const vertical = parse({ width: 1, height: 343, border: '1px 6 #e5e6ec' });
  assert.equal(vertical.style.border, undefined);
  assert.equal(
    vertical.style.background,
    'repeating-linear-gradient(180deg, #e5e6ec 0 6px, transparent 6px 12px)'
  );
});

test('thick boxes or ordinary CSS dashed borders keep their border', () => {
  for (const [style, expected] of [
    [{ width: 343, height: 2, border: '1px 3 rgba(229,230,236,1)' }, '1px dashed rgba(229,230,236,1)'],
    [{ width: 343, height: 1, border: '1px dashed rgba(229,230,236,1)' }, '1px dashed rgba(229,230,236,1)'],
    [{ width: 343, height: 1, border: '1px 3 rgba(229,230,236,1)', backgroundColor: '#fff' }, '1px dashed rgba(229,230,236,1)'],
    [{ width: 343, height: 1, border: '1px 3 rgba(229,230,236,1)', borderRadius: '4px' }, '1px dashed rgba(229,230,236,1)'],
  ]) {
    const node = parse(style);
    assert.equal(node.style.background, style.background, JSON.stringify(style));
    assert.equal(node.style.border, expected, JSON.stringify(style));
  }
});
