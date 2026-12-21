const test = require('node:test');
const assert = require('node:assert/strict');
const stringify_rendered = (node) => JSON.stringify(node, (key, value) => key === 'convertedFrom' ? undefined : value);
const assert_node_style = (actual, expected) => assert.deepEqual(actual, { boxSizing: 'border-box', ...expected });
const { buildLayerDataIndex, resolveVectorStyles } = require('../../src/extension/vector-composition.mts');
const { verifySolidShapeGroups } = require('../../src/extension/platform/verify-vector-assets.mts');
const color = { r: 10, g: 20, b: 30, a: 0.5 };
const url = 'https://dds.example.com/a/card.png';
const rectangle = (extra = {}) => ({
  ddsType: 'rectangle', ddsImage: { imageUrl: url },
  fills: [{ type: 'color', color }], ...extra
});
const resolve = (extra, style) => resolveVectorStyles(`url('${url}?v=2')`, buildLayerDataIndex({ info: [rectangle(extra)] }), style);

const borderOnlyHeader = () => ({
  id: '5D073D2A-8B15-4AA5-961F-6862B13F2D52', name: '表头背景',
  type: 'shape', ddsImage: { imageUrl: url }, isClosed: true, booleanOperation: -1,
  opacity: 100, blendMode: 0, layers: [],
  layerOriginFrame: { x: 664, y: 119, width: 752, height: 337 },
  ddsOriginFrame: { x: 664, y: 119, width: 752, height: 337 },
  points: [[1, 0, 4], [1, 1, 0], [0, 1, 0], [0, 0, 4]].map(([x, y, cornerRadius]) => ({
    point: { x, y }, cornerRadius, hasCurveFrom: false, hasCurveTo: false, curveMode: 1
  })),
  borders: [{ type: 'color', position: '内边框', thickness: 1, isEnabled: true,
    color: { r: 229, g: 230, b: 235, a: 1 }, opacity: 1, blendMode: 0 }]
});

test('echoed solid fill alpha retains its authoritative bitmap instead of squaring opacity', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = rectangle({ opacity: 100, radius: [8], fills: [{ type: 'color',
    opacity: 0.8500000238418579,
    color: { r: 255, g: 255, b: 255, a: 0.85, value: 'rgba(255,255,255,0.85)' } }] });
  const before = JSON.stringify(layer);
  const index = buildLayerDataIndex({ info: [layer] });
  assert.equal(resolveVectorStyles(`url(${url})`, index), null);
  const style = { width: 100, height: 60, background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%' };
  const [node] = buildTreeData({ type: 'lanhublock', props: { style }, children: [
    { type: 'lanhutext', data: { value: 'Opaque text' } }
  ] }, null, { layerDataIndex: index });
  assert.equal(node.style.background, style.background);
  assert.equal(node.style.opacity, undefined);
  assert.equal(node.style.backdropFilter, undefined);
  assert.equal(node.convertedFrom, undefined);
  assert.equal(node.children[0].text, 'Opaque text');
  assert.equal(JSON.stringify(layer), before);
});

test('independent fill and color alpha still multiply, including gradients and multi-fill paint', () => {
  assert.equal(resolve({ fills: [{ type: 'color', opacity: 0.5,
    color: { r: 10, g: 20, b: 30, a: 0.4, value: 'rgba(10,20,30,0.4)' } }] }).background,
  'rgba(10,20,30,0.2)');
  assert.equal(resolve({ fills: [{ type: 'color', opacity: 0.5, color }] }).background,
    'rgba(10,20,30,0.25)');
  const gradient = { type: 'linear', from: { x: 0, y: 0 }, to: { x: 0, y: 1 }, colorStops: [
    { position: 0, color: { ...color, value: 'rgba(10,20,30,0.5)' } },
    { position: 1, color: { ...color, a: 1 } }
  ] };
  assert.equal(resolve({ fills: [{ type: 'gradient', opacity: 0.5, gradient }] }).background,
    'linear-gradient(180deg, rgba(10,20,30,0.25) 0%, rgba(10,20,30,0.5) 100%)');
});

test('border-only accident header converts to CSS and preserves content and layout', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  for (const fills of [undefined, [], [{ type: 'image', isEnabled: false }]]) {
    const layer = { ...borderOnlyHeader(), ...(fills === undefined ? {} : { fills }) };
    const before = JSON.stringify(layer);
    const index = buildLayerDataIndex({ info: [layer] });
    const style = { width: 752, height: 337, position: 'absolute', left: 24, top: 119,
      display: 'flex', flexDirection: 'column', background: `url(${url}) 100% no-repeat`,
      backgroundSize: '100% 100%' };
    const paint = { background: 'rgba(0,0,0,0)', borderRadius: '4px 4px 0px 0px',
      border: '1px solid rgba(229,230,235,1)', boxSizing: 'border-box' };
    assert.deepEqual(resolveVectorStyles(style.background, index, style), paint);
    const [node] = buildTreeData({ type: 'lanhublock', props: { style }, children: [
      { type: 'lanhutext', data: { value: '标题' } }
    ] }, null, { layerDataIndex: index });
    const { backgroundSize, ...layout } = style;
    assert.deepEqual(node.style, { ...layout, ...paint });
    assert.equal(node.children[0].text, '标题');
    assert.equal(JSON.stringify(layer), before);
  }
});

test('border-only rectangles retain unsupported effects and mismatched geometry as images', () => {
  const layer = borderOnlyHeader();
  for (const patch of [
    { borders: [] }, { borders: [{ ...layer.borders[0], position: '外边框' }] },
    { borders: [{ ...layer.borders[0], blendMode: 1 }] },
    { borderOptions: { dashPattern: [2, 2] } },
    { blur: { isEnabled: true } }, { shadow: [{ type: '外阴影' }] },
    { opacity: 50 }, { rotation: 10 }, { hasClippingMask: true },
    { layers: [{}] }, { fills: [{ type: 'image' }] },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: 751 } },
    { points: layer.points.map((p, i) => i === 0 ? { ...p, point: { x: 0.8, y: 0 } } : p) }
  ]) {
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [{ ...layer, ...patch }] })),
      null, JSON.stringify(patch));
  }
});

test('rounded rectangles tolerate near-zero Sketch rotation noise without mutating layers', () => {
  const layer = {
    ...borderOnlyHeader(), ddsType: 'rectangle', radius: [100], borders: [],
    layerOriginFrame: { x: 1356, y: 106, width: 72, height: 6 },
    ddsOriginFrame: { x: 1356, y: 106, width: 72, height: 6 },
    points: borderOnlyHeader().points.map((p) => ({ ...p, cornerRadius: 100 })),
    fills: [{ type: 'color', color: { r: 201, g: 205, b: 212, a: 1 } }]
  };
  const expected = { background: 'rgba(201,205,212,1)', borderRadius: '100px' };
  const convert = (candidate) => resolveVectorStyles(`url(${url})`,
    buildLayerDataIndex({ info: [candidate] }), { width: 72, height: 6 });
  for (const rotation of [-1.530880672281297e-22, 1e-22, -0.00001, 0, 0.00001]) {
    const candidate = { ...layer, rotation };
    const before = JSON.stringify(candidate);
    assert.deepEqual(convert(candidate), expected);
    assert.equal(JSON.stringify(candidate), before);
  }
  for (const rotation of [-0.000011, 0.000011, 1, 90, NaN, Infinity, '0']) {
    assert.equal(convert({ ...layer, rotation }), null, String(rotation));
  }
  for (const patch of [{ blur: { isEnabled: true } }, { hasClippingMask: true },
    { opacity: 101, borders: borderOnlyHeader().borders }, { layers: [{}] }]) {
    assert.equal(convert({ ...layer, rotation: -1e-22, ...patch }), null);
  }
});

const navigationButtons = require('../fixtures/navigation-icon-buttons.json');

test('navigation buttons split nested solid plates from standalone icons, including shared URLs', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const before = JSON.stringify(navigationButtons);
  const index = buildLayerDataIndex(navigationButtons);
  const groups = navigationButtons.info.filter((n) => /SketchPng(20aae5ab|15e8059c)/.test(n.ddsImage?.imageUrl || ''));
  for (const group of groups) {
    const source = group.ddsImage.imageUrl;
    const icon = source.includes('20aae5ab')
      ? navigationButtons.info.find((n) => n.id === 'BCDDCB11-7F45-4178-849B-C711F1371DAA')
      : navigationButtons.info.find((n) => n.id === '62182431-B159-4E47-B9CC-99E83096F1B8');
    const paint = { borderRadius: '4px', border: '1px solid rgba(229,230,235,1)', boxSizing: 'border-box',
      backgroundColor: 'rgba(255,255,255,1)', backgroundImage: `url("${icon.ddsImage.imageUrl}")`,
      backgroundPosition: '12px 10px', backgroundSize: '12px 12px', backgroundRepeat: 'no-repeat',
      backgroundOrigin: 'border-box' };
    const style = { width: 36, height: 32, marginLeft: 8 };
    assert.deepEqual(resolveVectorStyles(`url(${source}) 100% no-repeat`, index,
      { ...style, backgroundSize: '100% 100%' }), paint);
    const [image] = buildTreeData({ type: 'lanhuimage', props: { src: source, style } }, null, { layerDataIndex: index });
    assert.equal(image.type, 'block');
    assert.equal(image.src, undefined);
    assert.deepEqual(image.style, { ...style, ...paint });
    const [block] = buildTreeData({ type: 'lanhublock', props: { style: { ...style,
      background: `url(${source}) 100% no-repeat`, backgroundSize: '100% 100%' } },
      children: [{ type: 'lanhutext', props: { text: '保留内容' } }] }, null, { layerDataIndex: index });
    assert.deepEqual(block.style, { ...style, ...paint });
    assert.equal(block.children[0].text, '保留内容');
    for (const extra of [{ width: 72 }, { backgroundSize: 'cover' }, { transform: 'scale(2)' },
      { border: '2px solid red' }, { backgroundPosition: '2px 0' }]) {
      assert.equal(resolveVectorStyles(`url(${source})`, index, { ...style, ...extra }), null);
    }
  }
  assert.equal(JSON.stringify(navigationButtons), before);
});

test('painted icon splitting rejects unsafe wrappers, missing exports and extra visible children', () => {
  const id = '173B7A7D-103A-4AFE-8B17-1B08C0FF9C6C';
  const group = navigationButtons.info.find((n) => n.id === id);
  const source = group.ddsImage.imageUrl;
  const wrapper = '531EBE2B-193E-49B0-8E81-39601D0DDE81';
  const icon = '62182431-B159-4E47-B9CC-99E83096F1B8';
  const plate = 'DDFB4FBA-31B9-47CA-80EB-10DCD1EBFE9C';
  for (const [target, patch] of [[wrapper, { opacity: 50 }], [wrapper, { rotation: 5 }],
    [wrapper, { hasClippingMask: true }], [icon, { ddsImage: undefined }],
    [icon, { blur: { isEnabled: true } }], [plate, { radius: [4, 0, 4, 0] }],
    [plate, { fills: [] }], [plate, { shadow: [{ type: '外阴影' }] }]]) {
    const info = navigationButtons.info.map((n) => n.id === target ? { ...n, ...patch } : n);
    assert.equal(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info })), null, target);
  }
  const info = [...navigationButtons.info, { id: 'extra-icon', parentID: wrapper, type: 'shape', isVisible: true }];
  assert.equal(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info })), null);
});

const translucentPanel = require('../fixtures/translucent-white-panel.json');

test('identical opaque fill and uniform gradient stroke collapse before layer opacity', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = translucentPanel.info[0];
  const source = layer.ddsImage.imageUrl;
  const before = JSON.stringify(translucentPanel);
  for (const opacity of [0, 50, 90, 100]) {
    const index = buildLayerDataIndex({ info: [{ ...layer, opacity }] });
    const expected = { background: `rgba(255,255,255,${opacity / 100})`, borderRadius: '8px 8px 8px 8px' };
    const style = { width: 343, height: 356, position: 'absolute', top: 366, left: 16 };
    assert.deepEqual(resolveVectorStyles(`url(${source})`, index, style), expected);
    const [node] = buildTreeData({ type: 'lanhublock', props: { style: { ...style,
      background: `url(${source}) 100% no-repeat`, backgroundSize: '100% 100%' } },
      children: [{ type: 'lanhutext', props: { text: '风险辨识' } }] }, null, { layerDataIndex: index });
    assert_node_style(node.style, { ...style, ...expected });
    assert.equal(node.style.opacity, undefined);
    assert.equal(node.style.border, undefined);
    assert.equal(node.children[0].text, '风险辨识');
    assert.equal(node.children[0].style.opacity, undefined);
  }
  assert.equal(JSON.stringify(translucentPanel), before);
});

test('uniform border collapsing preserves unsafe paint, effects and export geometry', () => {
  const layer = translucentPanel.info[0];
  const border = layer.borders[0];
  const source = layer.ddsImage.imageUrl;
  const changedStop = { ...border, gradient: { ...border.gradient,
    colorStops: [border.gradient.colorStops[0], { position: 1, color: { r: 0, g: 0, b: 0, a: 1 } }] } };
  for (const patch of [
    { borders: [changedStop] }, { borders: [{ ...border, opacity: 0.5 }] },
    { borders: [{ ...border, blendMode: 1 }] }, { borders: [{ ...border, position: '外边框' }] },
    { borders: [{ ...border, thickness: -1 }] },
    { fills: [{ ...layer.fills[0], color: { r: 255, g: 255, b: 255, a: 0.5 } }] },
    { borderOptions: { dashPattern: [2, 2] } }, { blur: { isEnabled: true } },
    { hasClippingMask: true }, { layers: [{}] }, { rotation: 5 }, { opacity: 101 },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: 342 } }
  ]) {
    assert.equal(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info: [{ ...layer, ...patch }] })),
      null, JSON.stringify(patch));
  }
  const solidBorder = { ...border, type: 'color', fillType: 0, color: { r: 255, g: 255, b: 255, a: 1 } };
  assert.deepEqual(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info: [
    { ...layer, borders: [solidBorder] }
  ] })), { background: 'rgba(255,255,255,0.9)', borderRadius: '8px 8px 8px 8px' });
});

const autoHeightButton = () => rectangle({
  layerOriginFrame: { x: 209, y: 594, width: 74, height: 26 },
  ddsOriginFrame: { x: 209, y: 594, width: 74, height: 26 },
  radius: [13], fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
  borders: [{ type: 'color', position: '内边框', thickness: 1, color: { r: 0, g: 107, b: 255, a: 1 } }]
});

test('inside border conversion preserves auto-sized button padding and line-box height', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const style = { background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%',
    display: 'flex', flexDirection: 'row', padding: '2px 8px 2px 8px', marginLeft: 73 };
  const before = JSON.stringify(style);
  const [node] = buildTreeData({ type: 'lanhublock', style, children: [
    { type: 'lanhutext', style: { lineHeight: 22 }, value: '换一换' }
  ] }, null, { layerDataIndex: buildLayerDataIndex({ info: [autoHeightButton()] }) });
  assert.equal(node.style.padding, '1px 7px 1px 7px');
  assert.equal(node.style.border, '1px solid rgba(0,107,255,1)');
  assert.equal(node.style.height, undefined);
  assert.equal(node.style.marginLeft, 73);
  assert.equal(node.children[0].style.lineHeight, 22);
  assert.equal(node.convertedFrom.sourceStyle.padding, '2px 8px 2px 8px');
  assert.equal(JSON.stringify(style), before);
});

test('auto-sized border padding respects shorthand order, longhands and fractional widths', () => {
  const layer = autoHeightButton();
  layer.borders[0].thickness = 0.5;
  const index = buildLayerDataIndex({ info: [layer] });
  for (const [padding, expected] of [
    [{ padding: 2 }, '1.5px 1.5px 1.5px 1.5px'],
    [{ padding: '2px 8px', paddingLeft: 10 }, '1.5px 7.5px 1.5px 9.5px'],
    [{ paddingLeft: 10, padding: '2px 8px' }, '1.5px 7.5px 1.5px 7.5px'],
    [{ paddingTop: 2, paddingRight: 8, paddingBottom: 2, paddingLeft: 8 }, '1.5px 7.5px 1.5px 7.5px']
  ]) {
    const paint = resolveVectorStyles(`url(${url})`, index, { display: 'flex', ...padding });
    assert.equal(paint.padding, expected);
    assert.equal(paint.paddingLeft, Number(expected.split(' ')[3].replace('px', '')));
  }
});

test('auto-sized border padding rounds subtraction residue in shorthand and numeric longhands', () => {
  const layer = autoHeightButton();
  layer.borders[0].thickness = 2.64;
  const index = buildLayerDataIndex({ info: [layer] });
  const style = { display: 'flex', padding: '2.6399999999999864px 2.6400000000000006px 16.639999999999986px 2.64px' };
  const paint = resolveVectorStyles(`url(${url})`, index, style);
  assert.equal(paint.padding, '0px 0px 14px 0px');
  assert.deepEqual(['Top', 'Right', 'Bottom', 'Left'].map((side) => paint[`padding${side}`]), [0, 0, 14, 0]);
  assert.equal(resolveVectorStyles(`url(${url})`, index, { ...style, padding: '2.639px' }), null);
});

test('unsafe auto-sized border conversion retains bitmap instead of guessing padding', () => {
  const index = buildLayerDataIndex({ info: [autoHeightButton()] });
  for (const style of [
    { display: 'flex' }, { padding: '0px 8px' }, { padding: '2% 8px' },
    { padding: 'var(--padding)' }, { padding: '2px', boxSizing: 'content-box' },
    { padding: '2px', borderLeftWidth: 2 }
  ]) assert.equal(resolveVectorStyles(`url(${url})`, index, style), null, JSON.stringify(style));
  // Existing CSS borders already occupy layout space; never subtract them a second time.
  const paint = resolveVectorStyles(`url(${url})`, index, { padding: '2px', border: '1px solid blue' });
  assert.equal(paint.padding, undefined);
});

const blueHome = require('../fixtures/blue-home-backgrounds.json');
const blueLayer = (prefix) => blueHome.info.find((n) => n.ddsImage?.imageUrl?.includes(prefix));

test('blue home gradient capsules ignore only appearance-preserving horizontal flips', () => {
  const index = buildLayerDataIndex(blueHome);
  for (const prefix of ['9dd2c8d7', 'd99054bb']) {
    const layer = blueLayer(prefix);
    const source = layer.ddsImage.imageUrl;
    const expected = prefix === '9dd2c8d7'
      ? 'linear-gradient(180deg, rgba(255,113,38,1) -286.409497%, rgba(255,172,78,1) 287.971997%)'
      : 'linear-gradient(180deg, rgba(255,158,147,1) 0%, rgba(251,74,74,1) 99.409968%)';
    assert.deepEqual(resolveVectorStyles(`url(${source})`, index), { background: expected, borderRadius: '27px' });
    for (const patch of [{ isFlippedVertical: true }, { rotation: 180 }, { radius: [27, 0, 27, 0] },
      { fills: [{ ...layer.fills[0], gradient: { ...layer.fills[0].gradient, to: { x: 1, y: 1 } } }] }]) {
      assert.equal(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info: [{ ...layer, ...patch }] })), null);
    }
  }
});

test('blue home cropped bordered panel uses an SVG viewport without inventing a bottom edge', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = blueLayer('42cfc44e');
  const index = buildLayerDataIndex(blueHome);
  const source = layer.ddsImage.imageUrl;
  const style = { width: 517, height: 103, marginTop: 12 };
  const paint = resolveVectorStyles(`url(${source})`, index, style);
  const svg = decodeURIComponent(paint.background.match(/data:image\/svg\+xml,([^"']+)/)[1]);
  assert.match(svg, /viewBox="0 0 517 103"/);
  assert.match(svg, /height="137" rx="4"/);
  assert.match(svg, /stroke="rgba\(247,247,247,1\)"/);
  const [node] = buildTreeData({ type: 'lanhuimage', props: { src: source, style } }, null, { layerDataIndex: index });
  assert.equal(node.type, 'block');
  assert_node_style(node.style, { ...style, ...paint });
  for (const patch of [{ width: 516 }, { height: 137 }, { transform: 'rotate(1deg)' }]) {
    assert.equal(resolveVectorStyles(`url(${source})`, index, { ...style, ...patch }), null);
  }
});

test('blue home reused 4 percent white dividers keep opacity in paint, never on the container', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = blueLayer('84848cb6');
  const source = layer.ddsImage.imageUrl;
  const index = buildLayerDataIndex(blueHome);
  assert.ok(index[source]);
  for (const opacity of [0, 4, 50, 100]) {
    const candidate = { ...layer, opacity };
    const ix = buildLayerDataIndex({ info: [candidate] });
    const [node] = buildTreeData({ type: 'lanhuimage', props: { src: source,
      style: { width: 180, height: 1 } } }, null, { layerDataIndex: ix });
    assert.equal(node.type, 'block');
    assert.equal(node.style.background, `rgba(255,255,255,${opacity / 100})`);
    assert.equal(node.style.height, 1);
    assert.equal(node.style.opacity, undefined);
  }
  const variant = { ...layer, booleanOperation: -1, opacity: 50 };
  assert.ok(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info: [variant] })));
  const bad = { ...layer, borders: [{ ...layer.borders[0], opacity: 2 }] };
  assert.equal(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info: [bad] })), null);
});

