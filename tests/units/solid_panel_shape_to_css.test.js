const test = require('node:test');
const assert = require('node:assert/strict');
const { compileRoundedShape } = require('../../src/core/source/rounded-shape.mts');
const { createPlainShapeImageResolver } = require('../../src/core/conversion/rules/layout/plain-shape-image.mts');
const { resolveRoundedBackgroundImage } = require('../../src/core/conversion/rules/layout/rounded-background-image.mts');

const identity = (value) => [value];
const decodeSvg = (css) => decodeURIComponent(/data:image\/svg\+xml,([^"]+)/.exec(css)[1]);
const vertex = (x, y, radius) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: radius,
});
const corners = (radii) => [
  vertex(0, 0, radii[0]),
  vertex(1, 0, radii[1]),
  vertex(1, 1, radii[2]),
  vertex(0, 1, radii[3]),
];
const fill = (color, opacity = 1) => [
  {
    type: 'color',
    fillType: 0,
    isEnabled: true,
    opacity,
    noiseIntensity: 0,
    noiseIndex: 0,
    color: { ...color, a: color.a ?? 1 },
  },
];
const stroke = (overrides = {}) => ({
  type: 'color',
  fillType: 0,
  isEnabled: true,
  opacity: 1,
  position: '内边框',
  thickness: 1,
  noiseIntensity: 0,
  noiseIndex: 0,
  color: { r: 229, g: 230, b: 235, a: 1 },
  ...overrides,
});
const shape = (overrides = {}) => ({
  type: 'shape',
  isClosed: true,
  booleanOperation: -1,
  exportable: false,
  isVisible: true,
  hasClippingMask: false,
  clippingMaskMode: 0,
  shouldBreakMaskChain: false,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  fills: [],
  borders: [],
  shadow: [],
  layers: [],
  ...overrides,
});

const labelUrl = 'https://assets.test/label.png';
const labelLayer = (overrides = {}) =>
  shape({
    id: 'label',
    layerOriginFrame: { x: 92, y: 567, width: 88, height: 32 },
    ddsOriginFrame: { x: 91, y: 566, width: 90, height: 34 },
    ddsImage: { imageUrl: labelUrl, size: { width: 90, height: 34 } },
    fills: fill({ r: 232, g: 243, b: 255 }),
    borders: [stroke({ position: '中心边框', thickness: 1, color: { r: 0, g: 107, b: 255, a: 1 } })],
    points: corners([4, 4, 4, 4]),
    ...overrides,
  });
const labelFact = () => {
  const fact = compileRoundedShape(labelLayer());
  assert.equal(fact.kind, 'solidPanel');
  fact.layer.roundedCornersVerified = true;
  return fact;
};

test('centered 1px label border is proven only from the expanded export frame', () => {
  const fact = labelFact();
  assert.deepEqual(
    {
      kind: fact.kind,
      color: fact.color,
      radii: fact.radii,
      visibleRadii: fact.visibleRadii,
      box: fact.box,
      placement: fact.placement,
      border: fact.border,
    },
    {
      kind: 'solidPanel',
      color: 'rgba(232,243,255,1)',
      radii: [4, 4, 4, 4],
      visibleRadii: [4, 4, 4, 4],
      box: { x: 92, y: 567, width: 88, height: 32 },
      placement: 'expanded',
      border: {
        position: 'center',
        thickness: 1,
        color: 'rgba(0,107,255,1)',
        sides: ['top', 'right', 'bottom', 'left'],
      },
    }
  );
  for (const invalid of [
    labelLayer({ ddsOriginFrame: { x: 90, y: 566, width: 90, height: 34 } }),
    labelLayer({ ddsImage: { imageUrl: labelUrl, size: { width: 89, height: 34 } } }),
    labelLayer({ borders: [stroke({ position: '中心边框', thickness: 0 })] }),
    labelLayer({ borders: [stroke({ position: '外边框', thickness: 1 })] }),
    labelLayer({ borders: [stroke({ position: '中心边框', thickness: 1 }), stroke({ position: '中心边框', thickness: 1 })] }),
    labelLayer({ borderOptions: { dashPattern: [2] } }),
    labelLayer({ layers: [{ id: 'child' }] }),
    labelLayer({ opacity: 50 }),
    labelLayer({ fills: fill({ r: 232, g: 243, b: 255, a: 0.5 }) }),
  ]) {
    assert.equal(compileRoundedShape(invalid), null);
  }
  assert.equal(
    compileRoundedShape(
      labelLayer({ layers: [] }),
      new Map([['label', [shape({ id: 'child', type: 'shape' })]]])
    ),
    null
  );
});

test('verified label panel emits centered box-shadow paint without changing its box', () => {
  const fact = labelFact();
  const index = { 'shape:label': fact };
  const node = {
    type: 'lanhublock',
    layerId: 'label',
    rowDims: { left: 92, top: 567, width: 88, height: 32 },
  };
  const style = {
    background: `url(${labelUrl}) -1px -1px no-repeat`,
    backgroundSize: '90px 34px',
    padding: '6px 30px 6px 30px',
    display: 'flex',
  };
  const expected = {
    backgroundColor: 'rgba(232,243,255,1)',
    borderRadius: '4px 4px 4px 4px',
    boxShadow: 'inset 0 0 0 0.5px rgba(0,107,255,1), 0 0 0 0.5px rgba(0,107,255,1)',
  };
  assert.deepEqual(resolveRoundedBackgroundImage(node, index, style, 'background'), expected);
  assert.deepEqual(
    resolveRoundedBackgroundImage(
      node,
      index,
      { ...style, background: `url(${labelUrl}) 50% 50% no-repeat` },
      'background'
    ),
    expected
  );
  fact.layer.roundedCornersVerified = false;
  assert.equal(resolveRoundedBackgroundImage(node, index, style, 'background'), null);
  fact.layer.roundedCornersVerified = true;
  for (const invalid of [
    { ...style, background: `url(${labelUrl}) 0 0 no-repeat` },
    { ...style, backgroundSize: '88px 32px' },
    { ...style, border: '1px solid red' },
    { ...style, boxShadow: '1px 1px red' },
    { ...style, opacity: 0.5 },
    { ...style, background: `url(${labelUrl}) -1px -1px no-repeat, url(${labelUrl}) 0 0 no-repeat` },
  ]) {
    assert.equal(resolveRoundedBackgroundImage(node, index, invalid, 'background'), null);
  }
  assert.equal(
    resolveRoundedBackgroundImage({ ...node, styleObj: { background: 'item.bg' } }, index, style, 'background'),
    null
  );
  assert.equal(resolveRoundedBackgroundImage({ ...node, condition: 'x' }, index, style, 'background'), null);
  assert.equal(
    resolveRoundedBackgroundImage(node, { 'shape:label': { ...fact, layer: { ...fact.layer, ddsImage: { imageUrl: 'https://other', size: { width: 90, height: 34 } } } } }, style, 'background'),
    null
  );
});

const clippedUrl = 'https://assets.test/clipped-panel.png';
const artboard = { x: 0, y: 0, width: 1920, height: 1229 };
const clippedLayer = (overrides = {}) =>
  shape({
    id: 'clipped',
    layerOriginFrame: { x: 1433, y: 1184, width: 447, height: 76 },
    ddsOriginFrame: { x: 1433, y: 1184, width: 447, height: 45 },
    ddsImage: { imageUrl: clippedUrl, size: { width: 447, height: 45 } },
    fills: fill({ r: 247, g: 248, b: 250 }),
    borders: [stroke({ position: '内边框', thickness: 1, color: { r: 229, g: 230, b: 235, a: 1 } })],
    points: corners([4, 4, 4, 4]),
    ...overrides,
  });
const clippedFact = () => {
  const fact = compileRoundedShape(clippedLayer(), undefined, artboard);
  assert.equal(fact.kind, 'solidPanel');
  fact.layer.roundedCornersVerified = true;
  return fact;
};

test('artboard-clipped rounded panel records visible radii and surviving border sides', () => {
  const fact = clippedFact();
  assert.deepEqual(
    {
      kind: fact.kind,
      box: fact.box,
      placement: fact.placement,
      clippedEdges: fact.clippedEdges,
      radii: fact.radii,
      visibleRadii: fact.visibleRadii,
      border: fact.border,
    },
    {
      kind: 'solidPanel',
      box: { x: 1433, y: 1184, width: 447, height: 45 },
      placement: 'cover',
      clippedEdges: ['bottom'],
      radii: [4, 4, 0, 0],
      visibleRadii: [4, 4, 0, 0],
      border: {
        position: 'inside',
        thickness: 1,
        color: 'rgba(229,230,235,1)',
        sides: ['top', 'right', 'left'],
      },
    }
  );
  assert.equal(compileRoundedShape(clippedLayer()), null);
  assert.equal(
    compileRoundedShape(
      clippedLayer({ ddsOriginFrame: { x: 1433, y: 1184, width: 447, height: 44 }, ddsImage: { imageUrl: clippedUrl, size: { width: 447, height: 44 } } }),
      undefined,
      artboard
    ),
    null
  );
  assert.equal(
    compileRoundedShape(
      clippedLayer({ layerOriginFrame: { x: 1433, y: 1184, width: 447, height: 47 }, ddsOriginFrame: { x: 1433, y: 1184, width: 447, height: 45 } }),
      undefined,
      artboard
    ),
    null
  );
  assert.equal(
    compileRoundedShape(
      clippedLayer({ borders: [stroke({ position: '中心边框', thickness: 1 })] }),
      undefined,
      artboard
    ),
    null
  );
  assert.equal(compileRoundedShape(clippedLayer({ borders: [] }), undefined, artboard), null);
  assert.equal(compileRoundedShape(clippedLayer({ hasClippingMask: true }), undefined, artboard), null);
});

test('clipped panel emits fill, visible corner radii and only surviving border gradients', () => {
  const fact = clippedFact();
  const index = { 'shape:clipped': fact };
  const node = {
    type: 'lanhublock',
    layerId: 'clipped',
    rowDims: { left: 1433, top: 1184, width: 447, height: 45 },
  };
  const style = {
    width: 447,
    height: 45,
    background: `url(${clippedUrl}) 100% no-repeat`,
    backgroundSize: '100% 100%',
  };
  const expected = {
    backgroundColor: 'rgba(247,248,250,1)',
    borderRadius: '4px 4px 0px 0px',
    backgroundImage:
      'linear-gradient(rgba(229,230,235,1), rgba(229,230,235,1)), linear-gradient(rgba(229,230,235,1), rgba(229,230,235,1)), linear-gradient(rgba(229,230,235,1), rgba(229,230,235,1))',
    backgroundSize: '100% 1px, 1px 100%, 1px 100%',
    backgroundPosition: '0% 0%, 100% 0%, 0% 0%',
    backgroundRepeat: 'no-repeat',
  };
  assert.deepEqual(resolveRoundedBackgroundImage(node, index, style, 'background'), expected);
  assert.deepEqual(
    resolveRoundedBackgroundImage(
      node,
      index,
      { ...style, background: `url(${clippedUrl}) 0 0 no-repeat`, backgroundSize: '447px 45px' },
      'background'
    ),
    expected
  );
  assert.deepEqual(
    resolveRoundedBackgroundImage(
      node,
      index,
      { ...style, background: `url(${clippedUrl}) center no-repeat` },
      'background'
    ),
    expected
  );
  for (const invalid of [
    { ...style, width: 446 },
    { ...style, background: `url(${clippedUrl}) -1px -1px no-repeat` },
    { ...style, backgroundSize: '100% 44px' },
    { ...style, transform: 'translateX(1px)' },
    { ...style, border: '1px solid red' },
  ]) {
    assert.equal(resolveRoundedBackgroundImage(node, index, invalid, 'background'), null);
  }
  assert.equal(
    resolveRoundedBackgroundImage(
      { ...node, rowDims: { left: 1434, top: 1184, width: 447, height: 45 } },
      index,
      style,
      'background'
    ),
    null
  );
  fact.layer.roundedCornersVerified = false;
  assert.equal(resolveRoundedBackgroundImage(node, index, style, 'background'), null);
  fact.layer.roundedCornersVerified = true;
  const badSides = { ...fact, border: { ...fact.border, sides: ['top', 'bottom'] } };
  assert.equal(resolveRoundedBackgroundImage(node, { 'shape:clipped': badSides }, style, 'background'), null);
  const badRadii = { ...fact, visibleRadii: [4, 4] };
  assert.equal(resolveRoundedBackgroundImage(node, { 'shape:clipped': badRadii }, style, 'background'), null);
});

const diamondUrl = 'https://assets.test/diamond.png';
const diamondLayer = (overrides = {}) =>
  shape({
    id: 'diamond',
    rotation: 45,
    layerOriginFrame: { x: 321.0581393353533, y: 286.0581393353541, width: 140.88372132930033, height: 140.88372132930033 },
    ddsOriginFrame: { x: 321, y: 286, width: 141, height: 141 },
    ddsImage: { imageUrl: diamondUrl, size: { width: 141, height: 141 } },
    fills: fill({ r: 199, g: 217, b: 255 }),
    borders: [stroke({ position: '内边框', thickness: 0.672, color: { r: 167, g: 201, b: 255, a: 1 } })],
    points: corners([0, 0, 0, 0]),
    ...overrides,
  });

test('rotated square proves a diamond fact only with its rounded export box', () => {
  const fact = compileRoundedShape(diamondLayer(), undefined, { x: 0, y: 0, width: 1920, height: 1250 });
  assert.deepEqual(
    {
      kind: fact.kind,
      color: fact.color,
      border: fact.border,
      box: fact.box,
    },
    {
      kind: 'diamond',
      color: 'rgba(199,217,255,1)',
      border: { thickness: 0.672, color: 'rgba(167,201,255,1)' },
      box: { x: 321, y: 286, width: 141, height: 141 },
    }
  );
  for (const invalid of [
    diamondLayer({ rotation: 30 }),
    diamondLayer({ ddsOriginFrame: { x: 322, y: 286, width: 141, height: 141 } }),
    diamondLayer({ borders: [stroke({ position: '中心边框', thickness: 0.672 })] }),
    diamondLayer({ borders: [stroke({ position: '内边框', thickness: 70 })] }),
    diamondLayer({ fills: fill({ r: 199, g: 217, b: 255, a: 0.5 }) }),
    diamondLayer({ points: corners([1, 0, 0, 0]) }),
  ]) {
    assert.equal(
      compileRoundedShape(invalid, undefined, { x: 0, y: 0, width: 1920, height: 1250 }),
      null
    );
  }
  assert.equal(
    compileRoundedShape(
      diamondLayer({ layerOriginFrame: { x: 321, y: 286, width: 141, height: 140 }, ddsOriginFrame: { x: 321, y: 286, width: 141, height: 141 } }),
      undefined
    ),
    null
  );
  assert.equal(
    compileRoundedShape(diamondLayer(), undefined, { x: 0, y: 0, width: 400, height: 400 }),
    null
  );
});

test('diamond emits exact inline SVG polygon and inside border without rotating children', () => {
  const fact = compileRoundedShape(diamondLayer());
  const index = { 'shape:diamond': fact };
  const node = {
    type: 'lanhublock',
    layerId: 'diamond',
    rowDims: { left: 321, top: 286, width: 141, height: 141 },
  };
  const style = {
    width: 141,
    height: 141,
    background: `url(${diamondUrl}) 100% no-repeat`,
    backgroundSize: '100% 100%',
  };
  const result = resolveRoundedBackgroundImage(node, index, style, 'background');
  assert.deepEqual(
    { backgroundSize: result.backgroundSize, backgroundPosition: result.backgroundPosition, backgroundRepeat: result.backgroundRepeat },
    { backgroundSize: '100% 100%', backgroundPosition: '0% 0%', backgroundRepeat: 'no-repeat' }
  );
  const svg = decodeSvg(result.backgroundImage);
  assert.match(svg, /<polygon points="70\.5,0\.058139 140\.941861,70\.5 70\.5,140\.941861 0\.058139,70\.5" fill="rgba\(199,217,255,1\)"\/>/);
  assert.match(svg, /<path d="M70\.5 0\.058139 L140\.941861 70\.5 L70\.5 140\.941861 L0\.058139 70\.5 Z M70\.5 1\.008491 L139\.991509 70\.5 L70\.5 139\.991509 L1\.008491 70\.5 Z" fill="rgba\(167,201,255,1\)" fill-rule="evenodd"\/>/);
  for (const invalid of [
    { ...style, background: `url(${diamondUrl}) -1px -1px no-repeat` },
    { ...style, backgroundSize: '50% 50%' },
    { ...style, border: '1px solid red' },
  ]) {
    assert.equal(resolveRoundedBackgroundImage(node, index, invalid, 'background'), null);
  }
  const badBorder = { ...fact, border: { ...fact.border, thickness: 0 } };
  assert.equal(resolveRoundedBackgroundImage(node, { 'shape:diamond': badBorder }, style, 'background'), null);
  const badFrame = { ...fact, layer: { ...fact.layer, layerOriginFrame: { ...fact.layer.layerOriginFrame, width: 141 } } };
  assert.equal(resolveRoundedBackgroundImage(node, { 'shape:diamond': badFrame }, style, 'background'), null);
});

const statsGrayUrl = 'https://assets.test/stats-gray.png';
const statsBlueUrl = 'https://assets.test/stats-blue.png';
const statsGroup = ({
  id = 'stats-gray',
  url = statsGrayUrl,
  x = 264,
  panelColor = { r: 101, g: 120, b: 155 },
  accentColor = { r: 101, g: 120, b: 155 },
  groupOverrides = {},
  baseOverrides = {},
  accentOverrides = {},
} = {}) => {
  const frame = { x, y: 395, width: 373, height: 73 };
  const base = shape({
    id: `${id}-base`,
    parentID: id,
    layerOriginFrame: frame,
    opacity: 10,
    fills: fill(panelColor),
    points: corners([4, 4, 4, 4]),
    ...baseOverrides,
  });
  const accent = shape({
    id: `${id}-accent`,
    parentID: id,
    layerOriginFrame: { x, y: 395, width: 4, height: 72.882568359375 },
    opacity: 100,
    fills: fill(accentColor),
    points: corners([4, 4, 4, 4]),
    ...accentOverrides,
  });
  const group = {
    id,
    type: 'layer-group',
    exportable: true,
    isVisible: true,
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
    borders: [],
    shadow: [],
    layerOriginFrame: frame,
    ddsOriginFrame: frame,
    ddsImage: { imageUrl: url, size: { width: 373, height: 73 } },
    ...groupOverrides,
  };
  return { group, map: new Map([[id, [base, accent]]]) };
};

test('statistics card group proves translucent panel, accent geometry and normalized radius', () => {
  const { group, map } = statsGroup();
  const fact = compileRoundedShape(group, map);
  assert.deepEqual(
    {
      kind: fact.kind,
      box: fact.box,
      panel: fact.panel,
      accent: fact.accent,
    },
    {
      kind: 'solidPanelGroup',
      box: { x: 264, y: 395, width: 373, height: 73 },
      panel: { color: 'rgba(101,120,155,0.1)', radius: 4, effectiveRadius: 4 },
      accent: {
        x: 0,
        y: 0,
        width: 4,
        height: 72.882568359375,
        color: 'rgba(101,120,155,1)',
        radius: 4,
        effectiveRadius: 2,
      },
    }
  );
  const blue = statsGroup({
    id: 'stats-blue',
    url: statsBlueUrl,
    x: 264,
    panelColor: { r: 14, g: 66, b: 210 },
    accentColor: { r: 0, g: 107, b: 255 },
  });
  const blueFact = compileRoundedShape(blue.group, blue.map);
  assert.equal(blueFact.panel.color, 'rgba(14,66,210,0.1)');
  assert.equal(blueFact.accent.color, 'rgba(0,107,255,1)');
  const base = map.get(group.id)[0];
  const accent = map.get(group.id)[1];
  const invalidGroups = [
    statsGroup({ groupOverrides: { exportable: false } }),
    statsGroup({ groupOverrides: { borders: [stroke()] } }),
    statsGroup({ groupOverrides: { shadow: [{ type: 'shadow', isEnabled: true }] } }),
    statsGroup({ groupOverrides: { hasClippingMask: true } }),
    statsGroup({ groupOverrides: { ddsOriginFrame: { x: 264, y: 395, width: 373, height: 74 } } }),
    statsGroup({ baseOverrides: { opacity: 0 } }),
    statsGroup({ baseOverrides: { fills: fill({ r: 101, g: 120, b: 155, a: 0 }) } }),
    statsGroup({ baseOverrides: { borders: [stroke()] } }),
    statsGroup({ baseOverrides: { layers: [{ id: 'child' }] } }),
    statsGroup({ baseOverrides: { points: corners([4, 4, 4, 0]) } }),
    statsGroup({ baseOverrides: { layerOriginFrame: { x: 264, y: 395, width: 372, height: 73 } } }),
    statsGroup({ accentOverrides: { layerOriginFrame: { x: 636, y: 395, width: 4, height: 72.882568359375 } } }),
    statsGroup({ accentOverrides: { opacity: 0 } }),
    statsGroup({ accentOverrides: { radius: [5] } }),
    statsGroup({ accentOverrides: { type: 'bitmap' } }),
  ];
  for (const invalid of invalidGroups) assert.equal(compileRoundedShape(invalid.group, invalid.map), null);
  const oneChild = new Map([[group.id, [base]]]);
  assert.equal(compileRoundedShape(group, oneChild), null);
  const reversed = new Map([[group.id, [accent, base]]]);
  assert.equal(compileRoundedShape(group, reversed), null);
});

test('statistics card loop templates resolve their item URL to the matching source group', () => {
  const gray = statsGroup();
  const blue = statsGroup({
    id: 'stats-blue',
    url: statsBlueUrl,
    x: 653,
    panelColor: { r: 14, g: 66, b: 210 },
    accentColor: { r: 0, g: 107, b: 255 },
  });
  const grayFact = compileRoundedShape(gray.group, gray.map);
  const blueFact = compileRoundedShape(blue.group, blue.map);
  const index = { 'shape:stats-gray': grayFact, 'shape:stats-blue': blueFact };
  const node = {
    type: 'lanhublock',
    layerId: 'stats-gray',
    loop: [{}, {}],
    styleObj: { background: 'item.lanhuBg0' },
    props: { styleObj: { background: 'item.lanhuBg0' } },
    rowDims: { left: 264, top: 395, width: 373, height: 73 },
  };
  const style = (url) => ({
    width: 373,
    height: 73,
    background: `url(${url}) 100% no-repeat`,
    backgroundSize: '100% 100%',
  });
  const grayResult = resolveRoundedBackgroundImage(node, index, style(statsGrayUrl), 'background');
  const blueResult = resolveRoundedBackgroundImage(node, index, style(statsBlueUrl), 'background');
  assert.match(decodeSvg(grayResult.backgroundImage), /rgba\(101,120,155,0\.1\)/);
  assert.match(decodeSvg(blueResult.backgroundImage), /rgba\(14,66,210,0\.1\)/);
  assert.match(decodeSvg(blueResult.backgroundImage), /rgba\(0,107,255,1\)/);
  assert.match(decodeSvg(blueResult.backgroundImage), /rx="2" ry="2"/);
  for (const invalid of [
    { ...node, loop: undefined },
    { ...node, styleObj: { background: 'item.lanhuBg0', width: 'item.width' } },
    { ...node, props: { styleObj: { background: 'item.lanhuBg0', transform: 'item.t' } } },
    { ...node, condition: 'item.visible' },
  ]) {
    assert.equal(resolveRoundedBackgroundImage(invalid, index, style(statsGrayUrl), 'background'), null);
  }
  for (const invalidStyle of [
    { ...style(statsGrayUrl), background: `url(${statsGrayUrl}) 10px 0 no-repeat` },
    { ...style(statsGrayUrl), backgroundSize: '373px 72px' },
    { ...style(statsGrayUrl), border: '1px solid red' },
    { ...style(statsGrayUrl), background: `url(${statsGrayUrl}) 100% space no-repeat` },
  ]) {
    assert.equal(resolveRoundedBackgroundImage(node, index, invalidStyle, 'background'), null);
  }
  const badAccent = { ...grayFact, accent: { ...grayFact.accent, width: 0 } };
  assert.equal(
    resolveRoundedBackgroundImage(node, { ...index, 'shape:stats-gray': badAccent }, style(statsGrayUrl), 'background'),
    null
  );
  const conflicting = {
    ...blueFact,
    id: 'blue-2',
    panel: { ...blueFact.panel, color: 'rgba(1,2,3,0.5)' },
  };
  assert.equal(
    resolveRoundedBackgroundImage(
      node,
      { 'shape:stats-gray': grayFact, 'shape:stats-blue': blueFact, 'shape:blue-2': conflicting },
      style(statsBlueUrl),
      'background'
    ),
    null
  );
});

const maskUrl = 'https://assets.test/mask-plate.png';
const maskShape = (overrides = {}) =>
  shape({
    id: 'mask',
    parentID: 'parent',
    hasClippingMask: true,
    clippingMaskMode: 0,
    layerOriginFrame: { x: 1112, y: 348, width: 784, height: 441 },
    ddsOriginFrame: { x: 1112, y: 348, width: 784, height: 441 },
    ddsImage: { imageUrl: maskUrl, size: { width: 784, height: 441 } },
    fills: fill({ r: 242, g: 243, b: 245 }),
    points: corners([4, 4, 0, 0]),
    ...overrides,
  });
const sibling = (overrides = {}) => shape({ id: 'sibling', parentID: 'parent', type: 'text', ...overrides });

test('a trailing clipping mask plate can reuse per-corner CSS without clipping siblings', () => {
  const layer = maskShape();
  const fact = compileRoundedShape(layer, new Map([['parent', [sibling(), layer]]]));
  assert.equal(fact.maskPlate, true);
  assert.deepEqual(fact.radii, [4, 4, 0, 0]);
  fact.layer.roundedCornersVerified = true;
  const resolver = createPlainShapeImageResolver({ urlKeys: identity });
  const node = { type: 'lanhuimage', layerId: 'mask', styleObj: {}, props: { styleObj: {} } };
  assert.deepEqual(resolver(node, { 'shape:mask': fact }, maskUrl, { width: 784, height: 441 }), {
    backgroundColor: 'rgba(242,243,245,1)',
    borderRadius: '4px 4px 0px 0px',
  });
  assert.equal(
    resolver(node, { 'shape:mask': { ...fact, layer: { ...fact.layer, roundedCornersVerified: false } } }, maskUrl, { width: 784, height: 441 }),
    null
  );
  const hiddenAfter = compileRoundedShape(layer, new Map([['parent', [layer, sibling({ isVisible: false })]]]));
  assert.equal(hiddenAfter.maskPlate, true);
  const followed = compileRoundedShape(layer, new Map([['parent', [layer, sibling()]]]));
  assert.notEqual(followed?.maskPlate, true);
  assert.equal(resolver(node, { 'shape:mask': followed }, maskUrl, { width: 784, height: 441 }), null);
  assert.equal(compileRoundedShape(maskShape({ clippingMaskMode: 1 }), new Map([['parent', [layer]]]))?.maskPlate, undefined);
  assert.equal(compileRoundedShape(maskShape({ shouldBreakMaskChain: true }), new Map([['parent', [layer]]])), null);
});
