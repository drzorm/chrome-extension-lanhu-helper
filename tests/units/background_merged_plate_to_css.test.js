const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { resolveMergedRectangles } = require('../../src/core/source/vector-merge-groups.mts');

const SLICE = 'https://assets.test/merge_image/imgs/panel_mergeImage.png';
const PLATE = 'https://assets.test/plate/panel.png';
const ROW_PLATE = 'https://assets.test/plate/row.png';
const ICON = 'https://assets.test/icon/check.png';
const PANEL = { x: 762, y: 644, width: 186, height: 656 };
const ROW = { x: 762, y: 648, width: 186, height: 36 };
const WHITE = 'rgba(255,255,255,1)';
const STROKE = 'rgba(229,230,235,1)';

// Sketch stores a rounded rectangle as a four-vertex unit square whose corners carry the
// radius; with curveMode 4 the Bezier handles still sit on their anchors.
const roundedPoints = (radii) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y], i) => ({
  point: { x, y }, curveFrom: { x, y }, curveTo: { x, y }, curveMode: 4,
  hasCurveFrom: true, hasCurveTo: true, cornerRadius: radii[i] ?? radii[0]
}));

// A typed rectangle carries no Bezier handles at all.
const rectanglePoints = (radii) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y], i) => ({
  point: { x, y }, curveFrom: { x, y }, curveTo: { x, y }, curveMode: 1,
  hasCurveFrom: false, hasCurveTo: false, cornerRadius: radii[i] ?? radii[0]
}));

const box = (frame, over = {}) => ({ layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
  ddsImage: { imageUrl: PLATE, size: { width: frame.width, height: frame.height } }, ...over });

const shape = (id, parentID, frame, over = {}) => ({
  id, parentID, type: 'shape', isClosed: true, booleanOperation: -1,
  points: roundedPoints([0]), fills: [], borders: [], shadow: [],
  opacity: 100, blendMode: 0, isVisible: true, hasClippingMask: false, clippingMaskMode: 1,
  shouldBreakMaskChain: false, exportable: false, rotation: 0,
  isFlippedHorizontal: false, isFlippedVertical: false, layers: [],
  ...box(frame), ...over
});

const flat = (id, parentID, frame, color = { r: 255, g: 255, b: 255, a: 1, value: WHITE }, over = {}) =>
  shape(id, parentID, frame, { fills: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1,
    color: { ...color } }], ...over });

const group = (id, frame, over = {}) => ({ id, type: 'layer-group', opacity: 100, blendMode: 0,
  isVisible: true, rotation: 0, isFlippedHorizontal: false, isFlippedVertical: false,
  shouldBreakMaskChain: false, fills: [], borders: [], shadow: [], layers: [],
  ...box(frame), ...over });

// The real design: one clipping mask that only carries a 2px radius and a 1px edge, a white
// plate, a 4px placeholder and the row stack. DDS flattens that plate into one flat bitmap
// while the schema keeps the stroke and radius as CSS on the same node.
const panelLayers = () => {
  const mask = shape('panel-mask', 'panel', PANEL, {
    ddsType: 'rectangle', points: rectanglePoints([2]), radius: [2], hasClippingMask: true, clippingMaskMode: 0,
    borders: [{ type: 'color', isEnabled: true, position: '中心边框', thickness: 1, opacity: 1,
      color: { r: 229, g: 230, b: 235, a: 1, value: STROKE } }]
  });
  const plates = [
    flat('panel-plate', 'panel', PANEL),
    flat('panel-placeholder', 'panel', { x: 762, y: 644, width: 186, height: 4 },
      { r: 255, g: 255, b: 255, a: 1, value: WHITE }, { points: roundedPoints([2, 2, 0, 0]) })
  ];
  const rows = [
    group('row', ROW, { parentID: 'panel', ddsImage: { imageUrl: ROW_PLATE, size: { width: 186, height: 36 } } }),
    shape('row-mask', 'row', ROW, { hasClippingMask: true, clippingMaskMode: 0 }),
    flat('row-plate', 'row', ROW, { r: 255, g: 255, b: 255, a: 1, value: WHITE },
      { ddsImage: { imageUrl: ROW_PLATE, size: { width: 186, height: 36 } } }),
    { id: 'row-text', parentID: 'row', type: 'text', fills: [{ type: 'color', isEnabled: true,
      opacity: 1, color: { r: 29, g: 33, b: 41, a: 1 } }],
    layerOriginFrame: { x: 795, y: 655, width: 74, height: 22 } },
    group('icon', { x: 774, y: 660, width: 12, height: 12 }, { parentID: 'row' }),
    shape('icon-mask', 'icon', { x: 774, y: 660, width: 12, height: 12 }, { hasClippingMask: true, clippingMaskMode: 0 }),
    flat('icon-path', 'icon', { x: 774, y: 660, width: 12, height: 12 },
      { r: 22, g: 93, b: 255, a: 1, value: 'rgba(22,93,255,1)' })
  ];
  return [group('panel', PANEL), mask, ...plates, ...rows];
};

const textNode = (layerId, frame, value) => ({ type: 'lanhutext', layerId, rowDims: frame,
  style: { zIndex: 49, position: 'static', left: frame.left, top: frame.top, width: frame.width,
    height: frame.height, color: 'rgba(29,33,41,1)', fontSize: 14, fontFamily: 'PingFangSC-Regular',
    lineHeight: 22 },
  data: { value }, children: [] });

const rowNode = (over = {}) => ({
  type: 'lanhublock', layerId: 'row-mask',
  rowDims: { left: ROW.x, top: ROW.y, width: ROW.width, height: ROW.height },
  style: { width: ROW.width, height: ROW.height, display: 'flex', flexDirection: 'column' },
  props: { className: 'row', style: { width: ROW.width, height: ROW.height, display: 'flex', flexDirection: 'column' } },
  children: [{
    type: 'lanhublock', layerId: 'row-plate',
    rowDims: { left: ROW.x, top: ROW.y, width: ROW.width, height: ROW.height },
    style: { width: ROW.width, height: ROW.height, background: `url(${ROW_PLATE}) 100% no-repeat`,
      backgroundSize: '100% 100%' },
    props: { className: 'block', style: { width: ROW.width, height: ROW.height,
      background: `url(${ROW_PLATE}) 100% no-repeat`, backgroundSize: '100% 100%' } },
    children: [textNode('row-text', { left: 795, top: 655, width: 74, height: 22 }, 'Dongcheng'),
      { type: 'lanhuimage', layerId: 'icon', rowDims: { left: 774, top: 660, width: 12, height: 12 },
        style: { width: 12, height: 12 }, props: { className: 'icon', src: ICON, style: { width: 12, height: 12 } },
        data: { value: ICON }, children: [] }]
  }],
  ...over
});

const panelStyle = (over = {}) => ({ zIndex: 231, position: 'static', left: PANEL.x, top: PANEL.y,
  width: PANEL.width, height: PANEL.height, borderRadius: '2px', border: `1px solid ${STROKE}`,
  backgroundImage: `url(${SLICE})`, ...over });