test('blue home reused transparent exports survive alias indexing for pixel verification', async () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = blueLayer('77d79f10');
  const source = layer.ddsImage.imageUrl;
  const index = buildLayerDataIndex(blueHome);
  assert.ok(index[source]);
  const original = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas };
  globalThis.createImageBitmap = async () => ({ width: 88, height: 48, close() {} });
  globalThis.OffscreenCanvas = class {
    getContext() { return { drawImage() {}, getImageData() { return { data: new Uint8ClampedArray(88 * 48 * 4) }; } }; }
  };
  try {
    await verifySolidShapeGroups(index, async (url) => {
      if (url !== source) throw new Error('not a test asset');
      return { ok: true, blob: async () => new Blob() };
    });
    for (const n of blueHome.info.filter((n) => n.ddsImage?.imageUrl === source)) {
      const [node] = buildTreeData({ type: 'lanhuimage', props: { src: source,
        style: { width: 88, height: 48, left: n.left } } }, null, { layerDataIndex: index });
      assert.equal(node.type, 'block');
      assert.equal(node.src, undefined);
      assert.equal(node.style.left, n.left);
    }
  } finally { Object.assign(globalThis, original); }
});

test('blue home merged menu reuses only the trailing arrow and keeps existing icon and text', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const { resolveMergedStyles } = require('../../src/extension/vector-composition.mts');
  const index = buildLayerDataIndex(blueHome);
  const before = JSON.stringify(blueHome);
  const [node] = buildTreeData(blueHome.menu, null, { layerDataIndex: index });
  assert.equal(node.style.backgroundPosition, '188px 14px');
  assert.equal(node.style.backgroundSize, '12px 12px');
  assert.match(node.style.backgroundImage, /SketchPng38ba8f9a/);
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.children.length, 2);
  assert.match(node.children[0].src, /SketchPng5f7661ae/);
  assert.equal(node.children[1].text, '学习教育');
  const menu = blueHome.menu;
  const resolveMenu = (ix, children = menu.children) => resolveMergedStyles(menu.props.style.backgroundImage,
    ix, menu.layerId, menu.props.style, children);
  assert.equal(resolveMenu(index, menu.children.slice(1)), null);
  assert.equal(resolveMenu(index, [...menu.children, { layerId: 'CAAC9DAE-0790-44C4-97A1-1E713C0CA1C4' }]), null);
  for (const [id, patch] of [
    [menu.layerId, { fills: [{ type: 'color', color }] }],
    ['3FB7EE3F-5396-4EE0-9188-E9051385FE11', { opacity: 50 }],
    ['CAAC9DAE-0790-44C4-97A1-1E713C0CA1C4', { rotation: 90 }]
  ]) {
    assert.equal(resolveMenu(buildLayerDataIndex({ info: blueHome.info.map((n) => n.id === id ? { ...n, ...patch } : n) })), null);
  }
  assert.equal(JSON.stringify(blueHome), before);
});

const responsivePanels = require('../fixtures/responsive-merged-panels.json');
const decorativeMaskId = '02DF069D-A2FD-4061-9AE1-238E249073FE';
const decorativeMergedUrl = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/merge_image/imgs/e2d0e58dc69e491ea42e99986155cbd1_mergeImage.png';

test('merged gradient panels keep fixed right-anchored decoration as content dimensions change', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const before = JSON.stringify(responsivePanels);
  const index = buildLayerDataIndex(responsivePanels);
  for (const height of [149, 300, 'auto']) {
    const style = { width: '100%', height, display: 'flex', backgroundImage: `url(${decorativeMergedUrl})` };
    const [node] = buildTreeData({ type: 'lanhublock', layerId: decorativeMaskId, props: { style },
      children: [{ type: 'lanhutext', props: { text: '动态内容' } }] }, null, { layerDataIndex: index });
    assert.equal(node.style.backgroundColor, 'rgba(255,255,255,1)');
    assert.match(node.style.backgroundImage, /SketchPng4e6613bf/);
    assert.match(node.style.backgroundImage, /linear-gradient\(180deg/);
    assert.equal(node.style.backgroundPosition, 'right 0px top 0px, 0 0');
    assert.equal(node.style.backgroundSize, '255px 149px, 100% 148.555489px');
    assert.equal(node.style.backgroundRepeat, 'no-repeat');
    assert.equal(node.style.height, height === 'auto' ? 'auto' : height);
    assert.equal(node.style.opacity, undefined);
    assert.equal(node.children[0].text, '动态内容');
  }
  assert.equal(JSON.stringify(responsivePanels), before);
});

test('actual loop-bound gradient card shorthand converts after resolving styleObj bindings', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const schema = require('../fixtures/responsive-gradient-loop.json');
  const before = JSON.stringify(schema);
  const [root] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex(responsivePanels) });
  const card = root.children[0];
  assert.equal(card.style.background, undefined);
  assert.equal(card.style.backgroundColor, 'rgba(255,255,255,1)');
  assert.match(card.style.backgroundImage, /SketchPng4e6613bf/);
  assert.ok(!card.style.backgroundImage.includes('mergeImage'));
  assert.equal(card.style.backgroundPosition, 'right 0px top 0px, 0 0');
  assert.equal(card.style.backgroundSize, '255px 149px, 100% 148.555489px');
  assert.equal(card.style.width, 528);
  assert.equal(card.style.height, 149);
  assert.equal(card.children[0].text, schema.loopData[0].lanhutext0);
  assert.equal(card.children[1].text, schema.loopData[0].lanhutext1);
  assert.equal(JSON.stringify(schema), before);
});

test('responsive merged shorthand accepts full-box positioning but rejects unsupported paint', () => {
  const { resolveMergedStyles } = require('../../src/extension/vector-composition.mts');
  const index = buildLayerDataIndex(responsivePanels);
  const style = { width: 528, height: 300, backgroundSize: '100% 100%' };
  for (const suffix of ['', '100% no-repeat', '0 0 no-repeat', 'center no-repeat']) {
    assert.ok(resolveMergedStyles(`url(${decorativeMergedUrl}) ${suffix}`, index, decorativeMaskId, style));
  }
  for (const suffix of ['red', '10px 20px no-repeat', '100% repeat', '100% / cover no-repeat']) {
    assert.equal(resolveMergedStyles(`url(${decorativeMergedUrl}) ${suffix}`, index, decorativeMaskId, style), null);
  }
  assert.equal(resolveMergedStyles(`url(${decorativeMergedUrl}) 100% no-repeat`, index,
    decorativeMaskId, { ...style, backgroundSize: 'cover' }), null);
});

test('white scroll panels replace the painted thumb with real scrolling without removing content', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const index = buildLayerDataIndex(responsivePanels);
  const original = responsivePanels.panel;
  for (const height of [308, 500, 'auto']) {
    const schema = { ...original, props: { ...original.props,
      style: { ...original.props.style, height } } };
    const [node] = buildTreeData(schema, null, { layerDataIndex: index });
    assert.equal(node.style.backgroundImage, undefined);
    assert.equal(node.style.backgroundColor, 'rgba(255,255,255,1)');
    assert.equal(node.style.borderRadius, '4px');
    assert.equal(node.style.overflowY, 'auto');
    assert.equal(node.style.scrollbarWidth, 'thin');
    assert.equal(node.style.scrollbarColor, 'rgba(231,232,237,1) transparent');
    assert.equal(node.style.height, height);
    assert.equal(node.children.length, original.children.length);
    assert.equal(node.children.at(-1).text, '立即处理');
    assert.ok(!JSON.stringify(node.style).includes('mergeImage'));
  }
});

test('responsive merged panel rules retain images for unsupported masks, effects and ambiguous thumbs', () => {
  const { resolveMergedStyles } = require('../../src/extension/vector-composition.mts');
  const info = responsivePanels.info;
  const panel = responsivePanels.panel;
  const cases = [
    [decorativeMaskId, { opacity: 50 }, decorativeMaskId, decorativeMergedUrl],
    ['1AA1C21B-1881-4163-8B4E-622CD7B7A5BF', { blur: { isEnabled: true } }, decorativeMaskId, decorativeMergedUrl],
    ['B7A69FCC-FCDA-4A8D-A3F6-D1D11729DACE', { radius: [0] }, panel.layerId, null],
    ['B7A69FCC-FCDA-4A8D-A3F6-D1D11729DACE', { opacity: 50 }, panel.layerId, null],
    ['94318C7D-763D-4046-9B11-8CE98A085E41', { rotation: 5 }, panel.layerId, null]
  ];
  for (const [id, patch, mask, url] of cases) {
    const index = buildLayerDataIndex({ info: info.map((n) => n.id === id ? { ...n, ...patch } : n) });
    const value = url ? `url(${url})` : panel.props.style.backgroundImage;
    assert.equal(resolveMergedStyles(value, index, mask, { width: 549, height: 500 }, panel.children), null, id);
  }
  const index = buildLayerDataIndex(responsivePanels);
  assert.equal(resolveMergedStyles(panel.props.style.backgroundImage, index, panel.layerId,
    { width: 549, height: 308 }, [...panel.children, { layerId: 'B7A69FCC-FCDA-4A8D-A3F6-D1D11729DACE' }]), null);
  assert.equal(resolveMergedStyles(`url(${decorativeMergedUrl})`, index, decorativeMaskId,
    { width: 528, height: 300, border: '2px solid red' }), null);
});

const instructionBar = require('../fixtures/instruction-side-bar.json');

test('instruction bar exports become full-height CSS decorations through both URL aliases', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const group = instructionBar.info.find((n) => n.type === 'layer-group');
  const before = JSON.stringify(instructionBar);
  const index = buildLayerDataIndex(instructionBar);
  for (const source of [group.ddsImage.imageUrl, group.image.imageUrl,
    `${group.image.imageUrl}?x-oss-process=image/resize,w_318,h_172/format,png`]) {
    for (const height of [86, 172, 'auto']) {
      const style = { width: 159, height, marginLeft: 12 };
      const [node] = buildTreeData({ type: 'lanhuimage', props: { src: source, style } }, null, { layerDataIndex: index });
      assert.equal(node.type, 'block');
      assert.equal(node.src, undefined);
      assert_node_style(node.style, { ...style, position: 'relative' });
      assert.equal(node.children.length, 1);
      assert_node_style(node.children[0].style, { position: 'absolute', left: 0, top: 0, bottom: 0,
        width: 4, borderRadius: '2px', background: 'rgba(0,107,255,1)', pointerEvents: 'none' });
    }
    const [block] = buildTreeData({ type: 'lanhublock', props: { style: { width: 159, height: 86,
      position: 'absolute', background: `url(${source}) 100% no-repeat`, backgroundSize: '100% 100%' } },
      children: [{ type: 'lanhutext', props: { text: '说明内容' } }] }, null, { layerDataIndex: index });
    assert.equal(block.style.background, undefined);
    assert.equal(block.style.backgroundSize, undefined);
    assert.equal(block.style.position, 'absolute');
    assert.equal(block.children.length, 2);
    assert.equal(block.children[1].text, '说明内容');
  }
  assert.equal(JSON.stringify(instructionBar), before);
});

test('side bar splitting retains the image for unsafe styles, effects or extra paint', () => {
  const group = instructionBar.info.find((n) => n.type === 'layer-group');
  const bar = instructionBar.info.find((n) => n.type === 'shape');
  const source = group.ddsImage.imageUrl;
  const index = buildLayerDataIndex(instructionBar);
  for (const style of [{ width: 318 }, { width: 'bad' }, { height: 2 }, { height: '50%' },
    { transform: 'scale(2)' }, { objectFit: 'contain' }, { opacity: 0.5 },
    { border: '1px solid red' }, { paddingLeft: 4 }, { backgroundSize: 'cover' },
    { backgroundPosition: '2px 0' }]) {
    assert.equal(resolveVectorStyles(`url(${source})`, index, style), null, JSON.stringify(style));
  }
  for (const [id, patch] of [
    [group.id, { opacity: 50 }], [group.id, { rotation: 180 }],
    [bar.id, { hasClippingMask: true }], [bar.id, { fills: [{ type: 'image' }] }],
    [bar.id, { blur: { isEnabled: true } }], [bar.id, { radius: [4, 0, 4, 0] }],
    [bar.id, { layerOriginFrame: { ...bar.layerOriginFrame, x: 119 } }]
  ]) {
    const ix = buildLayerDataIndex({ info: instructionBar.info.map((n) => n.id === id ? { ...n, ...patch } : n) });
    assert.equal(resolveVectorStyles(`url(${source})`, ix), null, id);
  }
  const extra = { ...bar, id: 'extra', layerOriginFrame: { ...bar.layerOriginFrame, x: 130 } };
  assert.equal(resolveVectorStyles(`url(${source})`, buildLayerDataIndex({ info: [...instructionBar.info, extra] })), null);
});

const riskBackground = require('../fixtures/risk-detail-background.json');

test('risk detail lone painted mask becomes a rounded CSS gradient without changing layout', () => {
  const group = riskBackground.info.find((n) => n.type === 'layer-group');
  const url = group.ddsImage.imageUrl;
  const before = JSON.stringify(riskBackground);
  const style = { width: 1184, height: 132, backgroundSize: '100% 100%',
    display: 'flex', flexDirection: 'column', margin: '16px 0 0 240px' };
  const styles = resolveVectorStyles(`url(${url}) 100% no-repeat`, buildLayerDataIndex(riskBackground), style);
  assert.deepEqual(styles, { background: 'linear-gradient(96.159576deg, rgba(240,243,252,1) 0.418746%, rgba(231,237,249,1) 45.462349%, rgba(234,242,255,1) 100%)', borderRadius: '4px' });
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [node] = buildTreeData({ type: 'lanhublock', props: { style: { ...style,
    background: `url(${url}) 100% no-repeat` } }, children: [
    { type: 'lanhutext', data: { value: '风险点统计' } }
  ] }, null, { layerDataIndex: buildLayerDataIndex(riskBackground) });
  assert.equal(node.style.background, styles.background);
  assert.equal(node.style.borderRadius, '4px');
  assert.equal(node.style.width, 1184);
  assert.equal(node.style.height, 132);
  assert.equal(node.style.margin, style.margin);
  assert.equal(node.children[0].text, '风险点统计');
  assert.equal(node.style.backgroundSize, undefined);
  assert.equal(JSON.stringify(riskBackground), before);
});

test('lone painted masks keep unsafe effects, bounds and extra clipped children as bitmaps', () => {
  const group = riskBackground.info.find((n) => n.type === 'layer-group');
  const mask = riskBackground.info.find((n) => n.hasClippingMask);
  const resolveMask = (extra, groupExtra = {}, others = []) => resolveVectorStyles(
    `url(${group.ddsImage.imageUrl}) 100% no-repeat`, buildLayerDataIndex({ info: [
      { ...group, ...groupExtra }, { ...mask, ...extra }, ...others
    ] }), { width: 1184, height: 132, backgroundSize: '100% 100%' });
  for (const extra of [{ rotation: 180 }, { isFlippedHorizontal: true }, { opacity: 50 },
    { clippingMaskMode: 1 }, { shouldBreakMaskChain: true }, { blur: { isEnabled: true } },
    { shadow: [{ type: '外阴影', offsetX: 2 }] }, { layers: [{}] },
    { ddsOriginFrame: { ...mask.ddsOriginFrame, width: 1185 } },
    { layerOriginFrame: { ...mask.layerOriginFrame, width: 1183 } }]) {
    assert.equal(resolveMask(extra), null, JSON.stringify(extra));
  }
  assert.equal(resolveMask({}, { rotation: 180 }), null);
  assert.equal(resolveMask({}, { ddsOriginFrame: { ...group.ddsOriginFrame, height: 133 } }), null);
  assert.equal(resolveMask({}, {}, [{ ...mask, id: 'extra', hasClippingMask: false }]), null);
});

const preventionBackgrounds = require('../fixtures/double-prevention-backgrounds.json');
const shadowPlate = preventionBackgrounds.info.find((n) => n.ddsImage?.imageUrl.includes('9c31961d'));
const blankMenu = preventionBackgrounds.info.find((n) => n.ddsImage?.imageUrl.includes('dadc703c'));
const expectedPlate = { background: 'rgba(255,255,255,1)', borderRadius: '4px 4px 0px 0px',
  boxShadow: '0px 0px 20px -2px rgba(219,219,219,0.5)' };
const resolvePrevention = (group, info = preventionBackgrounds.info, style = {}) =>
  resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, buildLayerDataIndex({ info }), style);

test('solid shadow groups render on the original CSS box, including future matching exports', () => {
  const before = JSON.stringify(preventionBackgrounds);
  assert.deepEqual(resolvePrevention(shadowPlate), expectedPlate);
  const child = preventionBackgrounds.info.find((n) => n.parentID === shadowPlate.id);
  const future = { ...shadowPlate, id: 'future-shadow', layerOriginFrame: { x: 10, y: 20, width: 200, height: 40 },
    ddsImage: { imageUrl: 'https://example.com/future-shadow.png' },
    ddsOriginFrame: { x: 4, y: 10, width: 220, height: 60 } };
  const shape = { ...child, parentID: future.id, layerOriginFrame: future.layerOriginFrame,
    width: 200, height: 40, shadow: [{ ...child.shadow[0], blurRadius: 12, spread: -2, offsetX: 4 }] };
  assert.deepEqual(resolvePrevention(future, [future, shape], { width: '200px', height: 40 }), {
    ...expectedPlate, boxShadow: '4px 0px 12px -2px rgba(219,219,219,0.5)' });
  assert.equal(JSON.stringify(preventionBackgrounds), before);
});

test('shadow plates reject wrong bounds, extra paint and resized CSS boxes', () => {
  const child = preventionBackgrounds.info.find((n) => n.parentID === shadowPlate.id);
  for (const patch of [{ rotation: 180 }, { opacity: 50 }, { blur: { isEnabled: true } },
    { shadow: [child.shadow[0], child.shadow[0]] },
    { shadow: [{ ...child.shadow[0], offsetX: 2 }] },
    { fills: [{ type: 'gradient' }] }]) {
    assert.equal(resolvePrevention(shadowPlate, [shadowPlate, { ...child, ...patch }]), null);
  }
  const cropped = { ...shadowPlate, ddsOriginFrame: { ...shadowPlate.ddsOriginFrame, width: 918 } };
  assert.equal(resolvePrevention(cropped, [cropped, child]), null);
  assert.equal(resolvePrevention(shadowPlate, [shadowPlate, child, { ...child, id: 'extra-shadow' }]), null);
  assert.equal(resolvePrevention(shadowPlate, undefined, { width: 919, height: 92 }), null);
  assert.equal(resolvePrevention(shadowPlate, undefined, { width: 'auto' }), null);
});

test('nested transparent menu clears only image paint and keeps layout and children', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const before = JSON.stringify(preventionBackgrounds);
  const index = buildLayerDataIndex(preventionBackgrounds);
  assert.deepEqual(resolvePrevention(blankMenu), {});
  const styles = [
    { width: 883, height: 56, background: `url(${shadowPlate.ddsImage.imageUrl}) -18px -18px no-repeat`,
      backgroundSize: '919px 92px', marginTop: 665, display: 'flex' },
    { width: 270, height: 14, backgroundImage: `url(${blankMenu.ddsImage.imageUrl})`,
      backgroundSize: '270px 14px', backgroundRepeat: 'no-repeat', marginLeft: -70, display: 'flex' }
  ];
  for (const [i, style] of styles.entries()) {
    const [node] = buildTreeData({ type: 'lanhublock', props: { style }, children: [
      { type: 'lanhutext', data: { value: '独立文字' } }
    ] }, null, { layerDataIndex: index });
    assert_node_style(node.style, i === 0 ? { width: 883, height: 56, marginTop: 665,
      display: 'flex', ...expectedPlate } : { width: 270, height: 14, marginLeft: -70, display: 'flex' });
    assert.equal(node.children[0].text, '独立文字');
  }
  const arrow = preventionBackgrounds.info.find((n) => n.name === '12px/线性/通用/向下' && n.type === 'layer-group');
  assert.equal(resolvePrevention(blankMenu, preventionBackgrounds.info.map((n) =>
    n === arrow ? { ...n, opacity: 100 } : n)), null);
  assert.equal(resolvePrevention(blankMenu, undefined, { filter: 'blur(2px)' }), null);
  assert.equal(JSON.stringify(preventionBackgrounds), before);
});

const checklistCard = require('../fixtures/checklist-gradient-card.json');
const checklistSvg = require('node:fs').readFileSync(require('node:path').join(__dirname,
  '../fixtures/checklist-gradient-card.svg'), 'utf8');
const checklistGroup = checklistCard.info.find((n) => n.type === 'layer-group' && n.image?.svgUrl);
const loadChecklist = async (source = checklistCard, svg = checklistSvg) => {
  const index = buildLayerDataIndex(source);
  await verifySolidShapeGroups(index, async (url, options) => {
    assert.equal(url, source.info.find((n) => n.type === 'layer-group' && n.image?.svgUrl).image.svgUrl);
    assert.equal(options.credentials, 'omit');
    assert.ok(options.signal instanceof AbortSignal);
    return { ok: true, text: async () => svg };
  });
  return index;
};

