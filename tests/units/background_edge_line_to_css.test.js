const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const SLICE = 'https://assets.test/row-edge-slice.png';
const COMPLETE = 'https://assets.test/row-edge-complete.png';

// Sketch stores a plain rectangle as four unit-square points; the plate and the strip
// of the source row are both stored this way.
const straightPoints = () => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({
  point: { x, y }, curveFrom: { x, y }, curveTo: { x, y }, curveMode: 1,
  hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0
}));

const FRAME = { x: 376, y: 2980, width: 300, height: 46 };
const solid = (r, g, b, a = 1, opacity = 1) => ({
  type: 'color', fillType: 0, isEnabled: true, opacity,
  color: { r, g, b, a, value: `rgba(${r},${g},${b},${a})` }
});

const rowGroup = (over = {}) => ({
  id: 'edge-group',
  type: 'layer-group',
  name: '5.Table/表格背景/基础/斑马-Btm',
  isVisible: true,
  opacity: 100,
  blendMode: 0,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  exportable: false,
  layerOriginFrame: { ...FRAME },
  ddsOriginFrame: { ...FRAME },
  ddsImage: { imageUrl: SLICE, size: { width: FRAME.width, height: FRAME.height } },
  layers: [],
  ...over
});

// The full-frame plate: one opaque solid fill and nothing else.
const plate = (over = {}) => ({
  id: 'plate',
  parentID: 'edge-group',
  type: 'shape',
  name: '背景',
  isClosed: true,
  booleanOperation: -1,
  ddsType: 'rectangle',
  points: straightPoints(),
  fills: [solid(243, 243, 243)],
  opacity: 100,
  blendMode: 0,
  isVisible: true,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  exportable: false,
  layerOriginFrame: { ...FRAME },
  ddsOriginFrame: { ...FRAME },
  layers: [],
  ...over
});

// The strip: no fill, no stroke, one inner shadow (blur 0, spread 0, 1px up) that paints
// exactly the 1px band the shifted strip does not cover, on the frame's bottom edge.
const strip = (over = {}, shadow = {}, frame = {}) => ({
  id: 'strip',
  parentID: 'edge-group',
  type: 'shape',
  name: '边框',
  isClosed: true,
  booleanOperation: -1,
  ddsType: 'rectangle',
  points: straightPoints(),
  opacity: 100,
  blendMode: 0,
  isVisible: true,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  exportable: false,
  shadow: [{
    type: '内阴影', isEnabled: true, blendMode: 0, opacity: 1,
    offsetX: 0, offsetY: -1, blurRadius: 0, spread: 0,
    color: { r: 231, g: 231, b: 231, a: 1, value: 'rgba(231,231,231,1)' },
    ...shadow
  }],
  layerOriginFrame: { x: 376, y: 3016, width: 300, height: 10, ...frame },
  ddsOriginFrame: { x: 376, y: 3016, width: 300, height: 10, ...frame },
  layers: [],
  ...over
});

const textChild = () => ({
  type: 'lanhutext',
  layerId: 'label',
  rowDims: { left: 400, top: 2992, width: 28, height: 22 },
  style: { zIndex: 356, position: 'static', left: 400, top: 2992, width: 28, height: 22,
    color: 'rgba(0,0,0,0.4)', fontSize: 14, fontFamily: 'PingFangSC-Medium', lineHeight: 22 },
  data: { value: '表头' },
  children: []
});

const rowNode = (over = {}) => {
  const background = `url(${SLICE}) 100% no-repeat`;
  return {
    type: 'lanhublock',
    layerId: 'edge-group',
    rowDims: { ...FRAME },
    style: { zIndex: 354, position: 'static', left: FRAME.x, top: FRAME.y,
      width: FRAME.width, height: FRAME.height, background, backgroundSize: '100% 100%',
      marginTop: 0, marginLeft: 0, display: 'flex', flexDirection: 'column' },
    props: { className: 'row', style: { width: FRAME.width, height: FRAME.height, background,
      backgroundSize: '100% 100%', display: 'flex', flexDirection: 'column' } },
    children: [textChild()],
    ...over
  };
};

