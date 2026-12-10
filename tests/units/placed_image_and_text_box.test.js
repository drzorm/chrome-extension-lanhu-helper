const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const url = 'https://dds.example.com/placed-canvas.png';

const placedLayer = () => ({
  id: 10125, type: 'layer', name: '图层 958', visible: true,
  layerOriginFrame: { x: 15.7443, y: 17.613, width: 43.5114, height: 42.774 },
  smartObject: {
    transform: [15.7443, 17.613, 59.2557, 17.613, 59.2557, 60.387, 15.7443, 60.387]
  },
  realFrame: { left: 0, top: -2, width: 1920, height: 1082 },
  ddsImages: { orgUrl: url, base: 'Web @1x' }
});

const imageSchema = (layerId) => ({
  type: 'lanhuimage', layerId, data: { value: url },
  rowDims: { left: 16, top: 18, width: 44, height: 43 },
  props: { style: { width: 44, height: 43, margin: '18px 0 0 16px' } }, children: []
});

const render = (layers, node) => buildTreeData(node, null,
  { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

test('placed smart object crops its whole-canvas asset instead of squeezing it', () => {
  const node = render([placedLayer()], imageSchema(10125));
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.match(node.style.background, /url\("/);
  assert.equal(node.style.backgroundSize, '1920px 1082px');
  assert.ok(node.style.background.includes('-15.7443px -19.613px'), node.style.background);
  assert.equal(node.convertedFrom.sourceImage, url);
});

test('placed crop keeps CSS geometry at every image resolution', () => {
  for (const imageScale of [1, 2, 3]) {
    const layer = placedLayer();
    const [node] = buildTreeData(imageSchema(10125), null, {
      layerDataIndex: buildLayerDataIndex({ info: [layer] }), imageScale, imageFormat: 'webp'
    });
    assert.equal(node.style.width, 44);
    assert.equal(node.style.height, 43);
    assert.equal(node.style.backgroundSize, '1920px 1082px');
    assert.ok(node.style.background.includes('-15.7443px -19.613px'), node.style.background);
    assert.ok(node.style.background.includes(`resize,w_${1920 * imageScale},h_${1082 * imageScale}/format,webp`),
      node.style.background);
  }
});

test('ps layers without a sketch origin frame still resolve their placed crop', () => {
  const layer = placedLayer();
  delete layer.layerOriginFrame;
  layer._orgBounds = { top: 17.613, left: 15.7443, bottom: 60.387, right: 59.2557 };
  const node = render([layer], imageSchema(10125));
  assert.equal(node.type, 'block');
  assert.equal(node.style.backgroundSize, '1920px 1082px');
});

test('sprite placements whose quad differs from the layer box keep their source crop', () => {
  const sprite = { ...placedLayer(), id: 10118,
    layerOriginFrame: { x: 0, y: 0, width: 1920, height: 74 },
    realFrame: { left: 0, top: 0, width: 2457, height: 74 },
    smartObject: { transform: [-536, -1, 1921, -1, 1921, 74, -536, 74] } };
  const node = render([sprite], imageSchema(10118));
  assert.equal(node.type, 'image');
  assert.equal(node.style.background, undefined);
});

test('non-rectangular or non-finite placement quads retain the original image', () => {
  for (const [coordinate, value] of [[4, 35], [5, 35], [4, NaN], [5, Infinity], [0, '15.7443']]) {
    const layer = placedLayer();
    layer.smartObject.transform[coordinate] = value;
    const index = buildLayerDataIndex({ info: [layer] });
    assert.equal(index?.['placed:10125'], undefined);
    const node = render([layer], imageSchema(10125));
    assert.equal(node.type, 'image');
    assert.equal(node.style.background, undefined);
  }
});

test('small assets inside a matching quad are not treated as placed crops', () => {
  const small = { ...placedLayer(), id: 77,
    layerOriginFrame: { x: 10, y: 10, width: 40, height: 40 },
    realFrame: { left: 0, top: 0, width: 80, height: 80 },
    smartObject: { transform: [10, 10, 50, 10, 50, 50, 10, 50] } };
  const node = render([small], imageSchema(77));
  assert.equal(node.type, 'image');
  assert.equal(node.style.background, undefined);
});
