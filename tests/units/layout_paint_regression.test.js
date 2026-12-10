const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const loopRow = () => ({ type: 'lanhublock', loopType: true, loopData: [{}, {}, {}, {}, {}],
  props: { style: { width: 828, height: 96, display: 'flex', flexDirection: 'row', justifyContent: 'space-between' } },
  children: [{ type: 'lanhublock', props: { style: { width: 156, height: 96, marginRight: 12 } } }] });

test('a complete single-template row omits only the proven duplicated trailing gutter', () => {
  const schema = loopRow();
  const before = JSON.stringify(schema);
  const [row] = buildTreeData(schema);
  assert.deepEqual(row.children.map(child => child.style.marginRight), [12, 12, 12, 12, 0]);
  assert.deepEqual(row.children.map(child => child.style.width), [156, 156, 156, 156, 156]);
  assert.equal(JSON.stringify(schema), before);
});

test('trailing gutter inference rejects wrapping, overrides, filtering and unproven row sizes', () => {
  for (const change of [
    row => { row.props.style.width = 840; },
    row => { row.props.style.width = '100%'; },
    row => { row.props.style.flexDirection = 'row-reverse'; },
    row => { row.props.style.flexWrap = 'wrap'; },
    row => { row.props.style.padding = '1px'; },
    row => { row.props.style.border = '1px solid #eee'; },
    row => { row.props.style.gap = 1; },
    row => { row.props.style.direction = 'rtl'; },
    row => { row.props.style.direction = 'RTL'; },
    row => { row.props.style.maxWidth = 800; },
    row => { row.props.styleObj = { width: 828 }; },
    row => { row.children[0].props.style.boxSizing = 'content-box'; },
    row => { row.children[0].props.style.display = 'none'; },
    row => { row.props.style.justifyContent = 'center'; },
    row => { row.children[0].condition = true; },
    row => { row.children[0].props.style.flexShrink = 0; },
    row => { row.children[0].props.style.minWidth = 140; },
    row => { row.children[0].props.style.marginLeft = 1; },
    row => { row.children[0].props.style.transform = 'translateX(1px)'; },
    row => { row.children[0].props.style.position = 'relative'; row.children[0].props.style.left = 1; },
    row => { row.children[0].props.styleObj = { width: 156 }; },
    row => { row.children.push(structuredClone(row.children[0])); }
  ]) {
    const schema = loopRow();
    change(schema);
    const [row] = buildTreeData(schema);
    assert.ok(row.children.every(child => child.style.marginRight === 12), change.toString());
  }
  const schema = loopRow();
  delete schema.loopType;
  schema.children = Array.from({ length: 5 }, () => structuredClone(schema.children[0]));
  assert.ok(buildTreeData(schema)[0].children.every(child => child.style.marginRight === 12));
});

test('paint-only loop overrides do not disable the exact trailing-gutter proof', () => {
  for (const [count, width, itemWidth, gutter] of [[3, 272, 80, 16], [3, 951, 309, 12]]) {
    const schema = loopRow();
    schema.loopData = Array.from({ length: count }, (_, i) => ({ background: `rgb(${i},0,0)` }));
    schema.props.style.width = width;
    schema.children[0].props.style.width = itemWidth;
    schema.children[0].props.style.marginRight = gutter;
    if (width === 951) schema.children[0].props.style.position = 'relative';
    schema.children[0].styleObj = { background: 'item.background' };
    schema.children[0].props.styleObj = { background: 'item.background' };
    const before = JSON.stringify(schema);
    const [row] = buildTreeData(schema);
    assert.deepEqual(row.children.map(c => c.style.marginRight), [gutter, gutter, 0]);
    assert.deepEqual(row.children.map(c => c.style.background), ['rgb(0,0,0)', 'rgb(1,0,0)', 'rgb(2,0,0)']);
    assert.equal(JSON.stringify(schema), before);
    schema.children[0].props.styleObj.opacity = 0.5;
    assert.ok(buildTreeData(schema)[0].children.every(c => c.style.marginRight === gutter));
  }
});

const splitText = () => {
  const schema = structuredClone(require('../fixtures/zero-font-text-runs.json'));
  schema.style.fontFamily = schema.props.style.fontFamily = 'Example-Semibold';
  schema.children[0].style.fontFamily = schema.children[0].props.style.fontFamily = 'Example-Semibold';
  schema.children[1].style.fontFamily = schema.children[1].props.style.fontFamily = 'Example-Regular';
  return schema;
};

