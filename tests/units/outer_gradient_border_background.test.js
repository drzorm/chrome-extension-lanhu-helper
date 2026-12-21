const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const {
  resolveOuterGradientBorderBackground,
} = require('../../src/core/conversion/rules/layout/outer-gradient-border-background.mts');

const URL = 'https://assets.test/card-border.png';
const BODY = { x: 811, y: 324, width: 276, height: 125 };
const EXPORTED = { x: 809, y: 322, width: 280, height: 129 };
const ROW = { left: EXPORTED.x, top: EXPORTED.y, width: EXPORTED.width, height: EXPORTED.height };
const FILL = { r: 255, g: 255, b: 255, a: 0.6, value: 'rgba(255,255,255,0.6)' };
const STROKE =
  'linear-gradient(180deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0.79) 100%)';
const vertex = (x, y) => ({ point: { x, y }, cornerRadius: 4 });
const points = () => [vertex(0, 0), vertex(1, 0), vertex(1, 1), vertex(0, 1)];
const fill = (over = {}) => ({
  type: 'color',
  fillType: 0,
  isEnabled: true,
  opacity: 1,
  noiseIntensity: 0,
  noiseIndex: 0,
  color: { ...FILL },
  ...over,
});
const border = (over = {}) => ({
  type: 'gradient',
  fillType: 1,
  isEnabled: true,
  opacity: 1,
  position: '外边框',
  thickness: 2,
  blendMode: 0,
  noiseIntensity: 0,
  noiseIndex: 0,
  gradient: {
    type: 'linear',
    gradientType: 0,
    from: { x: 0.5, y: -2.710505431213761e-15 },
    to: { x: 0.5, y: 1 },
    colorStops: [
      { position: 0, color: { r: 255, g: 255, b: 255, a: 1 } },
      { position: 1, color: { r: 255, g: 255, b: 255, a: 0.79 } },
    ],
  },
  ...over,
});
const layer = (over = {}) => ({
  id: 'card',
  type: 'shape',
  ddsType: 'rectangle',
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
  fills: [fill()],
  borders: [border()],
  shadow: [],
  points: points(),
  radius: [4],
  layerOriginFrame: { ...BODY },
  ddsOriginFrame: { ...EXPORTED },
  ddsImage: { imageUrl: URL, size: { width: EXPORTED.width, height: EXPORTED.height } },
  borderOptions: { dashPattern: [] },
  ...over,
});
const cardStyle = (over = {}) => ({
  backgroundColor: 'rgba(255,255,255,0.600000)',
  borderRadius: '4px',
  width: 280,
  height: 129,
  border: '2px solid transparent',
  display: 'flex',
  flexDirection: 'row',
  boxSizing: 'border-box',
  ...over,
});
const childNode = (id, rowDims) => ({
  type: 'lanhublock',
  layerId: id,
  rowDims,
  style: { width: rowDims.width, height: rowDims.height },
  props: { style: { width: rowDims.width, height: rowDims.height } },
  children: [],
});
const schemaNode = (over = {}) => ({
  type: 'lanhublock',
  layerId: 'card',
  rowDims: { ...ROW },
  style: cardStyle(),
  props: { style: cardStyle() },
  children: [
    childNode('icon', { left: 827, top: 344, width: 56, height: 56 }),
    {
      type: 'lanhutext',
      layerId: 'label',
      rowDims: { left: 898, top: 342, width: 64, height: 89 },
      style: { fontSize: 14, lineHeight: 22 },
      props: { text: '53', style: { fontSize: 14, lineHeight: 22 } },
      data: { value: '53' },
      children: [],
    },
  ],
  ...over,
});
const fact = (over = {}) => ({
  kind: 'outerGradientBorder',
  layer: layer(),
  fill: 'rgba(255,255,255,0.6)',
  stroke: STROKE,
  thickness: 2,
  radius: 4,
  ...over,
});
const indexOf = (entry = fact()) => ({ 'shape:card': entry });

