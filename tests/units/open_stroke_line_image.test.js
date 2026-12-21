const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

// 786093e1 source shape: open 1px line, no fill, one centered border. The
// exported PNG has two ~50% alpha rows, so an opaque CSS 1px replacement would
// be visibly darker. Keep the bitmap until a coverage-aware rule exists.
const line = {
  id: 'line-786', type: 'shape', isClosed: false, booleanOperation: -1,
  layerOriginFrame: { x: 264, y: 352.5, width: 100, height: 1 },
  ddsOriginFrame: { x: 264, y: 352, width: 100, height: 2 },
  ddsImage: { imageUrl: 'https://assets.test/line-786.png' },
  fills: [],
  borders: [{ type: 'color', position: '中心边框', thickness: 1, isEnabled: true,
    color: { r: 242, g: 246, b: 252, a: 1 } }],
};

test('open 1px stroke image is not replaced by an opaque CSS line', () => {
  const index = buildLayerDataIndex({ info: [line] });
  const [node] = buildTreeData({
    type: 'lanhuimage',
    data: { value: line.ddsImage.imageUrl },
    style: { width: 100, height: 1 },
  }, null, { layerDataIndex: index });
  assert.equal(node.type, 'image');
  assert.equal(node.src, line.ddsImage.imageUrl);
  assert.equal(node.style.background, undefined);
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.style.border, undefined);
  assert.equal(node.style.boxShadow, undefined);
});

test('a centered 1px stroke keeps fractional row coverage as translucent CSS', () => {
  const centered = {
    ...line,
    points: [0, 1].map((x) => ({ point: { x, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false })),
    borders: [{ ...line.borders[0], thickness: 1 }],
  };
  const index = buildLayerDataIndex({ info: [centered] });
  const [node] = buildTreeData({
    type: 'lanhuimage',
    data: { value: line.ddsImage.imageUrl },
    style: { width: 100, height: 1 },
  }, null, { layerDataIndex: index });
  assert.equal(node.type, 'block');
  assert.match(node.style.background, /^rgba\(242,246,252,/);
  assert.match(node.style.boxShadow, /^0px 1px 0 0 rgba\(242,246,252,/);
  assert.equal(node.src, undefined);
});

test('a stroke centered on the frame edge stays a bitmap', () => {
  const edge = {
    ...line,
    points: [0, 1].map((x) => ({ point: { x, y: 0 }, hasCurveFrom: false, hasCurveTo: false })),
    borders: [{ ...line.borders[0], thickness: 0.5 }],
  };
  const index = buildLayerDataIndex({ info: [edge] });
  const [root] = buildTreeData({
    type: 'lanhublock',
    props: { style: { width: 100, height: 40, display: 'flex', flexDirection: 'column' } },
    children: [{
      type: 'lanhuimage',
      layerId: 'line-786',
      data: { value: line.ddsImage.imageUrl },
      props: { style: { width: 100, height: 1 } },
    }],
  }, null, { layerDataIndex: index });
  const node = root.children[0];
  assert.equal(node.type, 'image');
  assert.equal(node.src, line.ddsImage.imageUrl);
});

test('a retained flex image that becomes a divider keeps its non-shrinking size', () => {
  const centered = {
    ...line,
    points: [0, 1].map((x) => ({ point: { x, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false })),
    borders: [{ ...line.borders[0], thickness: 1 }],
  };
  const index = buildLayerDataIndex({ info: [centered] });
  const [root] = buildTreeData({
    type: 'lanhublock',
    props: { style: { width: 100, height: 40, display: 'flex', flexDirection: 'column' } },
    children: [{
      type: 'lanhuimage',
      layerId: 'line-786',
      data: { value: line.ddsImage.imageUrl },
      props: { style: { width: 100, height: 1 } },
    }],
  }, null, { layerDataIndex: index });
  const child = root.children[0];
  assert.equal(child.type, 'block');
  assert.equal(child.style.flexShrink, 0);
  assert.match(child.style.background, /^rgba\(242,246,252,/);
});

const halfLine = (overrides = {}) => ({
  id: 'line-half', type: 'shape', isClosed: false, booleanOperation: -1,
  layerOriginFrame: { x: 8, y: 162.9999686152227, width: 359.00000008742154, height: 1.0000313847767757 },
  ddsOriginFrame: { x: 8, y: 162, width: 359, height: 2 },
  ddsImage: { imageUrl: 'https://assets.test/line-half.png' },
  fills: [],
  points: [0, 1].map((x) => ({ point: { x, y: 0 }, hasCurveFrom: false, hasCurveTo: false })),
  borders: [{ type: 'color', position: '中心边框', thickness: 0.5, isEnabled: true,
    color: { r: 229, g: 230, b: 235, a: 1 } }],
  ...overrides,
});
const renderHalfLine = (layer, style = { width: 359, height: 1 }) => {
  const index = buildLayerDataIndex({ info: [layer] });
  return buildTreeData({
    type: 'lanhuimage',
    data: { value: layer.ddsImage.imageUrl },
    style,
  }, null, { layerDataIndex: index })[0];
};

test('a 0.5px stroke centered on the top CSS box edge uses a shifted one-pixel band', () => {
  const node = renderHalfLine(halfLine());
  assert.equal(node.type, 'block');
  assert.equal(node.style.background, 'rgba(229,230,235,0.5019607843137255)');
  assert.equal(node.style.transform, 'translateY(-0.500031px)');
  assert.equal(node.style.boxShadow, undefined);
});

test('a 0.5px stroke centered on the bottom CSS box edge shifts down', () => {
  const node = renderHalfLine(halfLine({
    layerOriginFrame: { x: 0, y: 253.49996721645866, width: 375.0000000874213, height: 1.0000327835412008 },
    ddsOriginFrame: { x: 0, y: 253, width: 375, height: 2 },
    points: [0, 1].map((x) => ({ point: { x, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false })),
  }), { width: 375, height: 1 });
  assert.equal(node.type, 'block');
  assert.equal(node.style.background, 'rgba(229,230,235,0.5019607843137255)');
  assert.equal(node.style.transform, 'translateY(0.499984px)');
});

test('a vertical 0.5px stroke uses the horizontal band along the X axis', () => {
  const node = renderHalfLine(halfLine({
    layerOriginFrame: { x: 162.9999686152227, y: 8, width: 1.0000313847767757, height: 100 },
    ddsOriginFrame: { x: 162, y: 8, width: 2, height: 100 },
    points: [0, 1].map((y) => ({ point: { x: 0, y }, hasCurveFrom: false, hasCurveTo: false })),
  }), { width: 1, height: 100 });
  assert.equal(node.type, 'block');
  assert.equal(node.style.background, 'rgba(229,230,235,0.5019607843137255)');
  assert.equal(node.style.transform, 'translateX(-0.500031px)');
});

test('a 0.5px band multiplies the source color alpha', () => {
  const node = renderHalfLine(halfLine({
    borders: [{ ...halfLine().borders[0], color: { r: 229, g: 230, b: 235, a: 0.5 } }],
  }));
  assert.equal(node.style.background, 'rgba(229,230,235,0.25098039215686274)');
  assert.equal(node.style.transform, 'translateY(-0.500031px)');
});

test('an off-grid 0.5px stroke center keeps the existing row-coverage expression', () => {
  const node = renderHalfLine(halfLine({
    layerOriginFrame: { x: 8, y: 162.25, width: 359, height: 1 },
  }));
  assert.equal(node.type, 'block');
  assert.equal(node.style.transform, undefined);
  assert.equal(node.style.background, 'rgba(229,230,235,0.5019607843137255)');
});
