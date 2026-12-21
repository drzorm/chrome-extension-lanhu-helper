const test = require('node:test');
const assert = require('node:assert/strict');
const { compileAdjustedMaps } = require('../../src/core/source/adjusted-map.mts');
const { buildAdjustedMapFilter, applyAdjustedMap } = require('../../src/core/conversion/rules/layout/adjusted-map.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');

const GROUP_FRAME = { left: 569, top: 235, width: 866, height: 676 };
const BACKDROP_FRAME = { left: 610, top: 276, width: 783, height: 593 };
const BACKDROP_REAL = { left: 569, top: 235, width: 866, height: 676 };
const TARGET_FRAME = { left: 610, top: 266, width: 783, height: 593 };
const TARGET_REAL = { left: 606, top: 262, width: 791, height: 601 };
const TARGET_BOUNDS = { left: 610, top: 266, right: 1393, bottom: 859 };

const hueLayer = (over = {}) => ({
  id: 267,
  type: 'adjustmentLayer',
  visible: true,
  clipped: true,
  bounds: { ...TARGET_BOUNDS },
  adjustment: {
    class: 'hueSaturation',
    colorize: false,
    adjustment: [{ hue: 46, saturation: 0, lightness: 0 }],
  },
  mask: { extendWithWhite: true },
  ...over,
});
const brightnessLayer = (over = {}) => ({
  id: 266,
  type: 'adjustmentLayer',
  visible: true,
  clipped: true,
  bounds: { ...TARGET_BOUNDS },
  adjustment: { class: 'brightnessEvent', brightness: 44, center: 0, useLegacy: false },
  mask: { extendWithWhite: true },
  ...over,
});
const targetLayer = (over = {}) => ({
  id: 265,
  type: 'layer',
  visible: true,
  clipped: false,
  left: TARGET_FRAME.left,
  top: TARGET_FRAME.top,
  width: TARGET_FRAME.width,
  height: TARGET_FRAME.height,
  isClippingMask: true,
  ddsImages: { orgUrl: 'https://raw.test/target.png' },
  layerEffects: {
    frameFX: {
      enabled: true,
      present: true,
      style: 'insetFrame',
      paintType: 'solidColor',
      mode: 'normal',
      opacity: { value: 100, units: 'percentUnit' },
      size: 2,
      color: { red: 2, green: 154, blue: 187 },
    },
  },
  realFrame: { ...TARGET_REAL },
  ...over,
});
const backdropLayer = (over = {}) => ({
  id: 264,
  type: 'layer',
  visible: true,
  clipped: false,
  left: BACKDROP_FRAME.left,
  top: BACKDROP_FRAME.top,
  width: BACKDROP_FRAME.width,
  height: BACKDROP_FRAME.height,
  ddsImages: { orgUrl: 'https://raw.test/backdrop.png' },
  realFrame: { ...BACKDROP_REAL },
  ...over,
});
const groupLayer = (over = {}) => ({
  id: 269,
  type: 'layerSection',
  name: '地图',
  visible: true,
  clipped: false,
  blendOptions: { mode: 'passThrough' },
  left: GROUP_FRAME.left,
  top: GROUP_FRAME.top,
  width: GROUP_FRAME.width,
  height: GROUP_FRAME.height,
  layers: [hueLayer(), brightnessLayer(), targetLayer(), backdropLayer()],
  ...over,
});
const rawDocument = (over = {}) => {
  const group = groupLayer(over.group);
  const board = {
    id: 3,
    type: 'artboardSection',
    visible: true,
    left: 0,
    top: 0,
    width: 1920,
    height: 1080,
    layers: [group],
    ...over.board,
  };
  return { board, info: [board] };
};
const evidence = {
  groupId: 269,
  targetLayerId: 265,
  backdrop: { layerId: 264, frame: { x: 610, y: 276, width: 783, height: 593 }, realFrame: { x: 569, y: 235, width: 866, height: 676 } },
  target: {
    layerId: 265,
    frame: { x: 610, y: 266, width: 783, height: 593 },
    realFrame: { x: 606, y: 262, width: 791, height: 601 },
    strokeWidth: 2,
  },
  adjustments: { brightness: 44, hue: 46 },
};