const panelNode = (over = {}) => {
  const style = panelStyle();
  return {
    type: 'lanhublock', layerId: 'panel-mask',
    rowDims: { left: PANEL.x, top: PANEL.y, width: PANEL.width, height: PANEL.height },
    style: { ...style },
    props: { className: 'panel', style: { ...style } },
    children: [rowNode()],
    ...over
  };
};

const render = (schema, layers) => buildTreeData(schema,
  normalizeImageData({ info: layers }), { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

// Baseline: the same node with a mask the rule can never accept (it paints its own fill).
const unprovableMask = () => panelLayers().map((layer) => layer.id === 'panel-mask'
  ? { ...layer, fills: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1,
    color: { r: 1, g: 2, b: 3, a: 1 } }] } : layer);

const patchStyle = (node, patch) => {
  for (const target of [node.style, node.props.style]) {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete target[key];
      else target[key] = value;
    }
  }
};

const keepsSlice = (mutateLayer = () => {}, mutateNode = () => {}, name = '') => {
  const layers = panelLayers();
  mutateLayer(layers);
  const node = panelNode();
  mutateNode(node);
  const rendered = render(node, layers);
  const baseline = render(node, unprovableMask());
  assert.equal(rendered.style.backgroundImage, `url(${SLICE})`, name);
  assert.equal(rendered.style.background, undefined, name);
  const withoutBackground = (style) => {
    const copy = { ...style };
    // `overflow` belongs to the source clip rules, not to this paint conversion.
    for (const key of ['backgroundImage', 'background', 'overflow']) delete copy[key];
    return copy;
  };
  assert.deepEqual(withoutBackground(rendered.style), withoutBackground(baseline.style), name);
  assert.equal(rendered.children.length, baseline.children.length, name);
  return rendered;
};

const byId = (layers, id) => layers.find((layer) => layer.id === id);

