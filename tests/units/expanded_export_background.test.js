const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { resolveExpandedExportBackground } = require('../../src/core/conversion/rules/layout/expanded-export-background.mts');

const URL = 'https://assets.test/status-card.png';
const GROUP_URL = 'https://assets.test/group-card-old.png';
const GROUP_IMAGE = 'https://assets.test/group-card-new.png';
const FRAME = { x: 1199, y: 137, width: 322, height: 114 };
const EXPORTED = { x: 1198, y: 136, width: 324, height: 116 };
const point = (x, y) => ({
  point: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: 8,
});
const cardLayer = (over = {}) => ({
  id: 'card-shape',
  type: 'shape',
  isClosed: true,
  booleanOperation: -1,
  isVisible: true,
  exportable: false,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  rotation: 0,
  opacity: 100,
  blendMode: 0,
  shadow: [],
  layers: [],
  points: [point(0, 0), point(1, 0), point(1, 1), point(0, 1)],
  fills: [{
    type: 'color', fillType: 0, isEnabled: true, opacity: 1,
    noiseIntensity: 0, noiseIndex: 0,
    color: { r: 243, g: 247, b: 254, a: 1 },
  }],
  borders: [{
    type: 'gradient', fillType: 1, isEnabled: true, position: '外边框', thickness: 1,
    opacity: 1, blendMode: 0, noiseIntensity: 0, noiseIndex: 0,
    gradient: {
      type: 'linear', gradientType: 0,
      from: { x: 0.031285256147384644, y: 0.054330550134181976 },
      to: { x: 0.9707436561584473, y: 0.912264347076416 },
      colorStops: [
        { position: 0, color: { r: 0, g: 164, b: 255, a: 0 } },
        { position: 1, color: { r: 0, g: 107, b: 255, a: 0.1 } },
      ],
    },
  }],
  layerOriginFrame: { ...FRAME },
  ddsOriginFrame: { ...EXPORTED },
  ddsImage: { imageUrl: URL, size: { width: EXPORTED.width, height: EXPORTED.height } },
  borderOptions: { dashPattern: [] },
  ...over,
});
const cardStyle = (over = {}) => ({
  width: 322,
  height: 114,
  background: `url(${URL}) -1px -1px no-repeat`,
  backgroundSize: '324px 116px',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  margin: '25px 399px 0 482px',
  zIndex: 138,
  boxSizing: 'border-box',
  ...over,
});
const cardNode = (over = {}) => ({
  type: 'lanhublock',
  layerId: 'card-shape',
  rowDims: { left: FRAME.x, top: FRAME.y, width: FRAME.width, height: FRAME.height },
  data: { value: '' },
  style: cardStyle(),
  props: { style: cardStyle() },
  children: [{
    type: 'lanhutext',
    layerId: 'title',
    rowDims: { left: 1215, top: 153, width: 160, height: 22 },
    style: { width: 160, height: 22, fontSize: 16, lineHeight: 22, color: 'rgba(29,33,41,1)' },
    props: { text: '事故直报系统接口状态', style: { width: 160, height: 22, fontSize: 16, lineHeight: 22 } },
    data: { value: '事故直报系统接口状态' },
    children: [],
  }],
  ...over,
});
const render = (layerOver = {}, nodeOver = {}) => {
  const layer = cardLayer(layerOver);
  const data = { info: [layer] };
  const before = JSON.stringify(data);
  const schema = cardNode(nodeOver);
  if (nodeOver.style && nodeOver.props === undefined) schema.props = { ...schema.props, style: nodeOver.style };
  const schemaBefore = JSON.stringify(schema);
  const index = buildLayerDataIndex(data);
  const [node] = buildTreeData(schema, normalizeImageData(data), { layerDataIndex: index });
  return { node, layer, data, schema, before, schemaBefore, index };
};

test('expanded source export becomes an absolute decoration behind children without changing layout', () => {
  const { node, data, before, schema, schemaBefore } = render();
  assert.equal(JSON.stringify(data), before);
  assert.equal(JSON.stringify(schema), schemaBefore);
  assert.equal(node.style.width, 322);
  assert.equal(node.style.height, 114);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.isolation, 'isolate');
  for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
    assert.equal(node.style[key], undefined);
  assert.equal(node.children.length, 2);
  const decoration = node.children[0];
  assert.equal(decoration.type, 'block');
  assert.equal(decoration.children.length, 0);
  assert.deepEqual(decoration.style, {
    position: 'absolute',
    left: -1,
    top: -1,
    width: 324,
    height: 116,
    zIndex: -1,
    pointerEvents: 'none',
    background: `url("${URL}") 100% 100% no-repeat`,
    backgroundSize: '100% 100%',
    boxSizing: 'border-box',
  });
  assert.equal(node.children[1].text, '事故直报系统接口状态');
  assert.equal(node.convertedFrom.sourceImage, URL);
  assert.equal(node.convertedFrom.sourceBackgroundSize, '324px 116px');
});

