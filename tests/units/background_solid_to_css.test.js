const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const SLICE = 'https://assets.test/solid-slice.png';
const MERGE = 'https://assets.test/merge/empty-merge_mergeImage.png';
const MASK_SLICE = 'https://assets.test/solid-mask.png';

// Sketch stores a plain rectangle as four unit-square points that may still carry
// coincident Bezier handles (curveMode 4); that is the shape this rule must prove.
const straightPoints = (cornerRadius = 0) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({
  point: { x, y }, curveFrom: { x, y }, curveTo: { x, y }, curveMode: 4,
  hasCurveFrom: true, hasCurveTo: true, cornerRadius
}));

const solidLayer = (over = {}) => ({
  id: 'slice-layer',
  type: 'shape',
  isClosed: true,
  booleanOperation: -1,
  points: straightPoints(),
  fills: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1,
    color: { r: 242, g: 243, b: 245, a: 1, value: 'rgba(242,243,245,1)' } }],
  opacity: 100,
  blendMode: 0,
  isVisible: true,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  exportable: false,
  layerOriginFrame: { x: 415, y: 648, width: 184, height: 36 },
  ddsOriginFrame: { x: 415, y: 648, width: 184, height: 36 },
  ddsImage: { imageUrl: SLICE, size: { width: 184, height: 36 } },
  ...over
});

const textNode = (over = {}) => ({
  type: 'lanhutext',
  layerId: 'text',
  rowDims: { left: 426, top: 655, width: 38, height: 22 },
  style: { zIndex: 49, position: 'static', left: 426, top: 655, width: 38, height: 22,
    color: 'rgba(29,33,41,1)', fontSize: 14, fontFamily: 'PingFangSC-Regular', lineHeight: 22 },
  data: { value: 'China' },
  children: [],
  ...over
});

const rowNode = (over = {}) => {
  const background = `url(${SLICE}) 100% no-repeat`;
  return {
    type: 'lanhublock',
    layerId: 'slice-layer',
    rowDims: { left: 415, top: 648, width: 184, height: 36 },
    style: { zIndex: 47, position: 'static', left: 415, top: 648, width: 184, height: 36,
      background, backgroundSize: '100% 100%', marginTop: 0, marginLeft: 0 },
    props: { className: 'row', style: { width: 184, height: 36, background,
      backgroundSize: '100% 100%', flexDirection: 'row', display: 'flex' } },
    children: [textNode()],
    ...over
  };
};