test('a merged plate under a stroke-only clip becomes its source colour', () => {
  const layers = panelLayers();
  const before = JSON.stringify(layers);
  const node = render(panelNode(), layers);
  assert.equal(node.style.background, WHITE);
  for (const key of ['backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
    assert.equal(node.style[key], undefined, key);
  }
  // The stroke, radius, stacking order and clipping all stay exactly as generated.
  assert.equal(node.style.border, `1px solid ${STROKE}`);
  assert.equal(node.style.borderRadius, '2px');
  assert.equal(node.style.zIndex, 231);
  assert.equal(node.style.overflow, 'hidden');
  assert.equal(node.style.width, PANEL.width);
  assert.equal(node.style.height, PANEL.height);
  // Nothing else moves, and the rows keep their own converted paint.
  const baseline = render(panelNode(), unprovableMask());
  const expected = { ...baseline.style, background: WHITE };
  delete expected.backgroundImage;
  delete expected.overflow;
  assert.deepEqual({ ...node.style, overflow: undefined }, { ...expected, overflow: undefined });
  assert.deepEqual(node.children.map((child) => JSON.stringify(child)),
    baseline.children.map((child) => JSON.stringify(child)));
  assert.equal(node.convertedFrom.sourceImage, SLICE);
  // Only reads source data; never mutates the capture.
  assert.equal(JSON.stringify(layers), before);
});

test('a dashed or outside mask stroke keeps the merged slice', () => {
  // The outside stroke is still expressed by the stroke rule, but the merged background
  // must stay a bitmap: the plate proof only reproduces a centred or inside solid edge.
  for (const [name, mutate] of [
    ['dashed stroke', (layers) => { byId(layers, 'panel-mask').borderOptions = { dashPattern: [2, 2] }; }],
    ['outside stroke', (layers) => { byId(layers, 'panel-mask').borders[0].position = '外边框'; }]
  ]) {
    const layers = panelLayers();
    mutate(layers);
    const snapshot = JSON.stringify(layers);
    const node = render(panelNode(), layers);
    assert.equal(node.style.backgroundImage, `url(${SLICE})`, name);
    assert.equal(node.style.background, undefined, name);
    assert.equal(JSON.stringify(layers), snapshot, name);
  }
});

test('an inside mask stroke reproduces the declared border like a centred one', () => {
  const layers = panelLayers();
  byId(layers, 'panel-mask').borders[0].position = '内边框';
  const node = render(panelNode(), layers);
  assert.equal(node.style.background, WHITE);
  assert.equal(node.style.border, `1px solid ${STROKE}`);
});

test('a group export that is not the mask box keeps the merged slice', () => {
  for (const [name, mutate] of [
    ['wider export', (layers) => { byId(layers, 'panel').ddsOriginFrame = { ...PANEL, width: PANEL.width + 1 }; }],
    ['offset export', (layers) => { byId(layers, 'panel').ddsOriginFrame = { ...PANEL, x: PANEL.x - 0.5 }; }],
    ['missing export', (layers) => { delete byId(layers, 'panel').ddsOriginFrame; }],
    ['declared raster size differs', (layers) => {
      byId(layers, 'panel').ddsImage.size = { width: PANEL.width, height: PANEL.height - 1 };
    }]
  ]) keepsSlice(mutate, () => {}, name);
});

test('merged plates keep slices when a non-repeating axis is shifted or repeat is unknown', () => {
  for (const patch of [
    { backgroundPosition: '50px 0px', backgroundRepeat: 'no-repeat' },
    { backgroundPosition: '0px -10px', backgroundRepeat: 'no-repeat' },
    { backgroundPosition: 'calc(50% + 10px) 0', backgroundRepeat: 'no-repeat' },
    { backgroundPosition: '0px 10px', backgroundRepeat: 'repeat-x' },
    { backgroundPosition: '10px 0px', backgroundRepeat: 'repeat-y' },
    { backgroundPosition: '10px 0px', backgroundRepeat: 'space' },
    { backgroundRepeat: 'unknown' },
  ]) {
    const node = panelNode();
    patchStyle(node, { backgroundSize: '100% 100%', ...patch });
    const layers = panelLayers(), before = JSON.stringify({ node, layers });
    const output = render(node, layers);
    assert.equal(output.style.backgroundImage, `url(${SLICE})`, JSON.stringify(patch));
    assert.equal(output.style.background, undefined);
    for (const [key, value] of Object.entries(patch)) assert.equal(output.style[key], value, key);
    assert.equal(JSON.stringify({ node, layers }), before);
  }
});

test('merged plates still convert aligned full-box backgrounds without changing their children', () => {
  const baseline = render(panelNode(), panelLayers());
  for (const backgroundPosition of [undefined, '0 0', '0px 0px', '0% 0%', 'center', 'right bottom',
    'top left', '100% 100%', '25% 75%', '100%', 'bottom']) {
    const node = panelNode();
    patchStyle(node, { backgroundSize: '100% 100%', backgroundPosition, backgroundRepeat: 'no-repeat' });
    const output = render(node, panelLayers());
    assert.equal(output.style.background, WHITE);
    assert.equal(output.style.backgroundPosition, undefined);
    assert.equal(output.style.backgroundRepeat, undefined);
    assert.deepEqual(output.children, baseline.children);
  }
});

const plainPlateFixture = () => {
  const layers = panelLayers(), node = panelNode();
  const mask = byId(layers, 'panel-mask');
  mask.borders = [];
  mask.radius = [0];
  mask.points = rectanglePoints([0]);
  byId(layers, 'panel-placeholder').points = roundedPoints([0]);
  patchStyle(node, { border: undefined, borderRadius: undefined, backgroundSize: '100% 100%' });
  return { node, layers };
};

test('a proven box-sized export keeps auto and contain sizing convertible', () => {
  for (const backgroundSize of ['auto', 'contain']) {
    const { node, layers } = plainPlateFixture();
    patchStyle(node, { backgroundSize, backgroundPosition: '0 0', backgroundRepeat: 'no-repeat' });
    assert.equal(render(node, layers).style.background, WHITE, backgroundSize);
  }
  // The same sizing stops being provable once the export box is not the node box.
  for (const mutate of [
    (layers) => { byId(layers, 'panel').ddsOriginFrame = { ...PANEL, height: PANEL.height + 1 }; },
    (layers) => { delete byId(layers, 'panel').ddsOriginFrame; }
  ]) {
    const { node, layers } = plainPlateFixture();
    mutate(layers);
    patchStyle(node, { backgroundSize: 'contain', backgroundPosition: '0 0', backgroundRepeat: 'no-repeat' });
    const rendered = render(node, layers);
    assert.equal(rendered.style.backgroundImage, `url(${SLICE})`);
    assert.equal(rendered.style.background, undefined);
  }
});

test('uniform merged plates accept offsets on repeated axes and all equal-size percentage positions', () => {
  for (const patch of [
    { backgroundPosition: '50px -10px' },
    { backgroundPosition: 'calc(50% + 10px) 0', backgroundRepeat: 'repeat' },
    { backgroundPosition: '50px -10px', backgroundRepeat: 'repeat repeat' },
    { backgroundPosition: '50px -10px', backgroundRepeat: 'round' },
    { backgroundPosition: '50px 0px', backgroundRepeat: 'repeat-x' },
    { backgroundPosition: '0px -10px', backgroundRepeat: 'repeat-y' },
    { backgroundPosition: '50px 100%', backgroundRepeat: 'repeat no-repeat' },
    { backgroundPosition: 'center -10px', backgroundRepeat: 'no-repeat repeat' },
    { backgroundPosition: 'center', backgroundRepeat: 'space' },
    { backgroundPosition: '100% 100%', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '186px 656px', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '186px', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '100% auto', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '50% 50%', backgroundPosition: '50px -10px', backgroundRepeat: 'repeat' },
    { backgroundSize: '50% 100%', backgroundPosition: '50px 0px', backgroundRepeat: 'repeat-x' },
    { backgroundSize: '100% 50%', backgroundPosition: '0px -10px', backgroundRepeat: 'repeat-y' },
    { backgroundSize: '200% 200%', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '50% 50%', backgroundRepeat: 'space' },
    { backgroundSize: '40% 40%', backgroundRepeat: 'round' },
  ]) {
    const { node, layers } = plainPlateFixture();
    patchStyle(node, patch);
    const before = JSON.stringify({ node, layers });
    const index = buildLayerDataIndex({ info: layers });
    assert.ok(index['merge:panel-mask'].plate, 'exercise the plate consumer, not another rule');
    const baseline = render(plainPlateFixture().node, layers);
    const output = render(node, layers);
    assert.equal(output.style.background, WHITE, JSON.stringify(patch));
    for (const key of ['backgroundImage', 'backgroundPosition', 'backgroundRepeat']) {
      assert.equal(output.style[key], undefined, key);
    }
    assert.deepEqual(output.children, baseline.children);
    assert.equal(JSON.stringify({ node, layers }), before);
  }
});

test('uniform merged plates retain the slice when coverage of either axis is unproven', () => {
  for (const patch of [
    { backgroundPosition: '50px 0px', backgroundRepeat: 'no-repeat' },
    { backgroundPosition: '-50px 0px', backgroundRepeat: 'no-repeat' },
    { backgroundPosition: '0px -10px', backgroundRepeat: 'repeat-x' },
    { backgroundPosition: '10px 0px', backgroundRepeat: 'repeat-y' },
    { backgroundPosition: '10px 0px', backgroundRepeat: 'no-repeat repeat' },
    { backgroundPosition: '0px 10px', backgroundRepeat: 'repeat no-repeat' },
    { backgroundPosition: '10px 0px', backgroundRepeat: 'space' },
    { backgroundPosition: 'calc(50% + 10px) 0', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '50% 100%', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '100% 50%', backgroundRepeat: 'repeat-x' },
    { backgroundSize: '50% 100%', backgroundRepeat: 'repeat-y' },
    { backgroundSize: '40% 40%', backgroundRepeat: 'space' },
    { backgroundSize: '200% 100%', backgroundPosition: '10px 0px', backgroundRepeat: 'no-repeat' },
    { backgroundSize: '0px 656px', backgroundRepeat: 'repeat' },
    { backgroundSize: 'var(--size)', backgroundRepeat: 'repeat' },
    { backgroundSize: '1000 1000', backgroundPosition: '-10px 0px', backgroundRepeat: 'no-repeat' },
  ]) {
    const { node, layers } = plainPlateFixture();
    patchStyle(node, patch);
    const output = render(node, layers);
    assert.equal(output.style.backgroundImage, `url(${SLICE})`, JSON.stringify(patch));
    assert.equal(output.style.background, undefined);
  }
});

test('equal-size pixel declarations preserve a merged plate with its existing stroke and radius', () => {
  const node = panelNode(), layers = panelLayers();
  const baseline = render(node, layers);
  patchStyle(node, { backgroundSize: '186px 656px', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' });
  const output = render(node, layers);
  assert.deepEqual(output.style, baseline.style);
  assert.deepEqual(output.children, baseline.children);
});

test('repeating a shifted mask border or rounded corner is not uniform plate paint', () => {
  for (const border of [true, false]) {
    const node = panelNode(), layers = panelLayers();
    if (!border) {
      byId(layers, 'panel-mask').borders = [];
      patchStyle(node, { border: undefined });
    }
    patchStyle(node, { backgroundSize: '100% 100%', backgroundPosition: '50px 0px', backgroundRepeat: 'repeat' });
    const output = render(node, layers);
    assert.equal(output.style.backgroundImage, `url(${SLICE})`);
    assert.equal(output.style.background, undefined);
  }
});

test('merged plates retain full-box shorthand defaults while accepting explicit covering repeats', () => {
  for (const shorthand of ['100% no-repeat', 'center no-repeat', '0 0 no-repeat']) {
    const { node, layers } = plainPlateFixture();
    patchStyle(node, { backgroundImage: undefined, background: `url(${SLICE}) ${shorthand}` });
    assert.equal(render(node, layers).style.background, WHITE);
    patchStyle(node, { backgroundPosition: '50px 0px' });
    assert.equal(render(node, layers).style.background, `url(${SLICE}) ${shorthand}`);
    patchStyle(node, { backgroundRepeat: 'repeat' });
    assert.equal(render(node, layers).style.background, WHITE);
  }
});

test('a paint outside the mask chain is proven too', () => {
  // A sibling in front of the mask still paints into the same merged background.
  const layers = panelLayers();
  const index = layers.findIndex((layer) => layer.id === 'panel-mask');
  layers.splice(index, 0, flat('panel-backdrop', 'panel', PANEL, { r: 240, g: 240, b: 240, a: 1 }));
  assert.equal(render(panelNode(), layers).style.background, undefined);
  // The same colour in front of the mask stays one flat paint.
  const same = panelLayers();
  same.splice(same.findIndex((layer) => layer.id === 'panel-mask'), 0,
    flat('panel-backdrop', 'panel', PANEL));
  assert.equal(render(panelNode(), same).style.background, WHITE);
});

test('invisible siblings paint nothing and do not abort the proof', () => {
  const layers = panelLayers();
  layers.push(shape('panel-hidden', 'panel', PANEL, { isVisible: false,
    fills: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } }] }));
  assert.equal(render(panelNode(), layers).style.background, WHITE);
});