test('parameterized gradient cards derive dimensions, radius, stroke and multi-stop diagonal paint', async () => {
  const source = structuredClone(checklistCard);
  const group = source.info.find((node) => node.id === checklistGroup.id);
  const base = source.info.find((node) => node.borders?.length);
  group.layerOriginFrame.width = group.ddsOriginFrame.width = 360;
  group.layerOriginFrame.height = group.ddsOriginFrame.height = 460;
  base.layerOriginFrame.width = base.ddsOriginFrame.width = 360;
  base.layerOriginFrame.height = base.ddsOriginFrame.height = 460;
  base.radius = 8;
  base.points.forEach((point) => { point.cornerRadius = 8; });
  base.borders[0].thickness = 3;
  base.borders[0].color = { r: 11, g: 22, b: 33, a: 1 };
  const stops = [{ position: 0, color: { r: 255, g: 0, b: 0, a: 1 } },
    { position: 0.4, color: { r: 0, g: 255, b: 0, a: 1 } },
    { position: 1, color: { r: 0, g: 0, b: 255, a: 1 } }];
  base.fills[0].gradient = { type: 'linear', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, colorStops: stops };
  const svg = checklistSvg.replace('width="285px" height="387px" viewBox="0 0 285 387"',
    'width="360px" height="460px" viewBox="0 0 360 460"')
    .replace(/<linearGradient\b[^>]*id="linearGradient-1"[^>]*>[\s\S]*?<\/linearGradient>/,
      '<linearGradient id="linearGradient-1" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0" stop-color="#FF0000"/><stop offset="40%" stop-color="#00FF00"/><stop offset="1" stop-color="#0000FF"/></linearGradient>')
    .replace(/<path\b[^>]*id="矩形备份-11"[^>]*><\/path>/,
      '<rect id="矩形备份-11" x="1.5" y="1.5" width="357" height="457" rx="6.5" ry="6.5" fill="url(#linearGradient-1)" stroke="#0B1621" stroke-width="3"/>');
  const before = JSON.stringify(source);
  const index = await loadChecklist(source, svg);
  const styles = resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index, { width: 360, height: 460 });
  assert.ok(styles);
  assert.equal(styles.borderRadius, '8px');
  assert.equal(styles.boxShadow, 'inset 0 0 0 3px rgba(11,22,33,1)');
  assert.equal(styles.backgroundSize, '100% 100%, 100% 100%');
  const projected = { type: 'gradient', gradient: { type: 'linear',
    from: { x: 1.5 / 360, y: 1.5 / 460 }, to: { x: 358.5 / 360, y: 458.5 / 460 }, colorStops: stops } };
  const paint = resolve({ fills: [projected], layerOriginFrame: { x: 0, y: 0, width: 360, height: 460 },
    ddsOriginFrame: { x: 0, y: 0, width: 360, height: 460 } }).background;
  assert.ok(styles.backgroundImage.endsWith(paint));
  const decoration = decodeURIComponent(styles.backgroundImage.match(/data:image\/svg\+xml,([^"]+)/)[1]);
  assert.match(decoration, /viewBox="0 0 360 460"/);
  assert.doesNotMatch(decoration, /id="矩形备份-11"/);
  assert.match(decoration, /feGaussianBlur/);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [node] = buildTreeData({ type: 'lanhublock', style: { width: 360, height: 460,
    backgroundImage: `url(${group.ddsImage.imageUrl})` }, children: [{ type: 'lanhutext', value: '新卡片' }] },
  null, { layerDataIndex: index });
  assert.equal(node.children[0].text, '新卡片');
  assert.equal(node.style.backgroundImage, styles.backgroundImage);
  assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index, { width: 285 }), null);
  assert.equal(JSON.stringify(source), before);
  const implicitRadius = structuredClone(source);
  delete implicitRadius.info.find((node) => node.id === base.id).radius;
  const implicitIndex = await loadChecklist(implicitRadius, svg);
  assert.deepEqual(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, implicitIndex), styles);
  for (const invalid of [svg.replace('width="357"', 'width="356"'),
    svg.replace('rx="6.5"', 'rx="5"'), svg.replace('stop-color="#00FF00"', 'stop-color="#FFFFFF"'),
    svg.replace('offset="40%"', 'offset="invalid"'), svg.replace('viewBox="0 0 360 460"', 'viewBox="0 0 NaN 460"'),
    svg.replace('width="360px"', 'width="359px"'), svg.replace('<defs>', '<defs stop-opacity="0.5">'),
    svg.replace('<defs>', '<defs color-interpolation="linearRGB">')]) {
    const invalidIndex = await loadChecklist(source, invalid);
    assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, invalidIndex), null);
  }
  const square = structuredClone(source);
  const squareBase = square.info.find((node) => node.id === base.id);
  squareBase.radius = [0];
  squareBase.points.forEach((point) => { point.cornerRadius = 0; });
  const squareSvg = svg.replace('rx="6.5" ry="6.5" ', '');
  const squareIndex = await loadChecklist(square, squareSvg);
  assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, squareIndex).borderRadius, '0px');
});

test('checklist card splits CSS gradient and inset outline from clipped SVG highlights', async () => {
  const before = JSON.stringify(checklistCard);
  const index = await loadChecklist();
  const resolveCard = (url, style = {}) => resolveVectorStyles(`url(${url}) 100% no-repeat`, index, style);
  const styles = resolveCard(checklistGroup.ddsImage.imageUrl);
  assert.ok(styles);
  assert.deepEqual(resolveCard(`${checklistGroup.image.imageUrl}?x-oss-process=image/resize,w_285,h_387/format,png`), styles);
  assert.equal(styles.backgroundSize, '100% 100%, 100% 100%');
  assert.equal(styles.backgroundPosition, '0 0, 0 0');
  assert.equal(styles.borderRadius, '4px');
  assert.equal(styles.boxShadow, 'inset 0 0 0 2px rgba(255,255,255,1)');
  assert.match(styles.backgroundImage, /, linear-gradient\(180deg, rgba\(208,225,255,1\)/);
  const svg = decodeURIComponent(styles.backgroundImage.match(/data:image\/svg\+xml,([^"]+)/)[1]);
  assert.match(svg, /viewBox="0 0 285 387"/);
  assert.match(svg, /feGaussianBlur/);
  assert.match(svg, /opacity="0.539597284"/);
  assert.match(svg, /rotate\(-345/);
  assert.doesNotMatch(svg, /fill="url\(#linearGradient-1\)"/);
  assert.equal([...svg.matchAll(/<path\b[^>]*>/g)].filter((match) => !match[0].endsWith('/>')).length,
    [...svg.matchAll(/<\/path>/g)].length);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [node] = buildTreeData({ type: 'lanhublock', props: { style: {
    width: 285, height: 387, marginTop: 16, display: 'flex', flexDirection: 'column',
    background: `url(${checklistGroup.ddsImage.imageUrl}) 100% no-repeat`, backgroundSize: '100% 100%'
  } }, children: [{ type: 'lanhutext', data: { value: '清单分析' } }] }, null, { layerDataIndex: index });
  assert_node_style(node.style, { width: 285, height: 387, marginTop: 16, display: 'flex',
    flexDirection: 'column', ...styles });
  assert.equal(node.children[0].text, '清单分析');
  for (const style of [{ width: 286 }, { width: 'auto' }, { filter: 'blur(1px)' },
    { border: '2px solid white' }, { boxShadow: '0 0 2px black' }]) {
    assert.equal(resolveCard(checklistGroup.ddsImage.imageUrl, style), null);
  }
  assert.equal(JSON.stringify(checklistCard), before);
});

test('checklist SVG split accepts new export URLs, renamed IDs and equivalent XML formatting', async () => {
  const before = JSON.stringify(checklistCard);
  const source = structuredClone(checklistCard);
  source.info.find((n) => n.id === checklistGroup.id).image.svgUrl = 'https://example.com/new-card.svg';
  const variants = [
    checklistSvg,
    checklistSvg.replace(/linearGradient-1/g, '底板渐变').replace(/mask-4/g, '装饰遮罩')
      .replace(/path-3/g, '裁剪路径'),
    checklistSvg.replace(/="([^"]*)"/g, " = '$1'")
      .replace("viewBox = '0 0 285 387'", "viewBox = '0, 0, 285, 387'")
      .replace(/><\/path>/g, '>\n  </path>'),
    checklistSvg.replace(/><\/path>/g, '/>')
  ];
  for (const svg of variants) {
    const index = await loadChecklist(source, svg);
    const styles = resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index);
    assert.ok(styles);
    assert.equal(styles.boxShadow, 'inset 0 0 0 2px rgba(255,255,255,1)');
    const decoration = decodeURIComponent(styles.backgroundImage.match(/data:image\/svg\+xml,([^"]+)/)[1]);
    assert.doesNotMatch(decoration, /id\s*=\s*["']矩形备份-11["']/);
  }
  assert.equal(JSON.stringify(checklistCard), before);
});

test('checklist SVG plate rejects inherited effects and non-neutral ancestor transforms', async () => {
  for (const attributes of ['opacity="0.5"', 'fill-opacity="0.5"', 'stroke-opacity="0.5"',
    'opacity="invalid"', 'filter="url(#filter-6)"', 'mask="url(#mask-4)"',
    'clip-path="url(#path-3)"', 'display="none"', 'visibility="hidden"',
    'transform="translate(1 0)"', 'transform="scale(2)"', 'transform="rotate(90)"',
    'transform="translate(invalid)"', 'transform="translate(1, 2, 3)"']) {
    const svg = checklistSvg.replace('<g id="【web】"', `<g ${attributes} id="【web】"`);
    const index = await loadChecklist(checklistCard, svg);
    assert.equal(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), null, attributes);
  }
  for (const attributes of ['opacity="1" fill-opacity="1" stroke-opacity="1"',
    'filter="none" mask="none" clip-path="none" display="inline" visibility="visible"',
    'transform="translate(1, 2) translate(-1 -2)"']) {
    const svg = checklistSvg.replace('<g id="【web】"', `<g ${attributes} id="【web】"`);
    const index = await loadChecklist(checklistCard, svg);
    assert.ok(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), attributes);
  }
  const shifted = checklistSvg.replace('translate(240.000000, 172.000000)', 'translate(241, 172)');
  const index = await loadChecklist(checklistCard, shifted);
  assert.equal(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), null);
});

test('checklist card preserves bitmap on failed SVG loads or unsafe markup', async () => {
  for (const svg of [checklistSvg.replace('</svg>', '<script>alert(1)</script></svg>'),
    checklistSvg.replace('xlink:href="#path-3"', 'xlink:href="https://example.com/external.svg"'),
    checklistSvg.replace('id="mask-4"', 'id="other-mask"'),
    checklistSvg.replace('viewBox="0 0 285 387"', 'viewBox="0 0 286 387"'),
    checklistSvg.replace('id="path-3"', 'id="path-5"'),
    checklistSvg.replace('stroke-width="2"', 'stroke-width="2" onclick="alert(1)"'),
    checklistSvg.replace('<path d=', '<path style="fill:red" d='),
    checklistSvg.replace('</svg>', '<image href="https://example.com/a.png"/></svg>'),
    checklistSvg.replace('</svg>', '<use href="https://example.com/a.svg"/></svg>'),
    checklistSvg.replace('fill="url(#linearGradient-1)"', 'fill="url(https://example.com/a.svg)"'),
    checklistSvg.replace('<defs>', '<defs broken>'),
    checklistSvg.replace('</defs>', '</g>'),
    checklistSvg.replace('</svg>', ''),
    checklistSvg.replace('</svg>', '<</svg>'),
    checklistSvg.replace('stop-color="#D0E1FF"', 'stop-color="#FF0000"'),
    checklistSvg.replace('y1="102.815838%"', 'y1="50%"'),
    checklistSvg.replace('id="linearGradient-1"', 'id="linearGradient-1" gradientTransform="rotate(90)"'),
    checklistSvg.replace('M281,1 C281.828427', 'M280,1 C281.828427'),
    checklistSvg.replace('M281,1 C281.828427', '1 281,1 C281.828427'),
    checklistSvg.replace('<g id="【web】"', '<g xml:base="https://example.com/" id="【web】"'),
    checklistSvg.replace('id="矩形备份-11"', 'id="矩形备份-11" opacity="0.5"'),
    checklistSvg.replace('</svg>', '<use href="#矩形备份-11"/></svg>')]) {
    const index = await loadChecklist(checklistCard, svg);
    assert.equal(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), null);
  }
  for (const fetchImpl of [async () => ({ ok: false }), async () => { throw new Error('blocked'); }]) {
    const index = buildLayerDataIndex(checklistCard);
    await verifySolidShapeGroups(index, fetchImpl);
    assert.equal(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), null);
  }
});

test('identical repeated cards share SVG verification while real conflicts retain the bitmap', async () => {
  const before = JSON.stringify(checklistCard);
  const ids = new Map(checklistCard.info.map((node) => [node.id, `${node.id}-copy`]));
  const copies = structuredClone(checklistCard.info);
  for (const node of copies) {
    node.id = ids.get(node.id);
    if (ids.has(node.parentID)) node.parentID = ids.get(node.parentID);
    for (const key of ['layerOriginFrame', 'ddsOriginFrame']) {
      if (node[key]) { node[key].x += 500; node[key].y += 500; }
    }
  }
  const index = buildLayerDataIndex({ info: [...checklistCard.info, ...copies] });
  assert.ok(index[checklistGroup.ddsImage.imageUrl]?.gradientCard);
  let calls = 0;
  await verifySolidShapeGroups(index, async () => {
    calls++;
    return { ok: true, text: async () => checklistSvg };
  });
  assert.equal(calls, 1);
  const expected = resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, await loadChecklist());
  assert.deepEqual(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), expected);
  assert.deepEqual(resolveVectorStyles(`url(${checklistGroup.image.imageUrl})`, index), expected);
  const other = copies.find((node) => node.id === ids.get(checklistGroup.id));
  other.image.svgUrl = 'https://example.com/different.svg';
  const conflicting = buildLayerDataIndex({ info: [...checklistCard.info, ...copies] });
  assert.equal(conflicting[checklistGroup.ddsImage.imageUrl], null);
  assert.equal(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, conflicting), null);
  other.image.svgUrl = checklistGroup.image.svgUrl;
  const otherBase = copies.find((node) => node.borders?.length);
  otherBase.radius = [8];
  otherBase.points.forEach((point) => { point.cornerRadius = 8; });
  const paintConflict = buildLayerDataIndex({ info: [...checklistCard.info, ...copies] });
  assert.equal(paintConflict[checklistGroup.ddsImage.imageUrl], null);
  assert.equal(JSON.stringify(checklistCard), before);
});

test('card asset verification bounds concurrency and shares same-URL loads', async () => {
  const makeCards = (shared) => {
    const info = [];
    const urls = [];
    for (let i = 0; i < 7; i++) {
      const nodes = structuredClone(checklistCard.info);
      const ids = new Map(nodes.map((node) => [node.id, `${node.id}-${i}`]));
      for (const node of nodes) {
        node.id = ids.get(node.id);
        if (ids.has(node.parentID)) node.parentID = ids.get(node.parentID);
        if (node.ddsImage) node.ddsImage.imageUrl = `https://example.com/${node.id}.png`;
        if (node.image?.imageUrl) node.image.imageUrl = `https://example.com/${node.id}-image.png`;
        if (node.image?.svgUrl) node.image.svgUrl = `https://example.com/card-${shared ? 'shared' : i}.svg`;
      }
      urls.push(nodes.find((node) => node.image?.svgUrl).ddsImage.imageUrl);
      info.push(...nodes);
    }
    return { index: buildLayerDataIndex({ info }), urls };
  };
  for (const shared of [false, true]) {
    const { index, urls } = makeCards(shared);
    let active = 0;
    let peak = 0;
    let calls = 0;
    const releases = [];
    const pending = verifySolidShapeGroups(index, async () => {
      calls++;
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => releases.push(resolve));
      active--;
      return { ok: true, text: async () => checklistSvg };
    });
    await new Promise(setImmediate);
    assert.equal(peak, shared ? 1 : 4);
    while (releases.length) {
      releases.splice(0).forEach((release) => release());
      await new Promise(setImmediate);
    }
    await pending;
    assert.equal(calls, shared ? 1 : 7);
    for (const url of urls) assert.ok(resolveVectorStyles(`url(${url})`, index));
  }
  const { index, urls } = makeCards(false);
  await verifySolidShapeGroups(index, async (url) => {
    if (url.endsWith('card-0.svg')) return new Promise(() => {});
    return { ok: true, text: async () => checklistSvg };
  }, { timeoutMs: 20 });
  assert.equal(resolveVectorStyles(`url(${urls[0]})`, index), null);
  for (const url of urls.slice(1)) assert.ok(resolveVectorStyles(`url(${url})`, index));
});

test('card asset timeouts cover both fetch and body loading and keep the original bitmap', async () => {
  for (const phase of ['fetch', 'body']) {
    const index = buildLayerDataIndex(checklistCard);
    let signal;
    await verifySolidShapeGroups(index, async (url, options) => {
      signal = options.signal;
      if (phase === 'fetch') return new Promise(() => {});
      return { ok: true, text: async () => new Promise(() => {}) };
    }, { timeoutMs: 20 });
    assert.equal(signal.aborted, true);
    assert.equal(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), null);
  }
});

test('checklist card accepts omitted opaque defaults but retains explicit opacity validation', async () => {
  const source = structuredClone(checklistCard);
  for (const layer of source.info) if (layer.opacity === 100) delete layer.opacity;
  const expected = resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, await loadChecklist());
  const index = await loadChecklist(source);
  assert.deepEqual(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), expected);
  const opaqueLayers = checklistCard.info.filter((layer) => layer.opacity === 100
    && !layer.shadow?.some((shadow) => shadow.isEnabled !== false));
  for (const layer of opaqueLayers) {
    for (const opacity of [0, 50, -1, 101, '100', null]) {
      const changed = { info: checklistCard.info.map((node) => node.id === layer.id ? { ...node, opacity } : node) };
      const changedIndex = buildLayerDataIndex(changed);
      assert.equal(changedIndex[checklistGroup.ddsImage.imageUrl]?.gradientCard, undefined,
        `${layer.id}: ${opacity}`);
    }
  }
  const changedHighlights = { info: checklistCard.info.map((node) => node.opacity === 54
    ? { ...node, opacity: undefined } : node) };
  assert.ok(buildLayerDataIndex(changedHighlights)[checklistGroup.ddsImage.imageUrl]?.gradientCard);
});

test('parameterized cards reject unsupported masks, highlight effects and extra paint', async () => {
  const mask = checklistCard.info.find((n) => n.hasClippingMask);
  const highlight = checklistCard.info.find((n) => n.rotation === 345);
  const base = checklistCard.info.find((n) => n.borders?.length);
  for (const [target, extra] of [[mask, { clippingMaskMode: 1 }],
    [mask, { layerOriginFrame: { ...mask.layerOriginFrame, width: 280 } }],
    [highlight, { rotation: NaN }], [highlight, { opacity: -1 }],
    [highlight, { points: highlight.points.map((point, i) => i ? point : {
      ...point, hasCurveFrom: true
    }) }], [base, { fills: [] }], [base, { radius: [4, 8, 4, 8] }]]) {
    const data = { info: checklistCard.info.map((n) => n === target ? { ...n, ...extra } : n) };
    const index = buildLayerDataIndex(data);
    let fetched = false;
    await verifySolidShapeGroups(index, async () => { fetched = true; throw new Error('unexpected fetch'); });
    assert.equal(fetched, false);
    assert.equal(resolveVectorStyles(`url(${checklistGroup.ddsImage.imageUrl})`, index), null);
  }
});

const hazardCapsule = require('../fixtures/translucent-hazard-capsule.json');
const capsuleStyle = { backgroundSize: '93px 25px', display: 'flex', padding: '2px 10px 3px 4px' };
const resolveCapsule = (layer = hazardCapsule, style = capsuleStyle, position = '-1px 0px no-repeat') =>
  resolveVectorStyles(`url("${hazardCapsule.ddsImage.imageUrl}") ${position}`,
    buildLayerDataIndex({ info: [layer] }), style);

test('converts the real translucent capsule to plain CSS without raster offsets', () => {
  const before = JSON.stringify(hazardCapsule);
  const styles = resolveCapsule();
  assert.deepEqual(styles, { background: 'rgba(0,0,0,0.65)', borderRadius: '999px' });
  assert.equal(styles.backgroundSize, undefined);
  assert.equal(styles.opacity, undefined);
  assert.equal(styles.width, undefined);
  assert.equal(JSON.stringify(hazardCapsule), before);
});

test('translucent capsule keeps unsupported effects, crop bounds and ambiguous background sizing as bitmaps', () => {
  for (const extra of [
    { rotation: 5 }, { isFlippedHorizontal: true }, { hasClippingMask: true },
    { opacity: -1 }, { opacity: 101 }, { blur: { isEnabled: true } },
    { shadow: [{ isEnabled: true }] }, { borders: [{ isEnabled: true }] },
    { radius: [4] }, { radius: [100, 100, 4, 100] },
    { ddsOriginFrame: { ...hazardCapsule.ddsOriginFrame, width: 92 } }
  ]) assert.equal(resolveCapsule({ ...hazardCapsule, ...extra }), null);
  for (const extra of [{ transform: 'scale(2)' }, { opacity: 0.5 }, { backgroundSize: '100% 100%' }]) {
    assert.equal(resolveCapsule(hazardCapsule, { ...capsuleStyle, ...extra }), null);
  }
  assert.equal(resolveCapsule(hazardCapsule, capsuleStyle, '100% no-repeat'), null);
});

