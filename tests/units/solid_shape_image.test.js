const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { createPlainShapeImageResolver } = require('../../src/core/conversion/rules/layout/plain-shape-image.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const url = 'https://assets.test/solid-card.png';
const layer = (radius = 0) => ({
  id: 'solid-card', type: 'shape', isClosed: true, booleanOperation: -1,
  rotation: 0, isFlippedHorizontal: false, isFlippedVertical: false,
  ddsImage: { imageUrl: url, size: { width: 100, height: 50 } },
  layerOriginFrame: { x: 0, y: 0, width: 100, height: 50 },
  ddsOriginFrame: { x: 0, y: 0, width: 100, height: 50 },
  points: [0, 1, 2, 3].map((i) => ({
    point: { x: i === 1 || i === 2 ? 1 : 0, y: i >= 2 ? 1 : 0 },
    hasCurveFrom: false, hasCurveTo: false, cornerRadius: radius,
  })),
  fills: [{ type: 'color', opacity: 1, isEnabled: true, color: { r: 241, g: 245, b: 255, a: 1 } }],
  layers: [],
});
const tree = (extra = {}) => buildTreeData({ type: 'lanhuimage', value: url, style: { width: 100, height: 50 } }, null,
  { layerDataIndex: buildLayerDataIndex({ info: [{ ...layer(), ...extra }] }) })[0];

test('solid radius-zero card image converts to background-color', () => {
  const node = tree();
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.equal(node.style.background, 'rgba(241,245,255,1)');
});

test('rounded solid card uses CSS only after corner transparency is verified', () => {
  const index = buildLayerDataIndex({ info: [layer(8)] });
  const resolve = createPlainShapeImageResolver({ urlKeys: (value) => [value] });
  const node = { type: 'lanhuimage', layerId: 'solid-card' };
  const style = { width: 100, height: 50 };
  assert.equal(resolve(node, index, url, style), null);
  const source = Object.values(index).find((entry) => entry && entry.id === 'solid-card');
  source.roundedCornersVerified = true;
  assert.deepEqual(resolve(node, index, url, style), { backgroundColor: 'rgba(241,245,255,1)', borderRadius: '8px' });
});

const treeWith = (layerOver = {}, style = { width: 100, height: 50 }) =>
  buildTreeData(
    { type: 'lanhuimage', value: url, style },
    null,
    { layerDataIndex: buildLayerDataIndex({ info: [{ ...layer(), ...layerOver }] }) }
  )[0];

test('symmetric 180 rotations/flips and contained crops of square shapes become solid backgrounds', () => {
  for (const extra of [
    { rotation: 180 },
    { rotation: 180, isFlippedVertical: true },
    { isFlippedHorizontal: true },
    {
      layerOriginFrame: { x: 0, y: 0, width: 100, height: 80 },
      ddsOriginFrame: { x: 0, y: 0, width: 100, height: 50 },
    },
  ]) {
    const node = treeWith(extra);
    assert.equal(node.type, 'block', JSON.stringify(extra));
    assert.equal(node.style.background, 'rgba(241,245,255,1)', JSON.stringify(extra));
    assert.equal(node.src, undefined, JSON.stringify(extra));
  }
});

test('non-square rotations and expanded exports still keep the bitmap', () => {
  for (const extra of [
    { rotation: 90 },
    { rotation: 0, ddsOriginFrame: { x: 0, y: 0, width: 104, height: 50 }, ddsImage: { imageUrl: url, size: { width: 104, height: 50 } } },
  ]) {
    const node = treeWith(extra);
    assert.equal(node.type, 'image', JSON.stringify(extra));
    assert.equal(node.src, url, JSON.stringify(extra));
  }
});