test('paint owned by schema children is emitted separately, not required flat', () => {
  // The icon's blue path and the row plate are schema nodes, so the panel may still flatten.
  const node = render(panelNode(), panelLayers());
  assert.equal(node.style.background, WHITE);
  // Without the icon node in the subtree its pixels stay unproven and the bitmap is kept.
  const withoutIcon = panelNode();
  withoutIcon.children[0].children[0].children = [withoutIcon.children[0].children[0].children[0]];
  const rendered = render(withoutIcon, panelLayers());
  assert.equal(rendered.style.backgroundImage, `url(${SLICE})`);
});

test('every unowned paint inside the clip must be that one flat colour', () => {
  const cases = [
    ['a differently coloured plate', (layers) => {
      byId(layers, 'panel-placeholder').fills[0].color = { r: 240, g: 240, b: 240, a: 1 };
    }],
    ['a gradient sibling', (layers) => {
      byId(layers, 'panel-placeholder').fills = [{ type: 'gradient', fillType: 1, isEnabled: true,
        opacity: 1, gradient: { type: 'linear', from: { x: 0, y: 0 }, to: { x: 0, y: 1 },
          colorStops: [{ position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
            { position: 1, color: { r: 255, g: 255, b: 255, a: 1 } }] } }];
    }],
    ['a translucent plate', (layers) => {
      byId(layers, 'panel-plate').fills[0].color.a = 0.5;
    }],
    ['a plate with a larger corner radius than the mask', (layers) => {
      byId(layers, 'panel-plate').points = roundedPoints([8]);
    }],
    ['a plate corner radius the mask does not carry', (layers) => {
      byId(layers, 'panel-plate').points = roundedPoints([4]);
    }],
    ['a plate that does not cover the box', (layers) => {
      const plate = byId(layers, 'panel-plate');
      plate.layerOriginFrame = { ...PANEL, height: 300 };
      byId(layers, 'panel-placeholder').fills = [];
    }],
    ['a bitmap sibling no schema node represents', (layers) => {
      layers.push(shape('panel-photo', 'panel', { x: 762, y: 700, width: 40, height: 40 },
        { type: 'bitmap', ddsImage: { imageUrl: 'https://assets.test/photo.png', size: { width: 40, height: 40 } } }));
    }],
    ['an unrepresented symbol that DDS exported', (layers) => {
      layers.push({ id: 'panel-symbol', parentID: 'panel', type: 'symbol', opacity: 100, blendMode: 0,
        isVisible: true, layers: [], ...box({ x: 770, y: 700, width: 12, height: 12 }) });
    }],
    ['an unrepresented childless group that DDS exported', (layers) => {
      layers.push({ id: 'panel-flat', parentID: 'panel', type: 'layer-group', opacity: 100, blendMode: 0,
        isVisible: true, layers: [], ...box({ x: 770, y: 700, width: 40, height: 20 }) });
    }],
    ['a text layer the schema does not emit', (layers) => {
      layers.push({ id: 'panel-text', parentID: 'panel', type: 'text',
        fills: [{ type: 'color', isEnabled: true, opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } }],
        layerOriginFrame: { x: 770, y: 700, width: 40, height: 20 } });
    }],
    ['a translucent group', (layers) => { byId(layers, 'panel').opacity = 60; }],
    ['a second border on the mask', (layers) => {
      byId(layers, 'panel-mask').borders.push({ type: 'color', isEnabled: true, position: 'inside',
        thickness: 2, opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } });
    }],
    ['a blurred plate', (layers) => { byId(layers, 'panel-plate').blur = { isEnabled: true, radius: 2 }; }],
    ['a mask that is not a clipping mask', (layers) => { byId(layers, 'panel-mask').hasClippingMask = false; }],
    ['a rounded mask with mixed radii', (layers) => {
      const mask = byId(layers, 'panel-mask');
      mask.points = rectanglePoints([2, 4, 2, 2]);
      mask.radius = [2, 4, 2, 2];
    }]
  ];
  for (const [name, mutate] of cases) {
    const rendered = keepsSlice(mutate, () => {}, name);
    assert.equal(rendered.style.background, undefined, name);
  }
});

test('the declared stroke and radius have to carry the whole mask paint', () => {
  const cases = [
    ['no border declared', { border: undefined }],
    ['a different border colour', { border: '1px solid rgba(0,0,0,1)' }],
    ['a different border width', { border: `2px solid ${STROKE}` }],
    ['a dashed border', { border: `1px dashed ${STROKE}` }],
    ['a per-side border', { borderRight: '1px solid rgba(0,0,0,1)' }],
    ['no radius declared', { borderRadius: undefined }],
    ['a different radius', { borderRadius: '4px' }],
    ['a mixed radius', { borderRadius: '2px 0px 0px 0px' }],
    ['a per-corner radius', { borderTopLeftRadius: '2px' }],
    ['a declared shadow', { boxShadow: '0 1px 2px rgba(0,0,0,1)' }],
    ['a clip path', { clipPath: 'inset(0 0 2px 0)' }],
    ['a transform', { transform: 'scale(1.1)' }],
    ['a filter', { filter: 'blur(1px)' }],
    ['a scaled background', { backgroundSize: '185px 656px' }],
    ['a node width that differs from the mask', { width: 184 }]
  ];
  for (const [name, patch] of cases) {
    const rendered = keepsSlice(() => {}, (node) => patchStyle(node, patch), name);
    assert.equal(rendered.style.background, undefined, name);
  }
  // An explicit styleObj background stays authoritative over the source slice.
  const explicit = panelNode();
  explicit.props.styleObj = { background: `url(${PLATE}) 100% no-repeat` };
  const overridden = render(explicit, panelLayers());
  assert.equal(overridden.style.background, `url(${PLATE}) 100% no-repeat`);
  assert.equal(overridden.style.backgroundImage, `url(${SLICE})`);
});

test('a looped child stack keeps the flat plate on its static parent', () => {
  const node = panelNode();
  node.loopType = true;
  node.loop = [{}, {}];
  const rendered = render(node, panelLayers());
  assert.equal(rendered.style.background, WHITE);
  assert.equal(rendered.children.length, 2);
});

test('a declared colour background keeps its own paint', () => {
  // The parser refuses to convert a slice next to an independent colour, unchanged here.
  const rendered = keepsSlice(() => {}, (node) => patchStyle(node, { backgroundColor: 'rgba(0,0,0,1)' }),
    'a declared colour background');
  assert.equal(rendered.style.backgroundColor, 'rgba(0,0,0,1)');
});