test('same-size complete text runs may retain independent font families without a zero-size strut', () => {
  const schema = splitText();
  const before = JSON.stringify(schema);
  const [node] = buildTreeData(schema);
  assert.equal(node.style.fontSize, 14);
  assert.equal(node.children[1].style.fontFamily, 'Example-Regular');
  assert.equal(JSON.stringify(schema), before);
  for (const change of [
    node => { node.children[1].props.style.fontSize = 18; },
    node => { node.children[1].props.style.lineHeight = 24; },
    node => { node.children[1].props.style.fontFamily = undefined; },
    node => { node.children[1].props.style.fontFamily = 'Other-Font'; },
    node => { node.children[1].props.styleObj = { fontFamily: 'Other-Font' }; },
    node => { node.children[1].condition = true; },
    node => { node.data.value = 'different'; }
  ]) {
    const modified = splitText();
    change(modified);
    assert.equal(buildTreeData(modified)[0].style.fontSize, 0, change.toString());
  }
});

test('nested transparent same-frame groups retain a single source shadow plate', () => {
  const frame = { x: 20, y: 40, width: 100, height: 56 };
  const url = 'https://assets.test/footer.png';
  const layers = [
    { id: 'outer', type: 'layer-group', layerOriginFrame: frame,
      ddsOriginFrame: { x: 2, y: 22, width: 136, height: 92 }, ddsImage: { imageUrl: url }, layers: [] },
    { id: 'inner', parentID: 'outer', type: 'layer-group', layerOriginFrame: frame, layers: [] },
    { id: 'plate', parentID: 'inner', type: 'shape', ddsType: 'rectangle', layerOriginFrame: frame,
      fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 }, opacity: 1 }],
      shadow: [{ type: '外阴影', blurRadius: 20, spread: -2, offsetX: 0, offsetY: 0,
        color: { r: 219, g: 219, b: 219, a: 0.5 }, opacity: 1 }], layers: [] }
  ];
  const schema = { type: 'lanhublock', layerId: 'outer', style: { width: 100, height: 56,
    background: `url("${url}") -18px -18px no-repeat`, backgroundSize: '136px 92px',
    display: 'flex', flexDirection: 'row', marginTop: 161 }, children: [
    { type: 'lanhutext', value: 'Confirm', style: { fontSize: 14, lineHeight: 22 } }
  ] };
  const before = JSON.stringify({ schema, layers });
  const [node] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: layers }) });
  assert.equal(node.style.background, 'rgba(255,255,255,1)');
  assert.match(node.style.boxShadow, /20px -2px rgba\(219,219,219,0\.5\)/);
  assert.equal(node.style.width, 100);
  assert.equal(node.style.height, 56);
  assert.equal(node.style.marginTop, 161);
  assert.equal(node.children[0].text, 'Confirm');
  assert.equal(JSON.stringify({ schema, layers }), before);
  for (const change of [
    info => { info[1].opacity = 50; },
    info => { info[1].layerOriginFrame = { ...frame, x: 21 }; },
    info => { info[1].rotation = 1; },
    info => { info[1].hasClippingMask = true; },
    info => { info[1].fills = [{ type: 'color', color: { r: 0, g: 0, b: 0, a: 1 } }]; },
    info => { info.push({ id: 'label', parentID: 'inner', type: 'text' }); },
    info => { info.push({ ...info[1] }); },
    info => { info.push({ ...info[0] }); },
    info => { info.push({ ...info[2] }); },
    info => { info[1].parentID = 'inner'; }
  ]) {
    const info = structuredClone(layers);
    change(info);
    assert.equal(buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info }) })[0].style.boxShadow,
      undefined, change.toString());
  }
});

const outsideLayer = () => ({ id: 'frame', ddsType: 'rectangle', type: 'shape',
  layerOriginFrame: { x: 10, y: 20, width: 114, height: 46 }, opacity: 100, radius: [8],
  borders: [{ type: 'color', position: '外边框', thickness: 1,
    color: { r: 200, g: 209, b: 221, a: 1 } }] });
const outsideSchema = () => ({ type: 'lanhublock', layerId: 'frame',
  rowDims: { left: 10, top: 20, width: 114, height: 46 },
  props: { style: { display: 'flex', flexDirection: 'column', borderRadius: '8px',
    border: '1px solid rgba(200,209,221,1)' } }, children: [{ type: 'lanhublock',
    rowDims: { left: 10, top: 20, width: 114, height: 46 },
    style: { width: 114, height: 46, backgroundColor: '#eee' } }] });

