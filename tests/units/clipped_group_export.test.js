const test = require('node:test');
const assert = require('node:assert/strict');
const { compileClippedGroupExports } = require('../../src/core/source/clipped-group-export.mts');
const { resolveClippedGroupExportImage } = require('../../src/core/conversion/rules/layout/clipped-group-export-image.mts');
const { appendImageProcess } = require('../../src/core/assets/image-url.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');

const FRAME = { left: 971, top: 513, width: 240, height: 67 };
const PAINT = { left: 971, top: 513, width: 240, height: 102 };
const MASK = { left: 961, top: 256, right: 1221, bottom: 580 };
const RAW_URL = 'https://assets.test/group-export.png';
const SCHEMA_URL = 'https://assets.test/schema-export.png';

const groupLayer = (over = {}) => ({
  id: 7224,
  type: 'layerSection',
  name: '组 1643 拷贝 2',
  visible: true,
  clipped: false,
  blendOptions: { mode: 'passThrough' },
  mask: { bounds: { ...MASK } },
  layers: [{ id: 'child-text', type: 'textLayer', visible: true }],
  _orgBounds: { left: FRAME.left, top: FRAME.top, right: FRAME.left + FRAME.width, bottom: FRAME.top + FRAME.height },
  left: FRAME.left,
  top: FRAME.top,
  width: FRAME.width,
  height: FRAME.height,
  images: {},
  ddsImages: { orgUrl: RAW_URL, base: 'Web @1x' },
  realFrame: { ...PAINT },
  hasExportDDSImage: true,
  ...over,
});
const rawDocument = (over = {}) => {
  const layer = groupLayer(over.layer);
  const board = {
    id: 3,
    type: 'artboardSection',
    visible: true,
    left: 0,
    top: 0,
    width: 1920,
    height: 1080,
    layers: [layer],
    ...over.board,
  };
  return { board, info: [layer, { ...layer, layers: [] }] };
};
const evidence = {
  frame: { x: 971, y: 513, width: 240, height: 67 },
  paint: { x: 971, y: 513, width: 240, height: 102 },
  image: RAW_URL,
};

test('canonical board publishes a clipped group export once despite flat info aliases', () => {
  const data = rawDocument();
  const before = JSON.stringify(data);
  assert.deepEqual(compileClippedGroupExports(data), [{ layerId: 7224, evidence }]);
  assert.equal(JSON.stringify(data), before);
  const index = buildLayerDataIndex(data);
  assert.deepEqual(index['clippedGroupExport:7224'], evidence);
  assert.equal(index['image:7224'], undefined);

  const rejected = [
    { layer: { type: 'layer-group' } },
    { layer: { hasExportDDSImage: false } },
    { layer: { visible: false } },
    { layer: { isVisible: false } },
    { layer: { clipped: true } },
    { layer: { opacity: 50 } },
    { layer: { rotation: 5 } },
    { layer: { isFlippedHorizontal: true } },
    { layer: { isFlippedVertical: true } },
    { layer: { isClippingMask: true } },
    { layer: { hasClippingMask: true } },
    { layer: { shouldBreakMaskChain: true } },
    { layer: { blendOptions: { mode: 'multiply' } } },
    { layer: { blendOptions: { mode: 'passThrough', opacity: 50 } } },
    { layer: { blendOptions: 'passThrough' } },
    { layer: { layerEffects: { outerGlow: { enabled: true } } } },
    { layer: { layerEffects: 'invalid' } },
    { layer: { layers: [] } },
    { layer: { layers: 'invalid' } },
    { layer: { _orgBounds: null } },
    { layer: { _orgBounds: { left: 971, top: 513, right: 1211, bottom: 513 } } },
    { layer: { left: 972 } },
    { layer: { top: 514 } },
    { layer: { width: 241 } },
    { layer: { height: 68 } },
    { layer: { left: Number.NaN } },
    { layer: { realFrame: null } },
    { layer: { realFrame: { ...FRAME } } },
    { layer: { realFrame: { ...PAINT, height: 67 } } },
    { layer: { mask: null } },
    { layer: { mask: { bounds: { ...MASK, bottom: 579 } } } },
    { layer: { mask: { bounds: { ...MASK, right: 1210 } } } },
    { layer: { mask: { bounds: { ...MASK, left: 975 } } } },
    { layer: { mask: { bounds: { ...MASK, top: 520 } } } },
    { layer: { mask: { bounds: { left: 10, top: 10, right: 10, bottom: 20 } } } },
    { layer: { ddsImages: null } },
    { layer: { ddsImages: { orgUrl: 'http://assets.test/x.png' } } },
    { layer: { ddsImages: { orgUrl: '' } } },
  ];
  for (const [indexCase, over] of rejected.entries()) {
    assert.deepEqual(compileClippedGroupExports(rawDocument(over)), [], `rejected case ${indexCase}`);
  }
  const duplicate = rawDocument();
  duplicate.board.layers.push(groupLayer({ id: 7224, layers: [{ id: 'other' }] }));
  assert.deepEqual(compileClippedGroupExports(duplicate), []);
});

