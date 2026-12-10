const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const CYAN_STOPS = `linear-gradient(180deg, rgba(239,254,245,1.000000) 0,
  rgba(239,254,245,1.000000) 0, rgba(47,252,254,1.000000) 100.000000%,
  rgba(47,252,254,1.000000) 100.000000%)`.replace(/\s+/g, ' ');

const layerEffects = () => ({
  gradientFill: {
    enabled: true, type: 'linear', align: true, reverse: false,
    angle: { value: 90, units: 'angleUnit' },
    scale: { value: 100, units: 'percentUnit' },
    offset: { horizontal: { value: 0, units: 'percentUnit' }, vertical: { value: 0, units: 'percentUnit' } },
    gradient: {
      colors: [
        { color: { red: 239.054, green: 253.996, blue: 244.681 }, location: 0 },
        { color: { red: 46.8171, green: 251.572, blue: 254 }, location: 4096 }
      ],
      transparency: [{ opacity: { value: 100 }, location: 0 }, { opacity: { value: 100 }, location: 4096 }]
    }
  },
  dropShadow: { enabled: true, mode: 'multiply', color: { red: 0, green: 21.0036, blue: 25.9996 },
    opacity: { value: 70 }, localLightingAngle: { value: 90, units: 'angleUnit' },
    distance: 3, blur: 5, chokeMatte: 0 },
  outerGlow: { enabled: true, mode: 'screen', color: { red: 30.2724, green: 249, blue: 225.833 },
    opacity: { value: 29 }, blur: 7, chokeMatte: 0 }
});

const textLayer = (id, bounds, text, effects = layerEffects()) => ({
  id, type: 'textLayer', _orgBounds: bounds, textInfo: { text }, layerEffects: effects
});

const gradientText = (overrides = {}) => ({
  type: 'lanhutext',
  layerId: 9,
  rowDims: { left: 64, top: 114, width: 191, height: 24 },
  props: {
    style: {
      width: 191, height: 24, whiteSpace: 'nowrap', lineHeight: 46.5, fontSize: 24,
      WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
      textShadow: '0px 3px 5px rgba(0,21,26,0.700000)',
      backgroundImage: CYAN_STOPS
    }
  },
  data: { value: '管理制度建立情况' },
  ...overrides
});

