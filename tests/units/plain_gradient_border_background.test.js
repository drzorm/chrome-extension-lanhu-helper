const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const {
  resolvePlainGradientBorderBackground,
} = require('../../src/core/conversion/rules/layout/plain-gradient-border-background.mts');

const URL = 'https://assets.test/plain-gradient-border.png';
const FRAME = { x: 16, y: 808, width: 343, height: 38 };
const FILL = { r: 241, g: 245, b: 255, a: 1, value: 'rgba(241,245,255,1)' };
const STOP_A = { r: 76, g: 145, b: 255, a: 1, value: 'rgba(76,145,255,1)' };
const STOP_B = { r: 151, g: 131, b: 255, a: 1, value: 'rgba(151,131,255,1)' };
const STROKE = 'linear-gradient(96.408282deg, rgba(76,145,255,1) 0%, rgba(151,131,255,1) 98.65698%)';

const vertex = (x, y, radius) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: radius,
});
const points = (radii = [4, 4, 4, 4]) => [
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
  gradient: {
    type: 'linear',
    gradientType: 0,
    from: { x: 0, y: 0 },
    to: { x: 0.986402690410614, y: 1 },
    colorStops: [
      { position: 0, color: { ...STOP_A } },
      { position: 1, color: { ...STOP_B } },
    ],
  },
  ...over,
});
const layer = (over = {}, frame = FRAME) => ({
  id: 'panel',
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
  layerOriginFrame: { ...frame },
  ddsOriginFrame: { ...frame },
  ddsImage: { imageUrl: URL, size: { width: frame.width, height: frame.height } },
  ...over,
});
const style = (over = {}) => ({
  backgroundColor: 'rgba(241,245,255,1.000000)',
  borderRadius: '4px',
  width: 343,
  border: '1px solid ',
  alignSelf: 'center',
  marginTop: 16,
  flexDirection: 'row',
  display: 'flex',
  justifyContent: 'space-between',
  padding: '6px 11px 6px 11px',
  boxSizing: 'border-box',
  ...over,
});
const box = (frame = FRAME) => ({ left: frame.x, top: frame.y, width: frame.width, height: frame.height });
const schema = (styleOver = {}) => ({
  type: 'lanhublock',
  layerId: 'panel',
  rowDims: box(),
  props: { className: 'group_8', style: style(styleOver) },
});
const render = (sourceLayer = layer(), sourceSchema = schema()) => {
  const data = { info: [sourceLayer] };
  const index = buildLayerDataIndex(data);
  const node = buildTreeData(sourceSchema, normalizeImageData(data), { layerDataIndex: index })[0];
  return { index, node };
};
const fact = (over = {}) => ({
  kind: 'gradientBorder',
  layer: layer(),
  image: URL,
  fill: 'rgba(241,245,255,1)',
  stroke: STROKE,
  thickness: 1,
  radii: [4, 4, 4, 4],
  borderRadius: '4px',
  ...over,
});
const indexOf = (entry = fact()) => ({ 'shape:panel': entry });
const node = (over = {}) => ({
  type: 'lanhublock',
  layerId: 'panel',
  rowDims: box(),
  ...over,
});
const resolvedStyle = (over = {}) => ({
  width: 343,
  border: '1px solid transparent',
  borderRadius: '4px',
  backgroundColor: 'rgba(241,245,255,1.000000)',
  padding: '6px 11px 6px 11px',
  boxSizing: 'border-box',
  ...over,
});