const schemaDocument = (over = {}) => {
  const imageStyle = {
    zIndex: 39,
    position: 'static',
    left: 971,
    top: 513,
    width: 240,
    height: 67,
    marginTop: 0,
    marginLeft: 0,
    ...over.imageStyle,
  };
  return {
    type: 'lanhublock',
    props: { style: { display: 'flex', flexDirection: 'row', width: 240, height: 67, ...over.parentStyle } },
    children: [
      {
        type: 'lanhuimage',
        id: 'Image__11643112_31976',
        layerId: 7224,
        rowDims: { ...FRAME, ...over.rowDims },
        style: imageStyle,
        props: { className: 'image_3', src: SCHEMA_URL, style: { width: 240, height: 67 }, ...over.props },
        children: [],
        ...over.node,
      },
    ],
  };
};
const render = (over = {}, options = {}) => {
  const raw = rawDocument(over.raw || {});
  const schema = schemaDocument(over);
  const data = normalizeImageData(raw);
  return buildTreeData(schema, data, { layerDataIndex: buildLayerDataIndex(raw), ...options })[0].children[0];
};

test('clipped group export image becomes a native-size background clipped by its logical frame', () => {
  const node = render();
  assert.equal(node.type, 'block');
  assert.deepEqual(node.bounds, FRAME);
  assert.equal(node.style.width, 240);
  assert.equal(node.style.height, 67);
  assert.equal(node.style.zIndex, 39);
  assert.equal(node.style.minWidth, 240);
  assert.equal(node.style.background, `url("${SCHEMA_URL}") 0px 0px no-repeat`);
  assert.equal(node.style.backgroundSize, '240px 102px');
  assert.equal(node.style.backgroundRepeat, 'no-repeat');
  assert.equal(node.src, undefined);
  assert.deepEqual(node.children, []);
  assert.equal(node.convertedFrom.sourceImage, SCHEMA_URL);
  assert.equal(node.convertedFrom.sourceStyle.width, 240);
  const column = render({ parentStyle: { flexDirection: 'column' } });
  assert.equal(column.style.minHeight, 67);
  assert.equal(column.style.minWidth, undefined);
  const scaled = render({}, { imageScale: 2, imageFormat: 'webp' });
  assert.equal(
    scaled.style.background,
    `url("${SCHEMA_URL}?x-oss-process=image/resize,w_480,h_204/format,webp") 0px 0px no-repeat`
  );
  assert.equal(scaled.style.backgroundSize, '240px 102px');
});

const directFixture = (over = {}) => {
  const node = {
    type: 'lanhuimage',
    layerId: 7224,
    rowDims: { ...FRAME },
    ...over.node,
  };
  const style = {
    width: 240,
    height: 67,
    zIndex: 39,
    ...over.style,
  };
  const parent = { display: 'flex', flexDirection: 'row', ...over.parent };
  const index = over.index ?? { 'clippedGroupExport:7224': structuredClone(evidence) };
  return { node, style, parent, index };
};