const gradientLabel = require('../fixtures/gradient-label.json');
const labelStyle = { width: 64, height: 24, paddingTop: 3, paddingBottom: 3, paddingLeft: 8, paddingRight: 8 };
const resolveLabel = (layer = gradientLabel, style = labelStyle) => resolveVectorStyles(
  `url("${gradientLabel.ddsImage.imageUrl}") 100% no-repeat`, buildLayerDataIndex({ info: [layer] }), style
);

test('gradient border padding rounds near-zero subtraction and keeps real deficits as bitmaps', () => {
  const layer = structuredClone(gradientLabel);
  layer.borders[0].thickness = 2.64;
  const styles = resolveLabel(layer, { width: 64, height: 24,
    padding: '2.6399999999999864px 2.6400000000000006px 16.639999999999986px 2.64px' });
  assert.equal(styles.padding, '0px 0px 14px 0px');
  assert.deepEqual(['Top', 'Right', 'Bottom', 'Left'].map((side) => styles[`padding${side}`]), [0, 0, 14, 0]);
  assert.equal(resolveLabel(layer, { width: 64, height: 24, padding: '2.639px' }), null);
});

test('gradient border probes stay paint-only while layout styles must prove padding', () => {
  // Source analysis probes this rule with no style at all to compile a decoration or a
  // gate result, so the paint must not invent padding keys those consumers reject.
  const probe = resolveLabel(gradientLabel, {});
  assert.equal(probe.border, '1px solid transparent');
  assert.equal(probe.boxSizing, 'border-box');
  assert.equal(probe.padding, undefined);
  for (const side of ['Top', 'Right', 'Bottom', 'Left']) assert.equal(probe[`padding${side}`], undefined, side);
  // A layout-bearing style cannot pay the transparent border back without explicit px
  // padding, so it keeps the bitmap instead of shifting the content box.
  for (const style of [{ width: 64, height: 24 }, { display: 'flex' },
    { background: `url("${gradientLabel.ddsImage.imageUrl}") 100% no-repeat` }]) {
    assert.equal(resolveLabel(gradientLabel, style), null, JSON.stringify(style));
  }
});

test('converts the real masked gradient label without moving its text', () => {
  const before = JSON.stringify(gradientLabel);
  const styles = resolveLabel();
  assert.ok(styles.background.startsWith('linear-gradient('));
  assert.ok(styles.background.includes('rgba(81,140,254,1)'));
  assert.ok(styles.background.includes('rgba(49,175,237,1)'));
  assert.ok(styles.background.includes('rgba(19,136,251,1)'));
  assert.ok(styles.background.includes('border-box padding-box, linear-gradient(-90deg,'));
  assert.ok(styles.background.endsWith('border-box border-box'));
  assert.equal(styles.borderRadius, '14px');
  assert.equal(styles.border, '1px solid transparent');
  assert.equal(styles.boxSizing, 'border-box');
  assert.equal(styles.paddingTop, 2);
  assert.equal(styles.paddingBottom, 2);
  assert.equal(styles.paddingLeft, 7);
  assert.equal(styles.paddingRight, 7);
  assert.equal(JSON.stringify(gradientLabel), before);
});

test('simple rectangle fills become ordered CSS backgrounds without flattening transparency', () => {
  const frame = { x: 10, y: 20, width: 120, height: 60 };
  const bottom = { type: 'color', color: { r: 0, g: 0, b: 255, a: 1 } };
  const highlight = { type: 'gradient', opacity: 0.5, gradient: { type: 'linear',
    from: { x: 0, y: 0 }, to: { x: 0, y: 1 }, colorStops: [
      { position: 0, color: { r: 255, g: 255, b: 255, a: 1 } },
      { position: 1, color: { r: 255, g: 255, b: 255, a: 0 } }
    ] } };
  const top = { type: 'color', opacity: 0.5, color: { r: 255, g: 0, b: 0, a: 0.5 } };
  const layer = rectangle({ fills: [bottom, { type: 'image', isEnabled: false }, highlight, top], radius: [6],
    layerOriginFrame: frame, ddsOriginFrame: { ...frame } });
  const before = JSON.stringify(layer);
  const index = buildLayerDataIndex({ info: [layer] });
  const expected = { background: 'linear-gradient(rgba(255,0,0,0.25), rgba(255,0,0,0.25)), linear-gradient(180deg, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 100%), linear-gradient(rgba(0,0,255,1), rgba(0,0,255,1))', borderRadius: '6px' };
  assert.deepEqual(resolveVectorStyles(`url(${url})`, index), expected);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  for (const type of ['lanhublock', 'lanhuimage']) {
    const [node] = buildTreeData({ type, value: url, style: { width: 120, height: 60,
      ...(type === 'lanhublock' ? { backgroundImage: `url(${url})` } : {}) },
      children: [{ type: 'lanhutext', value: '文字' }] }, null, { layerDataIndex: index });
    assert.equal(node.type, 'block');
    assert.equal(node.style.background, expected.background);
    assert.equal(node.style.opacity, undefined);
    assert.equal(node.children[0].text, '文字');
  }
  assert.equal(JSON.stringify(layer), before);
  for (const patch of [{ opacity: 50 }, { rotation: 10 }, { blur: { isEnabled: true } },
    { hasClippingMask: true }, { blendMode: 1 }, { layers: [{}] },
    { borders: [{ type: 'color', position: 'inside', thickness: 1, color }] },
    { shadow: [{ type: '外阴影', color }] }, { ddsOriginFrame: { ...frame, width: 121 } },
    { fills: [bottom, { ...top, blendMode: 1 }] }, { fills: [bottom, { type: 'image' }] },
    { fills: [bottom, { ...highlight, gradient: { ...highlight.gradient, type: 'radial' } }] }]) {
    assert.equal(resolve({ ...layer, ...patch }), null, JSON.stringify(patch));
  }
  assert.equal(resolveVectorStyles(`url(${url})`, index, { width: 240 }), null);
  assert.equal(resolveVectorStyles(`url(${url})`, index, { backgroundBlendMode: 'multiply' }), null);
  const group = { id: 'multi-group', type: 'layer-group', ddsImage: { imageUrl: url },
    layerOriginFrame: frame, ddsOriginFrame: { ...frame } };
  const child = { ...layer, id: 'multi-shape', parentID: group.id, ddsImage: undefined };
  const groupIndex = buildLayerDataIndex({ info: [group, child] });
  assert.deepEqual(resolveVectorStyles(`url(${url})`, groupIndex), expected);
});

test('bakes single-solid layer opacity into alpha without dimming child text', () => {
  const frame = { x: 10, y: 20, width: 100, height: 40 };
  const layer = rectangle({ opacity: 50, radius: [4], layerOriginFrame: frame,
    ddsOriginFrame: { ...frame }, fills: [{ type: 'color', color, opacity: 0.8 }] });
  const before = JSON.stringify(layer);
  const index = buildLayerDataIndex({ info: [layer] });
  const styles = resolveVectorStyles(`url(${url})`, index);
  assert.deepEqual(styles, { background: 'rgba(10,20,30,0.2)', borderRadius: '4px' });
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [panel] = buildTreeData({ type: 'lanhublock', style: { backgroundImage: `url(${url})` },
    children: [{ type: 'lanhutext', data: { value: '不透明文字' } }] }, null, { layerDataIndex: index });
  assert.equal(panel.style.background, styles.background);
  assert.equal(panel.style.opacity, undefined);
  assert.equal(panel.children[0].text, '不透明文字');
  assert.equal(JSON.stringify(layer), before);
  assert.equal(resolve({ opacity: 0 }).background, 'rgba(10,20,30,0)');
  assert.equal(resolve({ opacity: 50, fills: [{ fillType: 0, color }] }).background, 'rgba(10,20,30,0.25)');
});

test('translucent solid rectangles retain bitmaps for effects, crops and malformed opacity', () => {
  const frame = { x: 10, y: 20, width: 100, height: 40 };
  const layer = rectangle({ opacity: 50, layerOriginFrame: frame, ddsOriginFrame: { ...frame } });
  for (const extra of [{ opacity: -1 }, { opacity: 101 }, { opacity: '50' },
    { hasClippingMask: true }, { blur: { isEnabled: true } }, { rotation: 10 },
    { isFlippedHorizontal: true, radius: [4, 0, 0, 0] }, { blendMode: 1 }, { layers: [{}] },
    { borders: [{ type: 'color', color, thickness: 1, position: 'inside' }] },
    { shadow: [{ type: '外阴影', color }] },
    { fills: [{ type: 'color', color, opacity: 100 }] },
    { fills: [{ type: 'color', color }, { type: 'color', color }] },
    { ddsOriginFrame: undefined },
    { ddsOriginFrame: { ...frame, height: 39 } },
    { ddsOriginFrame: { ...frame, x: 9, width: 101 } }]) {
    assert.equal(resolve({ ...layer, ...extra }), null, JSON.stringify(extra));
  }
});

test('bakes single-gradient layer opacity into stops without dimming child text', () => {
  const layer = rectangle({ opacity: 50, radius: [6],
    layerOriginFrame: { x: 22, y: 148, width: 329, height: 115 },
    ddsOriginFrame: { x: 22, y: 148, width: 329, height: 115 },
    fills: [{ type: 'gradient', opacity: 0.8, gradient: { type: 'linear',
      from: { x: 0, y: 0 }, to: { x: 0, y: 1 },
      colorStops: [{ position: 0, color: { r: 227, g: 245, b: 255, a: 1 } },
        { position: 1, color: { r: 176, g: 255, b: 251, a: 0.5 } }] } }] });
  const before = JSON.stringify(layer);
  const index = buildLayerDataIndex({ info: [layer] });
  const styles = resolveVectorStyles(`url(${url})`, index);
  assert.equal(styles.background, 'linear-gradient(180deg, rgba(227,245,255,0.4) 0%, rgba(176,255,251,0.2) 100%)');
  assert.equal(styles.borderRadius, '6px');
  assert.equal(styles.opacity, undefined);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [panel] = buildTreeData({ type: 'lanhublock', style: { backgroundImage: `url(${url})` },
    children: [{ type: 'lanhutext', data: { value: '已捕获' } }] }, null, { layerDataIndex: index });
  assert.equal(panel.style.opacity, undefined);
  assert.equal(panel.children[0].text, '已捕获');
  assert.equal(JSON.stringify(layer), before);
  for (const extra of [{ opacity: -1 }, { opacity: 101 }, { opacity: '50' },
    { hasClippingMask: true }, { blur: { isEnabled: true } },
    { borders: [{ type: 'color', color, thickness: 1, position: 'inside' }] },
    { shadow: [{ type: '外阴影', color }] },
    { fills: [{ ...layer.fills[0], opacity: 100 }] }]) {
    assert.equal(resolve({ ...layer, ...extra }), null);
  }
});

test('supports opaque solid fill under a gradient border with only numerical drift', () => {
  const layer = { ...gradientLabel,
    layerOriginFrame: { ...gradientLabel.layerOriginFrame, x: gradientLabel.layerOriginFrame.x - 4e-13,
      width: gradientLabel.layerOriginFrame.width + 4e-13 },
    fills: [{ type: 'color', color: { r: 241, g: 245, b: 255, a: 1 } }] };
  const before = JSON.stringify(layer);
  const styles = resolveLabel(layer);
  assert.ok(styles.background.startsWith('linear-gradient(rgba(241,245,255,1), rgba(241,245,255,1)) border-box padding-box,'));
  assert.equal(styles.border, '1px solid transparent');
  assert.equal(styles.paddingLeft, 7);
  assert.equal(JSON.stringify(layer), before);
  for (const extra of [
    { layerOriginFrame: { ...layer.layerOriginFrame, x: layer.ddsOriginFrame.x + 0.01 } },
    { fills: [{ type: 'color', color: { ...layer.fills[0].color, a: 0.5 } }] },
    { fills: [{ ...layer.fills[0], opacity: 0.5 }] }
  ]) assert.equal(resolveLabel({ ...layer, ...extra }), null);
  assert.equal(resolveLabel(layer, { ...labelStyle, width: '100%' }), null);
  assert.equal(resolveLabel(layer, { ...labelStyle, width: 65 }), null);
});

const statusLabels = require('../fixtures/status-labels.json');

test('splits status labels into a flexible CSS plate and fixed-size SVG corner decoration', () => {
  const before = JSON.stringify(statusLabels);
  const index = buildLayerDataIndex(statusLabels);
  const groups = statusLabels.info.filter((layer) => index[layer.ddsImage?.imageUrl]?.statusLabel);
  assert.equal(groups.length, 2);
  for (const group of groups) {
    const result = resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index);
    assert.equal(result.position, 'relative');
    assert.equal(result.isolation, 'isolate');
    const [base, decoration] = result.decorationNodes;
    assert.ok(base.background.startsWith('linear-gradient('));
    assert.deepEqual([base.top, base.bottom, base.left, base.right], [4, 0, 0, 0]);
    assert.equal(base.boxShadow, 'inset 0 0 0 0.6px rgba(255,255,255,1)');
    assert.equal(base.width, undefined);
    assert.equal(decoration.width, 34);
    assert.equal(decoration.height, 28);
    assert.equal(decoration.pointerEvents, 'none');
    const svg = decodeURIComponent(decoration.background.match(/data:image\/svg\+xml,([^"]+)/)[1]);
    assert.ok(svg.includes('stroke-width="1.2"'));
    assert.ok(svg.includes('clip-path="url(#tab)"'));
    assert.ok(!svg.includes('<text'));
    if (group.id === 'F63C6497-2A99-4C5E-9D22-B1E21B8D7A3F') {
      assert.ok(svg.includes('translate(7 11)'));
      assert.ok(!decoration.background.includes('SketchPng'));
    } else {
      assert.ok(decoration.background.includes('SketchPng2693b198'));
      assert.ok(decoration.background.includes('5px 6px / 16px 16px'));
    }
    assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index, { position: 'absolute' }).position, 'absolute');
  }
  assert.equal(JSON.stringify(statusLabels), before);
});

test('status labels keep the bitmap when tab geometry, paint or icon structure is unsupported', () => {
  const group = statusLabels.info.find((layer) => layer.id === 'F63C6497-2A99-4C5E-9D22-B1E21B8D7A3F');
  const entries = statusLabels.info.filter((layer) => layer.parentID === group.id);
  const [base, tab, iconGroup] = entries;
  const change = (id, extra) => statusLabels.info.map((layer) => layer.id === id ? { ...layer, ...extra } : layer);
  const resolveInfo = (info, style) => resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, buildLayerDataIndex({ info }), style);
  for (const extra of [{ opacity: 50 }, { rotation: 10 }, { hasClippingMask: true },
    { layerOriginFrame: { ...group.layerOriginFrame, width: 138 } }]) {
    assert.equal(resolveInfo(change(group.id, extra)), null);
  }
  for (const extra of [{ isFlippedHorizontal: false }, { blur: { isEnabled: true } },
    { borders: [{ ...tab.borders[0], position: 'outside' }] },
    { points: tab.points.map((point, i) => i === 0 ? { ...point, hasCurveTo: true } : point) }]) {
    assert.equal(resolveInfo(change(tab.id, extra)), null);
  }
  assert.equal(resolveInfo(change(base.id, { fills: [{ ...base.fills[0], opacity: 0.5 }] })), null);
  assert.equal(resolveInfo(statusLabels.info.filter((layer) => layer.id !== iconGroup.id)), null);
  assert.equal(resolveInfo(statusLabels.info, { transform: 'rotate(1deg)' }), null);
});

const voiceButton = require('../fixtures/voice-input-button.json');
const voiceGroup = voiceButton.info.find((layer) => layer.type === 'layer-group');
const voiceStyle = { padding: '4px 8px 4px 8px', display: 'flex', flexDirection: 'row' };

test('matching borders ignore key order and metadata but retain paint and effect validation', () => {
  const reverse = (value) => Array.isArray(value) ? value.map(reverse)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverse(item)])) : value;
  for (const source of [statusLabels, voiceButton]) {
    const originalIndex = buildLayerDataIndex(source);
    const groups = source.info.filter((node) => originalIndex[node.ddsImage?.imageUrl]?.statusLabel
      || originalIndex[node.ddsImage?.imageUrl]?.capsuleDecoration);
    assert.ok(groups.length);
    const changed = structuredClone(source);
    for (const node of changed.info) {
      if (!node.borders?.length) continue;
      node.borders = node.borders.map((border) => ({ ...reverse(border), name: 'export metadata',
        position: 'inside', opacity: border.opacity ?? 1, blendMode: border.blendMode ?? 0 }));
    }
    const changedIndex = buildLayerDataIndex(changed);
    for (const group of groups) {
      const value = `url(${group.ddsImage.imageUrl})`;
      const style = source === voiceButton ? voiceStyle : {};
      assert.deepEqual(resolveVectorStyles(value, changedIndex, style), resolveVectorStyles(value, originalIndex, style));
    }
    const target = source === voiceButton ? source.info[0]
      : source.info.find((node) => node.isFlippedHorizontal && node.borders?.length);
    for (const patch of [{ thickness: target.borders[0].thickness + 1 }, { position: 'outside' },
      { opacity: 0.5 }, { blendMode: 1 }, { opacity: 100 }, { type: 'unknown' }]) {
      const info = source.info.map((node) => node.id === target.id
        ? { ...node, borders: [{ ...node.borders[0], ...patch }] } : node);
      const index = buildLayerDataIndex({ info });
      const group = groups.find((node) => node.id === target.parentID) || groups[0];
      assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index,
        source === voiceButton ? voiceStyle : {}), null, JSON.stringify(patch));
    }
  }
});

