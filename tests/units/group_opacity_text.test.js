const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { collectGroupOpacity, withGroupOpacity } = require('../../src/core/source/group-opacity.mts');
const { resolveNodeStyle } = require('../../src/core/conversion/resolve-node-style.mts');

const textTree = value => buildTreeData({ type: 'lanhutext', value, props: { style: {} } }, {},
  { imageScale: 1, imageFormat: 'png' })[0].text;

test('word-separating nbsp becomes a breakable space; other nbsp and text stay byte-identical', () => {
  assert.equal(textTree('GB&nbsp;50444-2008&nbsp;第5.2.1条'), 'GB 50444-2008&nbsp;第5.2.1条');
  assert.equal(textTree('A&nbsp;B&nbsp;C'), 'A B C');
  assert.equal(textTree('&nbsp;开头&nbsp;'), '&nbsp;开头&nbsp;');
  assert.equal(textTree('规范》&nbsp;50444'), '规范》&nbsp;50444');
  assert.equal(textTree('<br/>无变化'), '<br/>无变化');
  assert.equal(textTree('A&nbsp;&nbsp;B'), 'A&nbsp;&nbsp;B');
  assert.equal(textTree('A B'), 'A B');
});

const artboard = (r, g, b) => ({ id: 'artboard', isPage: true, ddsType: 'artboard-group', opacity: 50,
  fills: [{ color: { r, g, b } }] });

test('group opacity multiplies only non-artboard ancestor opacities', () => {
  const imageData = { info: [
    artboard(245, 247, 250),
    { id: 'group', parentID: 'artboard', opacity: 99, ddsType: 'layer-group' },
    { id: 'inner', parentID: 'group', opacity: 99, ddsType: 'layer-group' },
    { id: 'button', parentID: 'inner', opacity: 100 },
    { id: 'shape', parentID: 'button', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }] },
    { id: 'quiet', parentID: 'button', opacity: 100, fills: [{ color: { r: 242, g: 243, b: 245 } }] },
    { id: 'opaque', parentID: 'artboard', opacity: 100 },
    { id: 'orphan', parentID: 'missing', opacity: 100 },
  ] };
  const map = collectGroupOpacity(imageData);
  assert.equal(map.get('shape'), 0.9801);
  assert.equal(map.get('button'), 0.9801);
  // No own fill: keep the product (the DOM gate decides whether a node owns paint).
  assert.equal(map.has('group'), false);
  assert.equal(map.has('opaque'), false);
  assert.equal(map.has('artboard'), false);
  assert.equal(map.has('orphan'), false);
  // Counterexample: #F2F3F5 at 0.9801 moves <1 level, so browser rounding can flip
  // a channel. Such layers keep their opaque paint when the product is near 1.
  assert.equal(map.has('quiet'), false);
  // A real dim (50%) of the same light fill is visible and must be published.
  assert.equal(collectGroupOpacity({ info: [artboard(245, 247, 250),
    { id: 'group', parentID: 'artboard', opacity: 50 },
    { id: 'half', parentID: 'group', opacity: 100, fills: [{ color: { r: 242, g: 243, b: 245 } }] }] }).get('half'), 0.5);
});

test('group opacity ignores malformed trees instead of inventing values', () => {
  for (const value of [null, undefined, {}, { info: 'x' }, { info: [null, 1, 'x'] }]) {
    assert.equal(collectGroupOpacity(value).size, 0);
  }
  const cycle = { info: [{ id: 'a', parentID: 'b', opacity: 90 }, { id: 'b', parentID: 'a', opacity: 90 }] };
  const map = collectGroupOpacity(cycle);
  assert.ok([...map.values()].every(value => value > 0 && value < 1));
  const self = { info: [{ id: 'a', parentID: 'a', opacity: 90 }] };
  assert.equal(collectGroupOpacity(self).has('a'), false);
});

const ports = {
  resolveSourceBackground: () => null, resolveExportedMaskGroup: () => null, resolveVectorStyles: () => null,
  resolveMergedStyles: () => null, resolveShapeSlicePaint: () => null, resolveUnpaintedBackground: () => null,
};
const options = { sourceSchema: null, layerDataIndex: {}, imageData: {}, imageScale: 1, imageFormat: 'png' };
const tree = { info: [
  artboard(245, 247, 250),
  { id: 'group', parentID: 'artboard', opacity: 97 },
  { id: 'blue', parentID: 'group', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }] },
  { id: 'grey', parentID: 'group', opacity: 100, fills: [{ color: { r: 242, g: 243, b: 245 } }] },
  { id: 'text', parentID: 'group', opacity: 100, fills: [{ color: { r: 78, g: 89, b: 105 } }] },
] };

test('style stage applies group opacity once, only to a visible paint owner', () => {
  const blue = { type: 'lanhublock', layerId: 'blue', style: { width: 10, backgroundColor: 'rgba(0,107,255,1)' } };
  const applied = withGroupOpacity(tree, () => resolveNodeStyle(blue, null, { ...options, sourceSchema: blue }, ports));
  assert.equal(applied.style.opacity, 0.97);

  // Counterexample 1: imperceptible grey fill stays opaque (no T0 +1 flip).
  const grey = { type: 'lanhublock', layerId: 'grey', style: { width: 10, backgroundColor: 'rgba(242,243,245,1)' } };
  const greyResult = withGroupOpacity(tree, () => resolveNodeStyle(grey, null, { ...options, sourceSchema: grey }, ports));
  assert.equal(greyResult.style.opacity, undefined);

  // Counterexample 2: text owns no paint; it inherits, never re-applies.
  const text = { type: 'lanhutext', layerId: 'text', style: { color: 'rgba(78,89,105,1)', fontSize: 14 } };
  const textResult = withGroupOpacity(tree, () => resolveNodeStyle(text, null, { ...options, sourceSchema: text }, ports));
  assert.equal(textResult.style.opacity, undefined);

  // Source opacity wins; no active build means no application.
  const configured = { ...blue, style: { ...blue.style, opacity: 0.5 } };
  const kept = withGroupOpacity(tree, () => resolveNodeStyle(configured, null, { ...options, sourceSchema: configured }, ports));
  assert.equal(kept.style.opacity, 0.5);
  assert.equal(resolveNodeStyle(blue, null, { ...options, sourceSchema: blue }, ports).style.opacity, undefined);
});

test('the Worker installs the raw layer tree so normalized image data keeps group opacity', () => {
  const { createTreeConversionHandler } = require('../../src/extension/background/tree-conversion.mts');
  const schema = { type: 'lanhublock', layerId: 'shape', id: 'shape', style: { backgroundColor: 'rgba(0,107,255,1)' } };
  const raw = { info: [artboard(245, 247, 250), { id: 'group', parentID: 'artboard', opacity: 99 },
    { id: 'shape', parentID: 'group', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }],
      image: { imageUrl: 'https://asset.test/a.png' }, ddsImage: { imageUrl: 'https://asset.test/a.png' } }] };
  const convert = createTreeConversionHandler(() => ({ data: schema, imageData: raw, layerDataIndex: null, url: 'opacity' }));
  const result = convert({ type: 'CONVERT_TREE', requestId: 1, imageScale: 1, imageFormat: 'png' }, { tab: { id: 1 } });
  assert.equal(result.status, 'ok');
  assert.equal(result.tree[0].style.opacity, 0.99);
  // Direct Core calls with normalized data alone cannot recover the raw tree.
  assert.equal(collectGroupOpacity(normalizeImageData(raw)).size, 0);
});