// These assertions prove output semantics, not real browser layout or visual acceptance.
test('verified source outside strokes do not inflate an automatic box or cover its content', () => {
  const schema = outsideSchema();
  const layer = outsideLayer();
  const before = JSON.stringify({ schema, layer });
  const [node] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.equal(node.style.border, undefined);
  assert.equal(node.style.outline, '1px solid rgba(200,209,221,1)');
  assert.equal(node.style.width, undefined);
  assert.equal(node.style.height, undefined);
  assert.equal(node.children[0].style.marginLeft, undefined);
  assert.equal(node.children[0].style.marginTop, undefined);
  assert.equal(JSON.stringify({ schema, layer }), before);
});

test('outside-stroke layout cancels only the proven generated expanded-frame compensation', () => {
  const layer = outsideLayer();
  layer.layerOriginFrame = { x: 23, y: 224, width: 93.405479452, height: 100 };
  layer.borders[0].thickness = 2.64;
  const schema = outsideSchema();
  schema.rowDims = { left: 20.36, top: 221.36, width: 98.28, height: 105.28 };
  Object.assign(schema.props.style, { border: '2.64px solid rgba(200,209,221,1)',
    margin: '-2.64px 0 -2.64px 0', padding: '0px 0px 14px 0px' });
  const [node] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.equal(node.style.border, undefined);
  assert.equal(node.style.outline, '2.64px solid rgba(200,209,221,1)');
  assert.equal(node.style.marginTop, 0);
  assert.equal(node.style.marginBottom, 0);
  assert.equal(node.style.padding, '0px 0px 14px 0px');
  assert.equal(node.style.marginLeft, undefined);
});

test('expanded outside strokes accept only the exact DDS rounded-content frame equation', () => {
  for (const x of [23, 141.79726027397192, 260.59452054794565]) {
    const layer = outsideLayer();
    layer.layerOriginFrame = { x, y: 224, width: 93.40547945205435, height: 100 };
    layer.borders[0].thickness = 2.64;
    const schema = outsideSchema();
    schema.rowDims = { left: Math.round(x) - 2.64, top: 221.36, width: 98.28, height: 105.28 };
    Object.assign(schema.props.style, { border: '2.64px solid rgba(200,209,221,1)', margin: '-2.64px 0 -2.64px 0' });
    const index = buildLayerDataIndex({ info: [layer] });
    assert.equal(buildTreeData(schema, null, { layerDataIndex: index })[0].style.border, undefined);
    schema.rowDims.left += 0.1;
    assert.equal(buildTreeData(schema, null, { layerDataIndex: index })[0].style.border, schema.props.style.border);
  }
});

test('all three source-proven timer strokes use rounded content geometry, without absolute repositioning', () => {
  const xs = [23, 141.79726027397192, 260.59452054794565];
  const layers = xs.map((x, i) => ({ ...outsideLayer(), id: `timer-${i}`,
    layerOriginFrame: { x, y: 224, width: 93.40547945205435, height: 100 },
    borders: [{ type: 'color', position: 'outside', thickness: 2.64,
      color: { r: 200, g: 209, b: 221, a: 1 } }] }));
  const schema = { type: 'lanhublock', style: { width: 331, display: 'flex', flexDirection: 'row',
    justifyContent: 'space-between' }, children: layers.map((layer) => ({ ...outsideSchema(),
    layerId: layer.id, rowDims: { left: Math.round(layer.layerOriginFrame.x) - 2.64,
      top: 221.36, width: 98.28, height: 105.28 },
    props: { style: { display: 'flex', flexDirection: 'column',
      border: '2.64px solid rgba(200,209,221,1)', margin: '-2.64px 0 -2.64px 0' } }
  })) };
  const [row] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: layers }) });
  for (const card of row.children) {
    assert.equal(card.style.border, undefined);
    assert.equal(card.style.outline, '2.64px solid rgba(200,209,221,1)');
    assert.equal(card.style.marginTop, 0);
    assert.equal(card.style.marginBottom, 0);
    assert.equal(card.style.left, undefined);
    assert.equal(card.style.position, undefined);
  }
});