test('converts the voice capsule to CSS paint and SVG-only highlights without baking text', () => {
  const before = JSON.stringify(voiceButton);
  const index = buildLayerDataIndex(voiceButton);
  const styles = resolveVectorStyles(`url(${voiceGroup.ddsImage.imageUrl}) 100% no-repeat`, index, voiceStyle);
  assert.ok(styles.background.startsWith('url("data:image/svg+xml,'));
  assert.ok(styles.background.includes('no-repeat border-box border-box, linear-gradient('));
  assert.ok(styles.background.includes('border-box padding-box, linear-gradient(-90deg,'));
  assert.equal(styles.borderRadius, '14px');
  assert.equal(styles.border, '1px solid transparent');
  assert.equal(styles.padding, '3px 7px 3px 7px');
  assert.equal(styles.boxSizing, 'border-box');
  assert.equal(styles.width, undefined);
  assert.equal(styles.height, undefined);
  assert.equal(styles.opacity, undefined);
  const svg = decodeURIComponent(styles.background.match(/data:image\/svg\+xml,([^"]+)/)[1]);
  assert.equal((svg.match(/<ellipse /g) || []).length, 2);
  assert.ok(svg.includes('rgba(149,255,252,0.2552)'));
  assert.ok(svg.includes('feGaussianBlur'));
  assert.ok(svg.includes('preserveAspectRatio="none"'));
  assert.ok(!svg.includes('<text') && !svg.includes('<rect') && !svg.includes('<linearGradient'));
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [button] = buildTreeData({ type: 'lanhublock', props: { style: {
    ...voiceStyle, background: `url(${voiceGroup.ddsImage.imageUrl})`, backgroundSize: '100% 100%' } },
    children: [{ type: 'lanhutext', data: { value: '语音输入更多内容' } }] }, null, { layerDataIndex: index });
  assert.equal(button.children[0].text, '语音输入更多内容');
  assert.equal(button.style.width, undefined);
  assert.equal(button.style.backgroundSize, undefined);
  assert.ok(!button.style.background.includes('SketchPng'));
  assert.equal(JSON.stringify(voiceButton), before);
});

test('voice capsule falls back for changed masks, extra effects and unsupported glow paint', () => {
  const resolveInfo = (info, style = voiceStyle) => resolveVectorStyles(`url(${voiceGroup.ddsImage.imageUrl})`,
    buildLayerDataIndex({ info }), style);
  const modify = (id, extra) => voiceButton.info.map((layer) => layer.id === id ? { ...layer, ...extra } : layer);
  for (const extra of [{ opacity: 50 }, { rotation: 5 }, { hasClippingMask: true },
    { blur: { isEnabled: true } }, { shadow: [{ type: '外阴影' }] }]) {
    assert.equal(resolveInfo(modify(voiceGroup.id, extra)), null);
  }
  const [outline, base, glow] = voiceButton.info;
  for (const extra of [{ radius: [10] }, { clippingMaskMode: 1 }, { shouldBreakMaskChain: true },
    { fills: base.fills }, { borders: [{ ...outline.borders[0], thickness: 2 }] }]) {
    assert.equal(resolveInfo(modify(outline.id, extra)), null);
  }
  for (const extra of [{ ddsType: 'rectangle' }, { opacity: -1 }, { hasClippingMask: true },
    { blur: { ...glow.blur, blurType: 1 } }, { blur: { ...glow.blur, radius: 10 } },
    { fills: [{ ...glow.fills[0], blendMode: 1 }] }]) {
    assert.equal(resolveInfo(modify(glow.id, extra)), null);
  }
  assert.equal(resolveInfo(voiceButton.info.filter((layer) => layer.id !== glow.id)), null);
  assert.equal(resolveInfo(voiceButton.info, { ...voiceStyle, padding: '0px' }), null);
  assert.equal(resolveInfo(voiceButton.info, { ...voiceStyle, transform: 'rotate(5deg)' }), null);
});

const applicationBackgrounds = require('../fixtures/ai-application-backgrounds.json');
const decodeBackgroundSvg = (background) => decodeURIComponent(background.match(/data:image\/svg\+xml,([^"]+)/)[1]);
const inspectionBackgrounds = require('../fixtures/ai-inspection-backgrounds.json');
const workBackgrounds = require('../fixtures/work-record-backgrounds.json');
const resolveWork = (layer, style) => resolveVectorStyles(`url(${layer.ddsImage.imageUrl})`,
  buildLayerDataIndex({ info: [layer] }), style);

test('work record symmetric button ignores only appearance-preserving transforms', () => {
  const layer = workBackgrounds.info.find((layer) => layer.ddsImage.imageUrl.includes('8003ab4e'));
  const before = JSON.stringify(layer);
  const expected = { background: 'rgba(255,255,255,1)', borderRadius: '4px',
    border: '1px solid rgba(229,230,235,1)', boxSizing: 'border-box' };
  assert.deepEqual(resolveWork(layer), expected);
  for (const extra of [{ rotation: 0 }, { rotation: -180 }, { isFlippedHorizontal: true }]) {
    assert.deepEqual(resolveWork({ ...layer, ...extra }), expected);
  }
  for (const extra of [{ rotation: 90 }, { radius: [4, 0, 4, 0] },
    { fills: [{ type: 'gradient', gradient: gradientLabel.fills[0].gradient }] },
    { shadow: [{ type: '外阴影', offsetX: 2 }] }, { hasClippingMask: true },
    { opacity: 101 }, { blur: { isEnabled: true } },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: 45 } }]) {
    assert.equal(resolveWork({ ...layer, ...extra }), null);
  }
  assert.equal(resolveWork(layer, { transform: 'rotate(180deg)' }), null);
  assert.equal(JSON.stringify(layer), before);
});

test('work record independent four-segment circle becomes CSS without changing children', () => {
  const layer = workBackgrounds.info.find((layer) => layer.ddsImage.imageUrl.includes('5d82b217'));
  const before = JSON.stringify(layer);
  assert.deepEqual(resolveWork(layer), { background: 'rgba(76,145,255,1)', borderRadius: '50%' });
  for (const extra of [{ rotation: 10 }, { isFlippedVertical: true }, { hasClippingMask: true },
    { opacity: 50 }, { blur: { isEnabled: true } }, { layers: [{}] },
    { borders: [{ type: 'color', thickness: 1, position: 'inside', color }] },
    { points: layer.points.map((point, i) => i ? point : { ...point, curveFrom: { x: 0.1, y: 1 } }) },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: 37 } }]) {
    assert.equal(resolveWork({ ...layer, ...extra }), null);
  }
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [button] = buildTreeData({ type: 'lanhublock', props: { style: { width: 36, height: 36,
    padding: '4px', background: `url(${layer.ddsImage.imageUrl})` } },
    children: [{ type: 'lanhutext', data: { value: '+' } }] }, null,
  { layerDataIndex: buildLayerDataIndex(workBackgrounds) });
  assert.equal(button.style.borderRadius, '50%');
  assert.equal(button.style.width, 36);
  assert.equal(button.style.padding, '4px');
  assert.equal(button.children[0].text, '+');
  assert.equal(JSON.stringify(layer), before);
});

test('AI inspection reused buttons preserve half-pixel offsets and integer export bounds', () => {
  const layers = inspectionBackgrounds.info.filter((layer) => layer.ddsImage.imageUrl.includes('7d337dbb'));
  const before = JSON.stringify(layers);
  const index = buildLayerDataIndex({ info: layers });
  const url = layers[0].ddsImage.imageUrl;
  assert.ok(index[url]);
  const styles = resolveVectorStyles(`url(${url})`, index, { width: 72, height: 27 });
  const svg = decodeBackgroundSvg(styles.background);
  assert.ok(svg.includes('viewBox="0 0 72 27"'));
  assert.ok(svg.includes('translate(0 0.5)'));
  assert.ok(svg.includes('width="72" height="26" rx="8"'));
  assert.ok(svg.includes('stroke="rgba(0,107,255,1)" stroke-width="2"'));
  assert.equal(JSON.stringify(layers), before);
  for (const extra of [{ rotation: 5 }, { opacity: 50 }, { hasClippingMask: true },
    { blur: { isEnabled: true } }, { ddsOriginFrame: { ...layers[0].ddsOriginFrame, height: 28 } }]) {
    const index = buildLayerDataIndex({ info: [{ ...layers[0], ...extra }] });
    assert.equal(resolveVectorStyles(`url(${url})`, index), null);
  }
});

test('AI inspection translucent gradient and inside gradient stroke use SVG without changing child layout', () => {
  const layer = inspectionBackgrounds.info.find((layer) => layer.ddsImage.imageUrl.includes('2a47779a'));
  const before = JSON.stringify(layer);
  const index = buildLayerDataIndex({ info: [layer] });
  const background = `url(${layer.ddsImage.imageUrl})`;
  const styles = resolveVectorStyles(background, index, { width: 319, height: 62, padding: '8px' });
  const svg = decodeBackgroundSvg(styles.background);
  assert.ok(svg.includes('viewBox="0 0 319 62"'));
  assert.ok(svg.includes('rx="4"'));
  assert.ok(svg.includes('x1="319" y1="62" x2="0" y2="0"'));
  assert.ok(svg.includes('rgba(210,249,255,0.4)'));
  assert.ok(svg.includes('rgba(211,221,253,0.4)'));
  assert.ok(svg.includes('rgba(210,249,255,1)'));
  assert.ok(svg.includes('stroke="url(#stroke0)" stroke-width="2" clip-path="url(#clip0)"'));
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [panel] = buildTreeData({ type: 'lanhublock', props: { style: { width: 319, height: 62,
    padding: '8px', background } }, children: [{ type: 'lanhutext', data: { value: 'AI巡检' } }] },
  null, { layerDataIndex: index });
  assert.equal(panel.style.padding, '8px');
  assert.equal(panel.style.opacity, undefined);
  assert.equal(panel.style.border, undefined);
  assert.equal(panel.children[0].text, 'AI巡检');
  assert.equal(JSON.stringify(layer), before);
  for (const extra of [{ rotation: 5 }, { opacity: 50 }, { hasClippingMask: true },
    { fills: [{ ...layer.fills[0], opacity: 2 }] }, { borders: [{ ...layer.borders[0], position: 'outside' }] }]) {
    const index = buildLayerDataIndex({ info: [{ ...layer, ...extra }] });
    assert.equal(resolveVectorStyles(background, index), null);
  }
  assert.equal(resolveVectorStyles(background, index, { width: 320 }), null);
  assert.equal(resolveVectorStyles(background, index, { transform: 'scale(2)' }), null);
});

test('recreates the white panel and three disjoint gradient strips without a remote image', () => {
  const group = applicationBackgrounds.info.find((layer) => layer.id === '7572D8B2-32E1-43D2-BEDA-AB1329E46C6B');
  const before = JSON.stringify(applicationBackgrounds);
  const index = buildLayerDataIndex(applicationBackgrounds);
  const styles = resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index, { width: 375, height: 2158 });
  const svg = decodeBackgroundSvg(styles.background);
  assert.ok(svg.includes('viewBox="0 0 375 2158"'));
  assert.ok(svg.includes('fill="rgba(255,255,255,1)"'));
  assert.ok(svg.includes('width="375" height="2128"'));
  assert.ok(!svg.includes('<rect width="375" height="2158"'));
  for (const y of [190, 381, 470]) assert.ok(svg.includes(`translate(0 ${y})`));
  assert.equal((svg.match(/<linearGradient /g) || []).length, 3);
  assert.equal(styles.height, undefined);
  assert.equal(JSON.stringify(applicationBackgrounds), before);
  assert.ok(!styles.background.includes('lanhuapp.com'));
  const children = applicationBackgrounds.info.filter((layer) => layer.parentID === group.id);
  const [base, strip, ...rest] = children;
  for (const info of [
    [group, strip, base, ...rest],
    [group, base, strip, { ...rest[0], layerOriginFrame: strip.layerOriginFrame }, rest[1]],
    [group, base, { ...strip, blur: { isEnabled: true } }, ...rest],
    [group, base, { ...strip, hasClippingMask: true }, ...rest],
    [group, base, { ...strip, opacity: 50 }, ...rest]
  ]) assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, buildLayerDataIndex({ info })), null);
});

test('reused fractional gradient labels retain export offsets, coverage and child layout', () => {
  const layers = applicationBackgrounds.info.filter((layer) => layer.ddsImage?.imageUrl.includes('3e287c'));
  const index = buildLayerDataIndex({ info: layers });
  assert.ok(index[layers[0].ddsImage.imageUrl]);
  const styles = resolveVectorStyles(`url(${layers[0].ddsImage.imageUrl})`, index, { width: 77, height: 25 });
  const svg = decodeBackgroundSvg(styles.background);
  assert.ok(svg.includes('viewBox="0 0 77 25"'));
  assert.ok(svg.includes('translate(0 0.109195)'));
  assert.ok(svg.includes('height="24.781609" rx="12.390805"'));
  assert.ok(svg.includes('stroke-width="2"'));
  assert.equal(styles.border, undefined);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [label] = buildTreeData({ type: 'lanhublock', props: { style: { width: 77, height: 25,
    padding: '4px 8px', background: `url(${layers[0].ddsImage.imageUrl})` } },
    children: [{ type: 'lanhutext', data: { value: 'Ai帮你填好' } }] }, null, { layerDataIndex: index });
  assert.equal(label.style.padding, '4px 8px');
  assert.equal(label.children[0].text, 'Ai帮你填好');
  for (const extra of [{ rotation: 10 }, { opacity: 50 }, { blur: { isEnabled: true } },
    { radius: [14, 2] }, { clippingMaskMode: 1 }]) {
    assert.equal(resolveVectorStyles(`url(${layers[0].ddsImage.imageUrl})`,
      buildLayerDataIndex({ info: [{ ...layers[0], ...extra }] })), null);
  }
  assert.equal(resolveVectorStyles(`url(${layers[0].ddsImage.imageUrl})`, index, { width: 78 }), null);
});

test('splits the association panel into bordered SVG and icon only when its text is independent', () => {
  const { resolveMergedStyles } = require('../../src/extension/vector-composition.mts');
  const mask = applicationBackgrounds.info.find((layer) => layer.id === '5ED12FE6-5F06-49AC-99AB-D9751CF14A86');
  const [icon, text] = applicationBackgrounds.info.filter((layer) => layer.parentID === mask.parentID && layer !== mask);
  const mergedUrl = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/merge_image/imgs/64dbd4d2cc244cf7a9a84c090469641a_mergeImage.png';
  const index = buildLayerDataIndex(applicationBackgrounds);
  const children = [{ type: 'lanhutext', layerId: text.id }];
  const result = resolveMergedStyles(`url(${mergedUrl})`, index, mask.id, { width: 360, height: 523 }, children);
  assert.ok(result.backgroundImage.startsWith(`url("${icon.ddsImage.imageUrl}"), url("data:image/svg+xml,`));
  assert.equal(result.backgroundPosition, '12px 13px, 0 0');
  assert.equal(result.backgroundSize, '28px 28px, 100% 100%');
  const svg = decodeBackgroundSvg(result.backgroundImage);
  assert.ok(svg.includes('fill="rgba(241,245,255,1)"'));
  assert.ok(svg.includes('stroke-width="2"'));
  assert.equal(resolveMergedStyles(`url(${mergedUrl})`, index, mask.id, { width: 360, height: 523 }), null);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [panel] = buildTreeData({ type: 'lanhublock', layerId: mask.id,
    style: { width: 360, height: 523 }, props: { style: { backgroundImage: `url(${mergedUrl})`, padding: '16px' } },
    children: [{ ...children[0], data: { value: '根据作业地点找到了这些作业票' } }] }, null, { layerDataIndex: index });
  assert.equal(panel.style.padding, '16px');
  assert.ok(!stringify_rendered(panel).includes('mergeImage.png'));
  assert.equal(panel.children[0].text, '根据作业地点找到了这些作业票');
  for (const extra of [{ opacity: 50 }, { blur: { isEnabled: true } }, { radius: [4, 8] },
    { borders: [{ ...mask.borders[0], position: 'outside' }] }]) {
    assert.ok(!buildLayerDataIndex({ info: [{ ...mask, ...extra }, icon, text] })?.[`merge:${mask.id}`]);
  }
});

test('gradient label supports the padding shorthand used in the real schema', () => {
  const styles = resolveLabel(gradientLabel, { width: 64, height: 24, padding: '3px 8px 3px 8px' });
  assert.equal(styles.padding, '2px 7px 2px 7px');
  assert.equal(styles.paddingTop, 2);
  assert.equal(styles.paddingLeft, 7);
  for (const padding of [3, '3px', '3px 8px', '3px 8px 4px']) {
    assert.ok(resolveLabel(gradientLabel, { width: 64, height: 24, padding }));
  }
  for (const padding of ['0px 8px', 'auto', '3% 8px', 'calc(3px + 1px)', '1px 2px 3px 4px 5px']) {
    assert.equal(resolveLabel(gradientLabel, { width: 64, height: 24, padding }), null);
  }
});

test('gradient borders fall back when geometry, clipping or layout is unsupported', () => {
  for (const extra of [
    { clippingMaskMode: 1 }, { rotation: 15 }, { opacity: 50 },
    { ddsOriginFrame: { ...gradientLabel.ddsOriginFrame, width: 65 } },
    { layers: [rectangle()] }, { borderOptions: { dashPattern: [2] } },
    { borders: [{ ...gradientLabel.borders[0], position: '外边框' }] },
    { borders: [{ ...gradientLabel.borders[0], thickness: 12 }] },
    { borders: [{ ...gradientLabel.borders[0], blendMode: 1 }] },
    { fills: [{ ...gradientLabel.fills[0], opacity: 0.5 }] },
    { fills: [{ ...gradientLabel.fills[0], gradient: { ...gradientLabel.fills[0].gradient,
      colorStops: gradientLabel.fills[0].gradient.colorStops.map((stop) => ({ ...stop, color: { ...stop.color, a: 0.5 } })) } }] }
  ]) assert.equal(resolveLabel({ ...gradientLabel, ...extra }), null);
  for (const extra of [{ width: 65 }, { paddingLeft: 0 }, { padding: 'invalid' },
    { border: '2px solid red' }, { transform: 'rotate(1deg)' }]) {
    assert.equal(resolveLabel(gradientLabel, { ...labelStyle, ...extra }), null);
  }
});

test('normalizes reused near-horizontal open-path groups to half-pixel dividers', () => {
  const { resolveDividerStyles } = require('../../src/extension/vector-composition.mts');
  const make = (y, extra = {}) => {
    const id = `divider-${y}`;
    const group = { id, type: 'layer-group', layers: [], ddsImage: { imageUrl: url },
      layerOriginFrame: { x: 16, y, width: 342.500000087, height: 1.000029942 },
      ddsOriginFrame: { x: 16, y, width: 343, height: 1 } };
    const path = { id: `path-${y}`, parentID: id, type: 'shape', isClosed: false, booleanOperation: -1,
      rotation: 0.000005, layerOriginFrame: { ...group.layerOriginFrame },
      points: [0.749985039, 0.250014961].map((v, i) => ({ point: { x: i, y: v },
        hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0 })),
      borders: [{ type: 'color', position: '中心边框', thickness: 0.5, color: { r: 229, g: 230, b: 235, a: 1 } }],
      ...extra };
    return [group, path];
  };
  const data = { info: [812, 953, 1094].flatMap((y) => make(y)) };
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  assert.ok(index[url]);
  assert.deepEqual(resolveDividerStyles(`url(${url})`, index, { width: 343, height: 1 }), {
    background: 'rgba(229,230,235,0.5019607843137255)'
  });
  assert.equal(JSON.stringify(data), before);
  for (const extra of [
    { rotation: 5 }, { opacity: -1 }, { opacity: 101 }, { hasClippingMask: true },
    { shouldBreakMaskChain: true },
    { points: [0, 1].map((y, x) => ({ point: { x, y }, hasCurveFrom: false, hasCurveTo: false })) },
    { borders: [{ type: 'color', position: '中心边框', thickness: 2, color }] }
  ]) {
    assert.equal(resolveDividerStyles(`url(${url})`, buildLayerDataIndex({ info: make(812, extra) })), null);
  }
});

test('converts bottom-cropped solid rectangles without changing layout or adding bottom corners', () => {
  const cases = [
    { frame: { x: 0, y: 283, width: 375, height: 600 }, height: 529,
      fill: { r: 255, g: 255, b: 255, a: 1 }, expected: { background: 'rgba(255,255,255,1)' } },
    { frame: { x: 16.000000000000057, y: 773, width: 342.99999999999994, height: 94 }, height: 39,
      radius: [8, 8, 8, 8], fill: { r: 247, g: 248, b: 250, a: 1 },
      expected: { background: 'rgba(247,248,250,1)', borderRadius: '8px 8px 0px 0px' } }
  ];
  for (const { frame, height, radius, fill, expected } of cases) {
    const layer = rectangle({ layerOriginFrame: frame,
      ddsOriginFrame: { x: Math.round(frame.x), y: frame.y, width: Math.round(frame.width), height },
      ...(radius ? { radius } : {}), fills: [{ type: 'color', color: fill }] });
    const style = { width: Math.round(frame.width), height, padding: '16px 0 1px 13px' };
    const before = JSON.stringify({ layer, style });
    const index = buildLayerDataIndex({ info: [layer] });
    assert.deepEqual(resolveVectorStyles(`url(${url}) 100% no-repeat`, index, style), expected);
    assert.deepEqual(resolveVectorStyles(`url(${url})`, index), expected);
    assert.equal(JSON.stringify({ layer, style }), before);
    const { buildTreeData } = require('../../src/extension/design-conversion.mts');
    for (const key of ['background', 'backgroundImage']) {
      const [node] = buildTreeData({ type: 'lanhublock',
        style: { ...style, [key]: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%' },
        children: [{ type: 'lanhutext', text: '保留文字' }] }, {}, { layerDataIndex: index });
      assert_node_style(node.style, { ...style, ...expected });
      assert.equal(node.children.length, 1);
      assert.equal(Object.hasOwn(node, 'bgUrl'), false);
    }
    for (const extra of [{ width: style.width + 1 }, { height: height + 1 },
      { height: '100%' }, { boxShadow: '0 0 2px red' }]) {
      assert.equal(resolveVectorStyles(`url(${url})`, index, { ...style, ...extra }), null);
    }
    for (const exported of [{ ...layer.ddsOriginFrame, x: 1 },
      { ...layer.ddsOriginFrame, y: frame.y + 1 }, { ...layer.ddsOriginFrame, width: style.width - 1 }]) {
      assert.equal(resolve({ ...layer, ddsOriginFrame: exported }, style), null);
    }
  }
});

test('keeps cropped rounded rectangles when the crop intersects corners or effects', () => {
  const layer = rectangle({ radius: [8], fills: [{ type: 'color', color: { ...color, a: 1 } }],
    layerOriginFrame: { x: 0, y: 0, width: 343, height: 94 },
    ddsOriginFrame: { x: 0, y: 0, width: 343, height: 39 } });
  for (const height of [4, 90]) {
    assert.equal(resolve({ ...layer, ddsOriginFrame: { ...layer.ddsOriginFrame, height } }), null);
  }
  for (const extra of [{ radius: [200] }, { blur: { isEnabled: true } },
    { borders: [{ type: 'color', color, thickness: 1, position: 'inside' }] },
    { shadow: [{ type: '外阴影', color, offsetX: 0, offsetY: 1, blurRadius: 2, spread: 0 }] }]) {
    assert.equal(resolve({ ...layer, ...extra }), null);
  }
  for (const extra of [{ fills: [{ type: 'color', color }] },
    { fills: [{ type: 'color', color: { ...color, a: 1 }, opacity: 0.5 }] }]) {
    assert.deepEqual(resolve({ ...layer, ...extra }),
      { background: 'rgba(10,20,30,0.5)', borderRadius: '8px 8px 0px 0px' });
  }
});

test('converts cropped gradient panel groups without filling their transparent bottom', () => {
  const frame = { x: 0, y: 307, width: 375, height: 965.738530022412 };
  const exported = { ...frame, height: 966 };
  const child = rectangle({ id: 'panel-shape', parentID: 'panel', ddsImage: undefined, height: 866, radius: [8],
    layerOriginFrame: frame, ddsOriginFrame: frame,
    fills: [{ type: 'gradient', gradient: { type: 'linear', gradientType: 0,
      from: { x: 1, y: 0.21552971005439758 }, to: { x: 0.0199905838817358, y: 0.08832170069217682 },
      colorStops: [{ position: 0, color: { r: 210, g: 249, b: 255, a: 1 } },
        { position: 1, color: { r: 211, g: 221, b: 253, a: 1 } }] } }] });
  const group = { id: 'panel', type: 'layer-group', height: 866,
    layerOriginFrame: frame, ddsOriginFrame: exported, ddsImage: { imageUrl: url }, layers: [] };
  const data = { info: [group, child] };
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  const styles = resolveVectorStyles(`url(${url}) 100% no-repeat`, index, { padding: '6px 4px 100px 4px' });
  assert.ok(styles.background.startsWith('linear-gradient('));
  assert.equal(styles.backgroundSize, '100% 866px');
  assert.equal(styles.backgroundPosition, '0 0');
  assert.equal(styles.backgroundRepeat, 'no-repeat');
  assert.equal(styles.borderRadius, '8px 8px 0px 0px');
  assert.equal(styles.height, undefined);
  assert.equal(styles.padding, undefined);
  assert.equal(JSON.stringify(data), before);
  assert.equal(resolveVectorStyles(`url(${url})`, index, { height: 860 }), null);
  for (const extra of [{ height: 850 }, { hasClippingMask: true }, { blur: { isEnabled: true } },
    { borders: [{ type: 'color', color, thickness: 1, position: 'inside' }] },
    { fills: [{ type: 'gradient', gradient: { type: 'linear' } }] }]) {
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [group, { ...child, ...extra }] })), null);
  }
});