test('longhand background position/image form is accepted with the same export geometry', () => {
  const { node } = render({}, {
    style: cardStyle({
      background: undefined,
      backgroundImage: `url(${URL})`,
      backgroundPosition: '-1px -1px',
      backgroundRepeat: 'no-repeat',
      backgroundSize: '324px 116px',
    }),
  });
  assert.equal(node.children[0].style.background, `url("${URL}") 100% 100% no-repeat`);
  assert.equal(node.children[0].style.left, -1);
  assert.equal(node.children[0].style.top, -1);
});

test('expanded export rejects source geometry, paint, identity and export mismatches', () => {
  const invalidLayers = [
    { type: 'layer-group' },
    { isClosed: false },
    { booleanOperation: 0 },
    { exportable: true },
    { hasClippingMask: true },
    { isFlippedHorizontal: true },
    { rotation: 30 },
    { opacity: 50 },
    { shadow: [{ isEnabled: true }] },
    { layers: [{}] },
    { points: [point(0, 0), point(1, 0), point(1, 1)] },
    { fills: [] },
    { fills: [{ type: 'gradient', fillType: 1, isEnabled: true }] },
    { borders: [] },
    { borders: [{ ...cardLayer().borders[0], position: '内边框' }] },
    { borders: [{ ...cardLayer().borders[0], type: 'color' }] },
    { borders: [{ ...cardLayer().borders[0], gradient: { ...cardLayer().borders[0].gradient, type: 'radial' } }] },
    { borderOptions: { dashPattern: [2, 2] } },
    { ddsOriginFrame: { ...EXPORTED, x: 1199 } },
    { ddsImage: { imageUrl: URL, size: { width: 322, height: 114 } } },
    { id: 'different-shape' },
  ];
  for (const over of invalidLayers) {
    const { node } = render(over);
    assert.equal(node.children.length, 1, JSON.stringify(over));
    assert.equal(node.style.background, `url(${URL}) -1px -1px no-repeat`, JSON.stringify(over));
    assert.equal(node.style.position, undefined, JSON.stringify(over));
    assert.equal(node.children[0].text, '事故直报系统接口状态');
  }
});

test('expanded export rejects schema conflicts, offset/size mismatches and painted descendants', () => {
  const conflictStyles = [
    { backgroundColor: 'rgba(255,255,255,1)' },
    { border: '1px solid transparent' },
    { borderRadius: '8px' },
    { boxShadow: '0 0 0 1px rgba(0,0,0,0.1)' },
    { transform: 'translateX(1px)' },
    { filter: 'blur(1px)' },
    { overflow: 'hidden' },
    { opacity: 0.5 },
    { padding: '1px' },
    { backgroundSize: '322px 114px' },
    { background: `url(${URL}) 0px 0px no-repeat` },
    { backgroundSize: undefined },
    { backgroundPosition: '0px 0px' },
  ];
  for (const over of conflictStyles) {
    const { node } = render({}, { style: cardStyle(over) });
    assert.equal(node.children.length, 1, JSON.stringify(over));
    assert.equal(node.style.isolation, undefined, JSON.stringify(over));
  }
  const negativeChild = cardNode();
  negativeChild.children[0].style.zIndex = -1;
  const layer = cardLayer();
  const data = { info: [layer] };
  const index = buildLayerDataIndex(data);
  const [node] = buildTreeData(negativeChild, normalizeImageData(data), { layerDataIndex: index });
  assert.equal(node.children.length, 1);
  assert.equal(node.style.isolation, undefined);
  for (const over of [
    { loopType: true },
    { condition: { path: 'x' } },
    { styleObj: { background: 'x' } },
    { rowDims: { ...FRAME } },
  ]) {
    const schema = cardNode(over);
    const [blocked] = buildTreeData(schema, normalizeImageData(data), { layerDataIndex: index });
    assert.equal(blocked.children.length, 1, JSON.stringify(over));
  }
});