test('source facts prove a clipped brightness+hue stack over a clipping-mask target and backdrop group', () => {
  const data = rawDocument();
  const before = JSON.stringify(data);
  const sources = compileAdjustedMaps(data);
  assert.deepEqual(sources, [{ layerId: 264, evidence }]);
  assert.equal(JSON.stringify(data), before);
  const index = buildLayerDataIndex(data);
  assert.deepEqual(index['adjustedMap:264'], evidence);
  const at = (over) => compileAdjustedMaps(rawDocument({ group: over }));
  assert.equal(compileAdjustedMaps(rawDocument({ group: { layers: [hueLayer(), brightnessLayer(), targetLayer()] } })).length, 0);
  const rejected = [
    { layers: [hueLayer({ adjustment: { ...hueLayer().adjustment, colorize: true } }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer({ adjustment: { ...hueLayer().adjustment, adjustment: [{ hue: 46, saturation: 1, lightness: 0 }] } }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer({ adjustment: { ...hueLayer().adjustment, adjustment: [{ hue: 0, saturation: 0, lightness: 0 }] } }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer({ adjustment: { ...hueLayer().adjustment, adjustment: [{ hue: 60, saturation: 0, lightness: 0 }] } }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer({ clipped: false }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer({ visible: false }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer({ bounds: { left: 611, top: 266, right: 1393, bottom: 859 } }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer({ mask: { extendWithWhite: false } }), brightnessLayer(), targetLayer(), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer({ adjustment: { class: 'brightnessEvent', brightness: 44, center: 0, useLegacy: true } }), targetLayer(), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer({ adjustment: { class: 'brightnessEvent', brightness: 44, center: 4, useLegacy: false } }), targetLayer(), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer({ adjustment: { class: 'brightnessEvent', brightness: 0, center: 0, useLegacy: false } }), targetLayer(), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer({ adjustment: { class: 'brightnessEvent', brightness: 101, center: 0, useLegacy: false } }), targetLayer(), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ isClippingMask: false }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ visible: false }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ realFrame: { ...TARGET_FRAME } }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ realFrame: { left: 611, top: 262, width: 790, height: 601 } }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ layerEffects: { frameFX: { ...targetLayer().layerEffects.frameFX, enabled: false } } }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ layerEffects: { frameFX: { ...targetLayer().layerEffects.frameFX, style: 'outsetFrame' } } }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ layerEffects: { frameFX: { ...targetLayer().layerEffects.frameFX, size: 0 } } }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ layerEffects: { frameFX: targetLayer().layerEffects.frameFX, outerGlow: {} } }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer({ ddsImages: {} }), backdropLayer()] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer(), backdropLayer({ realFrame: { left: 568, top: 235, width: 866, height: 676 } })] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer(), backdropLayer({ visible: false })] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer(), backdropLayer({ ddsImages: {} })] },
    { layers: [hueLayer(), brightnessLayer(), targetLayer(), backdropLayer()], blendOptions: { mode: 'multiply' } },
    { layers: [hueLayer(), brightnessLayer(), targetLayer(), backdropLayer()], clipped: true },
  ];
  for (const [index, over] of rejected.entries()) {
    assert.equal(compileAdjustedMaps(rawDocument({ group: over })).length, 0, `rejected case ${index}`);
  }
  const accepted = at({
    layers: [
      hueLayer({ adjustment: { ...hueLayer().adjustment, adjustment: [{ hue: 59, saturation: 0, lightness: 0 }] } }),
      brightnessLayer({ adjustment: { class: 'brightnessEvent', brightness: 1, center: 0, useLegacy: false } }),
      targetLayer(),
      backdropLayer(),
    ],
  });
  assert.equal(accepted.length, 1);
  assert.deepEqual(accepted[0].evidence.adjustments, { brightness: 1, hue: 59 });
  const duplicateTarget = rawDocument();
  duplicateTarget.board.layers.push({ ...targetLayer(), layers: [] });
  assert.equal(compileAdjustedMaps(duplicateTarget).length, 0);
});

const schemaDocument = (over = {}) => {
  const parentStyle = {
    zIndex: 13,
    position: 'static',
    width: 787,
    height: 597,
    border: '2px solid rgba(2,152,185,0.82)',
    background: 'url(https://schema.test/backdrop.png) -41px -41px no-repeat',
    backgroundSize: '866px 676px',
    marginLeft: 1,
    marginTop: 149,
    marginBottom: 2,
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    ...over.parentStyle,
  };
  const childStyle = {
    zIndex: 14,
    position: 'static',
    width: 787,
    height: 597,
    background: 'url(https://schema.test/map.png) -4px -4px no-repeat',
    backgroundSize: '791px 601px',
    marginLeft: 0,
    marginTop: -20,
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    ...over.childStyle,
  };
  return {
    type: 'lanhupage',
    style: { display: 'flex', flexDirection: 'column', width: 1920, height: 1080 },
    children: [
      {
        type: 'lanhublock',
        layerId: 264,
        rowDims: { left: 608, top: 274, width: 787, height: 597 },
        style: parentStyle,
        children: [
          {
            type: 'lanhublock',
            layerId: 265,
            rowDims: { left: 608, top: 264, width: 787, height: 597 },
            style: childStyle,
            children: [
              {
                type: 'lanhublock',
                layerId: 266,
                rowDims: { left: 608, top: 264, width: 787, height: 597 },
                style: { width: 787, height: 597, display: 'flex', flexDirection: 'column', boxSizing: 'border-box' },
                children: [],
                ...over.overlay,
              },
            ],
            ...over.child,
          },
        ],
        ...over.parent,
      },
    ],
  };
};

