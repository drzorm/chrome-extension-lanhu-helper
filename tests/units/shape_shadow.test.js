const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveNodeStyle } = require('../../src/core/conversion/resolve-node-style.mts');

const ports = {
  resolveSourceBackground: () => null, resolveExportedMaskGroup: () => null, resolveVectorStyles: () => null,
  resolveMergedStyles: () => null, resolveShapeSlicePaint: () => null, resolveUnpaintedBackground: () => null,
};
const run = style => {
  const node = { type: 'lanhublock', layerId: 'shape', style };
  return resolveNodeStyle(node, null, { sourceSchema: node, layerDataIndex: {}, imageData: {}, imageScale: 1, imageFormat: 'png' }, ports).style;
};

test('a shadow on a fully transparent border follows the filled shape instead of the border box', () => {
  // 34px circle + 5px transparent stroke: CSS paints the shadow from 34px, which is
  // the ~26% wider halo seen on the 更新建议 icon; subtract the stroke width.
  const style = run({ width: 34, height: 34, borderRadius: '50%', backgroundColor: '#fff',
    border: '5px solid transparent', boxShadow: '0px 2px 11px 0px rgba(138,193,253,1)' });
  assert.equal(style.border, '5px solid transparent');
  assert.equal(style.boxShadow, '0px 2px 11px -5px rgba(138,193,253,1)');
});

test('the second private shadow variant subtracts its own one-pixel stroke and preserves color bytes', () => {
  const style = run({ width: 34, height: 34, borderRadius: '50%', backgroundColor: '#fff',
    border: '1px solid transparent', boxShadow: '0px 2px 4px 0px rgba(227,236,251,1.000000)' });
  assert.equal(style.border, '1px solid transparent');
  assert.equal(style.boxShadow, '0px 2px 4px -1px rgba(227,236,251,1.000000)');
});

test('an existing spread is reduced by the stroke width and a missing spread stays optional', () => {
  const withSpread = run({ width: 20, height: 20, border: '2px solid transparent', boxShadow: '1px 2px 3px 4px #000' });
  assert.equal(withSpread.boxShadow, '1px 2px 3px 2px #000');
  const withoutSpread = run({ width: 20, height: 20, border: '2px solid transparent', boxShadow: '1px 2px 3px #000' });
  assert.equal(withoutSpread.boxShadow, '1px 2px 3px -2px #000');
});

test('opaque borders, inset shadows, multiple shadows and missing values stay byte-identical', () => {
  const cases = [
    { border: '5px solid #fff', boxShadow: '0px 2px 11px 0px #123456' },
    { border: '5px solid transparent', boxShadow: 'inset 0px 2px 11px 0px #123456' },
    { border: '5px solid transparent', boxShadow: '0px 2px 11px 0px #123456, 0px 0px 1px 0px #000' },
    { border: '5px solid transparent' },
    { boxShadow: '0px 2px 11px 0px #123456' },
    { border: '0 solid transparent', boxShadow: '0px 2px 11px 0px #123456' },
  ];
  for (const style of cases) {
    const result = run({ width: 10, height: 10, ...style });
    assert.equal(result.boxShadow, style.boxShadow, JSON.stringify(style));
  }
});