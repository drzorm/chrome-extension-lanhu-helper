const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { resolveGradientMaskBackground } = require('../../src/core/conversion/rules/layout/gradient-mask-background.mts');

const URL = 'https://assets.test/gradient-mask.png';
const OTHER_URL = 'https://assets.test/other.png';
const FRAME = { x: 784, y: 412, width: 340, height: 224 };
const GRADIENT =
  'linear-gradient(0deg, rgba(17,105,252,1) 0%, rgba(42,126,254,1) 59.90023%)';

const vertex = (x, y, radius) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: radius,
});
const gradientFill = () => [
  {
    type: 'gradient',
    fillType: 1,
    isEnabled: true,
    opacity: 1,
    noiseIntensity: 0,
    noiseIndex: 0,
    gradient: {
      type: 'linear',
      gradientType: 0,
      from: { x: 0.5, y: 1 },
      to: { x: 0.5, y: 0.40099769830703735 },
      colorStops: [
        { position: 0, color: { r: 17, g: 105, b: 252, a: 1 } },
        { position: 1, color: { r: 42, g: 126, b: 254, a: 1 } },
      ],
    },
  },
];
const mask = (overrides = {}) => ({
  id: 'gradient-mask',
  type: 'shape',
  ddsType: 'rectangle',
  isClosed: true,
  booleanOperation: -1,
  exportable: false,
  isVisible: true,
  hasClippingMask: true,
  clippingMaskMode: 0,
  shouldBreakMaskChain: false,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  fills: gradientFill(),
  borders: [],
  shadow: [],
  layers: [],
  points: [vertex(0, 0, 0), vertex(1, 0, 0), vertex(1, 1, 10), vertex(0, 1, 10)],
  radius: [0, 0, 10, 10],
  layerOriginFrame: { ...FRAME },
  ddsOriginFrame: { ...FRAME },
  ddsImage: { imageUrl: URL, size: { width: FRAME.width, height: FRAME.height } },
  ...overrides,
});
const node = (overrides = {}) => ({
  type: 'lanhublock',
  layerId: 'gradient-mask',
  rowDims: { left: FRAME.x, top: FRAME.y, width: FRAME.width, height: FRAME.height },
  style: {
    zIndex: 8,
    position: 'static',
    left: FRAME.x,
    top: FRAME.y,
    width: FRAME.width,
    height: FRAME.height,
    background: `url(${URL}) 100% no-repeat`,
    backgroundSize: '100% 100%',
    display: 'flex',
    flexDirection: 'row',
  },
  props: {
    className: 'block_2',
    style: {
      width: FRAME.width,
      height: FRAME.height,
      background: `url(${URL}) 100% no-repeat`,
      backgroundSize: '100% 100%',
      display: 'flex',
      flexDirection: 'row',
    },
  },
  children: [
    {
      type: 'lanhutext',
      value: '内容',
      style: { width: 112, height: 22, fontSize: 16, color: 'rgba(255,255,255,1)' },
    },
  ],
  ...overrides,
});