test('the background shorthand form converts the same way', () => {
  const node = panelNode();
  for (const target of [node.style, node.props.style]) {
    delete target.backgroundImage;
    target.background = `url(${SLICE}) 100% no-repeat`;
    target.backgroundSize = '100% 100%';
  }
  const rendered = render(node, panelLayers());
  assert.equal(rendered.style.background, WHITE);
  assert.equal(rendered.style.backgroundImage, undefined);
  assert.equal(rendered.style.backgroundSize, undefined);
});

// A transparent clip with independent row content can leave only edge strips in the
// merged export. The private regression is represented here by synthetic geometry/ids.
const stripPanel = (full = false) => {
  const layers = panelLayers();
  const mask = byId(layers, 'panel-mask');
  mask.points = rectanglePoints([0]);
  mask.radius = [0];
  mask.borders = [];
  const top = byId(layers, 'panel-plate');
  top.layerOriginFrame = full ? { ...PANEL } : { ...PANEL, height: 4 };
  top.ddsOriginFrame = { ...top.layerOriginFrame };
  top.ddsImage.size = { width: PANEL.width, height: top.layerOriginFrame.height };
  const bottom = byId(layers, 'panel-placeholder');
  bottom.points = rectanglePoints([0]);
  bottom.layerOriginFrame = { ...PANEL, y: PANEL.y + PANEL.height - 4, height: 4 };
  bottom.ddsOriginFrame = { ...bottom.layerOriginFrame };
  bottom.ddsImage.size = { width: PANEL.width, height: 4 };
  // Unsupported rotated icon paint is safe only when the schema owns the icon asset.
  byId(layers, 'icon-path').rotation = -45;
  const node = panelNode();
  patchStyle(node, { border: undefined, borderRadius: undefined });
  return { node, layers };
};

test('a merged transparent panel keeps its middle transparent with CSS edge strips', () => {
  const { node, layers } = stripPanel();
  const snapshot = JSON.stringify({ node, layers });
  const children = new Map();
  for (const layer of layers) {
    if (!children.has(layer.parentID)) children.set(layer.parentID, []);
    children.get(layer.parentID).push(layer);
  }
  const proof = resolveMergedRectangles(byId(layers, 'panel-mask'), layers, children,
    new Map(layers.map(layer => [layer.id, 1])));
  assert.equal(proof.layerId, 'panel-mask');
  assert.equal(proof.rectangles.filter(record => record.color === WHITE).length, 3);
  assert.ok(proof.rectangles.some(record => !record.color && record.owners.includes('icon')));
  const result = render(node, layers);
  assert.equal(result.style.backgroundImage,
    `linear-gradient(${WHITE}, ${WHITE}), linear-gradient(${WHITE}, ${WHITE})`);
  assert.equal(result.style.backgroundSize, '186px 4px, 186px 4px');
  assert.equal(result.style.backgroundPosition, '0px 652px, 0px 0px');
  assert.equal(result.style.backgroundRepeat, 'no-repeat');
  assert.equal(result.style.backgroundOrigin, 'border-box');
  assert.equal(result.style.background, undefined);
  assert.equal(result.style.overflow, 'hidden');
  assert.equal(result.style.zIndex, 231);
  assert.deepEqual(result.children, render(node, unprovableMask()).children);
  assert.equal(JSON.stringify({ node, layers }), snapshot);
  assert.equal(result.convertedFrom.sourceImage, SLICE);
});

test('an owned rotated icon does not prevent a proven opaque panel background', () => {
  const { node, layers } = stripPanel(true);
  const result = render(node, layers);
  assert.equal(result.style.background, WHITE);
  assert.equal(result.style.backgroundImage, undefined);
  assert.equal(result.children[0].children[0].children[1].src, ICON);
});

test('merged strips never discard unknown or unowned paint', () => {
  for (const mutate of [
    ({ node }) => { node.children[0].children[0].children.pop(); },
    ({ node }) => { node.children[0].children[0].children.shift(); },
    ({ node }) => { node.children[0].condition = 'false'; },
    ({ node }) => { node.children[0].loopType = true; node.children[0].loop = []; },
    ({ node }) => { node.children[0].props.styleObj = { color: 'item.color' }; },
    ({ layers }) => { byId(layers, 'panel-placeholder').layerOriginFrame.y = PANEL.y + 2; },
    ({ layers }) => { byId(layers, 'panel-placeholder').fills[0].color = { r: 0, g: 0, b: 0, a: 1 }; },
    ({ layers }) => { byId(layers, 'row-mask').points = rectanglePoints([2]); },
    ({ layers }) => {
      for (let i = 0; i < 7; i++) layers.push(flat(`extra-strip-${i}`, 'panel',
        { x: PANEL.x, y: PANEL.y + 8 + i * 4, width: PANEL.width, height: 2 }));
    },
    ({ layers }) => { layers.push(shape('unknown-bitmap', 'panel', PANEL, { type: 'bitmap' })); },
    ({ layers }) => { byId(layers, 'panel-plate').fills[0].color.a = 0.5; },
    ({ layers }) => { byId(layers, 'panel-placeholder').points = rectanglePoints([2]); },
    ({ layers }) => { byId(layers, 'panel-placeholder').layerOriginFrame.y += 1; },
    ({ layers }) => { byId(layers, 'panel-placeholder').fills[0].blendMode = 1; },
    ({ layers }) => { byId(layers, 'panel').exportable = true; },
    ({ layers }) => { byId(layers, 'panel').hasClippingMask = true; },
    ({ layers }) => { byId(layers, 'panel-mask').ddsOriginFrame.width += 1; },
    ({ layers }) => { byId(layers, 'panel-mask').ddsImage.size.width += 1; },
    ({ layers }) => { layers.push({ ...byId(layers, 'panel-plate') }); },
    ({ layers }) => { byId(layers, 'panel-placeholder').points[1].curveTo.x = 0.9; }
  ]) {
    const input = stripPanel();
    mutate(input);
    assert.equal(render(input.node, input.layers).style.backgroundImage, `url(${SLICE})`);
  }
});

test('merged strips preserve conflicting node paint and geometry', () => {
  for (const patch of [
    { width: 184 }, { border: `1px solid ${STROKE}` }, { borderRadius: '2px' },
    { boxShadow: '0 1px 2px black' }, { backgroundSize: 'cover' },
    { backgroundPosition: '1px 0px' }, { backgroundRepeat: 'repeat' },
    { backgroundOrigin: 'content-box' }, { backgroundClip: 'content-box' },
    { mixBlendMode: 'multiply' }, { padding: '1px' }, { overflow: 'visible' }
  ]) {
    const { node, layers } = stripPanel();
    patchStyle(node, patch);
    assert.equal(render(node, layers).style.backgroundImage, `url(${SLICE})`, JSON.stringify(patch));
  }
});

