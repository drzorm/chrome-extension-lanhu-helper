const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const image = 'https://assets.test/progress.png';
const frame = { x: 10, y: 20, width: 220, height: 8 };
const shape = (id, width, color) => ({
  id, parentID: 'group', type: 'shape', isClosed: true, booleanOperation: -1,
  isVisible: true, opacity: 100, blendMode: 0,
  layerOriginFrame: { ...frame, width }, ddsOriginFrame: { ...frame, width },
  fills: [{ type: 'color', isEnabled: true, opacity: 1, color }],
  borders: [], shadow: [], layers: [],
  points: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({ point: { x, y }, cornerRadius: 4 })),
});

test('progress image conversion preserves out-of-flow positioning and sibling geometry', () => {
  for (const position of ['absolute', 'fixed']) {
    const raw = { info: [
      { id: 'group', type: 'layer-group', layerOriginFrame: frame, ddsOriginFrame: frame,
        ddsImage: { imageUrl: image, size: { width: 220, height: 8 } }, fills: [], borders: [], shadow: [], layers: [] },
      shape('track', 220, { r: 255, g: 255, b: 255, a: 1 }),
      shape('fill', 90, { r: 22, g: 93, b: 255, a: 1 }),
    ] };
    const sourceStyle = { position, left: 10, top: 20, width: 220, height: 8 };
    const siblingStyle = { width: 30, height: 10 };
    const schema = { type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'row' } }, children: [
      { type: 'lanhuimage', layerId: 'group', data: { value: image },
        rowDims: { left: 10, top: 20, width: 220, height: 8 }, props: { style: sourceStyle } },
      { type: 'lanhublock', props: { style: siblingStyle } },
    ] };
    const before = JSON.stringify({ raw, schema });
    const index = buildLayerDataIndex(raw);
    assert.equal(index['shape:group'].kind, 'progress');
    const root = buildTreeData(schema, raw, { layerDataIndex: index })[0];
    const progress = root.children[0];
    assert.equal(progress.type, 'block');
    for (const [key, value] of Object.entries(sourceStyle)) assert.equal(progress.style[key], value, key);
    assert.equal(progress.children.length, 1);
    assert.equal(progress.children[0].style.position, 'absolute');
    assert.equal(progress.children[0].style.width, 90);
    assert.deepEqual(root.children[1].style, { ...siblingStyle, boxSizing: 'border-box' });
    assert.equal(JSON.stringify({ raw, schema }), before);
  }
});