const groupLayer = (over = {}) => ({
  id: 'group-card',
  type: 'layer-group',
  exportable: true,
  isVisible: true,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  rotation: 0,
  opacity: 100,
  blendMode: 0,
  shadow: [],
  layers: [],
  borderOptions: { dashPattern: [] },
  layerOriginFrame: { x: 32, y: 296, width: 333, height: 144 },
  ddsOriginFrame: { x: 31, y: 295, width: 335, height: 146 },
  ddsImage: { imageUrl: GROUP_URL, size: { width: 335, height: 146 } },
  image: { isNew: true, imageUrl: GROUP_IMAGE, size: { width: 335, height: 146 } },
  ...over,
});
const groupStyle = (over = {}) => ({
  width: 333,
  height: 144,
  backgroundSize: '335px 146px',
  display: 'flex',
  flexDirection: 'column',
  margin: '0 20px 24px 0',
  padding: '24px 85px 24px 32px',
  zIndex: 28,
  boxSizing: 'border-box',
  ...over,
});
const groupNode = (over = {}) => ({
  type: 'lanhublock',
  layerId: 'group-card',
  rowDims: { left: 32, top: 296, width: 333, height: 144 },
  data: { value: '' },
  styleObj: { background: 'item.lanhuBg0' },
  loop: [{ lanhuBg0: `url(${GROUP_URL}) -1px -1px no-repeat` }],
  style: groupStyle(),
  props: { styleObj: { background: 'item.lanhuBg0' }, style: groupStyle() },
  children: [{
    type: 'lanhutext',
    layerId: 'group-title',
    rowDims: { left: 64, top: 320, width: 82, height: 46 },
    style: { width: 82, height: 46, fontSize: 50, lineHeight: 46, zIndex: 32, color: 'rgba(54,205,148,1)' },
    props: { text: '123', style: { width: 82, height: 46, fontSize: 50, lineHeight: 46 } },
    data: { value: '123' },
    children: [],
  }],
  ...over,
});
const renderGroupRow = (layerOver = {}, nodeOver = {}) => {
  const layer = groupLayer(layerOver);
  const data = { info: [layer] };
  const schema = {
    type: 'lanhublock',
    layerId: 'grid',
    rowDims: { left: 32, top: 296, width: 686, height: 312 },
    style: { width: 686, height: 312, display: 'flex', flexDirection: 'row', flexWrap: 'wrap' },
    props: { style: { width: 686, height: 312, display: 'flex', flexDirection: 'row', flexWrap: 'wrap' } },
    children: [groupNode(nodeOver)],
    loopType: true,
    loop: [{ lanhuBg0: `url(${GROUP_URL}) -1px -1px no-repeat` }],
  };
  const [root] = buildTreeData(schema, normalizeImageData(data), { layerDataIndex: buildLayerDataIndex(data) });
  return { node: root.children[0], layer, data, schema };
};

test('loop-scoped layer-group export with padding restores the outer border as an absolute decoration', () => {
  const { node } = renderGroupRow();
  assert.equal(node.children.length, 2);
  assert.equal(node.style.width, 333);
  assert.equal(node.style.height, 144);
  assert.equal(node.style.padding, '24px 85px 24px 32px');
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.isolation, 'isolate');
  assert.equal(node.style.background, undefined);
  assert.equal(node.style.backgroundSize, undefined);
  const decoration = node.children[0];
  assert.equal(decoration.style.position, 'absolute');
  assert.equal(decoration.style.left, -1);
  assert.equal(decoration.style.top, -1);
  assert.equal(decoration.style.width, 335);
  assert.equal(decoration.style.height, 146);
  assert.match(decoration.style.background, /group-card-old\.png/);
  assert.match(decoration.style.background, / 100% 100% no-repeat$/);
  assert.equal(node.children[1].text, '123');
});

test('loop-scoped group export rejects unknown styleObj keys in the rendered tree', () => {
  const unknownKey = renderGroupRow({}, {
    styleObj: { background: 'item.lanhuBg0', width: 'item.width' },
    props: { styleObj: { background: 'item.lanhuBg0', width: 'item.width' }, style: groupStyle() },
  });
  assert.equal(unknownKey.node.children.length, 1);
  assert.equal(unknownKey.node.style.isolation, undefined);
});

