const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { compileRoundedShape } = require('../../src/core/source/rounded-shape.mts');
const {
  resolveGradientBorderShadowBackground,
} = require('../../src/core/conversion/rules/layout/gradient-border-shadow-background.mts');

const URL = 'https://assets.test/gradient-border-shadow.png';
const OTHER_URL = 'https://assets.test/other.png';
const QR_URL = 'https://assets.test/qr.png';
const FRAME = { x: 883, y: 436, width: 142, height: 142 };
const FILL = { r: 255, g: 255, b: 255, a: 1, value: 'rgba(255,255,255,1)' };
const STROKE_STOPS = [
  { position: 0, color: { r: 94, g: 149, b: 252, a: 1, value: 'rgba(94,149,252,1)' } },
  { position: 1, color: { r: 221, g: 230, b: 248, a: 1, value: 'rgba(221,230,248,1)' } },
];
const SHADOW = {
  type: '外阴影',
  isEnabled: true,
  opacity: 1,
  blendMode: 0,
  color: { r: 73, g: 138, b: 236, a: 0.66, value: 'rgba(73,138,236,0.66)' },
  blurRadius: 4,
  spread: 0,
  offsetX: 0,
  offsetY: 2,
};
const SHADOW_BOUNDS = { x: 879, y: 434, width: 150, height: 150 };

const vertex = (x, y, radius) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: radius,
});
const points = (radii = [8, 8, 8, 8]) => [
  vertex(0, 0, radii[0]),
  vertex(1, 0, radii[1]),
  vertex(1, 1, radii[2]),
  vertex(0, 1, radii[3]),
];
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
  position: '内边框',
  thickness: 1,
  blendMode: 0,
  noiseIntensity: 0,
  noiseIndex: 0,
  gradient: { type: 'linear', gradientType: 0, from: { x: 0.04466783255338669, y: 0.23319151997566223 }, to: { x: 0.5, y: 1 }, colorStops: STROKE_STOPS },
  ...over,
});
const shadow = (over = {}) => ({ ...SHADOW, color: { ...SHADOW.color }, ...over });
const shadowBounds = (frame, effect) => {
  const extent = effect.blurRadius + effect.spread;
  const x = Math.floor(Math.min(frame.x, frame.x + effect.offsetX - extent));
  const y = Math.floor(Math.min(frame.y, frame.y + effect.offsetY - extent));
  return {
    x,
    y,
    width: Math.ceil(Math.max(frame.x + frame.width, frame.x + frame.width + effect.offsetX + extent)) - x,
    height: Math.ceil(Math.max(frame.y + frame.height, frame.y + frame.height + effect.offsetY + extent)) - y,
  };
};