const paintedStripPanel = (radius = 2) => {
  const input = stripPanel();
  const mask = byId(input.layers, 'panel-mask');
  mask.points = rectanglePoints([radius]);
  mask.radius = [radius];
  mask.borders = [{ type: 'color', isEnabled: true, position: '中心边框', thickness: 1,
    opacity: 1, color: { r: 229, g: 230, b: 235, a: 1 } }];
  mask.shadow = [{ type: '外阴影', isEnabled: true, offsetX: 1, offsetY: 0,
    blurRadius: 0, spread: 0, opacity: 1, color: { r: 229, g: 230, b: 232, a: 1 } }];
  mask.ddsOriginFrame = { ...PANEL, width: PANEL.width + 2, height: PANEL.height + 1 };
  mask.ddsImage.size = { width: PANEL.width + 2, height: PANEL.height + 1 };
  byId(input.layers, 'panel-plate').points = rectanglePoints([radius, 0, 0, 0]);
  byId(input.layers, 'panel-placeholder').points = rectanglePoints([0, 0, 0, radius]);
  patchStyle(input.node, { border: `1px solid ${STROKE}`, borderRadius: `${radius}px`,
    boxShadow: '1px 0px 0px 0px rgba(229,230,232,1.000000)' });
  return input;
};

test('a merged mask already described by CSS keeps its border and shadow exactly once', () => {
  for (const radius of [0, 2]) {
    const { node, layers } = paintedStripPanel(radius);
    const before = JSON.stringify({ node, layers });
    const proof = buildLayerDataIndex({ info: layers })['merge:panel-mask'];
    assert.ok(proof?.maskPaint, JSON.stringify(proof));
    const result = render(node, layers);
    assert.ok(result.style.backgroundImage.startsWith(
      `linear-gradient(${WHITE}, ${WHITE}), linear-gradient(${WHITE}, ${WHITE}), `));
    assert.equal((result.style.backgroundImage.match(/linear-gradient/g) || []).length, 9);
    assert.ok(result.style.backgroundPosition.startsWith('0px 652px, 0px 0px, '));
    assert.ok(result.style.backgroundSize.startsWith('186px 4px, 186px 4px, '));
    assert.equal(result.style.backgroundOrigin, 'border-box');
    assert.equal(result.style.backgroundClip, 'border-box');
    assert.equal(result.style.border, '1px solid transparent');
    assert.equal(result.style.boxShadow, node.props.style.boxShadow);
    assert.equal(result.style.borderRadius, `${radius}px`);
    assert.equal(result.style.width, PANEL.width);
    assert.equal(result.style.height, PANEL.height);
    assert.equal(result.style.zIndex, 231);
    assert.equal(result.style.background, undefined);
    assert.equal(result.children.length, 1);
    assert.equal(JSON.stringify({ node, layers }), before);
  }
});

const withExpandedSymbol = () => {
  const input = paintedStripPanel();
  const icon = byId(input.layers, 'icon');
  Object.assign(icon, { isCopy: true, symbolInstanceID: 'original-symbol',
    symbolMasterID: 'master', symbolID: 'master' });
  for (const layer of input.layers.filter(layer => layer.parentID === 'icon')) layer.symbolInstanceID = 'original-symbol';
  input.layers.push({ id: 'original-symbol', parentID: 'row', type: 'symbol',
    opacity: 100, blendMode: 0, isVisible: true, fills: [], borders: [], shadow: [], layers: [],
    fillColor: { a: 0 }, ddsOriginSymbolInstanceID: 'original-symbol', ddsOriginSymbolMasterID: 'master',
    ...box({ x: 774, y: 660, width: 12, height: 12 }) });
  return input;
};

test('expanded Sketch symbol ownership requires explicit unique instance and master evidence', () => {
  const good = withExpandedSymbol();
  assert.ok(render(good.node, good.layers).style.backgroundImage.startsWith('linear-gradient('));
  for (const mutate of [
    ({ layers }) => { byId(layers, 'icon').symbolMasterID = 'other'; },
    ({ layers }) => { delete byId(layers, 'icon').symbolInstanceID; },
    ({ layers }) => { byId(layers, 'icon').isCopy = false; },
    ({ layers }) => { byId(layers, 'original-symbol').fillColor.a = 1; },
    ({ layers }) => { byId(layers, 'original-symbol').ddsOriginSymbolInstanceID = 'other'; },
    ({ layers }) => { byId(layers, 'icon').layerOriginFrame.x -= 1; },
    ({ layers }) => { layers.push({ ...byId(layers, 'icon'), id: 'second-copy' }); },
    ({ layers }) => { layers.push(shape('extra-instance-content', 'row', PANEL, { symbolInstanceID: 'original-symbol' })); },
    ({ node }) => { node.children[0].children[0].children.pop(); }
  ]) {
    const input = withExpandedSymbol();
    mutate(input);
    assert.equal(render(input.node, input.layers).style.backgroundImage, `url(${SLICE})`);
  }
});

test('painted merged masks reject unproven effects, bounds and CSS declarations', () => {
  for (const mutate of [
    ({ layers }) => { byId(layers, 'panel-mask').shadow[0].blurRadius = 1; },
    ({ layers }) => { byId(layers, 'panel-mask').shadow[0].spread = 1; },
    ({ layers }) => { byId(layers, 'panel-mask').shadow[0].offsetY = 1; },
    ({ layers }) => { byId(layers, 'panel-mask').shadow[0].color.a = 0.5; },
    ({ layers }) => { byId(layers, 'panel-mask').borders[0].position = 'outside'; },
    ({ layers }) => { byId(layers, 'panel-mask').radius = [2, 0, 2, 2]; },
    ({ layers }) => { byId(layers, 'panel-mask').borderOptions = { dashPattern: [2, 2] }; },
    ({ layers }) => { byId(layers, 'panel-mask').borders.push({ ...byId(layers, 'panel-mask').borders[0] }); },
    ({ layers }) => { byId(layers, 'panel-mask').ddsOriginFrame.width += 1; },
    ({ layers }) => { byId(layers, 'panel-mask').ddsImage.size.height += 1; },
    ({ layers }) => { byId(layers, 'panel-plate').points = rectanglePoints([0, 0, 2, 0]); },
    ({ layers }) => { byId(layers, 'panel-plate').points[0].cornerRadius = 3; },
    ({ node }) => { patchStyle(node, { border: '1px solid rgba(0,0,0,1)' }); },
    ({ node }) => { patchStyle(node, { boxShadow: '1px 0px 1px 0px rgba(229,230,232,1)' }); },
    ({ node }) => { patchStyle(node, { borderRadius: '3px' }); },
    ({ node }) => { patchStyle(node, { borderLeft: '1px solid red' }); },
    ({ node }) => { patchStyle(node, { padding: '1px' }); },
    ({ node }) => { patchStyle(node, { backgroundOrigin: 'padding-box' }); },
    ({ node }) => { node.children[0].children[0].children.pop(); }
  ]) {
    const input = paintedStripPanel();
    mutate(input);
    assert.equal(render(input.node, input.layers).style.backgroundImage, `url(${SLICE})`);
  }
});

