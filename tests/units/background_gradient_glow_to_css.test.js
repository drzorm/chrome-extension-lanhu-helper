const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const URL = 'https://assets.test/gradient-glow.png';
const OTHER_URL = 'https://assets.test/other.png';
const GROUP_FRAME = { x: 64, y: 440.5, width: 622, height: 631.5 };
const EXPORT_FRAME = { x: 64, y: 440, width: 622, height: 632 };

const vertex = (x, y, radius) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: radius,
});
const ellipseVertex = (x, y, curveFrom, curveTo) => ({
  point: { x, y },
  curveFrom,
  curveTo,
  hasCurveFrom: true,
  hasCurveTo: true,
  curveMode: 2,
  cornerRadius: 0,
});
const ellipsePoints = () => {
  const k = 0.2761423749153967;
  return [
    ellipseVertex(0.5, 1, { x: 0.5 + k, y: 1 }, { x: 0.5 - k, y: 1 }),
    ellipseVertex(1, 0.5, { x: 1, y: 0.5 - k }, { x: 1, y: 0.5 + k }),
    ellipseVertex(0.5, 0, { x: 0.5 - k, y: 0 }, { x: 0.5 + k, y: 0 }),
    ellipseVertex(0, 0.5, { x: 0, y: 0.5 + k }, { x: 0, y: 0.5 - k }),
  ];
};
const color = (r, g, b, a = 1) => ({ r, g, b, a, value: `rgba(${r},${g},${b},${a})` });
const solidFill = (channels, extra = {}) => [
  { type: 'color', fillType: 0, isEnabled: true, opacity: 1, ...channels, ...extra },
];
const gradientFill = (from = { x: 0.5, y: -0.17582707107067108 }, to = { x: 0.5, y: 0.27430811524391174 }) => [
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
      from,
      to,
      colorStops: [
        { position: 0, color: color(224, 255, 240) },
        { position: 1, color: color(255, 255, 255) },
      ],
    },
  },
];