test('an expanded outside-stroke auto card retains the source width proved by its full-width paint child', () => {
  const layer = outsideLayer();
  layer.layerOriginFrame = { x: 23, y: 224, width: 93.405479452, height: 100 };
  layer.borders[0].thickness = 2.64;
  const schema = outsideSchema();
  schema.rowDims = { left: 20.36, top: 221.36, width: 98.28, height: 105.28 };
  schema.props.style.border = '2.64px solid rgba(200,209,221,1)';
  schema.children = [{ type: 'lanhublock', style: { width: 93, height: 50, backgroundColor: '#eee' },
    rowDims: { left: 23, top: 224, width: 93, height: 50 } },
  { type: 'lanhutext', value: '12', style: { fontSize: 52.8, lineHeight: 69.52,
    whiteSpace: 'nowrap', margin: '-34px 14px 0 15px' } }];
  const options = { layerDataIndex: buildLayerDataIndex({ info: [layer] }) };
  const before = JSON.stringify(schema);
  const [card] = buildTreeData(schema, null, options);
  assert.equal(card.style.width, 93);
  assert.equal(card.style.height, undefined);
  assert.equal(card.children[1].text, '12');
  assert.equal(JSON.stringify(schema), before);
  for (const change of [
    node => { node.children[0].style.width = 92; },
    node => { node.children[0].rowDims.left += 1; },
    node => { node.children[0].style.marginLeft = 1; },
    node => { node.children[0].style.position = 'absolute'; },
    node => { node.children[0].style.position = 'relative'; node.children[0].style.left = 1; },
    node => { node.children[0].style.minWidth = 100; },
    node => { node.children[0].style.boxSizing = 'content-box'; },
    node => { delete node.children[0].style.backgroundColor; },
    node => { node.props.style.minWidth = 0; },
    node => { node.props.style.paddingLeft = 1; },
    node => { node.props.style.flexDirection = 'row'; }
  ]) {
    const modified = structuredClone(schema);
    change(modified);
    assert.equal(buildTreeData(modified, null, options)[0].style.width, undefined, change.toString());
  }
});

test('source strokes preserve explicit styles, ambiguous identities and unsupported paint', () => {
  for (const change of [
    (schema, layer) => { layer.borders[0].position = '内边框'; },
    (schema, layer) => { layer.opacity = 50; },
    (schema, layer) => { layer.rotation = 10; },
    (schema, layer) => { layer.isVisible = false; },
    (schema, layer) => { layer.borderOptions = { dashPattern: [4, 2] }; },
    (schema, layer) => { layer.borders[0].blendMode = 1; },
    (schema, layer) => { layer.borders[0].type = 'gradient'; },
    (schema, layer) => { layer.layerOriginFrame.width += 5; },
    (schema) => { schema.props.style.border = '2px solid rgba(200,209,221,1)'; },
    (schema) => { schema.props.style.outline = '1px solid red'; },
    (schema) => { schema.props.style.borderTop = '1px solid red'; },
    (schema) => { schema.props.style.transform = 'scale(2)'; },
    (schema) => { schema.props.style.width = '100%'; },
    (schema) => { schema.props.style.width = 120; },
    (schema) => { schema.props.styleObj = { border: schema.props.style.border }; },
    (schema) => { schema.styleObj = { height: 46 }; }
  ]) {
    const schema = outsideSchema();
    const layer = outsideLayer();
    change(schema, layer);
    const [node] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
    assert.equal(node.style.border, schema.props.style.border, change.toString());
  }
  const schema = outsideSchema();
  const layer = outsideLayer();
  for (const index of [null, buildLayerDataIndex({ info: [layer, structuredClone(layer)] })]) {
    assert.equal(buildTreeData(schema, null, { layerDataIndex: index })[0].style.border, schema.props.style.border);
  }
});

test('an explicit source rounded mask retains child clipping, not just its background radius', () => {
  const layer = outsideLayer();
  delete layer.borders;
  layer.hasClippingMask = true;
  layer.clippingMaskMode = 0;
  const schema = outsideSchema();
  delete schema.props.style.border;
  const index = buildLayerDataIndex({ info: [layer] });
  const [node] = buildTreeData(schema, null, { layerDataIndex: index });
  assert.equal(node.style.overflow, 'hidden');
  assert.equal(node.style.borderRadius, '8px');
  assert.equal(node.children[0].style.backgroundColor, '#eee');
  for (const change of [
    (s, l) => { l.hasClippingMask = false; },
    (s, l) => { l.clippingMaskMode = 1; },
    (s, l) => { l.radius = [8, 4]; },
    (s) => { s.props.style.borderRadius = '4px'; },
    (s) => { s.props.style.overflow = 'visible'; },
    (s) => { s.rowDims.width += 1; }
  ]) {
    const s = structuredClone(schema);
    const l = structuredClone(layer);
    change(s, l);
    const [unchanged] = buildTreeData(s, null, { layerDataIndex: buildLayerDataIndex({ info: [l] }) });
    assert.equal(unchanged.style.overflow, s.props.style.overflow, change.toString());
  }
});