test('outer gradient border card becomes padding-box fill plus border-image and rounded clip', () => {
  const data = { info: [layer()] };
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  assert.equal(index['shape:card'].kind, 'outerGradientBorder');
  assert.equal(index['shape:card'].fill, 'rgba(255,255,255,0.6)');
  assert.equal(index['shape:card'].stroke, STROKE);
  assert.equal(index['shape:card'].thickness, 2);
  assert.equal(index['shape:card'].radius, 4);
  const node = buildTreeData(schemaNode(), normalizeImageData(data), { layerDataIndex: index })[0];
  assert.equal(node.style.backgroundColor, 'rgba(255,255,255,0.600000)');
  assert.equal(node.style.border, '2px solid transparent');
  assert.equal(node.style.borderRadius, '4px');
  assert.equal(node.style.backgroundClip, 'padding-box');
  assert.equal(node.style.borderImage, `${STROKE} 1`);
  assert.equal(node.style.clipPath, 'inset(0 round 6px)');
  assert.equal(node.style.width, 280);
  assert.equal(node.style.height, 129);
  assert.equal(node.children.length, 2);
  assert.equal(node.children[0].style.width, 56);
  assert.equal(JSON.stringify(data), before);
});

test('outer gradient border keeps optional rounded clip only when every child is safely inside', () => {
  const nearCorner = schemaNode();
  nearCorner.children[0] = childNode('icon', { left: 1047, top: 323, width: 40, height: 40 });
  const data = { info: [layer()] };
  const index = buildLayerDataIndex(data);
  const node = buildTreeData(nearCorner, normalizeImageData(data), { layerDataIndex: index })[0];
  assert.equal(node.style.borderImage, `${STROKE} 1`);
  assert.equal(node.style.backgroundClip, 'padding-box');
  assert.equal(node.style.clipPath, undefined);
  const direct = resolveOuterGradientBorderBackground(nearCorner, index, cardStyle(), cardStyle());
  assert.ok(direct);
  assert.equal(direct.style.clipPath, undefined);
  assert.equal(direct.style.borderImage, `${STROKE} 1`);
});

test('outer gradient border allows a child corner inside the rounded silhouette', () => {
  const insideCorner = schemaNode();
  insideCorner.children[0] = childNode('banner', { left: 1050, top: 324, width: 37, height: 30 });
  const data = { info: [layer()] };
  const index = buildLayerDataIndex(data);
  const node = buildTreeData(insideCorner, normalizeImageData(data), { layerDataIndex: index })[0];
  assert.equal(node.style.clipPath, 'inset(0 round 6px)');
  const outsideCorner = schemaNode();
  outsideCorner.children[0] = childNode('banner', { left: 1050, top: 324, width: 38, height: 30 });
  const outside = resolveOuterGradientBorderBackground(outsideCorner, index, cardStyle(), cardStyle());
  assert.ok(outside);
  assert.equal(outside.style.clipPath, undefined);
});

test('outer gradient border accepts equivalent color/radius/backgroundClip and rejects unsafe styles', () => {
  for (const radius of ['4px', '4px 4px 4px 4px', 4, 4.2]) {
    const style = cardStyle({ borderRadius: radius });
    assert.ok(resolveOuterGradientBorderBackground(schemaNode(), indexOf(), style, { ...style }), String(radius));
  }
  for (const fillColor of ['#ffffff', 'rgb(255, 255, 255)', 'rgba(255,255,255,0.6)']) {
    const style = cardStyle({ backgroundColor: fillColor });
    if (fillColor === '#ffffff' || fillColor === 'rgb(255, 255, 255)') continue;
    assert.ok(resolveOuterGradientBorderBackground(schemaNode(), indexOf(), style, { ...style }), fillColor);
  }
  const cases = [
    ['wrong fact kind', indexOf(fact({ kind: 'circleBorder' })), schemaNode(), cardStyle()],
    ['parent bounds mismatch', indexOf(), schemaNode({ rowDims: { ...ROW, left: 810 } }), cardStyle()],
    ['width mismatch', indexOf(), schemaNode(), cardStyle({ width: 279 })],
    ['visible border', indexOf(), schemaNode(), cardStyle({ border: '2px solid rgba(255,255,255,0.5)' })],
    ['border width mismatch', indexOf(), schemaNode(), cardStyle({ border: '1px solid transparent' })],
    ['background mismatch', indexOf(), schemaNode(), cardStyle({ backgroundColor: 'rgba(255,255,255,0.5)' })],
    ['radius mismatch', indexOf(), schemaNode(), cardStyle({ borderRadius: '5px' })],
    ['radius longhand', indexOf(), schemaNode(), cardStyle({ borderTopLeftRadius: '4px' })],
    ['content box', indexOf(), schemaNode(), cardStyle({ boxSizing: 'content-box' })],
    ['padding', indexOf(), schemaNode(), cardStyle({ padding: 1 })],
    ['background image', indexOf(), schemaNode(), cardStyle({ backgroundImage: `url(${URL})` })],
    ['existing box shadow', indexOf(), schemaNode(), cardStyle({ boxShadow: '0 0 1px red' })],
    ['existing clip path', indexOf(), schemaNode(), cardStyle({ clipPath: 'inset(0)' })],
    ['transform', indexOf(), schemaNode(), cardStyle({ transform: 'rotate(1deg)' })],
    ['opacity out of range', indexOf(), schemaNode(), cardStyle({ opacity: 2 })],
    ['border image', indexOf(), schemaNode(), cardStyle({ borderImage: 'none 1' })],
    ['bad children', indexOf(), schemaNode({ children: 'x' }), cardStyle()],
  ];
  for (const [name, index, node, style] of cases) {
    assert.equal(resolveOuterGradientBorderBackground(node, index, style, { ...style }), null, name);
  }
});