test('direct group export resolver gates source metadata, export geometry and loop style bindings', () => {
  const style = {
    ...groupStyle(),
    background: `url(${GROUP_URL}) -1px -1px no-repeat`,
  };
  const resolved = { ...style, background: `url(${GROUP_IMAGE}?x-oss-process=image/resize,w_335,h_146/format/png) -1px -1px no-repeat` };
  const node = (over = {}) => ({
    type: 'lanhublock',
    layerId: 'group-card',
    rowDims: { left: 32, top: 296, width: 333, height: 144 },
    styleObj: { background: 'item.lanhuBg0' },
    loop: [{ lanhuBg0: `url(${GROUP_URL}) -1px -1px no-repeat` }],
    children: [],
    ...over,
  });
  const direct = (layerOver = {}, nodeOver = {}) => {
    const layer = groupLayer(layerOver);
    return resolveExpandedExportBackground(node(nodeOver), { [GROUP_URL]: layer }, style, resolved, 'background');
  };
  const accepted = direct();
  assert.equal(accepted.decoration.width, 335);
  assert.equal(accepted.decoration.height, 146);
  assert.equal(accepted.decoration.background, `url("${GROUP_URL}") 100% 100% no-repeat`);
  for (const over of [
    { image: { ...groupLayer().image, isNew: false } },
    { image: undefined },
    { exportable: false },
    { layers: [{}] },
    { opacity: 50 },
    { rotation: 10 },
    { shadow: [{ isEnabled: true }] },
    { ddsOriginFrame: { x: 32, y: 296, width: 333, height: 144 } },
    { image: { ...groupLayer().image, size: { width: 333, height: 144 } } },
    { image: { ...groupLayer().image, imageUrl: 'https://assets.test/other.png' } },
  ]) {
    assert.equal(direct(over), null, JSON.stringify(over));
  }
  assert.equal(direct({}, { styleObj: { background: 'item.lanhuBg0', width: 'item.width' } }), null);
  assert.equal(direct({}, { loop: undefined, styleObj: { background: 'item.lanhuBg0' } }), null);
  assert.equal(direct({}, { loop: [] }), null);
  assert.equal(
    direct({ ddsImage: { imageUrl: GROUP_URL, size: { width: 333, height: 144 } } }),
    null,
    'ddsImage size must match exported frame'
  );
  assert.equal(
    direct({ ddsImage: { imageUrl: 123, size: { width: 335, height: 146 } } }),
    null,
    'missing ddsImage URL must stay unproven'
  );
  const fallback = direct({ ddsImage: { imageUrl: 'https://assets.test/other-old.png', size: { width: 335, height: 146 } } });
  assert.equal(
    fallback.decoration.background,
    'url("https://assets.test/group-card-new.png?x-oss-process=image/resize,w_335,h_146/format/png") 100% 100% no-repeat'
  );
});

test('loop-scoped shape branch still rejects non-neutral padding while allowing loop-scoped export', () => {
  const layer = cardLayer();
  const styleWithPadding = { ...cardStyle({ padding: '1px' }) };
  const node = {
    type: 'lanhublock',
    layerId: layer.id,
    rowDims: { left: FRAME.x, top: FRAME.y, width: FRAME.width, height: FRAME.height },
    styleObj: { background: 'item.lanhuBg0' },
    loop: [{ lanhuBg0: `url(${URL}) -1px -1px no-repeat` }],
    children: [],
  };
  assert.equal(
    resolveExpandedExportBackground(node, { [URL]: layer }, styleWithPadding, styleWithPadding, 'background'),
    null
  );
  const noPadding = { ...cardStyle() };
  assert.ok(
    resolveExpandedExportBackground(node, { [URL]: layer }, noPadding, noPadding, 'background')?.decoration
  );
});

test('direct resolver requires exact alias identity and resolved image URL', () => {
  const layer = cardLayer();
  const index = { [URL]: layer };
  const style = cardStyle();
  const resolved = { ...style };
  const direct = resolveExpandedExportBackground({ type: 'lanhublock', layerId: layer.id, rowDims: { left: 1199, top: 137, width: 322, height: 114 }, children: [] }, index, style, resolved, 'background');
  assert.equal(direct.decoration.width, 324);
  assert.equal(resolveExpandedExportBackground({ type: 'lanhublock', layerId: 'other', rowDims: { left: 1199, top: 137, width: 322, height: 114 }, children: [] }, index, style, resolved, 'background'), null);
  assert.equal(resolveExpandedExportBackground({ type: 'lanhublock', layerId: layer.id, rowDims: { left: 1199, top: 137, width: 322, height: 114 }, children: [] }, index, style, {}, 'background'), null);
  assert.equal(resolveExpandedExportBackground({ type: 'lanhublock', layerId: layer.id, rowDims: { left: 1199, top: 137, width: 322, height: 114 }, children: [] }, index, style, resolved, 'backgroundImage'), null);
});