test('a plain background shape with an inside gradient border becomes stacked CSS backgrounds', () => {
  const source = layer();
  const before = JSON.stringify(source);
  const { index, node: converted } = render(source);
  assert.equal(index['shape:panel'].kind, 'gradientBorder');
  assert.equal(index['shape:panel'].image, URL);
  assert.equal(index['shape:panel'].fill, 'rgba(241,245,255,1)');
  assert.match(index['shape:panel'].stroke, /^linear-gradient\(/);
  assert.equal(converted.type, 'block');
  assert.equal(converted.style.backgroundColor, undefined);
  assert.equal(converted.style.border, '1px solid transparent');
  assert.equal(converted.style.borderRadius, '4px');
  assert.equal(converted.style.width, 343);
  assert.equal(converted.style.padding, '6px 11px 6px 11px');
  assert.equal(converted.style.boxSizing, 'border-box');
  assert.match(
    converted.style.background,
    /^linear-gradient\(rgba\(241,245,255,1\), rgba\(241,245,255,1\)\) border-box padding-box, linear-gradient\(/
  );
  assert.ok(converted.style.background.endsWith('border-box border-box'));
  assert.ok(converted.style.background.includes('rgba(76,145,255,1)'));
  assert.ok(converted.style.background.includes('rgba(151,131,255,1)'));
  assert.equal(converted.convertedFrom.sourceImage, URL);
  assert.equal(converted.convertedFrom.sourceStyle.backgroundColor, 'rgba(241,245,255,1.000000)');
  assert.equal(JSON.stringify(source), before);
});

test('source proof scales to other sizes, proportions and per-corner radii', () => {
  const frame = { x: 8, y: 324, width: 360, height: 208 };
  const source = layer({ points: points([2, 4, 8, 6]), radius: [2, 4, 8, 6] }, frame);
  const index = buildLayerDataIndex({ info: [source] });
  const fact = index['shape:panel'];
  assert.equal(fact.kind, 'gradientBorder');
  assert.equal(fact.thickness, 1);
  assert.deepEqual(fact.radii, [2, 4, 8, 6]);
  assert.equal(fact.borderRadius, '2px 4px 8px 6px');
  const small = layer({ id: 'other' }, { x: 0, y: 0, width: 120, height: 40 });
  const smallFact = buildLayerDataIndex({ info: [small] })['shape:other'];
  assert.equal(smallFact.kind, 'gradientBorder');
  assert.notEqual(smallFact.stroke, fact.stroke);
  const converted = buildTreeData(
    {
      type: 'lanhublock',
      layerId: 'panel',
      rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
      props: {
        style: style({
          width: frame.width,
          height: frame.height,
          borderRadius: '2px 4px 8px 6px',
        }),
      },
    },
    normalizeImageData({ info: [source] }),
    { layerDataIndex: index }
  )[0];
  assert.ok(converted.style.background.includes(fact.stroke));
  assert.equal(converted.style.borderRadius, '2px 4px 8px 6px');
});

test('equivalent transparent border colors, colors and explicit default background declarations convert', () => {
  const styles = [
    {
      backgroundColor: '#f1f5ff',
      border: '1.00px solid rgba(0, 0, 0, 0)',
      borderRadius: '4px 4px 4px 4px',
      background: 'none',
      backgroundImage: 'none',
      backgroundSize: 'auto auto',
      backgroundPosition: '0% 0%',
      backgroundRepeat: 'repeat repeat',
      backgroundBlendMode: 'normal',
      backgroundAttachment: 'scroll',
      backgroundClip: 'border-box',
      backgroundOrigin: 'padding-box',
      borderBottom: 'none',
      opacity: 1,
      mixBlendMode: 'normal',
      isolation: 'auto',
      clip: 'auto',
    },
    {
      backgroundColor: 'rgb(241, 245, 255)',
      border: '1px solid #0000',
      borderRadius: '4px',
    },
  ];
  for (const styleOver of styles) {
    const converted = resolvePlainGradientBorderBackground(
      node(),
      indexOf(),
      resolvedStyle(styleOver),
      resolvedStyle(styleOver)
    );
    assert.ok(converted);
    assert.equal(
      converted.style.background,
      'linear-gradient(rgba(241,245,255,1), rgba(241,245,255,1)) border-box padding-box, linear-gradient(96.408282deg, rgba(76,145,255,1) 0%, rgba(151,131,255,1) 98.65698%) border-box border-box'
    );
    assert.equal(converted.style.backgroundColor, undefined);
    assert.equal(converted.style.backgroundImage, undefined);
    assert.equal(converted.style.backgroundSize, undefined);
    assert.equal(converted.style.border, styleOver.border, 'resolved border remains untouched');
  }
  const autoRadius = resolvePlainGradientBorderBackground(
    node(),
    indexOf(),
    resolvedStyle({ borderRadius: undefined }),
    resolvedStyle({ borderRadius: undefined })
  );
  assert.equal(autoRadius.style.borderRadius, '4px');
});

test('geometry, color, border and dynamic-style mismatches keep the original paint', () => {
  const rejected = [
    ['background url', { style: resolvedStyle({ background: `url(${URL}) 100% 100%` }) }],
    ['background gradient', { style: resolvedStyle({ background: 'linear-gradient(red, blue)' }) }],
    ['background image', { style: resolvedStyle({ backgroundImage: `url(${URL})` }) }],
    ['background size', { style: resolvedStyle({ backgroundSize: '50% 50%' }) }],
    ['fill mismatch', { style: resolvedStyle({ backgroundColor: 'rgba(241,245,254,1)' }) }],
    ['fill missing', { style: resolvedStyle({ backgroundColor: undefined }) }],
    ['border width mismatch', { style: resolvedStyle({ border: '2px solid transparent' }) }],
    ['visible border', { style: resolvedStyle({ border: '1px solid rgba(0,0,0,1)' }) }],
    ['border missing', { style: resolvedStyle({ border: undefined }) }],
    ['radius mismatch', { style: resolvedStyle({ borderRadius: '3px' }) }],
    ['radius longhand', { style: resolvedStyle({ borderTopLeftRadius: '4px' }) }],
    ['visible side border', { style: resolvedStyle({ borderTop: '1px solid red' }) }],
    ['opacity', { style: resolvedStyle({ opacity: 0.5 }) }],
    ['transform', { style: resolvedStyle({ transform: 'scale(1.1)' }) }],
    ['filter', { style: resolvedStyle({ filter: 'blur(1px)' }) }],
    ['box shadow', { style: resolvedStyle({ boxShadow: '0 0 1px black' }) }],
    ['clip path', { style: resolvedStyle({ clipPath: 'circle(50%)' }) }],
    ['loop', { node: node({ loopType: true }) }],
    ['condition', { node: node({ condition: true }) }],
    ['style object', { node: node({ styleObj: { width: 1 } }) }],
    ['prop style object', { node: node({ props: { styleObj: { width: 1 } } }) }],
    ['other type', { node: node({ type: 'lanhuimage' }) }],
    ['other layer id', { node: node({ layerId: 'other' }) }],
    ['rowDims mismatch', { node: node({ rowDims: { left: 16, top: 808, width: 342, height: 38 } }) }],
    ['rowDims missing', { node: node({ rowDims: undefined }) }],
    ['style width mismatch', { style: resolvedStyle({ width: 342 }) }],
    ['missing fact', { index: {} }],
    ['gradient fact', { entry: fact({ kind: 'gradient' }) }],
    ['gradient border shadow fact', { entry: fact({ kind: 'gradientBorderShadow' }) }],
    ['null fact', { entry: null }],
  ];
  for (const [name, { node: sourceNode = node(), index = indexOf(), entry, style: styleValue = resolvedStyle() }] of rejected) {
    const facts = entry === undefined ? index : { 'shape:panel': entry };
    assert.equal(
      resolvePlainGradientBorderBackground(sourceNode, facts, styleValue, styleValue),
      null,
      name
    );
  }
});

test('source proof rejects masks, effects, transforms, bad strokes and incomplete geometry', () => {
  const rejected = [
    ['clipping mask', { hasClippingMask: true }],
    ['shadow', { shadow: [{ type: '外阴影', isEnabled: true }] }],
    ['rotation', { rotation: 180 }],
    ['flip', { isFlippedHorizontal: true }],
    ['fill opacity', { fills: [fill({ opacity: 0.5 })] }],
    ['fill alpha', { fills: [{ ...fill(), color: { ...FILL, a: 0.5 } }] }],
    ['fill noise', { fills: [fill({ noiseIntensity: 1 })] }],
    ['border noise', { borders: [border({ noiseIndex: 1 })] }],
    ['radial border', { borders: [border({ gradient: { ...border().gradient, type: 'radial' } })] }],
    ['centered border', { borders: [border({ position: '中心边框' })] }],
    ['outside border', { borders: [border({ position: '外边框' })] }],
    ['zero thickness', { borders: [border({ thickness: 0 })] }],
    ['half thickness', { borders: [border({ thickness: 19 })] }],
    ['dash border', { borderOptions: { dashPattern: [{ length: 1 }] } }],
    ['export size', { ddsImage: { imageUrl: URL, size: { width: 342, height: 38 } } }],
    ['export frame', { ddsOriginFrame: { ...FRAME, width: 344 } }],
    ['missing image', { ddsImage: { imageUrl: '', size: { width: 343, height: 38 } } }],
    ['children', { layers: [{ id: 'child' }] }],
    ['declared radius', { radius: [3] }],
    ['bad points', { points: points().slice(0, 3) }],
  ];
  for (const [name, over] of rejected) {
    const index = buildLayerDataIndex({ info: [layer(over)] });
    const entry = index?.['shape:panel'];
    assert.ok(!entry || entry.kind !== 'gradientBorder', name);
  }
  const solid = buildLayerDataIndex({ info: [layer({ borders: [border({ type: 'color', fillType: 0, color: { ...STOP_A } })] })] });
  assert.notEqual(solid['shape:panel']?.kind, 'gradientBorder');
  const gradientFill = buildLayerDataIndex({
    info: [
      layer({
        fills: [
          fill({
            type: 'gradient',
            fillType: 1,
            gradient: {
              type: 'linear',
              gradientType: 0,
              from: { x: 0, y: 0 },
              to: { x: 0, y: 1 },
              colorStops: [
                { position: 0, color: { ...STOP_A } },
                { position: 1, color: { ...STOP_B } },
              ],
            },
          }),
        ],
      }),
    ],
  });
  assert.notEqual(gradientFill['shape:panel']?.kind, 'gradientBorder');
});