const mask = (overrides = {}) => ({
  id: 'gradient-mask',
  parentID: 'gradient-glow',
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
  points: [vertex(0, 0, 28), vertex(1, 0, 28), vertex(1, 1, 28), vertex(0, 1, 28)],
  radius: [28],
  layerOriginFrame: { ...GROUP_FRAME },
  ddsOriginFrame: { ...GROUP_FRAME },
  ...overrides,
});
const highlight = (id, frame, channels, opacity, overrides = {}) => ({
  id,
  parentID: 'gradient-glow',
  type: 'shape',
  ddsType: 'oval',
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
  opacity,
  blendMode: 0,
  fills: solidFill({ color: channels }),
  borders: [],
  shadow: [],
  layers: [],
  points: ellipsePoints(),
  layerOriginFrame: { ...frame },
  ddsOriginFrame: { ...frame },
  blur: {
    radius: 50,
    center: { x: 0.5, y: 0.5 },
    blurType: 0,
    type: '高斯模糊',
    saturation: 1,
    isEnabled: true,
    motionAngle: 0,
  },
  ...overrides,
});
const group = (overrides = {}) => ({
  id: 'gradient-glow',
  type: 'layer-group',
  exportable: false,
  hasExportDDSImage: true,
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
  layerOriginFrame: { ...GROUP_FRAME },
  ddsOriginFrame: { ...EXPORT_FRAME },
  ddsImage: { imageUrl: URL, size: { width: EXPORT_FRAME.width, height: EXPORT_FRAME.height } },
  ...overrides,
});
const sourceLayers = (overrides = {}) => [
  overrides.mask ?? mask(),
  overrides.highlights?.[0] ??
    highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31),
  overrides.highlights?.[1] ??
    highlight('oval-b', { x: -472, y: -554, width: 1161, height: 1161 }, color(239, 255, 232), 49),
  overrides.group ?? group(),
];
const node = (overrides = {}) => ({
  type: 'lanhublock',
  layerId: 'gradient-glow',
  rowDims: { left: EXPORT_FRAME.x, top: EXPORT_FRAME.y, width: EXPORT_FRAME.width, height: EXPORT_FRAME.height },
  style: {
    zIndex: 5,
    position: 'static',
    left: EXPORT_FRAME.x,
    top: EXPORT_FRAME.y,
    width: EXPORT_FRAME.width,
    height: EXPORT_FRAME.height,
    background: `url(${URL}) 100% no-repeat`,
    backgroundSize: '100% 100%',
    display: 'flex',
    flexDirection: 'column',
    padding: '64px 32px 56px 32px',
  },
  props: {
    className: 'block_1',
    style: {
      width: EXPORT_FRAME.width,
      background: `url(${URL}) 100% no-repeat`,
      backgroundSize: '100% 100%',
      display: 'flex',
      flexDirection: 'column',
      padding: '64px 32px 56px 32px',
    },
  },
  children: [{ type: 'lanhutext', data: { value: '内容' }, style: { width: 60, height: 36, fontSize: 30 } }],
  ...overrides,
});
const render = (schema, layers = sourceLayers()) => {
  const imageData = normalizeImageData({ info: layers });
  return buildTreeData(schema, imageData, { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];
};
const decorationOf = converted => converted.children.find(child => child.className === 'background-decoration_1');
const maskSvgOf = decoration => decodeURIComponent(decoration.style.WebkitMaskImage.match(/^url\("data:image\/svg\+xml,([^\"]+)"\)$/)[1]);
const keepsBitmap = (converted, url = URL) => {
  assert.equal(converted.style.background, `url(${url}) 100% no-repeat`);
  assert.equal(converted.style.backgroundImage, undefined);
  assert.equal(converted.style.borderRadius, undefined);
  assert.equal(decorationOf(converted), undefined);
};
const assertCombinedBackground = converted => {
  const decoration = decorationOf(converted);
  assert.ok(decoration);
  assert.equal(converted.style.background, undefined);
  assert.equal(converted.style.backgroundImage, undefined);
  assert.equal(converted.style.backgroundSize, undefined);
  assert.equal(converted.style.backgroundPosition, undefined);
  assert.equal(converted.style.backgroundRepeat, undefined);
  assert.equal(converted.style.position, 'relative');
  assert.equal(converted.style.isolation, 'isolate');
  assert.equal(decoration.style.position, 'absolute');
  assert.equal(decoration.style.left, 0);
  assert.equal(decoration.style.top, 0);
  assert.equal(decoration.style.width, 622);
  assert.equal(decoration.style.height, 632);
  assert.equal(decoration.style.zIndex, -1);
  assert.equal(decoration.style.pointerEvents, 'none');
  assert.match(decoration.style.background, /^radial-gradient\(ellipse /);
  assert.equal((decoration.style.background.match(/radial-gradient\(/g) || []).length, 2);
  assert.ok(decoration.style.background.includes(', linear-gradient(180deg,'));
  assert.ok(
    !decoration.style.background.includes('SketchPng') && !decoration.style.background.includes(URL)
  );
  assert.equal(decoration.style.backgroundImage, undefined);
  assert.equal(decoration.style.backgroundSize, undefined);
  assert.equal(decoration.style.backgroundPosition, undefined);
  assert.equal(decoration.style.backgroundRepeat, undefined);
  assert.equal(decoration.style.overflow, undefined);
  const maskSvg = maskSvgOf(decoration);
  assert.ok(maskSvg.includes('<rect'));
  assert.ok(maskSvg.includes('x="0" y="0.5" width="622" height="631.5" rx="28"'));
  assert.equal(decoration.style.WebkitMaskSize, '100% 100%');
  assert.equal(decoration.style.WebkitMaskRepeat, 'no-repeat');
  assert.equal(decoration.style.WebkitMaskPosition, '0 0');
  assert.equal(converted.children.length, 2);
  assert.equal(converted.children[1].text, '内容');
  assert.equal(converted.style.display, 'flex');
  assert.equal(converted.style.flexDirection, 'column');
  assert.equal(converted.style.padding, '64px 32px 56px 32px');
  assert.equal(converted.convertedFrom.sourceImage, URL);
};

test('a gradient clipping mask with blurred circular highlights becomes stacked CSS gradients', () => {
  const layers = sourceLayers();
  const before = JSON.stringify(layers);
  const converted = render(node(), layers);
  assertCombinedBackground(converted);
  const background = decorationOf(converted).style.background;
  // Paint order is preserved: the later oval is the top CSS background layer.
  const firstOval = background.indexOf('rgba(239,255,232,0.49)');
  const secondOval = background.indexOf('rgba(224,255,239,0.31)');
  const base = background.indexOf('linear-gradient(180deg, rgba(224,255,240,1)');
  assert.ok(firstOval > 0 && secondOval > firstOval && base > secondOval);
  assert.ok(background.includes('rgba(239,255,232,0.478852)'));
  assert.equal(JSON.stringify(layers), before);
});

test('the combined rule supports different sizes, positions, corners, colors and gradient directions', () => {
  const groupFrame = { x: 12, y: 30, width: 240, height: 360 };
  const exportFrame = { ...groupFrame };
  const customMask = mask({
    points: [vertex(0, 0, 12), vertex(1, 0, 8), vertex(1, 1, 4), vertex(0, 1, 16)],
    radius: [12, 8, 4, 16],
    fills: gradientFill({ x: 0, y: 0.5 }, { x: 1, y: 0.5 }),
    layerOriginFrame: { ...groupFrame },
    ddsOriginFrame: { ...groupFrame },
  });
  const first = highlight(
    'oval-a',
    { x: -40, y: 80, width: 160, height: 160 },
    color(10, 20, 30),
    40,
    { blur: { radius: 20, center: { x: 0.5, y: 0.5 }, blurType: 0, type: '高斯模糊', isEnabled: true } }
  );
  const second = highlight(
    'oval-b',
    { x: 140, y: -60, width: 200, height: 200 },
    color(200, 210, 220),
    25,
    { blur: { radius: 24, center: { x: 0.5, y: 0.5 }, blurType: 0, type: '高斯模糊', isEnabled: true } }
  );
  const customGroup = group({
    layerOriginFrame: { ...groupFrame },
    ddsOriginFrame: { ...exportFrame },
    ddsImage: { imageUrl: URL, size: { width: 240, height: 360 } },
  });
  const schema = node({
    rowDims: { left: 12, top: 30, width: 240, height: 360 },
    style: {
      width: 240,
      height: 360,
      background: `url(${URL}) 100% no-repeat`,
      backgroundSize: '100% 100%',
      borderRadius: '12px 8px 4px 16px',
    },
    props: { style: { width: 240, background: `url(${URL}) 100% no-repeat`, backgroundSize: '100% 100%' } },
  });
  const converted = render(schema, sourceLayers({ mask: customMask, highlights: [first, second], group: customGroup }));
  const decoration = decorationOf(converted);
  assert.match(decoration.style.background, /^radial-gradient\(ellipse /);
  assert.equal((decoration.style.background.match(/radial-gradient\(/g) || []).length, 2);
  assert.ok(decoration.style.background.includes(', linear-gradient(90deg,'));
  assert.ok(!decoration.style.background.includes(URL));
  const maskSvg = maskSvgOf(decoration);
  assert.ok(maskSvg.includes('<path'));
  assert.ok(!maskSvg.includes('<rect'));
  assert.ok(maskSvg.includes('A 12 12') && maskSvg.includes('A 8 8'));
  assert.ok(maskSvg.includes('A 4 4') && maskSvg.includes('A 16 16'));
  // A missing explicit height is allowed when the background stretches 100% 100%.
  const stretched = node({
    rowDims: { left: 12, top: 30, width: 240, height: 360 },
    style: {
      width: 240,
      background: `url(${URL}) 100% no-repeat`,
      backgroundSize: '100% 100%',
    },
    props: { style: { width: 240, background: `url(${URL}) 100% no-repeat`, backgroundSize: '100% 100%' } },
  });
  const convertedStretched = render(
    stretched,
    sourceLayers({ mask: customMask, highlights: [first, second], group: customGroup })
  );
  assert.match(decorationOf(convertedStretched).style.background, /^radial-gradient\(ellipse /);
});

test('equivalent natural background sizing and matching declared radii are accepted', () => {
  const layers = sourceLayers();
  const natural = node({
    style: {
      ...node().style,
      backgroundSize: undefined,
      borderRadius: '28px 28px 28px 28px',
    },
    props: {
      ...node().props,
      style: {
        ...node().props.style,
        height: 632,
        backgroundSize: undefined,
        borderRadius: '28px 28px 28px 28px',
      },
    },
  });
  const converted = render(natural, layers);
  assertCombinedBackground(converted);
  const noSizeNoHeight = node({
    style: { ...node().style, backgroundSize: undefined, height: undefined },
    props: { ...node().props, style: { ...node().props.style, backgroundSize: undefined } },
  });
  keepsBitmap(render(noSizeNoHeight, layers));
});

test('transparent highlights are omitted while preserving the gradient base', () => {
  const layers = sourceLayers({
    highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 0),
      highlight('oval-b', { x: -472, y: -554, width: 1161, height: 1161 }, color(239, 255, 232), 49),
    ],
  });
  const converted = render(node(), layers);
  const decoration = decorationOf(converted);
  assert.equal((decoration.style.background.match(/radial-gradient\(/g) || []).length, 1);
  assert.ok(decoration.style.background.includes(', linear-gradient(180deg,'));
  assert.ok(maskSvgOf(decoration).includes('rx="28"'));
});

test('source gates reject unsupported group, mask, highlight and export geometry', () => {
  const cases = [
    ['a non-group', { group: { ...group(), type: 'shape' } }],
    ['a group with opacity', { group: group({ opacity: 50 }) }],
    ['a group with rotation', { group: group({ rotation: 5 }) }],
    ['a group with shadow', { group: group({ shadow: [{ type: '外阴影', isEnabled: true }] }) }],
    ['a group with fill', { group: group({ fills: solidFill({ color: color(0, 0, 0) }) }) }],
    ['a clipped group', { group: group({ hasClippingMask: true }) }],
    ['a complete exported group', { group: group({ exportable: true }) }],
    ['a non-rounded export frame', { group: group({ ddsOriginFrame: { ...GROUP_FRAME } }) }],
    ['an expanded export frame', { group: group({ ddsOriginFrame: { ...EXPORT_FRAME, height: 633 } }) }],
    ['an export whose image size differs', { group: group({ ddsImage: { imageUrl: URL, size: { width: 622, height: 631 } } }) }],
    ['a wrong export origin', { group: group({ ddsOriginFrame: { ...EXPORT_FRAME, y: 439 } }) }],
    ['an extra painted child', {
      highlights: [
        highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31),
        {
          ...highlight('oval-b', { x: -472, y: -554, width: 1161, height: 1161 }, color(239, 255, 232), 49),
          id: 'extra',
          ddsType: 'rectangle',
          points: [vertex(0, 0, 0), vertex(1, 0, 0), vertex(1, 1, 0), vertex(0, 1, 0)],
          radius: [0],
        },
      ],
    }],
    ['a mask that does not clip', { mask: mask({ hasClippingMask: false }) }],
    ['a non-zero mask mode', { mask: mask({ clippingMaskMode: 1 }) }],
    ['a broken mask chain', { mask: mask({ shouldBreakMaskChain: true }) }],
    ['a mask with opacity', { mask: mask({ opacity: 50 }) }],
    ['a mask with blur', { mask: mask({ blur: { isEnabled: true } }) }],
    ['a mask border', { mask: mask({ borders: [{ type: 'color', isEnabled: true, thickness: 1, color: color(0, 0, 0) }] }) }],
    ['a radial gradient', { mask: mask({ fills: [{ ...gradientFill()[0], gradient: { ...gradientFill()[0].gradient, type: 'radial', gradientType: 1 } }] }) }],
    ['noisy gradient', { mask: mask({ fills: [{ ...gradientFill()[0], noiseIntensity: 1 }] }) }],
    ['a second fill', { mask: mask({ fills: [...gradientFill(), ...gradientFill()] }) }],
    ['a mask frame off the group', { mask: mask({ layerOriginFrame: { ...GROUP_FRAME, width: 621 } }) }],
    ['a mask radius sum over the box', { mask: mask({
      points: [vertex(0, 0, 400), vertex(1, 0, 400), vertex(1, 1, 28), vertex(0, 1, 28)],
      radius: [400, 400, 28, 28],
    }) }],
    ['an ellipse-shaped highlight', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 800 }, color(224, 255, 239), 31),
    ] }],
    ['a highlight with non-ellipse points', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31, {
        points: [vertex(0, 0, 0), vertex(1, 0, 0), vertex(1, 1, 0), vertex(0, 1, 0)],
      }),
    ] }],
    ['a highlight with blur disabled', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31, {
        blur: { radius: 50, blurType: 0, type: '高斯模糊', isEnabled: false },
      }),
    ] }],
    ['a highlight with wrong blur type', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31, {
        blur: { radius: 50, blurType: 0, type: '动感模糊', isEnabled: true },
      }),
    ] }],
    ['a highlight with zero blur', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31, {
        blur: { radius: 0, blurType: 0, type: '高斯模糊', isEnabled: true },
      }),
    ] }],
    ['a highlight smaller than the blur approximation', { highlights: [
      highlight('oval-a', { x: 0, y: 0, width: 80, height: 80 }, color(224, 255, 239), 31),
    ] }],
    ['a highlight with gradient fill', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31, {
        fills: gradientFill(),
      }),
    ] }],
    ['a highlight border', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31, {
        borders: [{ type: 'color', isEnabled: true, thickness: 1, color: color(0, 0, 0) }],
      }),
    ] }],
    ['duplicate highlight identities', { highlights: [
      highlight('same', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31),
      highlight('same', { x: -472, y: -554, width: 1161, height: 1161 }, color(239, 255, 232), 49),
    ] }],
    ['a highlight with child layers', { highlights: [
      highlight('oval-a', { x: 64, y: -533, width: 1119, height: 1119 }, color(224, 255, 239), 31, {
        layers: [{ id: 'child', type: 'shape' }],
      }),
    ] }],
  ];
  for (const [name, overrides] of cases) {
    const layers = sourceLayers(overrides);
    const converted = render(node(), layers);
    assert.equal(converted.style.background, `url(${URL}) 100% no-repeat`, name);
    assert.equal(converted.style.borderRadius, undefined, name);
  }
});

