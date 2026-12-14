const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const frame = { x: 1322, y: 461, width: 88, height: 32 };
const layer = () => ({
  id: 'button', type: 'shape', ddsType: 'rectangle', isClosed: true,
  layerOriginFrame: { ...frame }, ddsOriginFrame: { x: 1321, y: 460, width: 90, height: 34 },
  points: [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({
    point: { x, y }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius: 2,
  })),
  fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
  borders: [{ type: 'color', position: '中心边框', thickness: 1, opacity: 1,
    color: { r: 8, g: 112, b: 255, a: 1 } }],
});
const schema = (style = {}) => ({
  type: 'lanhublock', layerId: 'button', rowDims: { left: 1322, top: 461, width: 88, height: 32 },
  props: { style: { width: 88, height: 32, boxSizing: 'border-box',
    backgroundColor: 'rgba(255,255,255,1)', borderRadius: '2px',
    border: '1px solid rgba(8,112,255,1)', ...style } }, children: [],
});
const render = (source = layer(), style, options = {}) => buildTreeData(schema(style), null,
  { layerDataIndex: buildLayerDataIndex({ info: [source] }), ...options })[0];

test('a centered 1px block border becomes a half-alpha inner border plus outer ring without changing layout', () => {
  const node = render();
  assert.equal(node.style.border, '1px solid rgba(8, 112, 255, 0.5)');
  assert.equal(node.style.boxShadow, '0 0 0 1px rgba(8, 112, 255, 0.5)');
  assert.equal(node.style.width, 88);
  assert.equal(node.style.height, 32);
  assert.equal(node.style.boxSizing, 'border-box');
  assert.equal(node.style.borderRadius, '2px');
});

test('imageScale 2 keeps the centered border and a simultaneous clip patch', () => {
  const clipped = layer();
  clipped.hasClippingMask = true;
  clipped.radius = [4];
  for (const point of clipped.points) point.cornerRadius = 4;
  const node = buildTreeData(schema({ borderRadius: '4px' }), null,
    { imageScale: 2, layerDataIndex: buildLayerDataIndex({ info: [clipped] }) })[0];
  assert.equal(node.style.border, '1px solid rgba(8, 112, 255, 0.5)');
  assert.equal(node.style.boxShadow, '0 0 0 1px rgba(8, 112, 255, 0.5)');
  assert.equal(node.style.overflow, 'hidden');
  assert.equal(node.style.borderRadius, '4px');
});

test('centered block border remains unchanged when export, color, side or fill evidence is unproven', () => {
  const fill = layer().fills[0];
  for (const fills of [undefined, [], [fill, fill], [{ ...fill, opacity: 0.5 }],
    [{ ...fill, type: 'gradient' }], [{ ...fill, color: { ...fill.color, a: 0.5 } }]]) {
    const node = render({ ...layer(), fills });
    assert.equal(node.style.border, '1px solid rgba(8,112,255,1)');
    assert.equal(node.style.boxShadow, undefined);
  }
  for (const backgroundColor of ['rgba(255,255,255,0.5)', '#fff8', '#ffffff00', 'var(--color)']) {
    assert.equal(render(layer(), { backgroundColor }).style.border, '1px solid rgba(8,112,255,1)');
  }
  for (const backgroundColor of ['rgb(255,255,255)', '#fff', '#ffffffff']) {
    assert.equal(render(layer(), { backgroundColor }).style.border, '1px solid rgba(8, 112, 255, 0.5)');
  }
  const wrongExport = layer();
  wrongExport.ddsOriginFrame.width = 89;
  assert.equal(render(wrongExport).style.border, '1px solid rgba(8,112,255,1)');

  const wrongColor = layer();
  wrongColor.borders[0].color = { r: 1, g: 2, b: 3, a: 1 };
  assert.equal(render(wrongColor).style.border, '1px solid rgba(8,112,255,1)');

  assert.equal(render(layer(), { border: '1px solid rgba(8,112,255,1)', borderTop: '1px solid rgba(8,112,255,1)' })
    .style.border, '1px solid rgba(8,112,255,1)');
  assert.equal(render(layer(), { backgroundColor: 'transparent' }).style.border, '1px solid rgba(8,112,255,1)');
});