const group = (over = {}, frame = FRAME, effect = SHADOW) => {
  const bounds = shadowBounds(frame, effect);
  return {
    id: 'plate-group',
    type: 'layer-group',
    name: '二维码',
    isVisible: true,
    hasExportDDSImage: true,
    exportable: false,
    hasClippingMask: false,
    shouldBreakMaskChain: false,
    rotation: 0,
    isFlippedHorizontal: false,
    isFlippedVertical: false,
    opacity: 100,
    blendMode: 0,
    layers: [],
    layerOriginFrame: { ...frame },
    ddsOriginFrame: bounds,
    ddsImage: { imageUrl: URL, size: { width: bounds.width, height: bounds.height } },
    ...over,
  };
};
const mask = (over = {}, frame = FRAME) => ({
  id: 'plate-mask',
  parentID: 'plate-group',
  type: 'shape',
  ddsType: 'rectangle',
  isClosed: true,
  booleanOperation: -1,
  isVisible: true,
  exportable: false,
  hasClippingMask: true,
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
  shadow: [shadow()],
  points: points(),
  radius: [8],
  layerOriginFrame: { ...frame },
  ddsOriginFrame: { ...frame },
  ...over,
});
const sourceLayers = (groupOver = {}, maskOver = {}, frame = FRAME, effect = SHADOW) => {
  const g = group(groupOver, frame, effect);
  const m = mask(maskOver, frame);
  return { layers: [g, m], map: new Map([[g.id, [m]]]), group: g, mask: m };
};
const child = () => ({
  type: 'lanhuimage',
  layerId: 'qr',
  rowDims: { left: 898, top: 451, width: 112, height: 112 },
  style: { width: 112, height: 112, margin: '15px 0 0 15px' },
  props: { className: 'image_1', src: QR_URL, style: { width: 112, height: 112, margin: '15px 0 0 15px' } },
  data: { value: QR_URL },
  children: [],
});
const node = (over = {}, styleOver = {}, frame = FRAME) => {
  const bounds = shadowBounds(frame, SHADOW);
  const style = {
    zIndex: 11,
    position: 'static',
    left: frame.x,
    top: frame.y,
    width: frame.width,
    height: frame.height,
    background: `url(${URL}) ${bounds.x - frame.x}px ${bounds.y - frame.y}px no-repeat`,
    backgroundSize: `${bounds.width}px ${bounds.height}px`,
    display: 'flex',
    flexDirection: 'column',
    ...styleOver,
  };
  return {
    type: 'lanhublock',
    layerId: 'plate-group',
    rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
    style,
    props: { className: 'block_2', style: { ...style } },
    children: [child()],
    ...over,
  };
};
const render = (schema, layersOverride) => {
  const layers = layersOverride || sourceLayers();
  const imageData = normalizeImageData({ info: layers.layers });
  const index = buildLayerDataIndex({ info: layers.layers });
  return buildTreeData(schema, imageData, { layerDataIndex: index })[0];
};
const assertConverted = (converted, frame = FRAME, expectedRadius = '8px', borderWidth = 1) => {
  assert.equal(converted.style.background, undefined);
  assert.equal(converted.style.backgroundImage, undefined);
  assert.equal(converted.style.backgroundSize, undefined);
  assert.equal(converted.style.backgroundPosition, undefined);
  assert.equal(converted.style.backgroundRepeat, undefined);
  assert.equal(converted.style.position, 'relative');
  assert.equal(converted.style.isolation, 'isolate');
  assert.equal(converted.children[0].className, 'background-decoration_1');
  const decoration = converted.children[0];
  assert.equal(decoration.type, 'block');
  assert.equal(decoration.id, '');
  assert.equal(decoration.children.length, 0);
  assert.equal(decoration.style.position, 'absolute');
  assert.equal(decoration.style.left, 0);
  assert.equal(decoration.style.top, 0);
  assert.equal(decoration.style.width, frame.width);
  assert.equal(decoration.style.height, frame.height);
  assert.equal(decoration.style.zIndex, -1);
  assert.equal(decoration.style.pointerEvents, 'none');
  assert.equal(decoration.style.boxSizing, 'border-box');
  assert.equal(decoration.style.border, `${borderWidth}px solid transparent`);
  assert.equal(decoration.style.borderRadius, expectedRadius);
  assert.match(decoration.style.background, /linear-gradient\(/);
  assert.match(decoration.style.background, /border-box padding-box/);
  assert.match(decoration.style.background, /border-box border-box/);
  assert.match(decoration.style.boxShadow, /px/);
};
const childShape = (converted) =>
  converted?.children.map((child) => ({
    type: child.type,
    className: child.className,
    src: child.src,
    text: child.text,
    style: child.style,
  }));
const assertUnchangedFromBitmap = (converted, baseline, name) => {
  if (!baseline) {
    assert.equal(converted, baseline, name);
    return;
  }
  assert.deepEqual(converted.style, baseline.style, name);
  assert.deepEqual(childShape(converted), childShape(baseline), name);
};

test('a rounded solid plate with inside gradient stroke and blurred shadow becomes CSS decoration', () => {
  const layers = sourceLayers();
  const before = JSON.stringify(layers.layers);
  const source = node();
  const converted = render(source, layers);
  assertConverted(converted, FRAME, '8px');
  const decoration = converted.children[0];
  assert.equal(decoration.style.background, 'linear-gradient(rgba(255,255,255,1), rgba(255,255,255,1)) border-box padding-box, linear-gradient(149.298088deg, rgba(94,149,252,1) 16.295337%, rgba(221,230,248,1) 81.371532%) border-box border-box');
  assert.equal(decoration.style.boxShadow, '0px 2px 4px 0px rgba(73,138,236,0.66)');
  assert.deepEqual(decoration.style.margin, undefined);
  const qr = converted.children[1];
  assert.equal(qr.type, 'image');
  assert.equal(qr.src, QR_URL);
  assert.equal(qr.style.margin, '15px 0 0 15px');
  assert.equal(qr.style.width, 112);
  assert.equal(converted.style.width, 142);
  assert.equal(converted.style.height, 142);
  assert.equal(converted.style.zIndex, 11);
  assert.equal(converted.convertedFrom.sourceImage, URL);
  assert.equal(converted.convertedFrom.sourceStyle.background, source.props.style.background);
  assert.equal(JSON.stringify(layers.layers), before);
});

test('the same proof scales to other sizes, offsets, radii, stroke widths and shadows', () => {
  const frame = { x: 12, y: 30, width: 120, height: 64 };
  const effect = shadow({
    blurRadius: 5,
    spread: -1,
    offsetX: 3,
    offsetY: -2,
    color: { r: 10, g: 20, b: 30, a: 0.5 },
  });
  const customFill = fill({ color: { r: 240, g: 241, b: 242, a: 1 } });
  const layers = sourceLayers({}, {}, frame, effect);
  layers.layers[1].fills = [customFill];
  layers.layers[1].borders = [border({ thickness: 2 })];
  layers.layers[1].shadow = [effect];
  layers.layers[1].points = points([6, 6, 6, 6]);
  layers.layers[1].radius = [6];
  const bounds = shadowBounds(frame, effect);
  const style = {
    width: frame.width,
    height: frame.height,
    backgroundImage: `url(${URL})`,
    backgroundPosition: `${bounds.x - frame.x}px ${bounds.y - frame.y}px`,
    backgroundSize: 'auto',
    backgroundRepeat: 'no-repeat',
    display: 'flex',
  };
  const source = {
    type: 'lanhublock',
    layerId: 'plate-group',
    rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
    style,
    props: { className: 'block_2', style: { ...style } },
    children: [child()],
  };
  const converted = render(source, layers);
  assertConverted(converted, frame, '6px', 2);
  assert.equal(
    converted.children[0].style.background,
    'linear-gradient(rgba(240,241,242,1), rgba(240,241,242,1)) border-box padding-box, linear-gradient(131.929149deg, rgba(94,149,252,1) 10.572647%, rgba(221,230,248,1) 66.193891%) border-box border-box'
  );
  assert.equal(converted.children[0].style.border, '2px solid transparent');
  assert.equal(converted.children[0].style.boxShadow, '3px -2px 5px -1px rgba(10,20,30,0.5)');
  assert.equal(converted.children[0].style.width, frame.width);
  assert.equal(converted.children[0].style.height, frame.height);
});

test('equivalent background declarations are accepted', () => {
  const cases = [
    ['percentage position and shorthand size', {
      background: `url(${URL}) 50% 25% / 150px 150px no-repeat`,
      backgroundSize: undefined,
    }, 8],
    ['longhand edge offsets and repeat default', {
      background: undefined,
      backgroundImage: `url(${URL})`,
      backgroundPosition: 'left -4px top -2px',
      backgroundSize: '150px',
      backgroundRepeat: 'repeat',
    }, 8],
    ['declared radius equivalent to source corners', { borderRadius: '8px 8px 8px 8px' }, 8],
    ['explicit box sizing border-box', { boxSizing: 'border-box' }, 8],
  ];
  for (const [name, styleOver, radius] of cases) {
    const source = node({}, styleOver);
    const converted = render(source, sourceLayers());
    assertConverted(converted, FRAME, `${radius}px`);
    assert.equal(converted.convertedFrom.sourceImage, URL, name);
  }
});

test('source proofs reject non-group, non-plate and mismatched export shapes', () => {
  const cases = [
    ['direct shape instead of group export', () => {
      const layers = sourceLayers();
      return compileRoundedShape(layers.mask, layers.map);
    }],
    ['exportable group', () => {
      const layers = sourceLayers({ exportable: true });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['missing DDS export flag', () => {
      const layers = sourceLayers({ hasExportDDSImage: false });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['group with own fill', () => {
      const layers = sourceLayers({ fills: [fill()] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['group with visible second child', () => {
      const layers = sourceLayers();
      layers.map.get('plate-group').push({ id: 'extra', type: 'shape', isVisible: true });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['mask with extra visible child', () => {
      const layers = sourceLayers();
      layers.map.set('plate-mask', [{ id: 'extra', type: 'shape', isVisible: true }]);
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['mask rotation', () => {
      const layers = sourceLayers({}, { rotation: 90 });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['mask flip', () => {
      const layers = sourceLayers({}, { isFlippedHorizontal: true });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['mask opacity', () => {
      const layers = sourceLayers({}, { opacity: 50 });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['mask blur', () => {
      const layers = sourceLayers({}, { blur: { isEnabled: true, radius: 2 } });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['mask missing rectangle geometry', () => {
      const layers = sourceLayers({}, { points: points().slice(0, 3) });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['declared radius mismatch', () => {
      const layers = sourceLayers({}, { radius: [8, 8, 8, 4] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['radius sum exceeds box side', () => {
      const layers = sourceLayers({}, { points: points([500, 500, 0, 0]), radius: [500] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['missing fill', () => {
      const layers = sourceLayers({}, { fills: [] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['translucent fill', () => {
      const layers = sourceLayers({}, { fills: [fill({ color: { r: 255, g: 255, b: 255, a: 0.5 } })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['fill noise', () => {
      const layers = sourceLayers({}, { fills: [fill({ noiseIntensity: 1 })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['two fills', () => {
      const layers = sourceLayers({}, { fills: [fill(), fill()] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['missing border', () => {
      const layers = sourceLayers({}, { borders: [] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['solid border instead of gradient', () => {
      const layers = sourceLayers({}, { borders: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1, position: 'inside', thickness: 1, color: { r: 0, g: 0, b: 0, a: 1 } }] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['centered gradient border', () => {
      const layers = sourceLayers({}, { borders: [border({ position: 'center' })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['dashed border', () => {
      const layers = sourceLayers({}, { borderOptions: { dashPattern: [{ length: 4 }] } });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['zero-width border', () => {
      const layers = sourceLayers({}, { borders: [border({ thickness: 0 })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['border wider than half the short edge', () => {
      const layers = sourceLayers({}, { borders: [border({ thickness: 71 })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['radial gradient border', () => {
      const layers = sourceLayers({}, { borders: [border({ gradient: { ...border().gradient, type: 'radial' } })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['missing shadow', () => {
      const layers = sourceLayers({}, { shadow: [] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['inner shadow', () => {
      const layers = sourceLayers({}, { shadow: [shadow({ type: '内阴影' })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['sharp shadow', () => {
      const layers = sourceLayers({}, { shadow: [shadow({ blurRadius: 0 })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['positive shadow spread', () => {
      const layers = sourceLayers({}, { shadow: [shadow({ spread: 1 })] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['two shadows', () => {
      const layers = sourceLayers({}, { shadow: [shadow(), shadow()] });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['export frame not matching shadow bounds', () => {
      const layers = sourceLayers({ ddsOriginFrame: { x: 879, y: 434, width: 149, height: 150 }, ddsImage: { imageUrl: URL, size: { width: 149, height: 150 } } });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['DDS image size mismatch', () => {
      const layers = sourceLayers({ ddsImage: { imageUrl: URL, size: { width: 151, height: 150 } } });
      return compileRoundedShape(layers.group, layers.map);
    }],
    ['non-HTTPS export URL', () => {
      const layers = sourceLayers({ ddsImage: { imageUrl: 'http://assets.test/plate.png', size: { width: 150, height: 150 } } });
      return compileRoundedShape(layers.group, layers.map);
    }],
  ];
  for (const [name, run] of cases) {
    assert.equal(run(), null, name);
  }
});

test('node gates keep the original bitmap for independent paint, effects or conflicts', () => {
  const cases = [
    ['non-lanhublock node', (source) => { source.type = 'lanhuimage'; }],
    ['loop context', (source) => { source.loopType = true; source.loop = [{}, {}]; }],
    ['conditional context', (source) => { source.condition = 'item.visible'; }],
    ['explicit style override', (source) => { source.styleObj = { background: `url(${OTHER_URL})` }; }],
    ['props style override', (source) => { source.props.styleObj = { background: `url(${OTHER_URL})` }; }],
    ['different URL', (source) => { source.props.style.background = `url(${OTHER_URL}) -4px -2px no-repeat`; }],
    ['two background URLs', (source) => { source.props.style.background = `url(${URL}), url(${OTHER_URL})`; }],
    ['gradient layer under URL', (source) => { source.props.style.background = `linear-gradient(red, blue), url(${URL}) -4px -2px no-repeat`; }],
    ['background color', (source) => { source.props.style.backgroundColor = 'rgba(255,255,255,1)'; }],
    ['size 100% 100%', (source) => { source.props.style.backgroundSize = '100% 100%'; }],
    ['size 149px 150px', (source) => { source.props.style.backgroundSize = '149px 150px'; }],
    ['cover size', (source) => { source.props.style.backgroundSize = 'cover'; }],
    ['contain size', (source) => { source.props.style.backgroundSize = 'contain'; }],
    ['position 0 0', (source) => { source.props.style.background = `url(${URL}) 0 0 no-repeat`; }],
    ['position -4px -3px', (source) => { source.props.style.background = `url(${URL}) -4px -3px no-repeat`; }],
    ['space repeat', (source) => { source.props.style.background = `url(${URL}) -4px -2px space no-repeat`; }],
    ['round repeat', (source) => { source.props.style.background = `url(${URL}) -4px -2px round no-repeat`; }],
    ['border', (source) => { source.props.style.border = '1px solid rgba(0,0,0,1)'; }],
    ['box shadow', (source) => { source.props.style.boxShadow = '0 1px 2px rgba(0,0,0,1)'; }],
    ['transform', (source) => { source.props.style.transform = 'scale(1.1)'; }],
    ['filter', (source) => { source.props.style.filter = 'blur(1px)'; }],
    ['opacity', (source) => { source.props.style.opacity = 0.5; }],
    ['overflow hidden', (source) => { source.props.style.overflow = 'hidden'; }],
    ['background clip content-box', (source) => { source.props.style.backgroundClip = 'content-box'; }],
    ['background origin content-box', (source) => { source.props.style.backgroundOrigin = 'content-box'; }],
    ['background blend mode', (source) => { source.props.style.backgroundBlendMode = 'multiply'; }],
    ['mix blend mode', (source) => { source.props.style.mixBlendMode = 'multiply'; }],
    ['isolation conflict', (source) => { source.props.style.isolation = 'auto '; }],
    ['conflicting declared radius', (source) => { source.props.style.borderRadius = '4px'; }],
    ['radius longhand', (source) => { source.props.style.borderTopLeftRadius = '8px'; }],
    ['wrong width', (source) => { source.props.style.width = 143; }],
    ['wrong height', (source) => { source.props.style.height = 141; }],
    ['content-box with padding', (source) => { source.props.style.boxSizing = 'content-box'; source.props.style.padding = '1px'; }],
    ['mask', (source) => { source.props.style.mask = `url(${OTHER_URL})`; }],
    ['clip path', (source) => { source.props.style.clipPath = 'inset(0)'; }],
  ];
  for (const [name, mutate] of cases) {
    const source = node();
    mutate(source);
    source.style = { ...source.props.style };
    const converted = render(source, sourceLayers());
    const baseline = render(source, sourceLayers({}, { shadow: [] }));
    assertUnchangedFromBitmap(converted, baseline, name);
  }
});

test('gradient border shadow fact reads source getters without mutating the capture', () => {
  const layers = sourceLayers();
  const maskSource = layers.mask;
  const reads = [];
  const pointsValue = maskSource.points;
  const radiusValue = maskSource.radius;
  const fillsValue = maskSource.fills;
  const bordersValue = maskSource.borders;
  const shadowValue = maskSource.shadow;
  Object.defineProperties(maskSource, {
    hasClippingMask: { get() { reads.push('hasClippingMask'); return true; }, enumerable: true },
    clippingMaskMode: { get() { reads.push('clippingMaskMode'); return 0; }, enumerable: true },
    points: { get() { reads.push('points'); return pointsValue; }, enumerable: true },
    radius: { get() { reads.push('radius'); return radiusValue; }, enumerable: true },
    fills: { get() { reads.push('fills'); return fillsValue; }, enumerable: true },
    borders: { get() { reads.push('borders'); return bordersValue; }, enumerable: true },
    shadow: { get() { reads.push('shadow'); return shadowValue; }, enumerable: true },
  });
  const before = JSON.stringify({ ...maskSource, points: pointsValue, radius: radiusValue, fills: fillsValue, borders: bordersValue, shadow: shadowValue });
  const fact = compileRoundedShape(layers.group, layers.map);
  assert.equal(fact?.kind, 'gradientBorderShadow');
  assert.equal(fact.frame.width, FRAME.width);
  assert.ok(reads.includes('clippingMaskMode'));
  assert.ok(reads.includes('points'));
  assert.ok(reads.includes('radius'));
  assert.ok(reads.includes('fills'));
  assert.ok(reads.includes('borders'));
  assert.ok(reads.includes('shadow'));
  assert.ok(reads.indexOf('points') < reads.indexOf('radius'));
  assert.equal(JSON.stringify({ ...maskSource, points: pointsValue, radius: radiusValue, fills: fillsValue, borders: bordersValue, shadow: shadowValue }), before);
});
