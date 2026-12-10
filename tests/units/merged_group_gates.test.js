const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const slice = 'https://assets.test/merge_image/imgs/group_mergeImage.png';
const photo = 'https://assets.test/photo.png';
const fixture = ({ blur, reversed = false, nested = false } = {}) => {
  const frame = { x: 0, y: 0, width: 100, height: 50 };
  const mask = {
    id: 'mask', parentID: 'group', type: 'shape', ddsType: 'rectangle',
    hasClippingMask: true, clippingMaskMode: 0, radius: [0],
    layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
    ddsImage: { imageUrl: 'https://assets.test/mask.png', size: { width: 100, height: 50 } },
    fills: [{ type: 'color', isEnabled: true, opacity: 1, color: { r: 255, g: 255, b: 255, a: 1 } }],
    borders: [], shadow: [],
  };
  const bitmap = {
    id: 'bitmap', parentID: 'group', type: 'bitmap',
    layerOriginFrame: { x: 10, y: 10, width: 20, height: 20 },
    ddsOriginFrame: { x: 10, y: 10, width: 20, height: 20 },
    ddsImage: { imageUrl: photo, size: { width: 20, height: 20 } },
    fills: [], borders: [], shadow: [],
  };
  const children = reversed ? [bitmap, mask] : [mask, bitmap];
  const group = { id: 'group', type: 'layer-group', layerOriginFrame: { ...frame },
    ddsOriginFrame: { ...frame }, fills: [], borders: [], shadow: [],
    ...(blur === undefined ? {} : { blur }), ...(nested ? { layers: children } : {}) };
  const raw = { info: nested ? [group] : [group, ...children] };
  const style = { width: 100, height: 50, backgroundImage: `url(${slice})` };
  const schema = { type: 'lanhublock', layerId: 'mask', props: { style }, children: [] };
  return { raw, schema };
};
const render = (input) => {
  const before = JSON.stringify(input);
  const index = buildLayerDataIndex(input.raw);
  const node = buildTreeData(input.schema, input.raw, { layerDataIndex: index })[0];
  assert.equal(JSON.stringify(input), before);
  return { node, index };
};

test('neutral mask-first merged groups still split their solid base and bitmap', () => {
  for (const nested of [false, true]) {
    for (const blur of [undefined, { isEnabled: false, radius: 10 }]) {
      const { node, index } = render(fixture({ nested, blur }));
      assert.ok(index['merge:mask']);
      assert.equal(node.style.backgroundColor, 'rgba(255,255,255,1)');
      assert.equal(node.style.backgroundImage, `url("${photo}")`);
      assert.equal(node.style.backgroundPosition, '10px 10px');
      assert.equal(node.style.backgroundSize, '20px 20px');
    }
  }
});

test('merged groups retain the authoritative slice when group blur is enabled', () => {
  for (const nested of [false, true]) {
    const { node, index } = render(fixture({ nested, blur: { isEnabled: true, type: '高斯模糊', radius: 10 } }));
    assert.equal(index['merge:mask'], undefined);
    assert.equal(node.style.backgroundImage, `url(${slice})`);
    assert.equal(node.style.backgroundColor, undefined);
  }
});

test('merged groups retain the slice when the bitmap precedes its opaque mask', () => {
  for (const nested of [false, true]) {
    const { node, index } = render(fixture({ nested, reversed: true }));
    assert.equal(index['merge:mask'], undefined);
    assert.equal(node.style.backgroundImage, `url(${slice})`);
    assert.equal(node.style.backgroundColor, undefined);
  }
});
