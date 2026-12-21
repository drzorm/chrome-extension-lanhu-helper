const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const URL = 'https://assets.test/gradient-shape.png';
const FRAME = { x: 0, y: 0, width: 375, height: 30 };
const vertex = (x, y, radius = 0) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: radius,
});
const points = (radius = 0) => [vertex(0, 0, radius), vertex(1, 0, radius), vertex(1, 1, radius), vertex(0, 1, radius)];
const layer = (over = {}) => ({
  id: 'gradient-shape',
  type: 'shape',
  ddsType: 'rectangle',
  isClosed: true,
  booleanOperation: -1,
  exportable: false,
  isVisible: true,
  hasClippingMask: false,
  clippingMaskMode: 1,
  shouldBreakMaskChain: false,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  borders: [],
  shadow: [],
  layers: [],
  points: points(),
  radius: [0],
  layerOriginFrame: { ...FRAME },
  ddsOriginFrame: { ...FRAME },
  ddsImage: { imageUrl: URL, size: { width: FRAME.width, height: FRAME.height } },
  fills: [{
    type: 'gradient',
    fillType: 1,
    isEnabled: true,
    opacity: 1,
    gradient: {
      type: 'linear',
      gradientType: 0,
      from: { x: 0.5, y: 0 },
      to: { x: 0.5, y: 1.14 },
      colorStops: [
        { position: 0, color: { r: 255, g: 255, b: 255, a: 1 } },
        { position: 1, color: { r: 255, g: 255, b: 255, a: 0.05 } },
      ],
    },
  }],
  ...over,
});
const schema = (styleOver = {}) => ({
  type: 'lanhublock',
  layerId: 'gradient-shape',
  props: {
    style: {
      width: FRAME.width,
      height: FRAME.height,
      background: `url(${URL}) 100% no-repeat`,
      backgroundSize: '100% 100%',
      ...styleOver,
    },
  },
});
const render = (source, verifyCorners = false) => {
  const index = buildLayerDataIndex({ info: [source] });
  if (verifyCorners) {
    for (const [key, fact] of Object.entries(index)) {
      if (key.startsWith('shape:') && fact?.layer) fact.layer.roundedCornersVerified = true;
    }
  }
  return buildTreeData(schema(), normalizeImageData({ info: [source] }), { layerDataIndex: index })[0];
};

test('a half-turn gradient shape becomes a CSS gradient in export orientation', () => {
  const source = layer({ rotation: 180 });
  const node = render(source);
  assert.equal(node.type, 'block');
  assert.match(node.style.background, /^linear-gradient\(0deg, /);
  assert.match(node.style.background, /rgba\(255,255,255,1\) 0%/);
  assert.match(node.style.background, /rgba\(255,255,255,0\.05\) 114(?:\.0+)?%/);
  assert.equal(node.style.backgroundImage, undefined);
  assert.equal(node.style.backgroundSize, undefined);
});

test('a gradient card with layer opacity, inside uniform border and verified radius becomes CSS', () => {
  const cardFrame = { x: 16, y: 104, width: 343, height: 360 };
  const source = layer({
    id: 'gradient-shape',
    opacity: 90,
    clippingMaskMode: 0,
    points: points(8),
    radius: [8],
    layerOriginFrame: cardFrame,
    ddsOriginFrame: cardFrame,
    ddsImage: { imageUrl: URL, size: { width: cardFrame.width, height: cardFrame.height } },
    fills: [{
      ...layer().fills[0],
      gradient: {
        ...layer().fills[0].gradient,
        to: { x: 0.5, y: 0.2611112 },
        colorStops: [
          { position: 0, color: { r: 238, g: 244, b: 255, a: 1 } },
          { position: 1, color: { r: 255, g: 255, b: 255, a: 1 } },
        ],
      },
    }],
    borders: [{
      type: 'gradient',
      fillType: 1,
      isEnabled: true,
      opacity: 1,
      position: '内边框',
      thickness: 1,
      gradient: {
        type: 'linear',
        gradientType: 0,
        from: { x: 0.5, y: 0 },
        to: { x: 0.5, y: 1 },
        colorStops: [
          { position: 0, color: { r: 255, g: 255, b: 255, a: 1 } },
          { position: 1, color: { r: 255, g: 255, b: 255, a: 1 } },
        ],
      },
    }],
  });
  const index = buildLayerDataIndex({ info: [source] });
  for (const [key, fact] of Object.entries(index)) {
    if (key.startsWith('shape:') && fact?.layer) fact.layer.roundedCornersVerified = true;
  }
  const node = buildTreeData({
    type: 'lanhublock',
    layerId: 'gradient-shape',
    props: {
      style: {
        width: cardFrame.width,
        height: cardFrame.height,
        background: `url(${URL}) 100% no-repeat`,
        backgroundSize: '100% 100%',
      },
    },
  }, normalizeImageData({ info: [source] }), { layerDataIndex: index })[0];
  assert.equal(node.style.backgroundImage, undefined);
  assert.match(node.style.background, /^linear-gradient\(180deg, /);
  assert.match(node.style.background, /rgba\(238,244,255,0\.9\) 0%/);
  assert.match(node.style.background, /rgba\(255,255,255,0\.9\) 26\.11112%/);
  assert.equal(node.style.boxShadow, 'inset 0 0 0 1px rgba(255,255,255,0.9)');
  assert.equal(node.style.borderRadius, '8px 8px 8px 8px');
});