const cardinalShadows = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] };
const directionPanel = (axis, painted = false, direction = 'right', middle = 'transparent', radius = 2) => {
  const input = painted ? paintedStripPanel(radius) : stripPanel();
  const first = byId(input.layers, 'panel-plate');
  const last = byId(input.layers, 'panel-placeholder');
  if (axis === 'x') {
    first.layerOriginFrame = { ...PANEL, width: 4 };
    last.layerOriginFrame = { ...PANEL, x: PANEL.x + PANEL.width - 4, width: 4 };
    first.points = rectanglePoints(painted ? [radius, 0, 0, radius] : [0]);
    last.points = rectanglePoints(painted ? [0, radius, radius, 0] : [0]);
  }
  for (const layer of [first, last]) {
    layer.ddsOriginFrame = { ...layer.layerOriginFrame };
    layer.ddsImage.size = { width: layer.layerOriginFrame.width, height: layer.layerOriginFrame.height };
  }
  if (middle !== 'transparent') {
    const full = middle === 'backdrop' || middle === 'full-same';
    const frame = full ? { ...PANEL } : axis === 'x'
      ? { ...PANEL, x: PANEL.x + 4, width: PANEL.width - 8 }
      : { ...PANEL, y: PANEL.y + 4, height: PANEL.height - 8 };
    const color = middle === 'same' || middle === 'full-same'
      ? { r: 255, g: 255, b: 255, a: 1 }
      : { r: 20, g: 40, b: 60, a: 1 };
    input.layers.splice(input.layers.indexOf(first), 0, flat('middle', 'panel', frame, color));
  }
  if (painted) {
    const [dx, dy] = cardinalShadows[direction];
    const mask = byId(input.layers, 'panel-mask');
    Object.assign(mask.shadow[0], { offsetX: dx, offsetY: dy });
    const x = Math.floor(PANEL.x - 0.5 + Math.min(0, dx));
    const y = Math.floor(PANEL.y - 0.5 + Math.min(0, dy));
    mask.ddsOriginFrame = { x, y,
      width: Math.ceil(PANEL.x + PANEL.width + 0.5 + Math.max(0, dx)) - x,
      height: Math.ceil(PANEL.y + PANEL.height + 0.5 + Math.max(0, dy)) - y };
    mask.ddsImage.size = { width: mask.ddsOriginFrame.width, height: mask.ddsOriginFrame.height };
    patchStyle(input.node, { boxShadow: `${dx}px ${dy}px 0px 0px rgba(229,230,232,1.000000)` });
  }
  return input;
};

test('plain merged strips support either axis with transparent, same-colour or proven opaque middles', () => {
  for (const axis of ['x', 'y']) for (const middle of ['transparent', 'same', 'different', 'backdrop', 'full-same']) {
    const { node, layers } = directionPanel(axis, false, 'right', middle);
    const before = JSON.stringify({ node, layers });
    const result = render(node, layers);
    if (middle === 'full-same') assert.equal(result.style.background, WHITE);
    else {
      assert.ok(result.style.backgroundImage.startsWith('linear-gradient('), `${axis}/${middle}`);
      assert.equal((result.style.backgroundImage.match(/linear-gradient/g) || []).length, middle === 'transparent' ? 2 : 3);
      if (middle === 'different' || middle === 'backdrop') assert.ok(result.style.backgroundImage.endsWith(
        'linear-gradient(rgba(20,40,60,1), rgba(20,40,60,1))'));
      if (middle === 'transparent') {
        assert.equal(result.style.background, undefined);
        assert.equal(result.style.backgroundSize, axis === 'x' ? '4px 656px, 4px 656px' : '186px 4px, 186px 4px');
        assert.equal(result.style.backgroundPosition, axis === 'x' ? '182px 0px, 0px 0px' : '0px 652px, 0px 0px');
      }
    }
    assert.equal(JSON.stringify({ node, layers }), before);
    assert.equal(result.style.width, PANEL.width);
    assert.equal(result.style.height, PANEL.height);
    assert.equal(result.children.length, 1);
  }
});