const render = (schema, layers) => buildTreeData(schema,
  normalizeImageData({ info: layers }), { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

const renderRow = (mutate = () => {}) => {
  const group = rowGroup();
  const plateLayer = plate();
  const stripLayer = strip();
  const node = rowNode();
  const extra = [];
  mutate({ group, plate: plateLayer, strip: stripLayer, node, extra });
  return { node: render(node, [group, plateLayer, stripLayer, ...extra]), group, plateLayer, stripLayer };
};

const BOTTOM_LINE = 'linear-gradient(rgba(231,231,231,1), rgba(231,231,231,1))';

test('a solid row slice with one 1px bottom line becomes colour plus a 1px line', () => {
  const { node, group, plateLayer, stripLayer } = renderRow();
  const source = JSON.stringify({ group, plateLayer, stripLayer });
  assert.equal(node.style.backgroundColor, 'rgba(243,243,243,1)');
  assert.equal(node.style.backgroundImage, BOTTOM_LINE);
  assert.equal(node.style.backgroundSize, '100% 1px');
  assert.equal(node.style.backgroundPosition, 'bottom');
  assert.equal(node.style.backgroundRepeat, 'no-repeat');
  // The slice URL and its sizing shorthand are gone; nothing else about the box changed.
  assert.equal(node.style.background, undefined);
  assert.equal(node.style.width, FRAME.width);
  assert.equal(node.style.height, FRAME.height);
  assert.equal(node.style.display, 'flex');
  assert.equal(node.style.border, undefined);
  assert.equal(node.style.boxShadow, undefined);
  assert.equal(node.children.length, 1);
  assert.equal(node.children[0].text, '表头');
  assert.equal(node.convertedFrom.sourceImage, SLICE);
  // Only reads source data; never mutates the capture.
  assert.equal(JSON.stringify({ group, plateLayer, stripLayer }), source);
});

test('the line may sit on the top, left or right edge', () => {
  const cases = [
    ['top', { offsetX: 0, offsetY: 1 }, { x: FRAME.x, y: FRAME.y, width: FRAME.width, height: 10 },
      { backgroundPosition: 'top', backgroundSize: '100% 1px' }],
    ['left', { offsetX: 1, offsetY: 0 }, { x: FRAME.x, y: FRAME.y, width: 10, height: FRAME.height },
      { backgroundPosition: 'left', backgroundSize: '1px 100%' }],
    ['right', { offsetX: -1, offsetY: 0 },
      { x: FRAME.x + FRAME.width - 10, y: FRAME.y, width: 10, height: FRAME.height },
      { backgroundPosition: 'right', backgroundSize: '1px 100%' }]
  ];
  for (const [name, shadow, frame, expected] of cases) {
    const { node } = renderRow(({ strip: stripLayer }) => {
      Object.assign(stripLayer, { shadow: [{ ...stripLayer.shadow[0], ...shadow }],
        layerOriginFrame: { x: 376, y: 3016, width: 300, height: 10, ...frame },
        ddsOriginFrame: { x: 376, y: 3016, width: 300, height: 10, ...frame } });
    });
    assert.equal(node.style.backgroundColor, 'rgba(243,243,243,1)', name);
    assert.equal(node.style.backgroundPosition, expected.backgroundPosition, name);
    assert.equal(node.style.backgroundSize, expected.backgroundSize, name);
    assert.equal(node.style.backgroundImage, BOTTOM_LINE, name);
    assert.equal(node.style.background, undefined, name);
  }
});

test('a white row plate keeps its own colour', () => {
  const { node } = renderRow(({ plate: plateLayer }) => {
    plateLayer.fills = [solid(255, 255, 255)];
  });
  assert.equal(node.style.backgroundColor, 'rgba(255,255,255,1)');
  assert.equal(node.style.backgroundImage, BOTTOM_LINE);
  assert.equal(node.style.backgroundPosition, 'bottom');
});

test('inconvertible row slices keep their original background expression', () => {
  const keep = 'url(' + SLICE + ') 100% no-repeat';
  const shadowOf = (patch) => (plateLayer, stripLayer) => {
    stripLayer.shadow = [{ ...stripLayer.shadow[0], ...patch }];
  };
  const stripFrameOf = (patch) => (plateLayer, stripLayer) => {
    stripLayer.layerOriginFrame = { ...stripLayer.layerOriginFrame, ...patch };
    stripLayer.ddsOriginFrame = { ...stripLayer.ddsOriginFrame, ...patch };
  };
  const plateOf = (patch) => (plateLayer) => Object.assign(plateLayer, patch);
  const cases = [
    ['a 2px line (offset larger than 1)', shadowOf({ offsetY: -2 })],
    ['a line that falls outside the box', stripFrameOf({ y: 3018 })],
    ['a line that only spans part of the width', stripFrameOf({ width: 100 })],
    ['a blurred inner shadow', shadowOf({ blurRadius: 1 })],
    ['an inner shadow with spread', shadowOf({ spread: 1 })],
    ['an outer shadow instead of an inner one', shadowOf({ type: '外阴影' })],
    ['an unreadable shadow opacity', shadowOf({ opacity: 0.5 })],
    ['a semi-transparent line colour', shadowOf({ color: { r: 231, g: 231, b: 231, a: 0.5 } })],
    ['a translucent plate colour', plateOf({ fills: [solid(243, 243, 243, 0.5)] })],
    ['a translucent plate fill opacity', plateOf({ fills: [solid(243, 243, 243, 1, 0.5)] })],
    ['a plate with an extra fill', plateOf({ fills: [solid(243, 243, 243), solid(0, 0, 0)] })],
    ['a plate that does not cover the box', plateOf({
      layerOriginFrame: { x: 376, y: 2980, width: 300, height: 20 },
      ddsOriginFrame: { x: 376, y: 2980, width: 300, height: 20 } })],
    ['a plate with rounded corners', plateOf({
      points: straightPoints().map((point, i) => ({ ...point, cornerRadius: i ? 0 : 2 })) })],
    ['a strip that also paints a fill', (plateLayer, stripLayer) => {
      stripLayer.fills = [solid(231, 231, 231)];
    }],
    ['an exported slice that is smaller than its box', (plateLayer, stripLayer, group) => {
      group.ddsImage.size = { width: 180, height: 46 };
    }],
    // DDS paints a cell only where its ancestors reach, so an overflowing cell exports
    // transparent columns and cannot prove the slice covers the box.
    ['a cell that overflows its ancestor group', (plateLayer, stripLayer, group, extra) => {
      group.parentID = 'table';
      extra.push({ id: 'table', type: 'layer-group', isVisible: true,
        layerOriginFrame: { x: 376, y: 2980, width: 200, height: 46 } });
    }]
  ];
  for (const [name, mutate] of cases) {
    const { node } = renderRow(({ group, plate: plateLayer, strip: stripLayer, extra }) => {
      mutate(plateLayer, stripLayer, group, extra);
    });
    assert.equal(node.style.background, keep, name);
    assert.equal(node.style.backgroundImage, undefined, name);
  }
});

test('a node that already paints its own border or shadow keeps the slice', () => {
  for (const [name, style] of [
    ['an existing border', { border: '1px solid rgba(231,231,231,1)' }],
    ['an existing inset shadow', { boxShadow: 'inset 0 -1px 0 rgba(231,231,231,1)' }],
    ['an existing outline', { outline: '1px solid rgba(231,231,231,1)' }]
  ]) {
    const { node } = renderRow(({ node: source }) => {
      Object.assign(source.style, style);
      Object.assign(source.props.style, style);
    });
    assert.equal(node.style.backgroundImage, undefined, name);
    assert.match(String(node.style.background), /row-edge-slice\.png/, name);
  }
});

test('a slice must cover the whole css box before its colour can replace it', () => {
  const { node } = renderRow(({ node: source }) => {
    for (const style of [source.style, source.props.style]) style.backgroundSize = '300px 20px';
  });
  assert.match(String(node.style.background), /row-edge-slice\.png/);
  assert.equal(node.style.backgroundColor, undefined);
});

test('extra painted content inside the slice keeps it a slice', () => {
  const extra = { id: 'icon', parentID: 'edge-group', type: 'bitmap', isVisible: true,
    layerOriginFrame: { x: 400, y: 2988, width: 16, height: 16 },
    ddsOriginFrame: { x: 400, y: 2988, width: 16, height: 16 },
    ddsImage: { imageUrl: 'https://assets.test/icon.png' }, layers: [] };
  const { node } = renderRow(({ group }) => {
    group.layers = [extra];
  });
  assert.match(String(node.style.background), /row-edge-slice\.png/);
  assert.equal(node.style.backgroundColor, undefined);
});

test('a dynamic colour binding keeps the slice', () => {
  const { node } = renderRow(({ node: source }) => {
    source.styleObj = { backgroundColor: 'this.item.color' };
  });
  assert.match(String(node.style.background), /row-edge-slice\.png/);
  assert.equal(node.style.backgroundImage, undefined);
  assert.doesNotMatch(String(node.style.backgroundColor), /^rgba\(243,243,243,1\)$/);
});

test('an explicit styleObj background keeps the slice', () => {
  const { node } = renderRow(({ node: source }) => {
    source.props.styleObj = { background: 'url(https://assets.test/other-slice.png) 100% no-repeat' };
  });
  assert.equal(node.style.background, 'url(https://assets.test/other-slice.png) 100% no-repeat');
});

test('a complete exported slice still wins over css paint', () => {
  const mask = { id: 'mask', parentID: 'edge-group', type: 'shape', isVisible: true,
    hasClippingMask: true, shouldBreakMaskChain: false, ddsType: 'rectangle', isClosed: true,
    booleanOperation: -1, points: straightPoints(), opacity: 100, blendMode: 0,
    fills: [solid(243, 243, 243)], layerOriginFrame: { ...FRAME }, ddsOriginFrame: { ...FRAME },
    ddsImage: { imageUrl: SLICE, size: { width: FRAME.width, height: FRAME.height } }, layers: [] };
  const stripLayer = strip();
  const group = rowGroup({ exportable: true,
    image: { imageUrl: COMPLETE, size: { width: FRAME.width, height: FRAME.height } } });
  const node = render(rowNode(), [group, mask, stripLayer]);
  assert.match(String(node.style.background), /row-edge-complete\.png/);
  assert.equal(node.style.backgroundColor, undefined);
});