const svgPanel = require('../fixtures/svg-panel.json');
const resolveSvgPanel = (layer = svgPanel, style = { height: 860, padding: '0 4px 18px 3px' }) =>
  resolveVectorStyles(`url(${svgPanel.ddsImage.imageUrl}) 100% no-repeat`, buildLayerDataIndex({ info: [layer] }), style);

test('recreates the real white stepped panel as a cropped, rounded inline SVG', () => {
  const before = JSON.stringify(svgPanel);
  const styles = resolveSvgPanel();
  assert.deepEqual(Object.keys(styles), ['background']);
  const match = /^url\("data:image\/svg\+xml,([^\"]+)"\) 0 0 \/ 100% 100% no-repeat$/.exec(styles.background);
  assert.ok(match);
  const svg = decodeURIComponent(match[1]);
  assert.ok(svg.includes('viewBox="0 0 367 860"'));
  assert.ok(svg.includes('preserveAspectRatio="none"'));
  assert.ok(svg.includes('M 0 31.085934 A 8 8 0 0 1 8 23.085934'));
  assert.ok(svg.includes('L 26.06997 23.085934'));
  assert.ok(svg.includes('A 8 8 0 0 1 45.35347 0'));
  assert.ok(svg.includes('A 8 8 0 0 1 367 8'));
  assert.ok(svg.includes('955.73853'));
  assert.ok(svg.includes('fill="rgb(255,255,255)"'));
  assert.ok(!svg.includes('<filter'));
  assert.ok(!styles.background.includes('lanhuapp.com'));
  assert.equal(JSON.stringify(svgPanel), before);
});

test('linear-gradient polygons retain stops, pixel geometry, rounded corners and export cropping', () => {
  const fill = { type: 'gradient', gradient: { type: 'linear', from: { x: 0.25, y: -0.1 },
    to: { x: 0.75, y: 1.1 }, colorStops: [
      { position: 1, color: { r: 255, g: 255, b: 255, a: 1 } },
      { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } }
    ] } };
  for (const coordinates of [[[0, 1], [0.5, 0], [1, 1]], [[0.2, 0], [0.8, 0], [1, 1], [0, 1]]]) {
    const layer = { type: 'shape', ddsType: undefined, isClosed: true, booleanOperation: -1, ddsImage: { imageUrl: url },
      fills: [fill], layerOriginFrame: { x: 10, y: 20, width: 200, height: 100 },
      ddsOriginFrame: { x: 10, y: 20, width: 200, height: 80 },
      points: coordinates.map(([x, y]) => ({ point: { x, y }, hasCurveFrom: false, hasCurveTo: false, cornerRadius: 4 })) };
    const before = JSON.stringify(layer);
    const index = buildLayerDataIndex({ info: [layer] });
    const styles = resolveVectorStyles(`url(${url})`, index);
    const svg = decodeURIComponent(styles.background.match(/data:image\/svg\+xml,([^"]+)/)[1]);
    assert.match(svg, /viewBox="0 0 200 80"/);
    assert.match(svg, /gradientUnits="userSpaceOnUse" x1="50" y1="-10" x2="150" y2="110"/);
    assert.match(svg, /offset="0" stop-color="rgba\(0,0,0,1\)"\/><stop offset="1"/);
    assert.match(svg, /fill="url\(#polygon-fill\)"/);
    assert.match(svg, / A /);
    assert.equal(JSON.stringify(layer), before);
    const { buildTreeData } = require('../../src/extension/design-conversion.mts');
    const [image] = buildTreeData({ type: 'lanhuimage', data: { value: url }, style: { width: 200, height: 80 } },
      null, { layerDataIndex: index });
    assert.equal(image.type, 'block');
    assert.equal(image.style.background, styles.background);
    for (const unsafe of [{ isClosed: false }, { hasClippingMask: true }, { rotation: 10 },
      { points: layer.points.map((point) => ({ ...point, hasCurveTo: true })) },
      { points: layer.points.slice(0, 2) }]) {
      assert.equal(resolve({ ...layer, ...unsafe }), null);
    }
    for (const extra of [{ fill: { ...fill, opacity: 0.5 } },
      { fill: { ...fill, gradient: { ...fill.gradient, type: 'radial' } } },
      { fill: { ...fill, gradient: { ...fill.gradient, colorStops: [{ position: 0, color }, { position: 1, color }] } } }]) {
      assert.equal(resolve({ ...layer, fills: [extra.fill] }), null);
    }
  }
  const cropped = resolveSvgPanel({ ...svgPanel, fills: [fill] });
  assert.ok(cropped.background.includes('data:image/svg+xml'));
});

test('custom SVG panels reject unsupported paths, translucent paint and effects', () => {
  const changedPoint = (extra) => svgPanel.points.map((point, i) => i === 0 ? { ...point, ...extra } : point);
  for (const extra of [
    { points: changedPoint({ hasCurveFrom: true }) },
    { points: changedPoint({ cornerRadius: -1 }) },
    { points: changedPoint({ point: { x: NaN, y: 0 } }) },
    { hasClippingMask: true }, { rotation: 30 }, { opacity: 50 },
    { blur: { isEnabled: true, type: '高斯模糊', blurType: 0 } },
    { layers: [rectangle()] },
    { fills: [{ ...svgPanel.fills[0], opacity: 0.5 }] },
    { fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 0.5 } }] },
    { fills: [{ ...svgPanel.fills[0], gradient: { ...svgPanel.fills[0].gradient, type: 'radial' } }] },
    { borders: [{ type: 'color', color, position: 'inside', thickness: 1 }] },
    { shadow: [{ type: '外阴影', color, blurRadius: 5 }] }
  ]) assert.equal(resolveSvgPanel({ ...svgPanel, ...extra }), null);
  assert.equal(resolveSvgPanel(svgPanel, { transform: 'rotate(30deg)' }), null);
});

const mergedButton = require('../fixtures/merged-button.json');
const mergedButtonUrl = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/merge_image/imgs/a571603bb64e43d6b30ad51c6eb5b763_mergeImage.png';

test('splits the real merged AI button into gradient and independently exported icon', () => {
  const { resolveMergedStyles } = require('../../src/extension/vector-composition.mts');
  const [mask, icon, text] = mergedButton.info;
  const before = JSON.stringify(mergedButton);
  const index = buildLayerDataIndex(mergedButton);
  const children = [{ type: 'lanhutext', layerId: text.id }];
  const style = { width: 324, height: 46 };
  const result = resolveMergedStyles(`url(${mergedButtonUrl})`, index, mask.id, style, children);
  assert.ok(result.backgroundImage.startsWith(`url("${icon.ddsImage.imageUrl}"), linear-gradient(98.080581deg,`));
  assert.equal(result.backgroundPosition, '109px 7px, 0 0');
  assert.equal(result.backgroundSize, '32px 32px, 100% 100%');
  assert.equal(result.backgroundRepeat, 'no-repeat');
  assert.equal(result.borderRadius, '8px');
  assert.ok(!JSON.stringify(result).includes('mergeImage.png'));
  assert.equal(resolveMergedStyles(`url(${mergedButtonUrl})`, index, mask.id, style), null);
  assert.equal(resolveMergedStyles(`url(${mergedButtonUrl})`, index, mask.id, { ...style, width: 325 }, children), null);
  assert.equal(resolveMergedStyles(`url(${mergedButtonUrl})`, index, mask.id, { ...style, transform: 'rotate(1deg)' }, children), null);
  assert.equal(JSON.stringify(mergedButton), before);
});

test('merged AI button falls back for unsafe mask chains and clipped icon bounds', () => {
  const [mask, icon, text] = mergedButton.info;
  const resolve = (info) => buildLayerDataIndex({ info })?.[`merge:${mask.id}`];
  for (const extra of [{ opacity: 50 }, { hasClippingMask: true }, { shouldBreakMaskChain: true },
    { ddsImage: undefined }, { rotation: 15 },
    { ddsOriginFrame: { ...icon.ddsOriginFrame, x: 0 } }]) {
    assert.ok(!resolve([mask, { ...icon, ...extra }, text]));
  }
  assert.ok(!resolve([mask, icon]));
  assert.ok(!resolve([mask, icon, text, { ...text, id: 'another' }]));
  assert.ok(!resolve([{ ...mask, clippingMaskMode: 1 }, icon, text]));
  assert.ok(!resolve([{ ...mask, fills: [{ ...mask.fills[0], opacity: 0.5 }] }, icon, text]));
});

test('indexes nested layers, strips query parameters and rejects ambiguous aliases', () => {
  const a = rectangle();
  const b = rectangle({ ddsImage: { imageUrl: 'https://other.example.com/b/card.png' } });
  const index = buildLayerDataIndex({ info: [{ layers: [a, b] }] });
  assert.equal(index[url], a);
  assert.equal(index['card.png'], null);
  assert.equal(resolveVectorStyles('url(card.png)', index), null);
  assert.deepEqual(resolveVectorStyles(`url(${url}?v=2)`, index), { background: 'rgba(10,20,30,0.5)' });
  assert.equal(buildLayerDataIndex(null), null);
});

const outside_rectangle = (y = 88, extra = {}) => rectangle({
  radius: [4],
  fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
  layerOriginFrame: { x: 1304, y, width: 592, height: 168 },
  ddsOriginFrame: { x: 1303, y: y - 1, width: 594, height: 170 },
  borders: [{ type: 'color', position: '外边框', thickness: 1, color: { r: 220, g: 224, b: 230, a: 1 } }],
  ...extra
});

test('converts reused outside-border rectangles without changing export layout', () => {
  const a = outside_rectangle();
  const b = outside_rectangle(732);
  const index = buildLayerDataIndex({ info: [a, b] });
  assert.equal(index[url], a);
  assert.deepEqual(resolveVectorStyles(`url(${url})`, index, { width: '594px', height: 170 }), {
    background: 'rgba(255,255,255,1)', borderRadius: '5px',
    border: '1px solid rgba(220,224,230,1)', boxSizing: 'border-box'
  });
  assert.equal(resolveVectorStyles(`url(${url})`, index, { width: 592 }), null);
  assert.equal(resolveVectorStyles(`url(${url})`, index, { width: '100%' }), null);
  assert.equal(a.radius[0], 4);
  for (const extra of [
    { radius: [8] },
    { fills: [{ type: 'color', color }] },
    { ddsOriginFrame: { x: 1302, y: 87, width: 595, height: 170 } }
  ]) {
    const conflicting = buildLayerDataIndex({ info: [a, outside_rectangle(88, extra), b] });
    assert.equal(conflicting[url], null);
  }
});

test('rejects outside borders with unknown bounds or additional shadows', () => {
  for (const extra of [
    { layerOriginFrame: undefined }, { ddsOriginFrame: undefined },
    { ddsOriginFrame: { x: 1304, y: 88, width: 592, height: 168 } },
    { shadow: [{ type: '外阴影', offsetX: 0, offsetY: 0, blurRadius: 2, spread: 0, color }] }
  ]) {
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [outside_rectangle(88, extra)] })), null);
  }
});

test('converts flat masked groups only when children do not change the background', () => {
  const mask = outside_rectangle(88, { id: 'mask', parentID: 'group', hasClippingMask: true, ddsImage: undefined,
    ddsOriginFrame: { x: 1304, y: 88, width: 592, height: 168 } });
  const child = rectangle({ id: 'child', parentID: 'group', ddsImage: undefined,
    fills: mask.fills, layerOriginFrame: { x: 1328, y: 240, width: 544, height: 48 },
    ddsOriginFrame: { x: 1328, y: 240, width: 544, height: 48 } });
  const group = {
    id: 'group', type: 'layer-group', ddsImage: { imageUrl: url }, layers: [],
    layerOriginFrame: mask.layerOriginFrame, ddsOriginFrame: { x: 1303, y: 87, width: 594, height: 170 }
  };
  const original = JSON.stringify({ mask, child, group });
  const index = buildLayerDataIndex({ info: [mask, child, group] });
  assert.deepEqual(resolveVectorStyles(`url(${url}) -1px -1px no-repeat`, index,
    { width: 592, height: 168, backgroundSize: '594px 170px' }), {
    background: 'rgba(255,255,255,1)', borderRadius: '4px', boxShadow: '0 0 0 1px rgba(220,224,230,1)'
  });
  assert.equal(JSON.stringify({ mask, child, group }), original);
  const nested = buildLayerDataIndex({ info: [{ ...group, layers: [mask, child] }] });
  assert.ok(resolveVectorStyles(`url(${url})`, nested));
  for (const changedChild of [
    { ...child, fills: [{ type: 'color', color }] },
    { ...child, ddsType: 'oval' }, { ...child, type: 'layer-group' },
    { ...child, borders: [{ type: 'color', position: 'inside', thickness: 1, color }] }
  ]) {
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [mask, changedChild, group] })), null);
  }
  for (const changedGroup of [{ ...group, opacity: 50 }, { ...group, rotation: 90 },
    { ...group, layers: 'invalid' }, { ...group, fills: [{ type: 'color', color }] }]) {
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [mask, child, changedGroup] })), null);
  }
  assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [child, group] })), null);
  assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [
    { ...mask, clippingMaskMode: 1 }, child, group
  ] })), null);
});

test('recognizes closed four-corner shapes without curves in either winding direction', () => {
  const points = [[1, 6.59e-17], [1, 1], [-1.84e-17, 1], [-1.84e-17, -5.9e-16]]
    .map(([x, y]) => ({ point: { x, y }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius: 0 }));
  const shape = { ddsType: undefined, type: 'shape', isClosed: true, booleanOperation: -1, points };
  for (const vertices of [points, points.slice().reverse()]) {
    assert.deepEqual(resolve({ ...shape, points: vertices }), { background: 'rgba(10,20,30,0.5)' });
  }
  for (const extra of [
    { isClosed: false }, { booleanOperation: 0 }, { ddsType: 'oval' }, { radius: [4] },
    { points: points.slice(0, 3) }, { points: [points[0], points[2], points[1], points[3]] },
    { points: [points[0], points[1], points[2], points[0]] },
    { points: [null, ...points.slice(1)] },
    ...[
      { point: { x: 0.5, y: 0 } }, { point: { x: NaN, y: 0 } },
      { hasCurveFrom: true }, { hasCurveTo: true }, { curveMode: 2 }, { cornerRadius: -1 }, { cornerRadius: NaN }
    ].map((vertex) => ({ points: [{ ...points[0], ...vertex }, ...points.slice(1)] }))
  ]) assert.equal(resolve({ ...shape, ...extra }), null);
  assert.equal(points[0].point.y, 6.59e-17);
});

test('DDS rectangle labels cannot override slanted or malformed path outlines', () => {
  const points = [[0, 0, 7], [0.8461538553237915, 0, 8], [1, 1, 0], [0, 1, 0]]
    .map(([x, y, cornerRadius]) => ({ point: { x, y }, cornerRadius,
      hasCurveFrom: false, hasCurveTo: false, curveMode: 1 }));
  const layer = rectangle({ type: 'shape', isClosed: true, booleanOperation: -1, points,
    layerOriginFrame: { x: 17, y: 255.5, width: 104, height: 38 },
    ddsOriginFrame: { x: 17, y: 255, width: 104, height: 39 },
    fills: [{ type: 'gradient', gradient: { type: 'linear', from: { x: 1, y: 1 }, to: { x: 0, y: 0 },
      colorStops: [{ position: 0, color: { r: 255, g: 255, b: 255, a: 1 } },
        { position: 1, color: { r: 188, g: 231, b: 255, a: 1 } }] } }] });
  const style = { width: 104, height: 38, background: `url(${url}) 0px -1px no-repeat`,
    backgroundSize: '104px 39px' };
  const before = JSON.stringify(layer);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  for (const ddsType of ['rectangle', 'rounded-rectangle']) {
    for (const vertices of [points, points.slice().reverse(), points.slice(0, 3), [...points, points[0]],
      null, [], [null, ...points.slice(1)]]) {
      const index = buildLayerDataIndex({ info: [{ ...layer, ddsType, points: vertices }] });
      assert.equal(resolveVectorStyles(style.background, index, style), null);
      const [node] = buildTreeData({ type: 'lanhublock', props: { style },
        children: [{ type: 'lanhutext', value: '标题' }] }, null, { layerDataIndex: index });
      assert_node_style(node.style, style);
      assert.equal(node.convertedFrom, undefined);
      assert.equal(node.children[0].text, '标题');
    }
  }
  assert.equal(JSON.stringify(layer), before);
});

test('slanted gradient badges with inset shadows retain their bitmap outline', () => {
  const frame = { x: 166, y: 716, width: 50, height: 13 };
  const layer = rectangle({ type: 'shape', isClosed: true, booleanOperation: -1,
    layerOriginFrame: frame, ddsOriginFrame: frame,
    points: [[0.052222222, 0], [1, 0], [0.915555537, 1], [0, 1]].map(([x, y]) => ({
      point: { x, y }, cornerRadius: 1.4, hasCurveFrom: false, hasCurveTo: false, curveMode: 1
    })),
    fills: [{ type: 'gradient', gradient: { type: 'linear', from: { x: 0, y: 0 }, to: { x: 0, y: 1 },
      colorStops: [{ position: 0, color: { r: 255, g: 163, b: 184, a: 1 } },
        { position: 1, color: { r: 240, g: 64, b: 80, a: 1 } }] } }],
    shadow: [{ type: '内阴影', offsetX: 0, offsetY: -1, blurRadius: 2, spread: 0,
      color: { r: 228, g: 0, b: 15, a: 1 } }] });
  const style = { background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%',
    display: 'flex', padding: '0 6px 1px 10px' };
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const index = buildLayerDataIndex({ info: [layer] });
  assert.equal(resolveVectorStyles(style.background, index, style), null);
  const [node] = buildTreeData({ type: 'lanhublock', props: { style },
    children: [{ type: 'lanhutext', value: '隐患克星' }] }, null, { layerDataIndex: index });
  assert_node_style(node.style, style);
  assert.equal(node.convertedFrom, undefined);
  assert.equal(node.children[0].text, '隐患克星');
});

test('typed rectangles still convert only when explicit corners and CSS radii agree', () => {
  const points = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({ point: { x, y },
    hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius: 0 }));
  for (const ddsType of ['rectangle', 'rounded-rectangle']) {
    const shape = { type: 'shape', ddsType, isClosed: true, booleanOperation: -1, points };
    assert.deepEqual(resolve(shape), { background: 'rgba(10,20,30,0.5)' });
    assert.deepEqual(resolve({ ...shape, points: [points[0], { ...points[0], point: { x: 0.3, y: 0 } }, ...points.slice(1)] }),
      { background: 'rgba(10,20,30,0.5)' });
    const rounded = points.map((vertex) => ({ ...vertex, cornerRadius: 4 }));
    assert.deepEqual(resolve({ ...shape, points: rounded, radius: [4] }), {
      background: 'rgba(10,20,30,0.5)', borderRadius: '4px' });
    for (const extra of [{ isClosed: false }, { booleanOperation: 0 },
      { points: [points[0], points[2], points[1], points[3]] },
      { points: [{ ...points[0], hasCurveFrom: true }, ...points.slice(1)] },
      { points: [{ ...points[0], point: { x: 0.5, y: 0 } }, ...points.slice(1)] },
      { points: rounded, radius: [2] }]) {
      assert.equal(resolve({ ...shape, ...extra }), null);
    }
  }
});

test('recognizes per-corner shape radii in CSS order and permits identical reused exports', () => {
  const points = [[1, 0, 2], [1, 1, 3], [0, 1, 4], [0, 0, 1]].map(([x, y, cornerRadius]) => ({
    point: { x, y }, cornerRadius, hasCurveFrom: false, hasCurveTo: false, curveMode: 1
  }));
  const shape = rectangle({ ddsType: undefined, type: 'shape', isClosed: true, booleanOperation: -1, points });
  for (const vertices of [points, points.slice().reverse()]) {
    const index = buildLayerDataIndex({ info: [{ ...shape, points: vertices }, { ...shape, points: vertices }] });
    assert.deepEqual(resolveVectorStyles(`url(${url})`, index), {
      background: 'rgba(10,20,30,0.5)', borderRadius: '1px 2px 3px 4px'
    });
  }
  assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [shape, { ...shape, points: points.map(p => ({ ...p, cornerRadius: 8 })) }] })), null);
});