test('the source resolver rejects hidden groups', () => {
  const { resolveGradientGlowGroup } = require('../../src/core/source/vector-groups.mts');
  const layers = sourceLayers({ group: group({ isVisible: false }) });
  const children = new Map();
  for (const layer of layers) {
    if (!layer.parentID) continue;
    children.set(layer.parentID, [...(children.get(layer.parentID) || []), layer]);
  }
  assert.equal(resolveGradientGlowGroup(layers[3], children), null);
});

test('consumer style and coverage gates keep the bitmap for conflicting declarations', () => {
  const changes = [
    ['a background colour', { backgroundColor: 'rgba(255,255,255,1)' }],
    ['a border', { border: '1px solid rgba(0,0,0,1)' }],
    ['a shadow', { boxShadow: '0 1px 2px rgba(0,0,0,1)' }],
    ['opacity', { opacity: 0.5 }],
    ['a transform', { transform: 'scale(1.1)' }],
    ['a filter', { filter: 'blur(1px)' }],
    ['a mask', { mask: `url(${OTHER_URL})` }],
    ['a clip path', { clipPath: 'inset(0)' }],
    ['an outline', { outline: '1px solid rgba(0,0,0,1)' }],
    ['background size not filling the box', { backgroundSize: '600px 632px' }],
    ['a width differing from the export', { width: 621 }],
    ['a height differing from the export', { height: 631 }],
    ['shrink-to-fit content-box padding', { boxSizing: 'content-box', padding: '4px' }],
    ['scrollable overflow', { overflow: 'auto' }],
    ['a conflicting radius', { borderRadius: '12px' }],
    ['a radius longhand', { borderTopLeftRadius: '28px' }],
    ['a conflicting background clip', { backgroundClip: 'content-box' }],
    ['a conflicting background origin', { backgroundOrigin: 'content-box' }],
    ['a second background layer', { background: `linear-gradient(red, blue), url(${URL}) 100% no-repeat` }],
    ['a different background URL', { background: `url(${OTHER_URL}) 100% no-repeat` }],
    ['an explicit invalid background override', { styleObj: { background: `url(${OTHER_URL})` } }],
  ];
  for (const [name, style] of changes) {
    const source = node({
      style: { ...node().style, ...style },
      props: { ...node().props, style: { ...node().props.style, ...style } },
    });
    if (style.styleObj) source.styleObj = style.styleObj;
    const converted = render(source);
    assert.equal(converted.style.background, style.styleObj?.background ?? style.background ?? node().style.background, name);
    assert.equal(converted.style.borderRadius, style.borderRadius, name);
  }
  for (const extra of [
    { backgroundSize: '100%' },
    { backgroundSize: 'cover' },
    { backgroundSize: 'contain' },
  ]) {
    const source = node({
      style: { ...node().style, ...extra, width: 600 },
      props: { ...node().props, style: { ...node().props.style, ...extra, width: 600 } },
    });
    keepsBitmap(render(source));
  }
});