test('simple strip groups without independent UI also preserve opaque middle paint through earlier merge rules', () => {
  for (const axis of ['x', 'y']) for (const painted of [false, true]) for (const middle of ['different', 'backdrop', 'full-same']) {
    const input = directionPanel(axis, painted, 'down', middle);
    input.node.children = [];
    input.layers = input.layers.filter(layer => ['panel', 'panel-mask', 'panel-plate', 'panel-placeholder', 'middle'].includes(layer.id));
    const result = render(input.node, input.layers);
    const proof = buildLayerDataIndex({ info: input.layers })['merge:panel-mask'];
    if (!painted && middle === 'backdrop') {
      assert.ok(proof.plate, 'the existing plate analyzer stays the winner');
      assert.ok(proof.rectangleFallback, 'a separately proven alternative handles its colour rejection');
    }
    if (!painted && middle === 'full-same') assert.equal(proof.rectangleFallback, undefined);
    const paints = [];
    const visit = node => {
      paints.push(node.style);
      node.children.forEach(visit);
    };
    visit(result);
    assert.equal(paints.some(style => /url\(/.test(String(style.backgroundImage || style.background || ''))), false,
      JSON.stringify({ axis, painted, middle, proof: buildLayerDataIndex({ info: input.layers })['merge:panel-mask'], style: result.style }));
    const expected = middle === 'full-same' ? WHITE : 'rgba(20,40,60,1)';
    assert.ok(paints.some(style => String(style.background || style.backgroundImage || '').includes(expected)), `${axis}/${painted}/${middle}`);
    assert.equal(result.style.width, PANEL.width);
    assert.equal(result.style.height, PANEL.height);
  }
});

test('painted merged strips cover both axes and all four shadow directions without changing existing right paint', () => {
  const expectedShadow = {
    right: { size: '1px 656px, 186px 0.5px, 186px 0.5px', position: '0.5px 0px, 1px 0px, 1px 655.5px' },
    left: { size: '1px 656px, 186px 0.5px, 186px 0.5px', position: '184.5px 0px, -1px 0px, -1px 655.5px' },
    down: { size: '186px 1px, 0.5px 656px, 0.5px 656px', position: '0px 0.5px, 0px 1px, 185.5px 1px' },
    up: { size: '186px 1px, 0.5px 656px, 0.5px 656px', position: '0px 654.5px, 0px -1px, 185.5px -1px' }
  };
  for (const axis of ['x', 'y']) for (const direction of Object.keys(cardinalShadows))
    for (const radius of [0, 2]) for (const middle of ['transparent', 'same', 'different', 'backdrop', 'full-same']) {
      const { node, layers } = directionPanel(axis, true, direction, middle, radius);
      const before = JSON.stringify({ node, layers });
      const result = render(node, layers);
      const label = `${axis}/${direction}/${radius}/${middle}`;
      assert.ok(result.style.backgroundImage.startsWith('linear-gradient('), label);
      assert.equal((result.style.backgroundImage.match(/linear-gradient/g) || []).length, middle === 'transparent' ? 9 : 10, label);
      if (middle === 'different' || middle === 'backdrop') assert.ok(result.style.backgroundImage.startsWith(
        `linear-gradient(${WHITE}, ${WHITE}), linear-gradient(${WHITE}, ${WHITE}), linear-gradient(rgba(20,40,60,1), rgba(20,40,60,1)), `), label);
      assert.ok(result.style.backgroundSize.endsWith(expectedShadow[direction].size), label);
      assert.ok(result.style.backgroundPosition.endsWith(expectedShadow[direction].position), label);
      assert.equal(result.style.border, '1px solid transparent', label);
      assert.equal(result.style.boxShadow, node.props.style.boxShadow, label);
      assert.equal(result.style.borderRadius, `${radius}px`, label);
      assert.equal(result.style.width, PANEL.width, label);
      assert.equal(result.style.height, PANEL.height, label);
      assert.equal(result.style.zIndex, 231, label);
      assert.equal(result.children.length, 1, label);
      assert.equal(JSON.stringify({ node, layers }), before, label);
    }
});

test('opposing strip widths and opaque middle extent are derived rather than fixed at four pixels', () => {
  for (const axis of ['x', 'y']) for (const painted of [false, true]) for (const widths of [[1, 7], [3, 5], [5, 11]]) {
    const input = directionPanel(axis, painted, 'left', 'different');
    const size = axis === 'x' ? 'width' : 'height';
    const first = byId(input.layers, 'panel-plate');
    const last = byId(input.layers, 'panel-placeholder');
    const middle = byId(input.layers, 'middle');
    first.layerOriginFrame[size] = widths[0];
    last.layerOriginFrame[axis] = PANEL[axis] + PANEL[size] - widths[1];
    last.layerOriginFrame[size] = widths[1];
    middle.layerOriginFrame[axis] = PANEL[axis] + widths[0];
    middle.layerOriginFrame[size] = PANEL[size] - widths[0] - widths[1];
    for (const layer of [first, last, middle]) {
      layer.ddsOriginFrame = { ...layer.layerOriginFrame };
      layer.ddsImage.size = { width: layer.layerOriginFrame.width, height: layer.layerOriginFrame.height };
    }
    const result = render(input.node, input.layers);
    assert.ok(result.style.backgroundImage.startsWith('linear-gradient('));
    assert.equal(result.style.backgroundSize.split(', ')[0], axis === 'x' ? `${widths[1]}px 656px` : `186px ${widths[1]}px`);
    assert.equal(result.style.backgroundPosition.split(', ')[0], axis === 'x' ? `${186 - widths[1]}px 0px` : `0px ${656 - widths[1]}px`);
    assert.equal(result.children.length, 1);
  }
});

test('cardinal shadow facts keep the accepted accessor direction without re-reading offsets', () => {
  const input = paintedStripPanel();
  const shadow = byId(input.layers, 'panel-mask').shadow[0];
  const reads = [];
  let x = 0;
  let y = 0;
  Object.defineProperties(shadow, {
    offsetX: { get() { reads.push('x'); return ++x === 1 ? 1 : -1; } },
    offsetY: { get() { reads.push('y'); return ++y === 1 ? 0 : 1; } }
  });
  const children = new Map();
  for (const layer of input.layers) {
    if (!children.has(layer.parentID)) children.set(layer.parentID, []);
    children.get(layer.parentID).push(layer);
  }
  const counts = new Map(input.layers.map(layer => [layer.id, 1]));
  const proof = resolveMergedRectangles(byId(input.layers, 'panel-mask'), input.layers, children, counts);
  assert.equal(proof.maskPaint.offsetX, 1);
  assert.equal(proof.maskPaint.offsetY, 0);
  assert.deepEqual(reads, ['x', 'y']);
  Object.defineProperties(shadow, {
    offsetX: { get() { reads.push('rejected-x'); return 2; } },
    offsetY: { get() { throw new Error('unsupported x must short-circuit before y'); } }
  });
  assert.equal(resolveMergedRectangles(byId(input.layers, 'panel-mask'), input.layers, children, counts), null);
  assert.deepEqual(reads, ['x', 'y', 'rejected-x']);
});

test('cardinal shadow export bounds allow group-edge cropping but reject arbitrary intermediate extents', () => {
  for (const axis of ['x', 'y']) for (const direction of Object.keys(cardinalShadows)) {
    const cropped = directionPanel(axis, true, direction);
    const mask = byId(cropped.layers, 'panel-mask');
    mask.ddsOriginFrame = { ...PANEL };
    mask.ddsImage.size = { width: PANEL.width, height: PANEL.height };
    assert.ok(render(cropped.node, cropped.layers).style.backgroundImage.startsWith('linear-gradient('));
    for (const alter of [
      (layer) => { layer.ddsOriginFrame.x += 0.25; layer.ddsOriginFrame.width -= 0.25; },
      (layer) => { layer.ddsOriginFrame.height += 0.25; },
      (layer) => { layer.ddsImage.size.width += 1; }
    ]) {
      const input = directionPanel(axis, true, direction);
      alter(byId(input.layers, 'panel-mask'));
      assert.equal(render(input.node, input.layers).style.backgroundImage, `url(${SLICE})`);
    }
  }
});

test('direction generalization still rejects unsupported shadows, rotation and ambiguous middle paint', () => {
  for (const axis of ['x', 'y']) for (const direction of Object.keys(cardinalShadows)) {
    for (const mutate of [
      ({ layers }) => { byId(layers, 'panel-mask').shadow[0].offsetX = 2; },
      ({ layers }) => { Object.assign(byId(layers, 'panel-mask').shadow[0], { offsetX: 1, offsetY: 1 }); },
      ({ layers }) => { Object.assign(byId(layers, 'panel-mask').shadow[0], { offsetX: 0.5, offsetY: 0 }); },
      ({ layers }) => { byId(layers, 'panel-mask').shadow[0].blurRadius = 1; },
      ({ layers }) => { byId(layers, 'panel-mask').rotation = 90; },
      ({ layers }) => { byId(layers, 'middle').fills[0].color.a = 0.5; },
      ({ layers }) => { byId(layers, 'middle').fills[0].type = 'image'; byId(layers, 'middle').fills[0].fillType = 4; },
      ({ layers }) => { byId(layers, 'middle').layerOriginFrame[axis] -= 1; },
      ({ layers }) => { byId(layers, 'middle').layerOriginFrame[axis === 'x' ? 'width' : 'height'] -= 1; },
      ({ node }) => { patchStyle(node, { boxShadow: '0px 0px 0px 0px rgba(229,230,232,1)' }); },
      ({ node }) => { node.children[0].children[0].children.pop(); }
    ]) {
      const input = directionPanel(axis, true, direction, 'different');
      mutate(input);
      assert.equal(render(input.node, input.layers).style.backgroundImage, `url(${SLICE})`, `${axis}/${direction}`);
    }
    const reordered = directionPanel(axis, true, direction, 'backdrop');
    const middle = byId(reordered.layers, 'middle');
    reordered.layers.splice(reordered.layers.indexOf(middle), 1);
    reordered.layers.splice(reordered.layers.indexOf(byId(reordered.layers, 'panel-placeholder')) + 1, 0, middle);
    assert.equal(render(reordered.node, reordered.layers).style.backgroundImage, `url(${SLICE})`);
  }
});

test('a symbol leaf without any export paints nothing', () => {
  const layers = panelLayers();
  layers.push({ id: 'panel-empty-symbol', parentID: 'panel', type: 'symbol', opacity: 100, blendMode: 0,
    isVisible: true, layers: [], fills: [], borders: [], layerOriginFrame: { x: 770, y: 700, width: 12, height: 12 } });
  const node = render(panelNode(), layers);
  assert.equal(node.style.background, WHITE);
});