test('converts circular group backgrounds without dropping nested text or accepting arbitrary curves', () => {
  const frame = { x: 127, y: 105, width: 20, height: 20 };
  const k = 0.2761423749153967;
  const points = [
    { point: { x: 1, y: 0.5 }, curveFrom: { x: 1, y: 0.5 + k }, curveTo: { x: 1, y: 0.5 - k } },
    { point: { x: 0.5, y: 1 }, curveFrom: { x: 0.5 - k, y: 1 }, curveTo: { x: 0.5 + k, y: 1 } },
    { point: { x: 0, y: 0.5 }, curveFrom: { x: 0, y: 0.5 - k }, curveTo: { x: 0, y: 0.5 + k } },
    { point: { x: 0.5, y: 0 }, curveFrom: { x: 0.5 + k, y: 0 }, curveTo: { x: 0.5 - k, y: 0 } }
  ].map(p => ({ ...p, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 }));
  const circle = rectangle({ id: 'circle', parentID: 'group', type: 'shape', ddsType: undefined,
    ddsImage: undefined, isClosed: true, booleanOperation: -1, points,
    layerOriginFrame: { x: 128, y: 106, width: 18, height: 18 },
    ddsOriginFrame: { x: 128, y: 106, width: 18, height: 18 } });
  const placeholder = rectangle({ id: 'layout', parentID: 'group', opacity: 0, ddsImage: undefined });
  const group = { id: 'group', type: 'layer-group', ddsImage: { imageUrl: url }, layerOriginFrame: frame, ddsOriginFrame: frame, layers: [] };
  const index = buildLayerDataIndex({ info: [group, circle, placeholder] });
  const background = 'radial-gradient(ellipse 9px 9px at 10px 10px, rgba(10,20,30,0.5) 100%, transparent 100%)';
  assert.deepEqual(resolveVectorStyles(`url(${url})`, index), { background });
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const child = { type: 'lanhutext', value: '1' };
  const [node] = buildTreeData({ style: { width: 20, background: `url(${url})`, backgroundSize: '100% 100%' }, children: [child] }, {}, { layerDataIndex: index });
  assert_node_style(node.style, { width: 20, background });
  assert.equal(node.children[0].text, '1');
  for (const extra of [
    { points: [{ ...points[0], curveFrom: { x: 0.9, y: 0.5 + k } }, ...points.slice(1)] },
    { rotation: 45 }, { opacity: 50 }, { hasClippingMask: true },
    { layerOriginFrame: { ...circle.layerOriginFrame, x: 126 } }
  ]) {
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [group, { ...circle, ...extra }, placeholder] })), null);
  }
  assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [group, circle, { ...placeholder, opacity: 100 }] })), null);
});

test('union-tagged fractional dividers keep subpixel coverage through background and shadow', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = { type: 'shape', isClosed: false, booleanOperation: 0, ddsImage: { imageUrl: url },
    points: [0, 1].map((x) => ({ point: { x, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false })),
    borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 229, g: 230, b: 235, a: 1 } }],
    layerOriginFrame: { x: 479, y: 725.5, width: 244.99995427865417, height: 1 },
    ddsOriginFrame: { x: 479, y: 725, width: 245, height: 2 } };
  for (const vertical of [false, true]) {
    const candidate = vertical ? { ...layer,
      points: layer.points.map((p) => ({ ...p, point: { x: p.point.y, y: p.point.x } })),
      layerOriginFrame: { x: 725.5, y: 479, width: 1, height: 244.99995427865417 },
      ddsOriginFrame: { x: 725, y: 479, width: 2, height: 245 } } : layer;
    const index = buildLayerDataIndex({ info: [candidate] });
    const style = vertical ? { width: 1, height: 245, marginTop: 12 } : { width: 245, height: 1, marginTop: 12 };
    const paint = { background: 'rgba(229,230,235,0.5019607843137255)',
      boxShadow: vertical ? '1px 0px 0 0 rgba(229,230,235,0.5019607843137255)'
        : '0px 1px 0 0 rgba(229,230,235,0.5019607843137255)' };
    assert.deepEqual(resolveVectorStyles(`url(${url})`, index, style), paint);
    const [node] = buildTreeData({ type: 'lanhuimage', props: { src: url, style } }, null, { layerDataIndex: index });
    assert.equal(node.type, 'block');
    assert.equal(node.src, undefined);
    assert_node_style(node.style, { ...style, ...paint });
    const reversed = { ...candidate, points: [...candidate.points].reverse() };
    const reversedBefore = JSON.stringify(reversed);
    assert.deepEqual(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [reversed] }), style), paint);
    assert.equal(JSON.stringify(reversed), reversedBefore);
    for (const patch of [{ booleanOperation: 1 }, { borderOptions: { dashPattern: [2, 2] } },
      { startMarkerType: 1 }, { blur: { isEnabled: true } },
      { points: candidate.points.map((p, i) => i ? { ...p, hasCurveTo: true } : p) }]) {
      assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [{ ...candidate, ...patch }] }), style), null);
    }
  }
  const quarterPixel = { ...layer,
    layerOriginFrame: { x: 96, y: 725.25, width: 557.99995427865417, height: 1 },
    ddsOriginFrame: { x: 96, y: 725, width: 558, height: 2 } };
  assert.deepEqual(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [quarterPixel] }),
    { width: 558, height: 1 }), {
    background: 'rgba(229,230,235,0.7490196078431373)',
    boxShadow: '0px 1px 0 0 rgba(229,230,235,0.25098039215686274)'
  });
  const aligned = { ...layer,
    layerOriginFrame: { x: 479, y: 187, width: 244.99995427865417, height: 1 },
    ddsOriginFrame: { x: 479, y: 186, width: 245, height: 2 } };
  assert.deepEqual(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [aligned] }),
    { width: 245, height: 1 }), { background: 'rgba(229,230,235,1)' });
});

test('unpainted exports are removed only after verifying every pixel is transparent', async () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const originals = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas };
  let alpha = 0;
  let closed = 0;
  globalThis.createImageBitmap = async () => ({ width: 3, height: 30, close: () => { closed += 1; } });
  globalThis.OffscreenCanvas = class {
    getContext() { return { drawImage() {}, getImageData() {
      const data = new Uint8ClampedArray(3 * 30 * 4);
      data[data.length - 1] = alpha;
      return { data };
    } }; }
  };
  const layer = { type: 'shape', ddsType: 'rectangle', ddsImage: { imageUrl: url },
    ddsOriginFrame: { x: 342, y: 261, width: 3, height: 30 } };
  const fetchAsset = async () => ({ ok: true, blob: async () => new Blob() });
  try {
    for (const visible of [false, true]) {
      alpha = visible ? 1 : 0;
      const index = buildLayerDataIndex({ info: [layer] });
      assert.equal(resolveVectorStyles(`url(${url})`, index), null);
      await verifySolidShapeGroups(index, fetchAsset);
      const [node] = buildTreeData({ type: 'lanhuimage', props: { src: url,
        style: { width: 3, height: 30, marginLeft: 4 } } }, null, { layerDataIndex: index });
      assert.equal(node.type, visible ? 'image' : 'block');
      assert.equal(node.src, visible ? url : undefined);
      assert_node_style(node.style, { width: 3, height: 30, marginLeft: 4 });
      if (!visible) {
        const [background] = buildTreeData({ props: { style: { width: 3, height: 30,
          background: `url(${url})`, backgroundSize: '100% 100%' } } }, null, { layerDataIndex: index });
        assert.equal(background.style.background, undefined);
        assert.equal(background.style.backgroundSize, undefined);
      }
    }
    const index = buildLayerDataIndex({ info: [layer] });
    await verifySolidShapeGroups(index, async () => { throw new Error('offline'); });
    assert.equal(resolveVectorStyles(`url(${url})`, index), null);
    assert.equal(layer.verifiedTransparentBitmap, undefined);
    assert.equal(closed, 2);
  } finally {
    Object.assign(globalThis, originals);
  }
});

test('gradient border conversion terminates when the value reaches the layer through an alias', () => {
  const alias = 'https://dds.example.com/a/preview.png';
  const layer = rectangle({ image: { imageUrl: alias },
    fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    layerOriginFrame: { x: 0, y: 0, width: 100, height: 40 },
    ddsOriginFrame: { x: 0, y: 0, width: 100, height: 40 },
    borders: [{ type: 'gradient', position: '内边框', thickness: 1,
      gradient: { type: 'linear', gradientType: 0, from: { x: 0.5, y: 0 }, to: { x: 0.5, y: 1 },
        colorStops: [{ position: 0, color: { r: 1, g: 2, b: 3, a: 1 } },
          { position: 1, color: { r: 4, g: 5, b: 6, a: 1 } }] } }] });
  const index = { [alias]: layer, ...buildLayerDataIndex({ info: [layer] }) };
  const styles = resolveVectorStyles(`url(${alias})`, index, { width: 100, height: 40, padding: '1px' });
  assert.match(styles.background, /^linear-gradient\(rgba\(255,255,255,1\), rgba\(255,255,255,1\)\) border-box padding-box, linear-gradient\(180deg/);
  assert.equal(styles.border, '1px solid transparent');
  assert.equal(styles.padding, '0px 0px 0px 0px');
  assert.equal(resolveVectorStyles(`url(${alias})`, index, { width: 101, height: 40, padding: '1px' }), null);
});

test('vertical divider columns become CSS without losing fractional stroke coverage', () => {
  const layer = { id: 'vertical', type: 'shape', ddsType: undefined, isClosed: false, booleanOperation: -1,
    ddsImage: { imageUrl: url },
    points: [0, 1].map((y) => ({ point: { x: 0, y }, hasCurveFrom: false, hasCurveTo: false })),
    fills: [],
    borders: [{ type: 'color', position: '中心边框', thickness: 0.5, color: { r: 10, g: 20, b: 30, a: 1 } }],
    layerOriginFrame: { x: 10.5, y: 20, width: 1, height: 100 },
    ddsOriginFrame: { x: 10, y: 20, width: 2, height: 100 } };
  const expected = { background: 'linear-gradient(90deg, rgba(10,20,30,0.5019607843137255) 0%, rgba(10,20,30,0.5019607843137255) 50%, rgba(10,20,30,0) 50%, rgba(10,20,30,0) 100%)' };
  for (const points of [layer.points, layer.points.slice().reverse()]) {
    assert.deepEqual(resolve({ ...layer, points }), expected);
  }
  const group = { id: 'vertical-group', type: 'layer-group', ddsImage: { imageUrl: url },
    layerOriginFrame: layer.layerOriginFrame, ddsOriginFrame: layer.ddsOriginFrame };
  const index = buildLayerDataIndex({ info: [group, { ...layer, parentID: group.id, ddsImage: undefined }] });
  assert.deepEqual(resolveVectorStyles(`url(${url})`, index), expected);
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [node] = buildTreeData({ type: 'lanhuimage', value: url, style: { width: 2, height: 100, marginLeft: 8 } },
    null, { layerDataIndex: index });
  assert.equal(node.type, 'block');
  assert_node_style(node.style, { width: 2, height: 100, marginLeft: 8, ...expected });
  const solid = { ...layer, layerOriginFrame: { ...layer.layerOriginFrame, x: 10.5 },
    ddsOriginFrame: { ...layer.ddsOriginFrame, width: 1 } };
  assert.deepEqual(resolve(solid), { background: 'rgba(10,20,30,0.5019607843137255)' });
  for (const extra of [{ rotation: 1 }, { opacity: -1 }, { opacity: NaN }, { hasClippingMask: true },
    { borderOptions: { dashPattern: [2, 2] } }, { startMarkerType: 1 },
    { borders: [{ ...layer.borders[0], thickness: 2 }] },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: 5 } },
    { points: layer.points.map((point) => ({ ...point, hasCurveFrom: true })) },
    { points: [layer.points[0], { ...layer.points[1], point: { x: 0, y: 0.5 } }] }]) {
    assert.equal(resolve({ ...layer, ...extra }), null, JSON.stringify(extra));
  }
});

test('converts divider images to backgrounds while preserving layout and mapped URLs', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const gray = { r: 226, g: 233, b: 242, a: 1 };
  const line = (y, extra = {}) => ({
    type: 'shape', isClosed: false, booleanOperation: -1, rotation: 0, ddsImage: { imageUrl: url },
    points: [0, 1].map(x => ({ point: { x, y: 0 }, hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0 })),
    borders: [{ type: 'color', position: '中心边框', thickness: 0.5, color: gray }],
    layerOriginFrame: { x: 22, y, width: 331, height: 1 },
    ddsOriginFrame: { x: 22, y: y - 1, width: 331, height: 2 }, ...extra
  });
  const index = buildLayerDataIndex({ info: [line(623), line(843)] });
  assert.ok(index[url]);
  const style = { width: 331, height: 1, marginTop: 12 };
  const [node] = buildTreeData({ type: 'lanhuimage', value: url, style, children: [{ type: 'lanhutext', value: 'kept' }] }, {
    [url]: { image: 'https://origin.example.com/line.png', width: 331, height: 2 }
  }, { layerDataIndex: index, imageScale: 2 });
  assert.equal(node.type, 'block');
  assert.equal(Object.hasOwn(node, 'src'), false);
  assert_node_style(node.style, { ...style, background: 'rgba(226,233,242,0.5019607843137255)',
    transform: 'translateY(-0.5px)' });
  assert.equal(node.children[0].text, 'kept');
  for (const extra of [
    { rotation: 1 }, { startMarkerType: 1 }, { borderOptions: { dashPattern: [2, 2] } },
    { opacity: 101 }, { hasClippingMask: true },
    { points: [{ point: { x: 0, y: 0 }, hasCurveFrom: true, hasCurveTo: false }, line(623).points[1]] }
  ]) {
    const [invalid] = buildTreeData({ type: 'lanhuimage', value: url, style }, {}, { layerDataIndex: buildLayerDataIndex({ info: [line(623, extra)] }) });
    assert.equal(invalid.type, 'image');
    assert.equal(invalid.src, url);
    assert_node_style(invalid.style, style);
  }
  const tilted = line(340, {
    layerOriginFrame: { x: 16, y: 340, width: 343, height: 2 },
    ddsOriginFrame: { x: 16, y: 340, width: 343, height: 2 },
    points: [
      { point: { x: 0, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false },
      { point: { x: 342.5 / 343, y: 0.25 }, hasCurveFrom: false, hasCurveTo: false }
    ]
  });
  const [slant] = buildTreeData({ type: 'lanhuimage', value: url, style: { width: 343, height: 2 } }, {}, { layerDataIndex: buildLayerDataIndex({ info: [tilted] }) });
  assert.equal(slant.type, 'block');
  assert.match(slant.style.background, /^linear-gradient\(179\./);
  assert.match(slant.style.background, /rgba\(226,233,242,0.5\)/);
});

test('does not flag reused lines as conflicts because of floating-point relative offsets', () => {
  const layer = (y) => ({ type: 'shape', isClosed: false, booleanOperation: -1,
    ddsImage: { imageUrl: url }, layerOriginFrame: { x: 16, y: y - 0.00003, width: 343, height: 2 },
    ddsOriginFrame: { x: 16, y, width: 343, height: 2 },
    points: [{ point: { x: 0, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false },
      { point: { x: 342.5 / 343, y: 0.25 }, hasCurveFrom: false, hasCurveTo: false }],
    borders: [{ type: 'color', position: '中心边框', thickness: 0.5, color }]
  });
  const index = buildLayerDataIndex({ info: [layer(340), layer(1698)] });
  assert.ok(index[url]);
  assert.ok(resolveVectorStyles(`url(${url})`, index));
  const altered = layer(1698);
  altered.layerOriginFrame.y += 0.01;
  assert.equal(buildLayerDataIndex({ info: [layer(340), altered] })[url], null);
});

test('converts left-clipped flat backgrounds while preserving the translucent edge and layout', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = rectangle({ fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    layerOriginFrame: { x: -1, y: 3001, width: 375.308837890625, height: 96 },
    ddsOriginFrame: { x: 0, y: 3001, width: 375, height: 96 } });
  const style = { background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%', padding: '16px 17px 8px 15px', marginTop: 28 };
  const [node] = buildTreeData({ style }, {}, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.match(node.style.background, /^linear-gradient\(90deg, rgba\(255,255,255,1\)/);
  assert.match(node.style.background, /rgba\(255,255,255,0.30980392156862746\)/);
  assert_node_style({ ...node.style, background: undefined }, { padding: style.padding, marginTop: 28, background: undefined });
  for (const extra of [
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: 376 } },
    { layerOriginFrame: { ...layer.layerOriginFrame, x: -2 } },
    { radius: [4] }
  ]) assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [{ ...layer, ...extra }] })), null);
});

test('converts a single rounded divider rectangle inside an exported group', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const frame = { x: 61, y: 115, width: 58, height: 1 };
  const child = rectangle({ id: 'child', parentID: 'group', ddsImage: undefined, radius: [2], layerOriginFrame: frame, ddsOriginFrame: frame });
  const group = { id: 'group', type: 'layer-group', layers: [], ddsImage: { imageUrl: url }, layerOriginFrame: frame, ddsOriginFrame: frame };
  const index = buildLayerDataIndex({ info: [group, child] });
  const style = { width: 58, height: 1, left: 61, top: 26, position: 'absolute' };
  const [node] = buildTreeData({ type: 'lanhuimage', value: url, style }, {}, { layerDataIndex: index });
  assert.equal(node.type, 'block');
  assert_node_style(node.style, { ...style, background: 'rgba(10,20,30,0.5)', borderRadius: '2px' });
  assert.equal(Object.hasOwn(node, 'src'), false);
  assert.equal(group.layers.length, 0);
  const invalid = buildLayerDataIndex({ info: [group, child, { ...child, id: 'extra' }] });
  assert.equal(resolveVectorStyles(`url(${url})`, invalid), null);
});

test('flat-color export dimensions allow raster rounding but reject empty bounds', () => {
  const frame = { x: 0, y: 0, width: 375.308837890625, height: 96.7 };
  assert.deepEqual(resolve({ layerOriginFrame: frame, ddsOriginFrame: { ...frame, width: 375, height: 96 } }), {
    background: 'rgba(10,20,30,0.5)'
  });
  for (const width of [375.3088, 375.999]) {
    assert.deepEqual(resolve({ layerOriginFrame: { ...frame, width, height: 96 },
      ddsOriginFrame: { ...frame, width: 376, height: 96 } }), { background: 'rgba(10,20,30,0.5)' });
  }
  assert.equal(resolve({ layerOriginFrame: { ...frame, width: 0.5, height: 96 },
    ddsOriginFrame: { ...frame, width: 0, height: 96 } }), null);
});

test('converts sharp shadow expansion only when export bounds match', () => {
  const layer = {
    layerOriginFrame: { x: 0, y: 89, width: 375, height: 76 },
    ddsOriginFrame: { x: 0, y: 89, width: 375, height: 77 },
    shadow: [{ type: '外阴影', offsetX: 0, offsetY: 0.5, blurRadius: 0, spread: 0, color }]
  };
  assert.deepEqual(resolve(layer, { width: 375 }), {
    background: 'rgba(10,20,30,0.5)', boxShadow: '0px 0.5px 0px 0px rgba(10,20,30,0.5)'
  });
  assert.equal(resolve(layer, { width: 375, height: 77 }), null);
  assert.equal(resolve({ ...layer, ddsOriginFrame: { ...layer.ddsOriginFrame, height: 78 } }), null);
  assert.equal(resolve({ ...layer, shadow: [{ ...layer.shadow[0], blurRadius: 1 }] }), null);
});

test('converts centered strokes without changing original dimensions or child layout', () => {
  const layer = {
    radius: [4], layerOriginFrame: { x: 16, y: 933, width: 343, height: 46 },
    ddsOriginFrame: { x: 15, y: 932, width: 345, height: 48 },
    borders: [{ type: 'color', position: '中心边框', thickness: 1, color }]
  };
  const index = buildLayerDataIndex({ info: [rectangle(layer)] });
  const style = { width: 343, height: 46, backgroundSize: '345px 48px' };
  assert.deepEqual(resolveVectorStyles(`url(${url}) -1px -1px no-repeat`, index, style), {
    background: 'rgba(10,20,30,0.5)', borderRadius: '4px',
    boxShadow: '0 0 0 0.5px rgba(10,20,30,0.5), inset 0 0 0 0.5px rgba(10,20,30,0.5)'
  });
  const automaticHeight = { ...style };
  delete automaticHeight.height;
  assert.deepEqual(resolveVectorStyles(`url(${url}) -1px -1px no-repeat`, index, automaticHeight),
    resolveVectorStyles(`url(${url}) -1px -1px no-repeat`, index, style));
  assert.equal(resolveVectorStyles(`url(${url}) 0px 0px no-repeat`, index, style), null);
  assert.equal(resolveVectorStyles(`url(${url}) -1px -1px no-repeat`, index, { ...style, width: 345 }), null);
  assert.equal(resolve({ ...layer, ddsOriginFrame: { ...layer.ddsOriginFrame, width: 344 } }), null);
});

test('converts radius, inside border and multiple shadows', () => {
  assert.deepEqual(resolve({
    radius: [1, 2, 3, 4],
    borders: [{ type: 'color', position: 'inside', thickness: 2, color }],
    shadow: [
      { type: '内阴影', offsetX: 1, offsetY: 2, blurRadius: 3, spread: -1, color },
      { type: '外阴影', offsetX: 0, offsetY: 2, blurRadius: 4, spread: 0, color }
    ]
  }), {
    background: 'rgba(10,20,30,0.5)', borderRadius: '1px 2px 3px 4px',
    border: '2px solid rgba(10,20,30,0.5)', boxSizing: 'border-box',
    boxShadow: 'inset 1px 2px 3px -1px rgba(10,20,30,0.5), 0px 2px 4px 0px rgba(10,20,30,0.5)'
  });
});