const render = (schema, layers) => buildTreeData(schema,
  normalizeImageData({ info: layers }), { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

const solidRow = (mutate = () => {}) => {
  const layer = solidLayer();
  const node = rowNode();
  mutate(layer, node);
  return { layer, node };
};

test('a proven full-bleed solid slice becomes its source color and keeps everything else', () => {
  const { layer, node: source } = solidRow();
  const before = JSON.stringify({ layer, source });
  const node = render(source, [layer]);

  assert.equal(node.style.background, 'rgba(242,243,245,1)');
  for (const key of ['backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
    assert.equal(node.style[key], undefined, key);
  }
  assert.equal(node.style.width, 184);
  assert.equal(node.style.height, 36);
  assert.equal(node.style.display, 'flex');
  assert.equal(node.children.length, 1);
  assert.equal(node.children[0].type, 'text');
  assert.equal(node.children[0].text, 'China');
  assert.equal(node.convertedFrom.sourceImage, SLICE);
  // Only reads source data; never mutates the capture.
  assert.equal(JSON.stringify({ layer, source }), before);
});

test('one shared solid export still paints every instance at a different source position', () => {
  const first = solidLayer();
  const second = solidLayer({ id: 'slice-layer-2',
    layerOriginFrame: { x: 599, y: 1553, width: 163, height: 36 },
    ddsOriginFrame: { x: 599, y: 1553, width: 163, height: 36 },
    ddsImage: { imageUrl: SLICE, size: { width: 163, height: 36 } } });
  const rows = [rowNode(), rowNode({ layerId: 'slice-layer-2',
    rowDims: { left: 599, top: 1553, width: 163, height: 36 },
    style: { ...rowNode().style, left: 599, top: 1553, width: 163, height: 36 },
    props: { className: 'row', style: { width: 163, height: 36,
      background: `url(${SLICE}) 100% no-repeat`, backgroundSize: '100% 100%',
      flexDirection: 'row', display: 'flex' } } })];
  const root = { type: 'lanhublock', layerId: 'list', rowDims: { left: 0, top: 0, width: 400, height: 100 },
    style: { width: 400, height: 100, display: 'flex', flexDirection: 'column' },
    props: { className: 'list', style: { width: 400, height: 100, display: 'flex', flexDirection: 'column' } },
    children: rows };
  const rendered = render(root, [first, second]);
  assert.deepEqual(rendered.children.map((child) => child.style.background),
    ['rgba(242,243,245,1)', 'rgba(242,243,245,1)']);
});

const emptyMask = (over = {}) => ({
  id: 'mask-layer',
  parentID: 'mask-group',
  type: 'shape',
  name: 'descriptor',
  ddsType: 'rectangle',
  isClosed: true,
  booleanOperation: -1,
  points: [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({ point: { x, y },
    curveFrom: { x, y }, curveTo: { x, y }, curveMode: 1, hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0 })),
  opacity: 100,
  blendMode: 0,
  isVisible: true,
  hasClippingMask: true,
  shouldBreakMaskChain: false,
  exportable: false,
  layers: [],
  layerOriginFrame: { x: 456, y: 858, width: 160, height: 20 },
  ddsOriginFrame: { x: 456, y: 858, width: 160, height: 20 },
  ddsImage: { imageUrl: MASK_SLICE, size: { width: 160, height: 20 } },
  ...over
});

// The mask clips its group; only a group whose clipped siblings paint nothing can
// export an all-transparent placeholder.
const clipGroup = (over = {}) => ({
  id: 'mask-group',
  type: 'layer-group',
  name: 'descriptor group',
  opacity: 100,
  isVisible: true,
  layerOriginFrame: { x: 456, y: 858, width: 160, height: 20 },
  ddsOriginFrame: { x: 456, y: 858, width: 160, height: 20 },
  ...over
});

const blankSibling = (over = {}) => ({
  id: 'blank-sibling',
  parentID: 'mask-group',
  type: 'shape',
  name: 'Rectangle 1',
  isClosed: true,
  booleanOperation: -1,
  points: [{ point: { x: 0, y: 0 } }, { point: { x: 1, y: 0 } }, { point: { x: 1, y: 1 } }, { point: { x: 0, y: 1 } }],
  layerOriginFrame: { x: 456, y: 858, width: 40, height: 20 },
  ddsOriginFrame: { x: 456, y: 858, width: 40, height: 20 },
  ddsImage: { imageUrl: 'https://assets.test/blank.png', size: { width: 40, height: 20 } },
  ...over
});

const descriptionLayer = (over = {}) => ({
  id: 'description',
  parentID: 'mask-group',
  type: 'text',
  name: 'This is a description',
  layerOriginFrame: { x: 495, y: 858, width: 122, height: 20 },
  ddsOriginFrame: { x: 495, y: 858, width: 122, height: 20 },
  ...over
});

const emptyLayers = (mask = emptyMask(), siblings = [blankSibling(), descriptionLayer()]) =>
  [clipGroup(), mask, ...siblings];

const emptyBlock = (over = {}) => {
  const backgroundImage = `url(${MERGE})`;
  return {
    type: 'lanhublock',
    layerId: 'mask-layer',
    rowDims: { left: 456, top: 858, width: 160, height: 20 },
    style: { borderRadius: '0px 0px 0px 0px', backgroundImage, zIndex: 188, position: 'static',
      left: 456, top: 858, width: 160, height: 20, display: 'flex', flexDirection: 'row',
      paddingTop: 0, paddingBottom: 0, paddingLeft: 39, paddingRight: 8 },
    props: { className: 'text-wrapper', style: { backgroundImage, display: 'flex',
      flexDirection: 'column', padding: '0 8px 0 39px' } },
    children: [{
      type: 'lanhutext',
      layerId: 'description',
      rowDims: { left: 495, top: 858, width: 113, height: 20 },
      style: { zIndex: 190, position: 'static', left: 495, top: 858, width: 113, height: 20,
        color: 'rgba(134,144,156,1)', fontSize: 12, fontFamily: 'PingFangSC-Regular', lineHeight: 20 },
      data: { value: 'This is a description' },
      children: []
    }],
    ...over
  };
};

test('an all-transparent slice is dropped without moving or losing anything', () => {
  const node = render(emptyBlock(), emptyLayers());
  for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
    assert.equal(node.style[key], undefined, key);
  }
  // Everything except the dropped background is exactly the baseline style.
  const baseline = render(emptyBlock(), emptyLayers(emptyMask({ hasClippingMask: false })));
  const expected = { ...baseline.style };
  delete expected.backgroundImage;
  assert.deepEqual(node.style, expected);
  assert.equal(node.children.length, 1);
  assert.equal(node.children[0].text, 'This is a description');
  assert.deepEqual(baseline.children.map((child) => child.text), node.children.map((child) => child.text));
  assert.equal(node.convertedFrom.sourceImage, MERGE);
});

test('inconvertible slices keep their original background expression', () => {
  const cases = [
    ['a slice with extra painted content (child layer)', () => solidRow((layer) => {
      layer.layers = [{ id: 'icon', type: 'shape' }];
    })],
    ['a slice with a second fill layer (icon/text pixels)', () => solidRow((layer) => {
      layer.fills.push({ type: 'color', isEnabled: true, opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } });
    })],
    ['a slice with transparent edges (rounded corners)', () => solidRow((layer) => {
      layer.points = straightPoints(2);
    })],
    ['a slice with a declared radius', () => solidRow((layer) => {
      layer.radius = [8, 8, 8, 8];
    })],
    ['a slice drawn with a 1px edge', () => solidRow((layer) => {
      layer.borders = [{ type: 'color', isEnabled: true, position: 'inside', thickness: 1,
        opacity: 1, color: { r: 231, g: 231, b: 231, a: 1 } }];
    })],
    ['a slice with a layer effect', () => solidRow((layer) => {
      layer.shadow = [{ type: '外阴影', isEnabled: true, offsetX: 0, offsetY: 1, blurRadius: 2, spread: 0,
        opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } }];
    })],
    ['a blurred slice', () => solidRow((layer) => {
      layer.blur = { isEnabled: true, radius: 4 };
    })],
    ['a cropped export (transparent padding)', () => solidRow((layer) => {
      layer.ddsOriginFrame = { x: 415, y: 648, width: 184, height: 20 };
      layer.ddsImage.size = { width: 184, height: 20 };
    })],
    ['a translucent fill', () => solidRow((layer) => {
      layer.fills[0].color = { r: 242, g: 243, b: 245, a: 0.5, value: 'rgba(242,243,245,0.5)' };
    })],
    ['a non square path', () => solidRow((layer) => {
      layer.points[1] = { ...layer.points[1], curveTo: { x: 0.5, y: 1 } };
    })],
    ['a slice that does not cover the css box', () => solidRow((layer, node) => {
      node.style.backgroundSize = '184px 12px';
      node.props.style.backgroundSize = '184px 12px';
    })],
    ['an undeclared size that does not match the slice', () => solidRow((layer, node) => {
      delete node.style.backgroundSize;
      delete node.props.style.backgroundSize;
      node.style.background = `url(${SLICE})`;
      node.props.style.background = `url(${SLICE})`;
      node.style.width = 200;
      node.props.style.width = 200;
    }), `url(${SLICE})`],
    ['a dynamic colour binding', () => solidRow((layer, node) => {
      node.styleObj = { backgroundColor: 'this.item.color' };
    })],
    ['an explicit styleObj background', () => solidRow((layer, node) => {
      node.props.styleObj = { background: 'url(https://assets.test/other-slice.png) 100% no-repeat' };
    }), 'url(https://assets.test/other-slice.png) 100% no-repeat']
  ];
  for (const [name, build, expected = `url(${SLICE}) 100% no-repeat`] of cases) {
    const { layer, node: source } = build();
    const node = render(source, [layer]);
    assert.equal(node.style.background, expected, name);
    assert.doesNotMatch(String(node.style.background || ''), /^rgba\(/, name);
  }
});

test('a complete exported slice still wins over css paint', () => {
  const layer = solidLayer({ exportable: true,
    image: { imageUrl: 'https://assets.test/complete.png', size: { width: 184, height: 36 } } });
  const node = render(rowNode({ children: [] }), [layer]);
  assert.match(String(node.style.background), /complete\.png/, 'complete export must stay authoritative');
  assert.doesNotMatch(String(node.style.background), /^rgba\(/);
});

test('an unprovable empty slice keeps its background image', () => {
  const cases = [
    ['a mask that also paints a border', () => [emptyMask({
      borders: [{ type: 'color', isEnabled: true, position: 'inside', thickness: 1, opacity: 1,
        color: { r: 0, g: 0, b: 0, a: 1 } }] })]],
    ['a mask with a child drawing', () => [emptyMask({ layers: [{ id: 'child', type: 'shape' }] })]],
    ['a mask that is not a clipping mask', () => [emptyMask({ hasClippingMask: false })]],
    ['a mask with an alpha-inverted clip mode', () => [emptyMask({ clippingMaskMode: 1 })]],
    ['a mask with a layer effect', () => [emptyMask({
      shadow: [{ type: '外阴影', isEnabled: true, offsetX: 0, offsetY: 1, blurRadius: 2, spread: 0,
        opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } }] })]],
    ['a clipped sibling that paints', () => [
      blankSibling({ fills: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1,
        color: { r: 242, g: 243, b: 245, a: 1 } }] }), descriptionLayer()]],
    ['a clipped sibling bitmap', () => [
      blankSibling({ type: 'bitmap', fills: undefined }), descriptionLayer()]],
    ['a painted clipping group', () => [clipGroup({ opacity: 50 }), blankSibling(), descriptionLayer()]]
  ];
  for (const [name, siblings] of cases) {
    const node = render(emptyBlock(), emptyLayers(emptyMask(), siblings()));
    assert.equal(node.style.backgroundImage, `url(${MERGE})`, name);
    assert.equal(node.style.background, undefined, name);
  }
  const boxMismatch = render(emptyBlock({ rowDims: { left: 456, top: 858, width: 160, height: 24 } }), emptyLayers());
  assert.equal(boxMismatch.style.backgroundImage, `url(${MERGE})`, 'a node box that differs from the mask frame');
  const dynamic = render(emptyBlock({ loopType: true, loop: [{}, {}] }), emptyLayers());
  assert.equal(dynamic.style.backgroundImage, `url(${MERGE})`, 'a dynamic node');
  const duplicate = render(emptyBlock(), [...emptyLayers(), emptyMask({ fills: [{ type: 'color', fillType: 0,
    isEnabled: true, opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } }] })]);
  assert.equal(duplicate.style.backgroundImage, `url(${MERGE})`, 'a duplicate mask layer id');
});