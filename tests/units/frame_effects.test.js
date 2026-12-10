const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const build = (schema, layers) => buildTreeData(schema, null,
  { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

const outsetFrame = (overrides = {}) => ({
  enabled: true, present: true, showInDialog: true, style: 'outsetFrame', paintType: 'solidColor',
  mode: 'normal', opacity: { value: 100, units: 'percentUnit' }, size: 3,
  color: { red: 255, green: 255, blue: 255 }, overprint: false, ...overrides
});

const insetFrame = (overrides = {}) => ({
  enabled: true, present: true, showInDialog: true, style: 'insetFrame', paintType: 'gradientFill',
  mode: 'normal', opacity: { value: 100, units: 'percentUnit' }, size: 2,
  color: { red: 0, green: 0, blue: 0 },
  gradient: {
    colors: [
      { color: { red: 253, green: 49.9992, blue: 47.9993 }, location: 0 },
      { color: { red: 249, green: 97.0024, blue: 107.998 }, location: 4079 }
    ],
    transparency: [{ opacity: { value: 100 }, location: 0 }, { opacity: { value: 100 }, location: 4096 }]
  },
  ...overrides
});

const strokeTextSchema = (style = {}, text = '数量非常多时，<br/>聚合显示具体数值') => ({
  type: 'lanhutext',
  layerId: 15725,
  rowDims: { left: 919, top: 466, width: 104, height: 30 },
  props: {
    style: {
      width: 104, height: 30, color: 'rgba(211,49,63,1)', fontSize: 13,
      fontFamily: 'Microsoft YaHei', fontWeight: 700, lineHeight: 16, textAlign: 'center',
      WebkitTextStroke: '3px rgba(255,255,255,1)', overflowWrap: 'break-word', ...style
    }
  },
  data: { value: text },
  children: []
});

const strokeTextLayer = (frameFX = outsetFrame(), overrides = {}) => ({
  type: 'textLayer',
  id: 15725,
  _orgBounds: { top: 466, left: 919, bottom: 496, right: 1023 },
  textInfo: { text: '数量非常多时，\r聚合显示具体数值' },
  layerEffects: frameFX ? { frameFX } : undefined,
  ...overrides
});

test('an outset frame stroke widens the CSS text stroke and keeps the fill above it', () => {
  const node = build(strokeTextSchema(), [strokeTextLayer()]);
  // A centered 3px stroke paints half of the halo inside the glyph and erases the fill.
  assert.equal(node.style.WebkitTextStroke, '6px rgba(255,255,255,1)');
  assert.equal(node.style.paintOrder, 'stroke fill');
  assert.equal(node.style.color, 'rgba(211,49,63,1)');
});

test('outset text strokes require a proven opaque effective fill', () => {
  const blocked = [
    { color: 'transparent' },
    { color: 'rgba(211,49,63,0)' },
    { color: 'rgba(211,49,63,0.5)' },
    { color: '#d3313f80' },
    { color: '#f008' },
    { color: undefined },
    { color: 'var(--text-color)' },
    { WebkitTextFillColor: 'transparent' },
    { WebkitTextFillColor: 'rgba(211,49,63,0)' },
    { WebkitTextFillColor: 'rgba(211,49,63,0.5)' },
    { WebkitTextFillColor: '#d3313f00' },
    { WebkitTextFillColor: 'rgb(211 49 63 / 50%)' },
    { WebkitTextFillColor: 'currentColor', color: 'rgba(211,49,63,0)' }
  ];
  for (const style of blocked) {
    const node = build(strokeTextSchema(style), [strokeTextLayer()]);
    assert.equal(node.style.WebkitTextStroke, '3px rgba(255,255,255,1)', JSON.stringify(style));
    assert.equal(node.style.paintOrder, undefined, JSON.stringify(style));
  }
  for (const style of [
    { color: 'rgb(211,49,63)' },
    { color: '#d3313f' },
    { color: '#d3313fff' },
    { color: '#f00' },
    { color: '#f00F' },
    { WebkitTextFillColor: 'currentColor' },
    { WebkitTextFillColor: 'rgba(211,49,63,1)', color: 'transparent' }
  ]) {
    const node = build(strokeTextSchema(style), [strokeTextLayer()]);
    assert.equal(node.style.WebkitTextStroke, '6px rgba(255,255,255,1)', JSON.stringify(style));
    assert.equal(node.style.paintOrder, 'stroke fill');
  }
});

test('unproven or unfaithful text frame strokes keep the generated stroke', () => {
  const cases = [
    ['transparent gradient fill', strokeTextSchema({ WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }), strokeTextLayer()],
    ['inset frame', strokeTextSchema(), strokeTextLayer(outsetFrame({ style: 'insetFrame' }))],
    ['other size', strokeTextSchema(), strokeTextLayer(outsetFrame({ size: 4 }))],
    ['other color', strokeTextSchema(), strokeTextLayer(outsetFrame({ color: { red: 0, green: 0, blue: 0 } }))],
    ['effect off', strokeTextSchema(), strokeTextLayer(outsetFrame({ enabled: false }))],
    ['no source effects', strokeTextSchema(), strokeTextLayer(null)],
    ['other text', strokeTextSchema(), [strokeTextLayer({}, { textInfo: { text: '其他' } })][0]],
    ['dynamic style', { ...strokeTextSchema(), styleObj: { color: 'red' } }, strokeTextLayer()],
    ['half-transparent frame', strokeTextSchema(), strokeTextLayer(outsetFrame({ opacity: { value: 60 } }))]
  ];
  for (const [label, schema, layer] of cases) {
    assert.equal(build(schema, [layer]).style.WebkitTextStroke, '3px rgba(255,255,255,1)', label);
    assert.equal(build(schema, [layer]).style.paintOrder, undefined, label);
  }
  const ambiguous = build(strokeTextSchema(), [strokeTextLayer(),
    strokeTextLayer(outsetFrame({ size: 2 }))]);
  assert.equal(ambiguous.style.WebkitTextStroke, '3px rgba(255,255,255,1)');
});

const badgeSchema = () => ({
  type: 'lanhublock',
  layerId: 15724,
  rowDims: { left: 935, top: 502, width: 30, height: 30 },
  props: {
    style: {
      backgroundColor: 'rgba(15,24,18,0.700000)', borderRadius: '50%', width: 30, height: 30,
      border: '2px solid rgba(0,0,0,1)', display: 'flex', flexDirection: 'column',
      margin: '6px 0 0 16px'
    }
  },
  data: { value: '' },
  children: []
});

const badgeLayer = (frameFX = insetFrame(), overrides = {}) => ({
  type: 'shapeLayer',
  id: 15724,
  _orgBounds: { top: 502, left: 935, bottom: 532, right: 965 },
  strokeStyle: { strokeEnabled: false },
  layerEffects: { frameFX },
  ...overrides
});

test('an inset gradient frame repaints the default border with the ring color', () => {
  const node = build(badgeSchema(), [badgeLayer()]);
  // LaHu falls back to the frame's default color, which drops a red ring to black.
  assert.equal(node.style.border, '2px solid rgba(251,74,78,1)');
  assert.equal(node.style.borderRadius, '50%');
  assert.equal(node.style.width, 30);
});

test('unproven frame borders keep the generated border', () => {
  const cases = [
    ['solid frame', badgeLayer(insetFrame({ paintType: 'solidColor' }))],
    ['outset frame', badgeLayer(insetFrame({ style: 'outsetFrame' }))],
    ['other size', badgeLayer(insetFrame({ size: 3 }))],
    ['proven stroke', badgeLayer(insetFrame(), { strokeStyle: { strokeEnabled: true } })],
    ['translucent gradient', badgeLayer(insetFrame({ gradient: { ...insetFrame().gradient,
      transparency: [{ opacity: { value: 50 }, location: 0 }, { opacity: { value: 100 }, location: 4096 }] } }))],
    ['no effects', badgeLayer(null)]
  ];
  for (const [label, layer] of cases) {
    assert.equal(build(badgeSchema(), [layer]).style.border, '2px solid rgba(0,0,0,1)', label);
  }
  const explicit = badgeSchema();
  explicit.props.style.border = '2px solid rgba(255,255,255,1)';
  assert.equal(build(explicit, [badgeLayer()]).style.border, '2px solid rgba(255,255,255,1)');
  const sided = badgeSchema();
  sided.props.style.borderTopWidth = 2;
  assert.equal(build(sided, [badgeLayer()]).style.border, '2px solid rgba(0,0,0,1)');
  assert.equal(build(badgeSchema(), [badgeLayer(), badgeLayer(insetFrame({ size: 1 }))]).style.border,
    '2px solid rgba(0,0,0,1)');
});

test('frame effects are compiled from raw layers without touching the source', () => {
  const layer = badgeLayer();
  const before = JSON.stringify(layer);
  const index = buildLayerDataIndex({ info: [layer] });
  assert.deepEqual(index.frameEffects, [{
    bounds: layer._orgBounds, size: 2, color: [0, 0, 0], average: [251, 74, 78]
  }]);
  assert.equal(JSON.stringify(layer), before);
  // The container keeps the source bounds view by reference, not a typed copy.
  assert.equal(index.frameEffects[0].bounds, layer._orgBounds);
  assert.equal(buildLayerDataIndex({ info: [badgeLayer(insetFrame({ paintType: 'solidColor' }))] })?.frameEffects,
    undefined);
});