test('edge-anchored dividers cropped along their stroke keep the exported length', () => {
  const layer = { type: 'shape', isClosed: false, booleanOperation: -1, rotation: 0.000005008956538086318,
    ddsImage: { imageUrl: url }, borderOptions: { dashPattern: [], lineCapStyle: 0 },
    points: [0, 1].map((x) => ({ point: { x, y: 0 }, hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0 })),
    borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 255, g: 255, b: 255, a: 1 } }],
    layerOriginFrame: { x: 215.00000000000227, y: 60.99985094415382, width: 1705.0000000874165, height: 1.0001490558461796 },
    ddsOriginFrame: { x: 215, y: 60, width: 1225, height: 2 } };
  const styles = resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [layer] }),
    { width: 1705, height: 1 });
  assert.deepEqual(styles, {
    backgroundImage: 'linear-gradient(rgba(255,255,255,0.4980392156862745), rgba(255,255,255,0.4980392156862745))',
    backgroundPosition: '0 0', backgroundRepeat: 'no-repeat', backgroundSize: '1225px 100%' });
  const uncropped = { ...layer, ddsOriginFrame: { ...layer.ddsOriginFrame, width: 1705 } };
  assert.deepEqual(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [uncropped] }),
    { width: 1705, height: 1 }), { background: 'rgba(255,255,255,0.4980392156862745)',
    boxShadow: '0px -1px 0 0 rgba(255,255,255,0.5019607843137255)' });
  for (const patch of [
    { ddsOriginFrame: { ...layer.ddsOriginFrame, y: 58 } },
    { borders: [{ ...layer.borders[0], thickness: 2 }] },
    { points: layer.points.map((point, i) => i ? { ...point, point: { x: 1, y: 0.4 } } : point) }]) {
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [{ ...layer, ...patch }] }),
      { width: 1705, height: 1 }), null);
  }
});

test('pixel proof reclaims aliases nulled by paint conflicts between shared exports', async () => {
  const originals = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas };
  const data = new Uint8ClampedArray(16 * 16 * 4);
  const paint = (r, g, b, a) => {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
    }
  };
  paint(76, 145, 255, 255);
  globalThis.createImageBitmap = async () => ({ width: 16, height: 16, close() {} });
  globalThis.OffscreenCanvas = class {
    getContext() { return { drawImage() {}, getImageData: () => ({ data }) }; }
  };
  const frame = { x: 0, y: 0, width: 16, height: 16 };
  const painted = rectangle({ id: 'painted', fills: [{ type: 'color', color: { r: 76, g: 145, b: 255, a: 1 } }],
    layerOriginFrame: frame, ddsOriginFrame: frame });
  const blank = rectangle({ id: 'blank', fills: [],
    layerOriginFrame: { ...frame, x: 40 }, ddsOriginFrame: { ...frame, x: 40 } });
  const fetchImpl = async () => ({ ok: true, blob: async () => ({}) });
  try {
    const index = buildLayerDataIndex({ info: [painted, blank] });
    assert.equal(index[url], null);
    await verifySolidShapeGroups(index, fetchImpl);
    assert.deepEqual(resolveVectorStyles(`url(${url})`, index, { width: 16, height: 16 }),
      { background: 'rgba(76,145,255,1)' });
    for (const opacity of [0, 25, 50]) {
      const translucent = { ...painted, opacity };
      const conflict = buildLayerDataIndex({ info: [translucent, blank] });
      assert.equal(conflict[url], null);
      await verifySolidShapeGroups(conflict, fetchImpl);
      assert.equal(conflict[url], null, `opaque pixels cannot prove ${opacity}% layer alpha`);
      assert.equal(resolveVectorStyles(`url(${url})`, conflict), null);
    }
    const opaqueDefault = buildLayerDataIndex({ info: [{ ...painted, opacity: 100 }, blank] });
    await verifySolidShapeGroups(opaqueDefault, fetchImpl);
    assert.deepEqual(resolveVectorStyles(`url(${url})`, opaqueDefault),
      { background: 'rgba(76,145,255,1)' });
    paint(0, 0, 0, 0);
    const transparent = buildLayerDataIndex({ info: [painted, blank] });
    await verifySolidShapeGroups(transparent, fetchImpl);
    assert.equal(transparent[url].verifiedTransparentBitmap, true);
    assert.deepEqual(resolveVectorStyles(`url(${url})`, transparent, { width: 16, height: 16 }), {});
    paint(1, 2, 3, 255);
    const mismatch = buildLayerDataIndex({ info: [painted, blank] });
    await verifySolidShapeGroups(mismatch, fetchImpl);
    assert.equal(mismatch[url], null);
  } finally {
    Object.assign(globalThis, originals);
  }
});

test('converts explicit linear gradients and sorts stops without mutating data', () => {
  const stops = [{ position: 1, color }, { position: 0, color }];
  assert.equal(resolve({ fills: [{ type: 'gradient', gradient: {
    type: 'linear', from: { x: 0, y: 0 }, to: { x: 0, y: 1 }, colorStops: stops
  } }] }).background, 'linear-gradient(180deg, rgba(10,20,30,0.5) 0%, rgba(10,20,30,0.5) 100%)');
  assert.equal(stops[0].position, 1);
});

test('projects diagonal and partial linear gradients using pixel geometry', () => {
  assert.equal(resolve({
    layerOriginFrame: { x: 0, y: 0, width: 100, height: 100 },
    fills: [{ type: 'gradient', gradient: {
      type: 'linear', from: { x: 0, y: 0 }, to: { x: 1, y: 1 },
      colorStops: [{ position: 0, color }, { position: 1, color }]
    } }]
  }).background, 'linear-gradient(135deg, rgba(10,20,30,0.5) 0%, rgba(10,20,30,0.5) 100%)');
  assert.equal(resolve({
    layerOriginFrame: { x: 0, y: 0, width: 200, height: 100 },
    fills: [{ type: 'gradient', gradient: {
      type: 'linear', from: { x: 0.25, y: 0.5 }, to: { x: 0.75, y: 0.5 },
      colorStops: [{ position: 0, color }, { position: 1, color }]
    } }]
  }).background, 'linear-gradient(90deg, rgba(10,20,30,0.5) 25%, rgba(10,20,30,0.5) 75%)');
  assert.equal(resolve({
    layerOriginFrame: { x: 0, y: 0, width: 100, height: 100 },
    fills: [{ type: 'gradient', gradient: { type: 'linear', from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, colorStops: [{ position: 0, color }, { position: 1, color }] } }]
  }), null);
});

test('linear gradient direction comes from source endpoints on either axis, including reversed partial spans', () => {
  const red = { r: 255, g: 0, b: 0, a: 1 };
  const blue = { r: 0, g: 0, b: 255, a: 1 };
  const cases = [
    [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, 90, 0, 100],
    [{ x: 1, y: 0.5 }, { x: 0, y: 0.5 }, -90, 0, 100],
    [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }, 180, 0, 100],
    [{ x: 0.5, y: 1 }, { x: 0.5, y: 0 }, 0, 0, 100],
    [{ x: 0.25, y: 0.5 }, { x: 0.75, y: 0.5 }, 90, 25, 75],
    [{ x: 0.75, y: 0.5 }, { x: 0.25, y: 0.5 }, -90, 25, 75],
    [{ x: 0.5, y: 0.25 }, { x: 0.5, y: 0.75 }, 180, 25, 75],
    [{ x: 0.5, y: 0.75 }, { x: 0.5, y: 0.25 }, 0, 25, 75]
  ];
  for (const [from, to, angle, start, end] of cases) {
    const layer = {
      layerOriginFrame: { x: 0, y: 0, width: 200, height: 100 },
      ddsOriginFrame: { x: 0, y: 0, width: 200, height: 100 },
      fills: [{ type: 'gradient', gradient: { type: 'linear', from, to,
        colorStops: [{ position: 0, color: red }, { position: 1, color: blue }] } }]
    };
    const before = JSON.stringify(layer);
    assert.equal(resolve(layer).background,
      `linear-gradient(${angle}deg, rgba(255,0,0,1) ${start}%, rgba(0,0,255,1) ${end}%)`);
    assert.equal(JSON.stringify(layer), before);
  }
});

test('converts shape groups only after checking every exported pixel', async () => {
  const originals = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas };
  let data = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
  let width = 2;
  let closed = 0;
  globalThis.createImageBitmap = async () => ({ width, height: 1, close: () => { closed += 1; } });
  globalThis.OffscreenCanvas = class {
    getContext() { return { drawImage() {}, getImageData: () => ({ data }) }; }
  };
  const layer = rectangle({
    ddsType: 'shape-group', fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    layerOriginFrame: { x: 0, y: 0, width: 2, height: 1 }, ddsOriginFrame: { x: 0, y: 0, width: 2, height: 1 }
  });
  const fetchImpl = async () => ({ ok: true, blob: async () => ({}) });
  try {
    const index = buildLayerDataIndex({ info: [layer] });
    assert.equal(resolveVectorStyles(`url(${url})`, index), null);
    await verifySolidShapeGroups(index, fetchImpl);
    assert.deepEqual(resolveVectorStyles(`url(${url})`, index), { background: 'rgba(255,255,255,1)' });
    assert.equal(layer.ddsType, 'shape-group');
    assert.equal(index[url], index['card.png']);
    for (const pixels of [
      [255, 255, 255, 255, 0, 0, 0, 255], [255, 255, 255, 255, 255, 255, 255, 0]
    ]) {
      data = new Uint8ClampedArray(pixels);
      const invalid = buildLayerDataIndex({ info: [layer] });
      await verifySolidShapeGroups(invalid, fetchImpl);
      assert.equal(invalid[url], layer);
    }
    width = 3;
    const invalid = buildLayerDataIndex({ info: [layer] });
    await verifySolidShapeGroups(invalid, fetchImpl);
    assert.equal(invalid[url], layer);
    width = 2;
    await verifySolidShapeGroups(invalid, async () => { throw new Error('blocked'); });
    assert.equal(invalid[url], layer);
    assert.equal(closed, 4);
    data = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
    const duplicate = { ...layer };
    const shared = { first: layer, second: duplicate };
    let calls = 0;
    await verifySolidShapeGroups(shared, async () => {
      calls++;
      return { ok: true, blob: async () => ({}) };
    });
    assert.equal(calls, 1);
    assert.equal(shared.first.ddsType, 'rectangle');
    assert.equal(shared.second.ddsType, 'rectangle');
    assert.equal(closed, 6);
    const stalled = buildLayerDataIndex({ info: [layer] });
    await verifySolidShapeGroups(stalled, async () => ({ ok: true, blob: async () => new Promise(() => {}) }),
      { timeoutMs: 20 });
    assert.equal(stalled[url], layer);
    assert.equal(closed, 6);
  } finally {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('layer collection deduplicates shared references and terminates on cycles', () => {
  const child = rectangle();
  const parent = { type: 'bitmap', layers: [child, child] };
  parent.layers.push(parent);
  const index = buildLayerDataIndex({ info: [parent, child, parent] });
  assert.equal(index[url], child);
  assert.deepEqual(resolveVectorStyles(`url(${url})`, index), { background: 'rgba(10,20,30,0.5)' });
});

test('ignores disabled effects but fails closed for unsupported or malformed effects', () => {
  assert.ok(resolve({ borders: [{ isEnabled: false, type: 'unknown' }] }));
  for (const extra of [
    { ddsType: 'oval' }, { ddsType: 'shape-group' }, { layers: [{}] },
    { fills: [] }, { borders: 'invalid' }, { fills: [{ type: 'image' }] },
    { fills: [{ type: 'gradient', gradient: { type: 'linear', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, colorStops: [{ position: 0, color }, { position: 1, color }] } }] },
    { fills: [{ type: 'color', color }, { type: 'color', color }] },
    { fills: [{ type: 'color', color, blendMode: 1 }] },
    { fills: [{ type: 'gradient', gradient: { type: 'radial' } }] },
    { fills: [null] }, { radius: [NaN] }, { radius: [] },
    { rotation: 90 }, { isFlippedHorizontal: true }, { isFlippedVertical: true },
    { opacity: NaN }, { borders: [{ type: 'color', position: 'outside', thickness: 1, color }] },
    { shadow: [{ type: '外阴影', color }] }
  ]) assert.equal(resolve(extra), null, JSON.stringify(extra));
  assert.equal(resolve({}, { transform: 'translateX(1px)' }), null);
  assert.equal(resolve({}, { opacity: 0.5 }), null);
  assert.equal(resolve({}, { filter: 'blur(1px)' }), null);
  const index = buildLayerDataIndex({ info: [rectangle()] });
  assert.equal(resolveVectorStyles(`url(${url}), url(other.png)`, index), null);
});

const titleBar = require('../fixtures/timing-title-bar.json');
const titleGroup = titleBar.info.find((node) => node.name === '标题栏');
const titleIcon = titleBar.info.find((node) => node.name === '形状结合');

test('splits the transparent title bar into a fixed-size independently exported arrow', () => {
  const before = JSON.stringify(titleBar);
  const styles = resolveVectorStyles(`url("${titleGroup.ddsImage.imageUrl}") 100% no-repeat`,
    buildLayerDataIndex(titleBar), { width: 375, height: 44 });
  assert.deepEqual(styles, { backgroundColor: 'transparent',
    backgroundImage: `url("${titleIcon.ddsImage.imageUrl}")`,
    backgroundPosition: '18px 14px', backgroundSize: '10px 16px', backgroundRepeat: 'no-repeat' });
  assert.equal(JSON.stringify(titleBar), before);
  for (const extra of [{ transform: 'scale(2)' }, { filter: 'blur(2px)' }, { opacity: 0.5 }]) {
    assert.equal(resolveVectorStyles(`url("${titleGroup.ddsImage.imageUrl}")`, buildLayerDataIndex(titleBar), extra), null);
  }
});

test('title icon split retains the bitmap for scaling and background offsets', () => {
  const index = buildLayerDataIndex(titleBar);
  const value = `url(${titleGroup.ddsImage.imageUrl}) 0 0 no-repeat`;
  for (const style of [{ width: 750, height: 88, backgroundSize: '100% 100%' },
    { width: '100%', height: 44 }, { backgroundSize: '50% 50%' },
    { backgroundSize: 'contain' }, { backgroundSize: 'cover' },
    { backgroundPosition: '10px 0px' }, { backgroundPosition: 10 }]) {
    assert.equal(resolveVectorStyles(value, index, style), null, JSON.stringify(style));
  }
  assert.equal(resolveVectorStyles(`url(${titleGroup.ddsImage.imageUrl}) 0 0 / 50% 50% no-repeat`, index), null);
  assert.equal(resolveVectorStyles(`url(${titleGroup.ddsImage.imageUrl}) 10px 0px no-repeat`, index), null);
  for (const size of ['100% 100%', '375px 44px', 'auto', 'auto auto']) {
    assert.ok(resolveVectorStyles(value, index, { width: 375, height: 44, backgroundSize: size }));
  }
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const style = { width: 750, height: 88, background: value, backgroundSize: '100% 100%' };
  const [node] = buildTreeData({ type: 'lanhublock', style }, null, { layerDataIndex: index });
  assert_node_style(node.style, style);
});

test('title bar keeps its full bitmap for painted backgrounds, missing icons and unsafe effects', () => {
  for (const [name, extra] of [
    ['BG', { fills: [{ type: 'color', color }] }],
    ['标题栏', { opacity: 50 }],
    ['标题栏', { rotation: 5 }],
    ['返回-箭头', { hasClippingMask: true }],
    ['形状结合', { ddsImage: undefined }],
    ['形状结合', { shadow: [{ type: '外阴影', color }] }],
    ['形状结合', { ddsOriginFrame: { ...titleIcon.ddsOriginFrame, x: -1 } }]
  ]) {
    const data = { info: titleBar.info.map((node) => node.name === name ? { ...node, ...extra } : node) };
    assert.equal(resolveVectorStyles(`url("${titleGroup.ddsImage.imageUrl}")`, buildLayerDataIndex(data)), null);
  }
});

test('allows raster-rounded bounds for simple solid and linear-gradient rectangles', () => {
  const gradient = { type: 'gradient', gradient: { type: 'linear',
    from: { x: 0.5, y: 0 }, to: { x: 0.5, y: 1 },
    colorStops: [{ position: 0, color: { r: 243, g: 245, b: 249, a: 1 } },
      { position: 1, color: { r: 250, g: 251, b: 253, a: 0.77 } }] } };
  for (const [x, width] of [[23, 94], [141.79726027397192, 95], [260.59452054794565, 94]]) {
    for (const fill of [{ type: 'color', color }, gradient,
      { ...gradient, gradient: { ...gradient.gradient, to: { x: 1, y: 1 } } }]) {
      const layer = { radius: [3.52, 3.52, 0, 0], fills: [fill],
        layerOriginFrame: { x, y: 224, width: 93.40547945205435, height: 50 },
        ddsOriginFrame: { x: Math.floor(x), y: 224, width, height: 50 } };
      const styles = resolve(layer);
      assert.ok(styles);
      assert.equal(styles.borderRadius, '3.52px 3.52px 0px 0px');
      assert.equal(styles.width, undefined);
      assert.equal(styles.height, undefined);
      assert.equal(styles.opacity, undefined);
      for (const extra of [
        { ddsOriginFrame: { ...layer.ddsOriginFrame, width: width - 1 } },
        { ddsOriginFrame: { ...layer.ddsOriginFrame, width: width + 2 } },
        { ddsOriginFrame: { ...layer.ddsOriginFrame, x: Math.floor(x) - 1 } },
        { blur: { isEnabled: true } },
        { shadow: [{ type: '外阴影', color, blurRadius: 2, offsetX: 0, offsetY: 0, spread: 0 }] },
        { borders: [{ type: 'color', color, thickness: 1, position: 'inside' }] }
      ]) assert.equal(resolve({ ...layer, ...extra }), null);
    }
  }
});

test('uses percent opacity for layers and fractional opacity for individual effects', () => {
  const styles = resolve({
    opacity: 100,
    fills: [{ type: 'color', color, opacity: 1 }],
    borders: [{ type: 'color', position: '内边框', thickness: 1, color, opacity: 0.5 }],
    shadow: [{ type: '外阴影', offsetX: 0, offsetY: 1, blurRadius: 2, spread: 0, color, opacity: 0.5 }]
  });
  assert.equal(styles.background, 'rgba(10,20,30,0.5)');
  assert.equal(styles.border, '1px solid rgba(10,20,30,0.25)');
  assert.equal(styles.boxShadow, '0px 1px 2px 0px rgba(10,20,30,0.25)');
  assert.equal(resolve({ fills: [{ type: 'color', color, opacity: 100 }] }), null);
  assert.equal(resolve({ layerOriginFrame: { x: 0, y: 0, width: 10, height: 10 }, ddsOriginFrame: { x: -2, y: 0, width: 12, height: 10 } }), null);
});

test('translucent 1px stroke image keeps its bitmap instead of an opaque CSS box', async () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const layer = {
    id: 'dash', type: 'shape', ddsType: 'rectangle', ddsImage: { imageUrl: url },
    isClosed: true, booleanOperation: -1, opacity: 100, blendMode: 0, layers: [], rotation: 0,
    hasClippingMask: false, shouldBreakMaskChain: false,
    fills: [{ type: 'color', isEnabled: true, opacity: 1, color: { r: 255, g: 255, b: 255, a: 1 } }],
    borders: [{ type: 'color', position: '中心边框', thickness: 1, isEnabled: true,
      opacity: 1, color: { r: 0, g: 107, b: 255, a: 1 } }],
    layerOriginFrame: { x: 0, y: 0, width: 343, height: 46 },
    ddsOriginFrame: { x: -1, y: -1, width: 345, height: 48 },
    points: [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({
      point: { x, y }, cornerRadius: 4, hasCurveFrom: false, hasCurveTo: false, curveMode: 1,
    })),
  };
  const index = buildLayerDataIndex({ info: [layer] });
  assert.ok(index['box:dash']);
  const originals = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas };
  globalThis.createImageBitmap = async () => ({ width: 100, height: 2, close() {} });
  globalThis.OffscreenCanvas = class {
    getContext() {
      return {
        drawImage() {},
        getImageData() {
          const data = new Uint8ClampedArray(100 * 2 * 4);
          for (let x = 0; x < 100; x++) {
            data[x * 4 + 3] = 128;
            data[(100 + x) * 4 + 3] = 64;
          }
          return { data };
        },
      };
    }
  };
  try {
    await verifySolidShapeGroups(index, async () => ({ ok: true, blob: async () => new Blob() }));
  } finally {
    Object.assign(globalThis, originals);
  }
  assert.equal(index['box:dash'], undefined);
  assert.equal(index[url], undefined);
  const [node] = buildTreeData({ type: 'lanhublock', style: { width: 343, height: 46,
    background: `url(${url})`, backgroundSize: '345px 48px' } }, null, { layerDataIndex: index });
  assert.equal(node.type, 'block');
  assert.match(node.style.background, /card\.png/);
  assert.equal(node.style.boxShadow, undefined);
});