test('outer gradient border source fact rejects unsupported paint, shape, expansion and image mismatch', async () => {
  const { compileRoundedShape } = await import('../../src/core/source/rounded-shape.mts');
  const valid = layer();
  assert.deepEqual(compileRoundedShape(valid), {
    kind: 'outerGradientBorder',
    layer: valid,
    fill: 'rgba(255,255,255,0.6)',
    stroke: STROKE,
    thickness: 2,
    radius: 4,
  });
  const cases = [
    ['missing fill', layer({ fills: [] })],
    ['gradient fill', layer({ fills: [fill({ type: 'gradient', fillType: 1 })] })],
    ['missing border', layer({ borders: [] })],
    ['two borders', layer({ borders: [border(), border()] })],
    ['inside border', layer({ borders: [border({ position: '内边框' })] })],
    ['solid border', layer({ borders: [border({ type: 'color', fillType: 0, gradient: undefined })] })],
    ['dashed border', layer({ borderOptions: { dashPattern: [4, 4] } })],
    ['diagonal gradient', layer({ borders: [border({ gradient: { ...border().gradient, from: { x: 0, y: 0 }, to: { x: 1, y: 1 } } })] })],
    ['partial vertical gradient', layer({ borders: [border({ gradient: { ...border().gradient, from: { x: 0.5, y: 0.1 }, to: { x: 0.5, y: 0.9 } } })] })],
    ['shadow', layer({ shadow: [{ type: 'color', isEnabled: true, color: { r: 0, g: 0, b: 0, a: 1 } }] })],
    ['blur', layer({ blur: { isEnabled: true, radius: 2 } })],
    ['clipping mask', layer({ hasClippingMask: true })],
    ['rotation', layer({ rotation: 30 })],
    ['flipped', layer({ isFlippedHorizontal: true })],
    ['non-uniform radii', layer({ points: [vertex(0, 0), vertex(1, 0), vertex(1, 1), { point: { x: 0, y: 1 }, cornerRadius: 3 }] })],
    ['declared radius mismatch', layer({ radius: [5] })],
    ['frame expansion mismatch', layer({ ddsOriginFrame: { ...EXPORTED, x: 810 } })],
    ['image size mismatch', layer({ ddsImage: { imageUrl: URL, size: { width: 279, height: 129 } } })],
    ['layer opacity', layer({ opacity: 50 })],
  ];
  for (const [name, source] of cases) assert.equal(compileRoundedShape(source), null, name);
});

test('outer gradient border card rule reads getters without mutating the capture', () => {
  const source = layer();
  const borders = source.borders;
  const fills = source.fills;
  const reads = [];
  Object.defineProperties(source, {
    borders: { get() { reads.push('borders'); return borders; }, enumerable: true },
    fills: { get() { reads.push('fills'); return fills; }, enumerable: true },
  });
  const before = JSON.stringify({ ...source, borders, fills });
  reads.length = 0;
  const index = buildLayerDataIndex({ info: [source] });
  assert.equal(index['shape:card'].kind, 'outerGradientBorder');
  assert.ok(reads.includes('borders'));
  assert.ok(reads.includes('fills'));
  const node = buildTreeData(schemaNode(), normalizeImageData({ info: [source] }), { layerDataIndex: index })[0];
  assert.equal(node.style.clipPath, 'inset(0 round 6px)');
  assert.equal(JSON.stringify({ ...source, borders, fills }), before);
});
