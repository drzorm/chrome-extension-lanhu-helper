const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const frame = { x: 0, y: 0, width: 100, height: 50 };
const source = (overrides = {}) => {
  const mask = {
    id: 'mask', parentID: 'group', type: 'shape', ddsType: 'rectangle', hasClippingMask: true,
    left: 0, top: 0, width: 100, height: 50,
    layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
    ddsImage: { imageUrl: 'https://assets.test/mask.png' }, layers: [],
    ...(overrides.mask || {}),
  };
  const drawing = {
    id: 'drawing', parentID: 'group', type: 'shape', left: 1, top: 1, width: 10, height: 10,
    layerOriginFrame: { x: 1, y: 1, width: 10, height: 10 }, ddsOriginFrame: { x: 1, y: 1, width: 10, height: 10 }, layers: [],
    ...(overrides.drawing || {}),
  };
  const group = {
    id: 'group', parentID: 'board', type: 'layer-group', exportable: true,
    left: 0, top: 0, width: 100, height: 50,
    layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
    image: { imageUrl: 'https://assets.test/group.png', size: { width: 100, height: 50 } },
    layers: overrides.groupLayers || [mask, drawing],
    ...(overrides.group || {}),
  };
  const text = { id: 'text', parentID: 'board', type: 'text', visible: true, left: 10, top: 10, width: 20, height: 10, ...(overrides.text || {}) };
  const boardLayers = overrides.boardLayers || [text, group];
  return {
    board: { id: 'board', isPage: true, layers: boardLayers },
    info: overrides.info || [text, group, mask, drawing],
  };
};
const schema = {
  type: 'lanhupage',
  layerId: 'board',
  props: { style: { width: 100, height: 50, position: 'relative' } },
  children: [
    {
      type: 'lanhutext',
      layerId: 'text',
      props: { text: '隐藏', style: { width: 20, height: 10, fontSize: 12 } },
      style: { width: 20, height: 10, fontSize: 12 },
    },
  ],
};
const convert = (data, index = buildLayerDataIndex(data)) => {
  const [page] = buildTreeData(schema, data, { layerDataIndex: index });
  return page.children.filter((node) => node.type === 'text');
};
const withoutText = data => {
  const index = buildLayerDataIndex(data);
  return { index, nodes: convert(data, index) };
};

test('a later full export covering the text publishes coveredText and removes the text node', () => {
  const { index, nodes } = withoutText(source());
  assert.deepEqual(index['coveredText:text'], { groupId: 'group' });
  assert.equal(index['export:group'].direct, true);
  assert.equal(index['export:group'].exportLayerId, 'group');
  assert.equal(index['slice:mask'].exportLayerId, 'group');
  assert.equal(index['slice:mask'].image, index['export:group'].image);
  assert.deepEqual(nodes, []);
});

test('coveredText requires a proven painted export rather than a bare mask image', () => {
  const opacity = source({ group: { opacity: 50 } });
  const blend = source({ group: { blendMode: 1 } });
  const notExportable = source({ group: { exportable: false } });
  const noSlice = source();
  const noSliceText = noSlice.board.layers[0];
  const noSliceGroup = noSlice.board.layers[1];
  noSliceGroup.layers = noSliceGroup.layers.slice(1);
  noSlice.info = [noSliceText, noSliceGroup, noSliceGroup.layers[0]];
  for (const [name, data] of Object.entries({ opacity, blend, notExportable, noSlice })) {
    const index = buildLayerDataIndex(data);
    assert.equal(index['coveredText:text'], undefined, name);
    assert.equal(convert(data, index).length, 1, name);
  }
});

test('coveredText rejects non-covering groups, parents and orderings', () => {
  const outside = source({ text: { left: 120 } });
  const otherParent = source({ text: { parentID: 'other' } });
  const shiftedMask = source({ mask: { left: 30, width: 70 } });
  const earlier = source();
  const earlierText = earlier.info[0];
  const earlierGroup = earlier.info[1];
  earlier.board.layers = [earlierGroup, earlierText];
  earlier.info = [earlierGroup, earlier.info[2], earlier.info[3], earlierText];
  const noMask = source();
  const noMaskGroup = noMask.board.layers[1];
  noMaskGroup.layers = [];
  noMask.board.layers[1] = noMaskGroup;
  noMask.info = [noMask.info[0], noMaskGroup];
  for (const [name, data] of Object.entries({ outside, otherParent, shiftedMask, earlier, noMask })) {
    const index = buildLayerDataIndex(data);
    assert.equal(index['coveredText:text'], undefined, name);
    assert.equal(convert(data, index).length, 1, name);
  }
});

test('the parser removes only text that owns a coveredText slot', () => {
  const data = source();
  const own = convert(data, { 'coveredText:text': { groupId: 'group' } });
  assert.deepEqual(own, []);
  const other = convert(data, { 'coveredText:other': { groupId: 'group' } });
  assert.equal(other.length, 1);
  assert.equal(other[0].text, '隐藏');
  const missing = convert(data, {});
  assert.equal(missing.length, 1);
  const nullIndex = convert(data, null);
  assert.equal(nullIndex.length, 1);
});