const render = (schema, layer = mask()) => {
  const imageData = normalizeImageData({ info: [layer] });
  return buildTreeData(schema, imageData, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) })[0];
};
const keepsBitmap = (converted) => {
  assert.equal(converted.style.background, `url(${URL}) 100% no-repeat`);
  assert.equal(converted.style.backgroundImage, undefined);
  assert.equal(converted.style.overflow, undefined);
};
const assertConverted = (converted, radius = '0px 0px 10px 10px') => {
  assert.equal(converted.style.background, GRADIENT);
  assert.equal(converted.style.borderRadius, radius);
  assert.equal(converted.style.overflow, 'hidden');
  for (const key of ['backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
    assert.equal(converted.style[key], undefined, key);
  }
};

test('a gradient clipping mask with per-corner radii becomes gradient + radius CSS', () => {
  const layer = mask();
  const before = JSON.stringify(layer);
  const converted = render(node(), layer);
  assertConverted(converted);
  assert.equal(converted.type, 'block');
  assert.equal(converted.children.length, 1);
  assert.equal(converted.children[0].text, '内容');
  assert.equal(converted.style.display, 'flex');
  assert.equal(converted.style.flexDirection, 'row');
  assert.equal(converted.convertedFrom.sourceImage, URL);
  // The source snapshot is read-only.
  assert.equal(JSON.stringify(layer), before);
});

test('the same proof is independent of the source size and radius order', () => {
  const frame = { x: 12, y: 30, width: 120, height: 64 };
  const layer = mask({
    layerOriginFrame: { ...frame },
    ddsOriginFrame: { ...frame },
    ddsImage: { imageUrl: URL, size: { width: frame.width, height: frame.height } },
    points: [vertex(0, 0, 6), vertex(1, 0, 0), vertex(1, 1, 0), vertex(0, 1, 6)],
    radius: [6, 0, 0, 6],
  });
  const converted = render(
    node({
      rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
      style: { ...node().style, width: frame.width, height: frame.height },
      props: { style: { ...node().props.style, width: frame.width, height: frame.height } },
    }),
    layer
  );
  assertConverted(converted, '6px 0px 0px 6px');
});

test('zero and uniform radii use canonical CSS and keep the mask clip', () => {
  const zero = mask({
    points: [vertex(0, 0, 0), vertex(1, 0, 0), vertex(1, 1, 0), vertex(0, 1, 0)],
    radius: [0, 0, 0, 0],
  });
  const convertedZero = render(node(), zero);
  assert.equal(convertedZero.style.background, GRADIENT);
  assert.equal(convertedZero.style.borderRadius, undefined);
  assert.equal(convertedZero.style.overflow, 'hidden');
  const uniform = mask({
    points: [vertex(0, 0, 8), vertex(1, 0, 8), vertex(1, 1, 8), vertex(0, 1, 8)],
    radius: [8, 8, 8, 8],
  });
  const convertedUniform = render(node(), uniform);
  assert.equal(convertedUniform.style.background, GRADIENT);
  assert.equal(convertedUniform.style.borderRadius, '8px');
  assert.equal(convertedUniform.style.overflow, 'hidden');
  const contentBox = render(
    node({
      style: { ...node().style, boxSizing: 'content-box', padding: '0 0 0 0' },
      props: { style: { ...node().props.style, boxSizing: 'content-box', padding: '0 0 0 0' } },
    })
  );
  assertConverted(contentBox);
});

test('an equivalent declared radius is accepted and a conflicting one keeps the bitmap', () => {
  for (const radius of ['0px 0px 10px 10px', '0 0 10px 10px']) {
    const converted = render(
      node({ style: { ...node().style, borderRadius: radius }, props: { style: { ...node().props.style, borderRadius: radius } } })
    );
    assertConverted(converted);
  }
  keepsBitmap(
    render(
      node({ style: { ...node().style, borderRadius: '10px' }, props: { style: { ...node().props.style, borderRadius: '10px' } } })
    )
  );
  keepsBitmap(
    render(
      node({
        style: { ...node().style, borderBottomLeftRadius: '10px' },
        props: { style: { ...node().props.style, borderBottomLeftRadius: '10px' } },
      })
    )
  );
});

test('independent paint or clip declarations keep the original bitmap', () => {
  const cases = [
    ['a background colour', (source) => { source.style.backgroundColor = 'rgba(255,255,255,1)'; }],
    ['a border', (source) => { source.style.border = '1px solid rgba(0,0,0,1)'; }],
    ['a shadow', (source) => { source.style.boxShadow = '0 1px 2px rgba(0,0,0,1)'; }],
    ['opacity', (source) => { source.style.opacity = 0.5; }],
    ['a transform', (source) => { source.style.transform = 'scale(1.1)'; }],
    ['a filter', (source) => { source.style.filter = 'blur(1px)'; }],
    ['a mask', (source) => { source.style.mask = `url(${OTHER_URL})`; }],
    ['a clip path', (source) => { source.style.clipPath = 'inset(0)'; }],
    ['an outline', (source) => { source.style.outline = '1px solid rgba(0,0,0,1)'; }],
    ['a gradient layer under the URL', (source) => {
      source.style.background = `linear-gradient(red, blue), url(${URL}) 100% no-repeat`;
    }],
    ['a background size that does not fill the box', (source) => {
      source.style.backgroundSize = '340px 224px';
    }],
    ['a box that differs from the source frame', (source) => { source.style.width = 341; }],
    ['a different background URL', (source) => {
      source.style.background = `url(${OTHER_URL}) 100% no-repeat`;
    }],
    ['an explicit style override', (source) => { source.styleObj = { background: `url(${OTHER_URL})` }; }],
    ['a loop context', (source) => { source.loopType = true; source.loop = [{}, {}]; }],
    ['scrollable overflow', (source) => { source.style.overflow = 'auto'; }],
    ['shrink-to-fit content-box padding', (source) => {
      source.style.boxSizing = 'content-box';
      source.style.padding = '4px';
    }],
    ['a conflicting background clip', (source) => { source.style.backgroundClip = 'content-box'; }],
    ['a conflicting background origin', (source) => { source.style.backgroundOrigin = 'content-box'; }],
  ];
  for (const [name, mutate] of cases) {
    const source = node();
    mutate(source);
    // The schema merge reads props.style after style; keep the mutated fixture coherent.
    source.props.style = source.style;
    const converted = render(source);
    const expectedBackground = source.styleObj?.background ?? source.style.background;
    assert.equal(converted.style.background, expectedBackground, name);
    assert.equal(converted.style.overflow, source.style.overflow, name);
  }
});

test('source proofs reject non-mask, unsupported gradient and invalid corner geometry', () => {
  const cases = [
    ['a non-mask shape', { hasClippingMask: false }],
    ['a non-zero clipping mode', { clippingMaskMode: 1 }],
    ['gradient noise', { fills: [{ ...gradientFill()[0], noiseIntensity: 1 }] }],
    ['a translucent stop', {
      fills: [{
        ...gradientFill()[0],
        gradient: {
          ...gradientFill()[0].gradient,
          colorStops: [
            { position: 0, color: { r: 17, g: 105, b: 252, a: 0.5 } },
            { position: 1, color: { r: 42, g: 126, b: 254, a: 1 } },
          ],
        },
      }],
    }],
    ['adjacent radii wider than the box', {
      points: [vertex(0, 0, 500), vertex(1, 0, 500), vertex(1, 1, 0), vertex(0, 1, 0)],
      radius: [500, 500, 0, 0],
    }],
    ['a border', { borders: [{ type: 'color', isEnabled: true, color: { r: 0, g: 0, b: 0, a: 1 } }] }],
    ['an effect-expanded export', { ddsOriginFrame: { ...FRAME, height: FRAME.height + 2 } }],
    ['a second fill', { fills: [gradientFill()[0], gradientFill()[0]] }],
    ['layer opacity', { opacity: 50 }],
    ['painted children', { layers: [{ id: 'child', type: 'bitmap' }] }],
  ];
  for (const [name, overrides] of cases) {
    const layer = mask(overrides);
    const index = buildLayerDataIndex({ info: [layer] });
    assert.equal(resolveGradientMaskBackground(node(), index, node().style, 'background'), null, name);
  }
});

test('gradient mask reads the source accessor sequence without extra mask reads', () => {
  const source = mask();
  const reads = [];
  const points = source.points;
  const radius = source.radius;
  Object.defineProperties(source, {
    hasClippingMask: { get() { reads.push('hasClippingMask'); return true; }, enumerable: true },
    clippingMaskMode: { get() { reads.push('clippingMaskMode'); return 0; }, enumerable: true },
    points: { get() { reads.push('points'); return points; }, enumerable: true },
    radius: { get() { reads.push('radius'); return radius; }, enumerable: true },
  });
  const { compileRoundedShape } = require('../../src/core/source/rounded-shape.mts');
  const fact = compileRoundedShape(source);
  assert.equal(fact?.kind, 'gradient');
  assert.equal(reads.filter((read) => read === 'hasClippingMask').length, 1);
  assert.equal(reads.filter((read) => read === 'clippingMaskMode').length, 1);
  assert.deepEqual(reads.slice(0, 3), ['hasClippingMask', 'clippingMaskMode', 'points']);
  assert.ok(reads.includes('radius'));
  assert.ok(reads.lastIndexOf('points') > reads.indexOf('radius'));
});
