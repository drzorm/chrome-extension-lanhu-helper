const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const {
  resolveCircleBorderShadow,
} = require('../../src/core/conversion/rules/paint/circle-border-shadow.mts');

const URL = 'https://assets.test/ellipse-border.png';
const FRAME = { x: 1278, y: 206, width: 100, height: 100 };
const ROW = { left: FRAME.x, top: FRAME.y, width: FRAME.width, height: FRAME.height };
const LAYER_FRAME = { x: 1278, y: 206, width: 99.97687530517578, height: 99.97687530517578 };
const THICKNESS = 5.216184616088867;
const STROKE = 'rgba(245,63,63,1)';
const STROKE_COLOR = { r: 245, g: 63, b: 63, a: 1, value: STROKE };
const K = 0.2761423749153967;
const ellipsePoints = () => [
  { point: { x: 0.5, y: 1 }, curveFrom: { x: 0.5 + K, y: 1 }, curveTo: { x: 0.5 - K, y: 1 }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
  { point: { x: 1, y: 0.5 }, curveFrom: { x: 1, y: 0.5 - K }, curveTo: { x: 1, y: 0.5 + K }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
  { point: { x: 0.5, y: 0 }, curveFrom: { x: 0.5 - K, y: 0 }, curveTo: { x: 0.5 + K, y: 0 }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
  { point: { x: 0, y: 0.5 }, curveFrom: { x: 0, y: 0.5 + K }, curveTo: { x: 0, y: 0.5 - K }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
];
const border = (over = {}) => ({
  type: 'color',
  fillType: 0,
  isEnabled: true,
  opacity: 1,
  position: '内边框',
  thickness: THICKNESS,
  blendMode: 0,
  noiseIntensity: 0,
  noiseIndex: 0,
  color: { ...STROKE_COLOR },
  ...over,
});
const layer = (over = {}) => ({
  id: 'ring',
  parentID: 'stamp',
  type: 'shape',
  ddsType: 'oval',
  isClosed: true,
  booleanOperation: -1,
  isVisible: true,
  exportable: false,
  hasClippingMask: false,
  clippingMaskMode: 0,
  shouldBreakMaskChain: false,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  layers: [],
  fills: [],
  borders: [border()],
  shadow: [],
  points: ellipsePoints(),
  layerOriginFrame: { ...LAYER_FRAME },
  ddsOriginFrame: { ...FRAME },
  ddsImage: { imageUrl: URL, size: { width: 100, height: 100 } },
  ...over,
});
const ringStyle = (over = {}) => ({
  position: 'relative',
  width: 100,
  height: 100,
  borderRadius: '50%',
  border: `${THICKNESS}px solid ${STROKE}`,
  display: 'flex',
  flexDirection: 'row',
  boxSizing: 'border-box',
  ...over,
});
const childLayer = () => ({
  type: 'lanhublock',
  layerId: 'inner',
  rowDims: { left: 1296, top: 223, width: 64, height: 66 },
  style: { position: 'static', width: 64, height: 66, marginTop: 17, marginLeft: 18 },
  props: { style: { position: 'static', width: 64, height: 66, marginTop: 17, marginLeft: 18 } },
  children: [],
});
const textLayer = () => ({
  type: 'lanhutext',
  layerId: 'text',
  rowDims: { left: 1289, top: 228, width: 81, height: 55 },
  style: { position: 'absolute', left: 11, top: 22, width: 81, height: 55, fontSize: 15.64855480194092, lineHeight: 23 },
  props: {
    text: '挂 牌 督 办',
    style: { position: 'absolute', left: 11, top: 22, width: 81, height: 55, fontSize: 15.64855480194092, lineHeight: 23 },
  },
  data: { value: '挂 牌 督 办' },
  children: [],
});
const schemaNode = (over = {}) => ({
  type: 'lanhublock',
  layerId: 'ring',
  rowDims: { ...ROW },
  style: ringStyle(),
  props: { style: ringStyle() },
  children: [childLayer(), textLayer()],
  ...over,
});
const fact = (over = {}) => ({ kind: 'circleBorder', layer: layer(), color: STROKE, thickness: THICKNESS, ...over });
const indexOf = (entry = fact()) => ({ 'shape:ring': entry });
const render = (sourceLayer = layer(), schema = schemaNode()) => {
  const data = { info: [{ id: 'stamp', type: 'layer-group', opacity: 60 }, sourceLayer] };
  const index = buildLayerDataIndex(data);
  const node = buildTreeData(schema, normalizeImageData(data), { layerDataIndex: index })[0];
  return { index, node };
};

test('border-only standard ellipse publishes circleBorder evidence', () => {
  const source = layer();
  const before = JSON.stringify(source);
  const { index, node } = render(source);
  assert.equal(index['shape:ring'].kind, 'circleBorder');
  assert.equal(index['shape:ring'].color, STROKE);
  assert.equal(index['shape:ring'].thickness, THICKNESS);
  assert.equal(node.style.border, undefined);
  assert.equal(node.style.boxShadow, `inset 0 0 0 ${THICKNESS}px ${STROKE}`);
  assert.equal(node.style.borderRadius, '50%');
  assert.equal(node.style.width, 100);
  assert.equal(node.style.height, 100);
  assert.equal(node.style.opacity, 0.6);
  assert.equal(node.children.length, 2);
  assert.equal(node.children[0].style.opacity, undefined);
  assert.equal(node.children[1].style.opacity, undefined);
  assert.equal(node.children[1].style.left, 11);
  assert.equal(node.children[1].style.top, 22);
  assert.equal(JSON.stringify(source), before);
});

test('circle border shadow accepts equivalent circular radius and opacity and keeps children unchanged', () => {
  for (const radius of ['50%', '50px', 50, '50.0%']) {
    const style = ringStyle({ borderRadius: radius, opacity: 0.6 });
    const result = resolveCircleBorderShadow(schemaNode(), indexOf(), style, { ...style });
    assert.ok(result, String(radius));
    assert.equal(result.style.border, undefined);
    assert.equal(result.style.boxShadow, `inset 0 0 0 ${THICKNESS}px ${STROKE}`);
    assert.equal(result.style.opacity, 0.6);
    assert.equal(style.border, `${THICKNESS}px solid ${STROKE}`);
  }
  for (const color of ['#f53f3f', 'rgb(245, 63, 63)', 'rgba(245,63,63,1)']) {
    const style = ringStyle({ border: `${THICKNESS}px solid ${color}` });
    assert.ok(resolveCircleBorderShadow(schemaNode(), indexOf(), style, { ...style }), color);
  }
  const noChildren = resolveCircleBorderShadow(schemaNode({ children: [] }), indexOf(), ringStyle(), ringStyle());
  assert.ok(noChildren);
});

test('circle border shadow rejects unsupported source or style geometry and paint', () => {
  const cases = [
    ['wrong fact kind', indexOf(fact({ kind: 'gradient' })), schemaNode(), ringStyle()],
    ['thickness mismatch', indexOf(), schemaNode(), ringStyle({ border: `5px solid ${STROKE}` })],
    ['different color', indexOf(), schemaNode(), ringStyle({ border: `${THICKNESS}px solid rgba(245,64,63,1)` })],
    ['non-solid border', indexOf(), schemaNode(), ringStyle({ border: `${THICKNESS}px dashed ${STROKE}` })],
    ['non-circular radius', indexOf(), schemaNode(), ringStyle({ borderRadius: '4px' })],
    ['dimension mismatch', indexOf(), schemaNode(), ringStyle({ width: 99 })],
    ['existing background', indexOf(), schemaNode(), ringStyle({ backgroundColor: 'red' })],
    ['existing box shadow', indexOf(), schemaNode(), ringStyle({ boxShadow: '0 0 1px red' })],
    ['transform', indexOf(), schemaNode(), ringStyle({ transform: 'rotate(1deg)' })],
    ['outline', indexOf(), schemaNode(), ringStyle({ outline: '1px solid red' })],
    ['padding', indexOf(), schemaNode(), ringStyle({ padding: 1 })],
    ['content box', indexOf(), schemaNode(), ringStyle({ boxSizing: 'content-box' })],
    ['opacity out of range', indexOf(), schemaNode(), ringStyle({ opacity: 2 })],
    ['non-neutral overflow', indexOf(), schemaNode(), ringStyle({ overflow: 'hidden' })],
    ['border longhand', indexOf(), schemaNode(), ringStyle({ borderTopWidth: 1 })],
    ['radius longhand', indexOf(), schemaNode(), ringStyle({ borderTopLeftRadius: '50%' })],
    ['parent bounds mismatch', indexOf(), schemaNode({ rowDims: { ...ROW, left: 1279 } }), ringStyle()],
    ['centered layout', indexOf(), schemaNode({ style: ringStyle({ justifyContent: 'center' }), props: { style: ringStyle({ justifyContent: 'center' }) } }), ringStyle({ justifyContent: 'center' })],
    ['flow margin mismatch', indexOf(), (() => { const node = schemaNode(); const child = childLayer(); child.style.marginLeft = 12; child.props.style.marginLeft = 12; node.children[0] = child; return node; })(), ringStyle()],
    ['absolute offset mismatch', indexOf(), (() => { const node = schemaNode(); const child = textLayer(); child.style.left = 5; child.props.style.left = 5; node.children[1] = child; return node; })(), ringStyle()],
    ['loop child', indexOf(), (() => { const node = schemaNode(); node.children[0].loopType = true; return node; })(), ringStyle()],
  ];
  for (const [name, index, node, style] of cases) {
    assert.equal(resolveCircleBorderShadow(node, index, style, { ...style }), null, name);
  }
});

test('ellipse border source fact reads getters without mutating the capture', async () => {
  const { compileRoundedShape } = await import('../../src/core/source/rounded-shape.mts');
  const source = layer();
  const borders = source.borders;
  const points = source.points;
  const reads = [];
  Object.defineProperties(source, {
    borders: { get() { reads.push('borders'); return borders; }, enumerable: true },
    points: { get() { reads.push('points'); return points; }, enumerable: true },
  });
  const before = JSON.stringify({ ...source, borders, points });
  reads.length = 0;
  const fact = compileRoundedShape(source);
  assert.equal(fact.kind, 'circleBorder');
  assert.ok(reads.includes('borders'));
  assert.ok(reads.includes('points'));
  assert.equal(JSON.stringify({ ...source, borders, points }), before);
});

test('ellipse border source fact rejects fills, effects, non-ellipse contours and mismatched exports', async () => {
  const { compileRoundedShape } = await import('../../src/core/source/rounded-shape.mts');
  const valid = layer();
  assert.equal(compileRoundedShape(valid)?.kind, 'circleBorder');
  const cases = [
    ['fill', layer({ fills: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1, color: STROKE_COLOR }] })],
    ['two borders', layer({ borders: [border(), border()] })],
    ['outside border', layer({ borders: [border({ position: '外边框' })] })],
    ['gradient border', layer({ borders: [border({ type: 'gradient', fillType: 1 })] })],
    ['dashed border', layer({ borderOptions: { dashPattern: [4, 4] } })],
    ['shadow', layer({ shadow: [{ type: 'color', isEnabled: true, color: STROKE_COLOR }] })],
    ['blur', layer({ blur: { isEnabled: true, radius: 2 } })],
    ['clipping mask', layer({ hasClippingMask: true })],
    ['layer opacity', layer({ opacity: 50 })],
    ['rotation', layer({ rotation: 30 })],
    ['wrong contour', layer({ points: [{ point: { x: 0, y: 0 } }, { point: { x: 1, y: 0 } }, { point: { x: 1, y: 1 } }, { point: { x: 0, y: 1 } }] })],
    ['non-square frame', layer({ ddsOriginFrame: { ...FRAME, width: 101 }, ddsImage: { imageUrl: URL, size: { width: 101, height: 100 } } })],
    ['export mismatch', layer({ ddsImage: { imageUrl: URL, size: { width: 90, height: 90 } } })],
  ];
  for (const [name, source] of cases) assert.equal(compileRoundedShape(source), null, name);
  const symmetric = layer({ rotation: 180 });
  assert.equal(compileRoundedShape(symmetric)?.kind, 'circleBorder');
  const flipped = layer({ isFlippedHorizontal: true });
  assert.equal(compileRoundedShape(flipped)?.kind, 'circleBorder');
});