const conversionFixture = (over = {}) => {
  const raw = rawDocument(over.raw || {});
  const index = buildLayerDataIndex(raw);
  const schema = schemaDocument(over.schema || {});
  const rendered = buildTreeData(schema, normalizeImageData(raw), { layerDataIndex: index });
  return { raw, index, schema, rendered };
};

test('adjusted map conversion moves backdrop and filtered target to absolute decorations without shifting existing children', () => {
  const { raw, schema, rendered } = conversionFixture();
  const rawBefore = JSON.stringify(raw);
  const schemaBefore = JSON.stringify(schema);
  const [root] = rendered;
  const parent = root.children[0];
  const child = parent.children[0];
  assert.equal(parent.style.background, undefined);
  assert.equal(parent.style.backgroundSize, undefined);
  assert.equal(parent.style.position, 'relative');
  assert.equal(parent.style.zIndex, 13);
  assert.equal(parent.style.width, 787);
  assert.equal(parent.children.length, 2);
  assert.equal(parent.children[0], child);
  const backdrop = parent.children[1];
  assert.equal(backdrop.className, 'source-map-backdrop_1');
  assert.equal(backdrop.type, 'block');
  assert.deepEqual(backdrop.style, {
    position: 'absolute',
    left: -39,
    top: -39,
    width: 866,
    height: 676,
    background: 'url(https://schema.test/backdrop.png) 0px 0px no-repeat',
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    zIndex: -1,
    pointerEvents: 'none',
    boxSizing: 'border-box',
  });
  assert.equal(parent.convertedFrom.sourceImage, 'https://schema.test/backdrop.png');
  assert.equal(parent.convertedFrom.sourceStyle.background, 'url(https://schema.test/backdrop.png) -41px -41px no-repeat');
  assert.equal(child.style.background, undefined);
  assert.equal(child.style.backgroundSize, undefined);
  assert.equal(child.style.position, 'relative');
  assert.equal(child.style.zIndex, 14);
  assert.equal(child.style.width, 787);
  assert.equal(child.children.length, 2);
  assert.equal(child.children[0].style.width, 787);
  const mapped = child.children[1];
  assert.equal(mapped.className, 'source-map-adjusted_1');
  const filter = buildAdjustedMapFilter(44, 46, 2);
  assert.equal(mapped.style.filter, filter);
  assert.match(filter, /^url\("data:image\/svg\+xml;utf8,/);
  assert.ok(filter.endsWith('#f")'));
  const encoded = filter.slice(filter.indexOf(',') + 1, -3);
  assert.equal(encoded.includes('('), false);
  assert.equal(encoded.includes(')'), false);
  const markup = decodeURIComponent(encoded);
  assert.match(markup, /<filter id="f" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">/);
  assert.match(markup, /<feMorphology in="SourceAlpha" operator="erode" radius="2" result="eroded"\/>/);
  assert.match(markup, /<feComponentTransfer in="SourceGraphic" result="tone">/);
  assert.equal(child.children[1].style.left, -2);
  assert.equal(child.children[1].style.top, -2);
  assert.equal(child.children[1].style.width, 791);
  assert.equal(child.children[1].style.height, 601);
  assert.equal(child.children[1].style.background, 'url(https://schema.test/map.png) 0px 0px no-repeat');
  assert.equal(child.convertedFrom.sourceImage, 'https://schema.test/map.png');
  assert.equal(JSON.stringify(raw), rawBefore);
  assert.equal(JSON.stringify(schema), schemaBefore);
});

const directFixture = (over = {}) => {
  const rawDoc = rawDocument(over.raw || {});
  const rawNode = {
    type: 'lanhublock',
    layerId: 264,
    rowDims: { left: 608, top: 274, width: 787, height: 597 },
    children: [
      {
        type: 'lanhublock',
        layerId: 265,
        rowDims: { left: 608, top: 264, width: 787, height: 597 },
        style: { width: 787, height: 597, zIndex: 14, background: 'url(https://schema.test/map.png) -4px -4px no-repeat', backgroundSize: '791px 601px' },
        children: [],
        ...over.rawChild,
      },
    ],
    ...over.rawNode,
  };
  rawNode.children[0].layerId = over.childLayerId ?? rawNode.children[0].layerId;
  const child = {
    treeKey: 'p/0',
    id: '',
    type: 'block',
    style: { width: 787, height: 597, zIndex: 14, background: 'url(https://schema.test/map.png) -4px -4px no-repeat', backgroundSize: '791px 601px' },
    children: [],
    ...over.childStyle,
  };
  const parent = {
    treeKey: 'p',
    id: '',
    type: 'block',
    style: {
      width: 787,
      height: 597,
      zIndex: 13,
      background: 'url(https://schema.test/backdrop.png) -41px -41px no-repeat',
      backgroundSize: '866px 676px',
    },
    children: [child],
    ...over.parentStyle,
  };
  const decorations = over.decorations || [];
  if (decorations.length) parent.children.unshift(...decorations);
  const index = over.index ?? { 'adjustedMap:264': evidence };
  return {
    rawNode,
    parent,
    child,
    decorations,
    index,
  };
};

test('adjusted map conversion preserves the source/converted child mapping with leading decorations', () => {
  const decoration = { treeKey: 'p/d0', id: '', type: 'block', style: { position: 'absolute' }, children: [] };
  const fixture = directFixture({ decorations: [decoration] });
  const before = JSON.stringify(fixture.parent);
  applyAdjustedMap(fixture.rawNode, fixture.parent, fixture.decorations, fixture.index);
  assert.equal(fixture.parent.children[0], decoration);
  assert.equal(fixture.parent.children[1], fixture.child);
  assert.equal(fixture.parent.children.length, 3);
  assert.equal(fixture.parent.children[2].className, 'source-map-backdrop_1');
  assert.equal(fixture.child.children.length, 1);
  assert.equal(fixture.child.children[0].className, 'source-map-adjusted_1');
  assert.notEqual(JSON.stringify(fixture.parent), before);
});

test('adjusted map conversion rejects every unproven style, frame, identity and child mapping', () => {
  const cases = [
    ['missing fact', (f) => (f.index = {})],
    ['existing convertedFrom', (f) => (f.parent.convertedFrom = { sourceImage: 'x' })],
    ['parent absolute', (f) => (f.parent.style.position = 'absolute')],
    ['parent overflow hidden', (f) => (f.parent.style.overflow = 'hidden')],
    ['parent border', (f) => (f.parent.style.border = '2px solid red')],
    ['parent background color', (f) => (f.parent.style.backgroundColor = 'red')],
    ['parent background repeat', (f) => (f.parent.style.background = 'url(https://schema.test/backdrop.png) -41px -41px repeat')],
    ['parent size mismatch', (f) => (f.parent.style.backgroundSize = '867px 676px')],
    ['parent width mismatch row', (f) => (f.parent.style.width = 786)],
    ['parent z-index missing', (f) => delete f.parent.style.zIndex],
    ['parent raw dynamic style', (f) => (f.rawNode.styleObj = { background: 'item.bg' })],
    ['parent raw loop', (f) => (f.rawNode.loopType = true)],
    ['parent raw condition', (f) => (f.rawNode.condition = 'item.x')],
    ['child background format', (f) => (f.child.style.background = 'url(https://schema.test/map.png) -4px -4px')],
    ['child size mismatch', (f) => (f.child.style.backgroundSize = '792px 601px')],
    ['child position absolute', (f) => (f.child.style.position = 'absolute')],
    ['child overflow hidden', (f) => (f.child.style.overflow = 'hidden')],
    ['child z-index negative', (f) => (f.child.style.zIndex = -1)],
    ['child existing convertedFrom', (f) => (f.child.convertedFrom = { sourceImage: 'x' })],
    ['child layer id mismatch', (f) => (f.rawNode.children[0].layerId = 999)],
    ['missing child rowDims', (f) => delete f.rawNode.children[0].rowDims],
    ['missing parent rowDims', (f) => delete f.rawNode.rowDims],
    ['converted child count mismatch', (f) => f.parent.children.pop()],
    ['duplicate raw layer id', (f) => f.rawNode.children.push({ ...f.rawNode.children[0] })],
    ['child raw dynamic style', (f) => (f.rawNode.children[0].props = { styleObj: { background: 'item.bg' } })],
  ];
  for (const [name, mutate] of cases) {
    const fixture = directFixture();
    mutate(fixture);
    const before = JSON.stringify({ parent: fixture.parent, rawNode: fixture.rawNode });
    applyAdjustedMap(fixture.rawNode, fixture.parent, fixture.decorations, fixture.index);
    assert.equal(JSON.stringify({ parent: fixture.parent, rawNode: fixture.rawNode }), before, name);
  }
});