test('clipped group export conversion rejects every unproven source, node, style and asset mapping', () => {
  const cases = [
    ['missing fact', (f) => (f.index = {})],
    ['fact keyed elsewhere', (f) => (f.index = { 'clippedGroupExport:999': evidence })],
    ['node layer missing', (f) => delete f.node.layerId],
    ['non image type', (f) => (f.node.type = 'lanhublock')],
    ['loop', (f) => (f.node.loopType = true)],
    ['condition', (f) => (f.node.condition = 'item.show')],
    ['node children', (f) => (f.node.children = [{ type: 'lanhutext' }])],
    ['styleObj', (f) => (f.node.styleObj = { width: 'item.w' })],
    ['props styleObj', (f) => (f.node.props = { styleObj: { width: 'item.w' } })],
    ['empty src', (f) => (f.directSrc = '')],
    ['http src', (f) => (f.directSrc = 'http://assets.test/group.png')],
    ['no parent', (f) => (f.parent = null)],
    ['block parent', (f) => (f.parent.display = 'block')],
    ['baseline parent', (f) => (f.parent.alignItems = 'baseline')],
    ['baseline self', (f) => (f.style.alignSelf = 'baseline')],
    ['absolute position', (f) => (f.style.position = 'absolute')],
    ['inline display', (f) => (f.style.display = 'inline')],
    ['contain fit', (f) => (f.style.objectFit = 'contain')],
    ['foreign object position', (f) => (f.style.objectPosition = 'left top')],
    ['padding', (f) => (f.style.padding = '1px')],
    ['border', (f) => (f.style.border = '1px solid red')],
    ['backgroundColor', (f) => (f.style.backgroundColor = 'red')],
    ['transform', (f) => (f.style.transform = 'scale(2)')],
    ['filter', (f) => (f.style.filter = 'blur(1px)')],
    ['overflow', (f) => (f.style.overflow = 'hidden')],
    ['clipPath', (f) => (f.style.clipPath = 'inset(0)')],
    ['boxShadow', (f) => (f.style.boxShadow = '0 0 1px red')],
    ['locked maxWidth', (f) => (f.style.maxWidth = 100)],
    ['locked flexBasis', (f) => (f.style.flexBasis = 0)],
    ['rowDims left mismatch', (f) => (f.node.rowDims.left += 1)],
    ['rowDims width mismatch', (f) => (f.node.rowDims.width += 1)],
    ['style width mismatch', (f) => (f.style.width = 241)],
    ['style width syntax', (f) => (f.style.width = '50%')],
    ['style height mismatch', (f) => (f.style.height = 68)],
    ['style height zero', (f) => (f.style.height = 0)],
    ['nonsense frame', (f) => (f.index['clippedGroupExport:7224'].frame.width = Number.NaN)],
    ['nonsense paint', (f) => (f.index['clippedGroupExport:7224'].paint.height = Number.NaN)],
    [
      'foreign resolved asset',
      (f) => {
        f.output = { resolvedSrc: 'https://cdn.test/foreign.png', scale: 2, format: 'webp' };
      },
    ],
  ];
  for (const [name, mutate] of cases) {
    const fixture = directFixture();
    mutate(fixture);
    const src = fixture.directSrc ?? SCHEMA_URL;
    const result = resolveClippedGroupExportImage(
      fixture.node,
      fixture.index,
      fixture.style,
      src,
      fixture.parent,
      fixture.output
    );
    assert.equal(result, null, name);
  }
  const mapped = directFixture();
  const mappedResult = resolveClippedGroupExportImage(
    mapped.node,
    mapped.index,
    mapped.style,
    SCHEMA_URL,
    mapped.parent,
    { resolvedSrc: appendImageProcess(SCHEMA_URL, PAINT, 2, 'webp'), scale: 2, format: 'webp' }
  );
  assert.deepEqual(mappedResult, {
    background: `url("${SCHEMA_URL}?x-oss-process=image/resize,w_480,h_204/format,webp") 0px 0px no-repeat`,
    backgroundSize: '240px 102px',
    backgroundRepeat: 'no-repeat',
    minWidth: 240,
  });
});

test('pipeline keeps ordinary images on the src fallback for rejected clipped cases', () => {
  const rejected = [
    ['foreign layer', { node: { layerId: 999 } }],
    ['rowDims mismatch', { rowDims: { left: 972 } }],
    ['style width mismatch', { imageStyle: { width: 241 }, props: { style: { width: 241, height: 67 } } }],
    ['parent block', { parentStyle: { display: 'block' } }],
    [
      'objectFit contain',
      { imageStyle: { objectFit: 'contain' }, props: { style: { width: 240, height: 67, objectFit: 'contain' } } },
    ],
    [
      'background conflict',
      { imageStyle: { background: 'red' }, props: { style: { width: 240, height: 67, background: 'red' } } },
    ],
    ['node children', { node: { children: [{ type: 'lanhutext' }] } }],
    ['raw url insecure', { raw: { layer: { ddsImages: { orgUrl: 'http://assets.test/x.png' } } } }],
  ];
  for (const [name, over] of rejected) {
    const node = render(over);
    assert.equal(node.type, 'image', name);
    assert.equal(node.src, SCHEMA_URL, name);
    if (name !== 'background conflict') assert.equal(node.style.background, undefined, name);
    assert.equal(node.style.minWidth, undefined, name);
    assert.equal(node.convertedFrom, undefined, name);
  }
});