const build = (schema, layers) => buildTreeData(schema, null,
  { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

test('source gradient angle, glow and line box fix a reversed vertical gradient text layer', () => {
  const schema = gradientText();
  const layers = [textLayer(9, { top: 114, left: 64, bottom: 138, right: 255 }, '管理制度建立情况')];
  const before = JSON.stringify({ schema, layers });
  const node = build(schema, layers);
  assert.match(node.style.backgroundImage, /^linear-gradient\(0deg,/);
  // The dark drop shadow and the source outer glow stay behind the gradient fill.
  assert.equal(node.style.filter, 'drop-shadow(0px 0px 7px rgba(30,249,226,0.29)) '
    + 'drop-shadow(0px 3px 5px rgba(0,21,26,0.7))');
  assert.equal(node.style.textShadow, undefined);
  // A line box taller than the declared box would leave the glyph parts unpainted.
  assert.equal(node.style.lineHeight, 24);
  assert.equal(node.style.height, 24);
  assert.equal(node.text, '管理制度建立情况');
  assert.equal(JSON.stringify({ schema, layers }), before);
});

test('a reversed source gradient keeps the generated vertical direction', () => {
  const effects = layerEffects();
  effects.gradientFill.reverse = true;
  const schema = gradientText();
  const layers = [textLayer(9, { top: 114, left: 64, bottom: 138, right: 255 }, '管理制度建立情况', effects)];
  const node = build(schema, layers);
  assert.match(node.style.backgroundImage, /^linear-gradient\(180deg,/);
  assert.ok(node.style.filter);
});

test('unproven gradient, shadow or glow data leaves the generated paint untouched', () => {
  const cases = [
    layer => { layer.layerEffects = undefined; },
    layer => { layer.layerEffects.gradientFill.enabled = false; },
    layer => { layer.layerEffects.gradientFill.align = false; },
    layer => { layer.textInfo.text = 'other'; },
    layer => { layer.layerEffects.gradientFill.gradient.colors[1].color.blue = 0; },
    layer => { layer._orgBounds = { top: 1, left: 2, bottom: 3, right: 4 }; }
  ];
  for (const mutate of cases) {
    const schema = gradientText();
    const layer = textLayer(9, { top: 114, left: 64, bottom: 138, right: 255 }, '管理制度建立情况');
    mutate(layer);
    const node = build(schema, [layer]);
    assert.match(node.style.backgroundImage, /^linear-gradient\(180deg,/, mutate.toString());
    assert.equal(node.style.filter, undefined, mutate.toString());
  }
  // A generated shadow that does not match the source drop shadow must not be replaced
  // by a filter, and an unsupported glow blocks the reordering as well.
  const conflicting = textLayer(9, { top: 114, left: 64, bottom: 138, right: 255 }, '管理制度建立情况');
  conflicting.layerEffects.dropShadow.distance = 4;
  const blocked = build(gradientText(), [conflicting]);
  assert.equal(blocked.style.filter, undefined);
  assert.equal(blocked.style.textShadow, '0px 3px 5px rgba(0,21,26,0.700000)');
  const choked = textLayer(9, { top: 114, left: 64, bottom: 138, right: 255 }, '管理制度建立情况');
  choked.layerEffects.outerGlow.chokeMatte = 3;
  const chokedNode = build(gradientText(), [choked]);
  assert.equal(chokedNode.style.filter, undefined);
  assert.match(chokedNode.style.backgroundImage, /^linear-gradient\(0deg,/);
  // Objects are plain data: no source layer is mutated by the conversion.
  assert.equal(choked.layerEffects.outerGlow.chokeMatte, 3);
});

test('text effect container keeps bounds identity, serialized dedupe and equal aliases', () => {
  const bounds = { top: 114, left: 64, bottom: 138, right: 255 };
  const layer = textLayer(9, bounds, '管理制度建立情况');
  const equal = textLayer(10, bounds, '管理制度建立情况');
  const index = buildLayerDataIndex({ info: [layer, equal] });
  assert.equal(index.textEffects.length, 1);
  assert.equal(index.textEffects[0].bounds, bounds);
  const other = layerEffects();
  other.gradientFill.reverse = true;
  const conflicting = buildLayerDataIndex({ info: [layer, textLayer(11, bounds, '管理制度建立情况', other)] });
  assert.equal(conflicting.textEffects.length, 2);
  assert.deepEqual(conflicting.textEffects.map(entry => entry.bounds), [bounds, bounds]);
});

test('ambiguous or unrelated source text layers never change the paint', () => {
  const bounds = { top: 114, left: 64, bottom: 138, right: 255 };
  const other = layerEffects();
  other.gradientFill.reverse = true;
  const ambiguous = build(gradientText(), [
    textLayer(9, bounds, '管理制度建立情况'),
    textLayer(10, bounds, '管理制度建立情况', other)
  ]);
  assert.match(ambiguous.style.backgroundImage, /^linear-gradient\(180deg,/);
  assert.equal(ambiguous.style.filter, undefined);

  const unrelated = build(gradientText(), [
    textLayer(9, { top: 0, left: 0, bottom: 24, right: 191 }, '管理制度建立情况')
  ]);
  assert.match(unrelated.style.backgroundImage, /^linear-gradient\(180deg,/);
  assert.equal(unrelated.style.filter, undefined);
});

test('single-line gradient text keeps its line box, multi-line text and breaks are untouched', () => {
  const bounds = { top: 114, left: 64, bottom: 138, right: 255 };
  const layers = [textLayer(9, bounds, '管理制度建立情况')];
  for (const mutate of [
    node => { node.props.style.whiteSpace = 'normal'; },
    node => { node.data.value = '管理制度<br/>建立情况'; }
  ]) {
    const schema = gradientText();
    mutate(schema);
    const node = build(schema, layers);
    assert.equal(node.style.lineHeight, 46.5, mutate.toString());
    assert.match(node.style.backgroundImage, /^linear-gradient\(0deg,/, mutate.toString());
  }
});

test('same box and line box pairs share the clamp without touching other rows', () => {
  const bounds = { top: 114, left: 64, bottom: 138, right: 255 };
  const row = (children) => ({
    type: 'lanhublock',
    props: { style: { display: 'flex', flexDirection: 'row', width: 500, height: 24 } },
    children
  });
  const label = (left, text, style = {}) => ({
    type: 'lanhutext',
    rowDims: { left, top: 42, width: 83, height: 20 },
    props: { style: { width: 83, height: 20, whiteSpace: 'nowrap', lineHeight: 46.5212,
      fontSize: 20, color: 'rgba(98,142,170,1)', ...style } },
    data: { value: text }
  });
  const active = label(1471, '特殊作业', {
    WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
    backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,1.000000) 0, rgba(255,255,255,1.000000) 0, rgba(253,255,91,1.000000) 100.000000%, rgba(253,255,91,1.000000) 100.000000%)'
  });
  active.layerId = 11;
  active.rowDims = { left: 1471, top: 42, width: 83, height: 20 };
  const schema = row([label(846, '基础信息'), active, label(1400, '普通标签', { lineHeight: 18 })]);
  const effects = layerEffects();
  effects.gradientFill.reverse = true;
  effects.gradientFill.gradient.colors[0].color = { red: 255, green: 255, blue: 255 };
  effects.gradientFill.gradient.colors[1].color = { red: 253, green: 255, blue: 91 };
  const layers = [textLayer(11, { top: 42, left: 1471, bottom: 62, right: 1554 }, '特殊作业', effects)];
  const node = build(schema, layers);
  assert.deepEqual(node.children.map((child) => child.style.lineHeight), [20, 20, 18]);
  assert.match(node.children[1].style.backgroundImage, /^linear-gradient\(180deg,/);
});

test('tight line boxes only follow gradient siblings in a proven non-wrapping row', () => {
  const label = (gradient = false, top = 10) => ({
    type: 'lanhutext', data: { value: '标签' },
    rowDims: { left: gradient ? 100 : 0, top, width: 80, height: 24 },
    props: { style: { width: 80, height: 24, fontSize: 20, lineHeight: 28, whiteSpace: 'nowrap',
      ...(gradient ? { WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
        backgroundImage: CYAN_STOPS } : {}) } }
  });
  const row = (children, style = {}) => ({ type: 'lanhublock',
    props: { style: { display: 'flex', flexDirection: 'row', ...style } }, children });
  const unrelated = build(row([label()]), []);
  assert.equal(unrelated.children[0].style.lineHeight, 28);
  const sameRow = build(row([label(), label(true)]), []);
  assert.deepEqual(sameRow.children.map(child => child.style.lineHeight), [24, 24]);
  const separate = build(row([row([label()]), row([label(true)])]), []);
  assert.equal(separate.children[0].children[0].style.lineHeight, 28);
  assert.equal(separate.children[1].children[0].style.lineHeight, 24);
  for (const schema of [
    row([label(), label(true, 50)]),
    row([label(), label(true)], { flexWrap: 'wrap' }),
    row([label(), label(true)], { flexDirection: 'column' })
  ]) {
    const node = build(schema, []);
    assert.deepEqual(node.children.map(child => child.style.lineHeight), [28, 24]);
  }
  const unknown = label();
  delete unknown.rowDims;
  assert.equal(build(row([unknown, label(true)]), []).children[0].style.lineHeight, 28);
  const positioned = label();
  positioned.props.style.position = 'absolute';
  assert.equal(build(row([positioned, label(true)]), []).children[0].style.lineHeight, 28);
});

test('stacked one-glyph-per-line CJK text takes the pitch that fits its box', () => {
  const stacked = (overrides = {}) => ({
    type: 'lanhutext',
    rowDims: { left: 568, top: 240, width: 23, height: 87 },
    props: { style: { width: 23, height: 87, fontSize: 22, lineHeight: 36, textAlign: 'center',
      color: 'rgba(151,206,255,1)', ...overrides } },
    data: { value: '图层管理' }
  });
  // Source leading 36 in an 87px box pushed the fourth glyph out of the strip.
  assert.equal(build(stacked(), []).style.lineHeight, 21.75);
  // Wrapping/horizontal boxes, non-CJK content, nowrap and implausible pitches are kept.
  assert.equal(build(stacked({ width: 200 }), []).style.lineHeight, 36);
  assert.equal(build(stacked({ whiteSpace: 'nowrap' }), []).style.lineHeight, 36);
  assert.equal(build(stacked({ height: 240 }), []).style.lineHeight, 36);
  const latin = stacked();
  latin.data.value = 'ABCD';
  assert.equal(build(latin, []).style.lineHeight, 36);
  const mixed = stacked();
  mixed.data.value = '图层 A';
  assert.equal(build(mixed, []).style.lineHeight, 36);
});

test('a single-line box taller than its text clamps the line box that pushed the text down', () => {
  const timestamp = (overrides = {}) => ({
    type: 'lanhutext',
    rowDims: { left: 276, top: 124, width: 174, height: 14 },
    props: { style: { width: 174, height: 14, whiteSpace: 'nowrap', lineHeight: 50, fontSize: 14,
      color: 'rgba(151,206,255,1)', margin: '-2px 0 0 240px', ...overrides } },
    data: { value: '数据更新于2025.4.22 14:22' }
  });
  // The timestamp shares the title row; a 50px line box in a 14px box pushed it 18px down.
  assert.equal(build(timestamp(), []).style.lineHeight, 14);
  // Multi-line and explicitly broken text keep the source line spacing.
  assert.equal(build(timestamp({ whiteSpace: 'normal' }), []).style.lineHeight, 50);
  const broken = timestamp();
  broken.data.value = '数据更新于<br/>2025.4.22';
  assert.equal(build(broken, []).style.lineHeight, 50);
  // A leading more than half an em taller than the box drops the glyph by half of it.
  assert.equal(build(timestamp({ height: 17, lineHeight: 36, fontSize: 16 }), []).style.lineHeight, 17);
  // Tight single-line leadings and leadings within half an em stay as generated.
  assert.equal(build(timestamp({ lineHeight: 8 }), []).style.lineHeight, 8);
  assert.equal(build(timestamp({ height: 17, lineHeight: 24, fontSize: 16 }), []).style.lineHeight, 24);
});
// LaHu turns a PS gradient fill into the text fill: the effect stops stay, the blend
// mode is gone and the effect opacity becomes the stop alpha, so an overlay fill paints
// as its own dark placeholder instead of tinting the source text color.
const overlayGold = (overrides = {}) => ({
  type: 'lanhutext',
  layerId: 6544,
  rowDims: { left: 1515, top: 710, width: 25, height: 19 },
  props: {
    style: {
      width: 25, height: 19, whiteSpace: 'nowrap', lineHeight: 19, fontSize: 24, fontWeight: 700,
      color: 'rgba(250,177,11,1)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
      backgroundImage: 'linear-gradient(180deg, rgba(3,0,0,0.290000) 0, rgba(3,0,0,0.290000) 0, '
        + 'rgba(255,255,255,0.290000) 100.000000%, rgba(255,255,255,0.290000) 100.000000%)'
    }
  },
  data: { value: '18' },
  ...overrides
});

const overlayTextLayer = (overrides = {}) => ({
  id: 6544, type: 'textLayer',
  _orgBounds: { top: 710, left: 1515, bottom: 729, right: 1540 },
  textInfo: { text: '18', color: { r: 249.997, g: 177.001, b: 11.0033 } },
  layerEffects: {
    gradientFill: {
      enabled: true, present: true, mode: 'overlay', opacity: { value: 29, units: 'percentUnit' },
      gradient: {
        name: '黑, 白渐变', gradientForm: 'customStops',
        colors: [
          { color: { red: 3.47737, green: 0, blue: 0.0787217 }, type: 'userStop', location: 0 },
          { color: { red: 255, green: 255, blue: 255 }, type: 'userStop', location: 4096 }
        ],
        transparency: [{ opacity: { value: 100 }, location: 0 }, { opacity: { value: 100 }, location: 4096 }]
      },
      angle: { value: 90, units: 'angleUnit' }, type: 'linear', reverse: false, align: true,
      scale: { value: 100, units: 'percentUnit' },
      offset: { horizontal: { value: 0, units: 'percentUnit' }, vertical: { value: 0, units: 'percentUnit' } }
    }
  },
  ...overrides
});

test('a source overlay gradient fill composites onto the text fill color', () => {
  const node = build(overlayGold(), [overlayTextLayer()]);
  // Overlay is linear in the stop color, so the composited ramp keeps the source stops.
  assert.equal(node.style.backgroundImage, 'linear-gradient(0deg, rgba(249,154,8,1) 0, '
    + 'rgba(249,154,8,1) 0, rgba(251,200,14,1) 100.000000%, rgba(251,200,14,1) 100.000000%)');
  assert.equal(node.style.WebkitTextFillColor, 'transparent');
  assert.equal(node.style.color, 'rgba(250,177,11,1)');
  assert.equal(node.text, '18');
});

test('an unproven overlay placeholder keeps the generated text fill', () => {
  const unchanged = (schema, layer) => assert.equal(build(schema, layer).style.backgroundImage,
    schema.props.style.backgroundImage);
  // Only the overlay blend mode is proven; other modes keep the generated paint.
  const normal = overlayTextLayer();
  normal.layerEffects.gradientFill.mode = 'normal';
  unchanged(overlayGold(), [normal]);
  // The stop alpha must be the source effect opacity, not an unrelated translucency.
  const faded = overlayTextLayer();
  faded.layerEffects.gradientFill.opacity.value = 100;
  unchanged(overlayGold(), [faded]);
  // The composite needs a proven opaque text color to blend onto.
  unchanged(overlayGold({ props: { style: { ...overlayGold().props.style, color: 'rgba(250,177,11,0.5)' } } }),
    [overlayTextLayer()]);
  const inherited = overlayGold();
  delete inherited.props.style.color;
  unchanged(inherited, [overlayTextLayer()]);
  // Mixed stop alphas, mismatched stops and ambiguous source layers stay untouched.
  unchanged(overlayGold({ props: { style: { ...overlayGold().props.style, backgroundImage:
    'linear-gradient(180deg, rgba(3,0,0,0.290000) 0, rgba(255,255,255,1.000000) 100.000000%)' } } }),
    [overlayTextLayer()]);
  const recolored = overlayTextLayer();
  recolored.layerEffects.gradientFill.gradient.colors[1].color = { red: 253, green: 255, blue: 91 };
  unchanged(overlayGold(), [recolored]);
  const reversed = overlayTextLayer({ id: 6545 });
  reversed.layerEffects.gradientFill.reverse = true;
  unchanged(overlayGold(), [overlayTextLayer(), reversed]);
  // Objects are plain data: the source layer and the schema keep their values.
  const layer = overlayTextLayer();
  const schema = overlayGold();
  const before = JSON.stringify({ schema, layer });
  build(schema, [layer]);
  assert.equal(JSON.stringify({ schema, layer }), before);
});
