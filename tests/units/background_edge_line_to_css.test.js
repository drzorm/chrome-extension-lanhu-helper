const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { resolveEdgeLineGroup } = require('../../src/core/source/vector-groups.mts');
const { indexRawLayers } = require('../../src/core/source/layer-index.mts');
const { createVectorPaintResolver } = require('../../src/core/conversion/rules/paint/vector-paint.mts');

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

const FRACTIONAL_X = { x: 600.174242424242, y: 379, width: 75.95454545454595, height: 83 };
const FRACTIONAL_X_EXPORT = { x: 600, y: 379, width: 77, height: 83 };
const FRACTIONAL_X_OFFSET = { x: 760.5227272727279, y: 379, width: 75.95454545454595, height: 83 };
const FRACTIONAL_X_OFFSET_EXPORT = { x: 760, y: 379, width: 77, height: 83 };
const FRACTIONAL_X_PACKED = { x: 520, y: 711.0000000000018, width: 75.95454545454595, height: 83 };
const FRACTIONAL_X_PACKED_EXPORT = { x: 520, y: 711, width: 76, height: 83 };
const FRACTIONAL_Y = { x: 500, y: 600.174242424242, width: 83, height: 75.95454545454595 };
const FRACTIONAL_Y_EXPORT = { x: 500, y: 600, width: 83, height: 77 };
const LINE = 'linear-gradient(rgba(231,231,231,1), rgba(231,231,231,1))';

const fractionalRow = (options = {}) => {
  const frame = options.frame ?? FRACTIONAL_X;
  const exported = options.exported ?? FRACTIONAL_X_EXPORT;
  const imageSize = options.imageSize ?? { width: exported.width, height: exported.height };
  const nodeWidth = options.nodeWidth ?? Math.round(frame.width);
  const nodeHeight = options.nodeHeight ?? Math.round(frame.height);
  const background = options.background ?? `url(${SLICE}) 0px 0px no-repeat`;
  const backgroundSize = options.backgroundSize ?? `${imageSize.width}px ${imageSize.height}px`;
  const shadow = options.shadow ?? { offsetX: 0, offsetY: 1, blurRadius: 0, spread: 0 };
  const stripFrame = options.stripFrame ?? { x: frame.x, y: frame.y, width: frame.width, height: 10 };
  return renderRow(({ group, plate: plateLayer, strip: stripLayer, node, extra }) => {
    group.layerOriginFrame = { ...frame };
    group.ddsOriginFrame = { ...exported };
    group.ddsImage = { ...group.ddsImage, size: { ...imageSize } };
    plateLayer.layerOriginFrame = { ...frame };
    plateLayer.ddsOriginFrame = { ...frame };
    stripLayer.layerOriginFrame = { ...stripFrame };
    stripLayer.ddsOriginFrame = { ...stripFrame };
    stripLayer.shadow = [{ ...stripLayer.shadow[0], ...shadow }];
    node.rowDims = { left: Math.round(frame.x), top: Math.round(frame.y), width: nodeWidth, height: nodeHeight };
    for (const style of [node.style, node.props.style]) {
      Object.assign(style, { width: nodeWidth, height: nodeHeight, background, backgroundSize, ...(options.style ?? {}) });
      if (options.backgroundImageOnly) {
        delete style.background;
        style.backgroundImage = background;
      }
      if (options.withoutBackgroundSize) delete style.backgroundSize;
    }
    for (const decoration of options.decorations ?? []) extra.push(decoration);
    if (options.prependDecorations) group.layers = [...(options.decorations ?? [])];
  });
};

const keepsSlice = (name, options) => {
  const { node } = fractionalRow(options);
  const raw = node.style.background ?? node.style.backgroundImage;
  assert.match(String(raw), /row-edge-slice\.png/, name);
  assert.equal(node.style.backgroundColor, undefined, name);
  assert.equal(node.style.backgroundImage, undefined, name);
};

const ellipsePoints = () => [
  { point: { x: 0.5, y: 1 }, curveFrom: { x: 0.7761423587799072, y: 1 },
    curveTo: { x: 0.22385762631893158, y: 1 }, hasCurveFrom: true, hasCurveTo: true,
    curveMode: 2, cornerRadius: 0 },
  { point: { x: 1, y: 0.5 }, curveFrom: { x: 1, y: 0.22385762631893158 },
    curveTo: { x: 1, y: 0.7761423587799072 }, hasCurveFrom: true, hasCurveTo: true,
    curveMode: 2, cornerRadius: 0 },
  { point: { x: 0.5, y: 0 }, curveFrom: { x: 0.22385762631893158, y: 0 },
    curveTo: { x: 0.7761423587799072, y: 0 }, hasCurveFrom: true, hasCurveTo: true,
    curveMode: 2, cornerRadius: 0 },
  { point: { x: 0, y: 0.5 }, curveFrom: { x: 0, y: 0.7761423587799072 },
    curveTo: { x: 0, y: 0.22385762631893158 }, hasCurveFrom: true, hasCurveTo: true,
    curveMode: 2, cornerRadius: 0 }
];

const decorationLayer = (id, frame, over = {}) => ({
  id, parentID: 'edge-group', type: 'shape', ddsType: 'rectangle', name: id,
  isVisible: true, isClosed: true, booleanOperation: -1, opacity: 100, blendMode: 0,
  rotation: 0, isFlippedHorizontal: false, isFlippedVertical: false,
  hasClippingMask: false, shouldBreakMaskChain: false, exportable: false,
  points: straightPoints(), fills: [solid(255, 87, 87)],
  layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame }, layers: [],
  ...over
});

const dotDecoration = (over = {}) => decorationLayer('deco-dot',
  { x: 809.5227272727279, y: 554, width: 8, height: 8 },
  { ddsType: 'oval', points: ellipsePoints(), ...over });

const badgeDecoration = (over = {}) => decorationLayer('deco-badge',
  { x: 843, y: 715, width: 28, height: 17 }, {
    radius: [9],
    points: straightPoints().map((point) => ({ ...point, cornerRadius: 9 })),
    ...over
  });

const CURRENT_CELL = {
  frame: { x: 760.5227272727279, y: 545, width: 75.95454545454595, height: 83 },
  exported: { x: 760, y: 545, width: 77, height: 83 }
};
const HOLIDAY_CELL = {
  frame: { x: 840.69696969697, y: 711.0000000000018, width: 75.95454545454595, height: 83 },
  exported: { x: 840, y: 711, width: 77, height: 83 }
};
const decodeSvg = (style) => decodeURIComponent(
  String(style.backgroundImage).replace(/^url\("data:image\/svg\+xml,/, '').replace(/"\)$/, '')
);

test('pixel-rounded slices with simple solid decorations become inline SVG backgrounds', () => {
  const cases = [
    ['standard ellipse dot', {
      frame: CURRENT_CELL.frame, exported: CURRENT_CELL.exported,
      background: `url(${SLICE}) -1px 0px no-repeat`, backgroundSize: '77px 83px',
      decorations: [dotDecoration()]
    }, [
      '<svg xmlns="http://www.w3.org/2000/svg" width="77" height="83" viewBox="0 0 77 83">',
      '<rect x="0.522727" y="0" width="75.954545" height="83" fill="rgb(243,243,243)"/>',
      '<ellipse cx="53.522727" cy="13" rx="4" ry="4" fill="rgb(255,87,87)"/>',
      '<rect x="0.522727" y="0" width="75.954545" height="1" fill="rgb(231,231,231)"/>'
    ]],
    ['uniform-radius badge rectangle', {
      frame: HOLIDAY_CELL.frame, exported: HOLIDAY_CELL.exported,
      background: `url(${SLICE}) -1px 0px no-repeat`, backgroundSize: '77px 83px',
      decorations: [badgeDecoration()]
    }, [
      '<svg xmlns="http://www.w3.org/2000/svg" width="77" height="83" viewBox="0 0 77 83">',
      '<rect x="0.69697" y="0" width="75.954545" height="83" fill="rgb(243,243,243)"/>',
      '<rect x="3" y="4" width="28" height="17" rx="8.5" ry="8.5" fill="rgb(255,87,87)"/>',
      '<rect x="0.69697" y="0" width="75.954545" height="1" fill="rgb(231,231,231)"/>'
    ]],
    ['multiple disjoint solid decorations', {
      frame: CURRENT_CELL.frame, exported: CURRENT_CELL.exported,
      background: `url(${SLICE}) -1px 0px no-repeat`, backgroundSize: '77px 83px',
      decorations: [dotDecoration(), decorationLayer('deco-rect',
        { x: 790, y: 580, width: 20, height: 10 })]
    }, [
      '<ellipse cx="53.522727" cy="13" rx="4" ry="4" fill="rgb(255,87,87)"/>',
      '<rect x="30" y="35" width="20" height="10" fill="rgb(255,87,87)"/>'
    ]],
    ['bottom 1px line with decoration', {
      frame: CURRENT_CELL.frame, exported: CURRENT_CELL.exported,
      shadow: { offsetX: 0, offsetY: -1, blurRadius: 0, spread: 0 },
      stripFrame: { x: CURRENT_CELL.frame.x, y: CURRENT_CELL.frame.y + CURRENT_CELL.frame.height - 10,
        width: CURRENT_CELL.frame.width, height: 10 },
      background: `url(${SLICE}) -1px 0px no-repeat`, backgroundSize: '77px 83px',
      decorations: [dotDecoration()]
    }, [
      '<rect x="0.522727" y="82" width="75.954545" height="1" fill="rgb(231,231,231)"/>'
    ]],
    ['left vertical 1px line with decoration', {
      frame: FRACTIONAL_Y, exported: FRACTIONAL_Y_EXPORT,
      shadow: { offsetX: 1, offsetY: 0, blurRadius: 0, spread: 0 },
      stripFrame: { x: FRACTIONAL_Y.x, y: FRACTIONAL_Y.y, width: 10, height: FRACTIONAL_Y.height },
      background: `url(${SLICE}) 0px 0px no-repeat`, backgroundSize: '83px 77px',
      decorations: [decorationLayer('deco-dot-y',
        { x: 540, y: 620, width: 8, height: 8 },
        { ddsType: 'oval', points: ellipsePoints() })],
      expectedSize: '83px 77px', expectedPosition: '0px 0px'
    }, [
      '<svg xmlns="http://www.w3.org/2000/svg" width="83" height="77" viewBox="0 0 83 77">',
      '<rect x="0" y="0.174242" width="1" height="75.954545" fill="rgb(231,231,231)"/>',
      '<ellipse cx="44" cy="24" rx="4" ry="4" fill="rgb(255,87,87)"/>'
    ]],
    ['right vertical 1px line with decoration', {
      frame: FRACTIONAL_Y, exported: FRACTIONAL_Y_EXPORT,
      shadow: { offsetX: -1, offsetY: 0, blurRadius: 0, spread: 0 },
      stripFrame: { x: FRACTIONAL_Y.x + FRACTIONAL_Y.width - 10, y: FRACTIONAL_Y.y,
        width: 10, height: FRACTIONAL_Y.height },
      background: `url(${SLICE}) 0px 0px no-repeat`, backgroundSize: '83px 77px',
      decorations: [decorationLayer('deco-dot-y',
        { x: 540, y: 620, width: 8, height: 8 },
        { ddsType: 'oval', points: ellipsePoints() })],
      expectedSize: '83px 77px', expectedPosition: '0px 0px'
    }, [
      '<rect x="82" y="0.174242" width="1" height="75.954545" fill="rgb(231,231,231)"/>'
    ]]
  ];
  for (const [name, options, fragments] of cases) {
    const { node } = fractionalRow(options);
    const frame = options.frame ?? FRACTIONAL_X;
    assert.equal(node.style.backgroundColor, undefined, name);
    assert.equal(node.style.background, undefined, name);
    assert.match(String(node.style.backgroundImage), /^url\("data:image\/svg\+xml,/, name);
    assert.equal(node.style.backgroundSize, options.expectedSize ?? '77px 83px', name);
    assert.equal(node.style.backgroundPosition, options.expectedPosition ?? '-1px 0px', name);
    assert.equal(node.style.backgroundRepeat, 'no-repeat', name);
    assert.equal(node.style.width, Math.round(frame.width), name);
    assert.equal(node.style.height, Math.round(frame.height), name);
    assert.equal(node.children.length, 1, name);
    assert.equal(node.convertedFrom.sourceImage, SLICE, name);
    const svg = decodeSvg(node.style);
    for (const fragment of fragments) assert.ok(svg.includes(fragment), `${name}: ${fragment}`);
    assert.ok(!/["'()]/.test(String(node.style.backgroundImage).replace(/^url\("|"\)$/g, '')), name);
  }
});

test('simple solid decoration proof keeps unsupported extra children as bitmaps', () => {
  const current = { frame: CURRENT_CELL.frame, exported: CURRENT_CELL.exported,
    background: `url(${SLICE}) -1px 0px no-repeat`, backgroundSize: '77px 83px' };
  const holiday = { frame: HOLIDAY_CELL.frame, exported: HOLIDAY_CELL.exported,
    background: `url(${SLICE}) -1px 0px no-repeat`, backgroundSize: '77px 83px' };
  const cases = [
    ['ellipse with a border', { ...current, decorations: [dotDecoration({ borders: [{
      type: 'color', position: 'inside', thickness: 1, isEnabled: true,
      color: { r: 0, g: 0, b: 0, a: 1, value: 'rgba(0,0,0,1)' }
    }] })] }],
    ['ellipse with a shadow', { ...current, decorations: [dotDecoration({ shadow: [{
      type: '外阴影', offsetX: 0, offsetY: 1, blurRadius: 2, spread: 0, isEnabled: true, opacity: 1,
      color: { r: 0, g: 0, b: 0, a: 1, value: 'rgba(0,0,0,1)' }
    }] })] }],
    ['ellipse with translucent fill', { ...current, decorations: [dotDecoration({
      fills: [solid(255, 87, 87, 0.5)]
    })] }],
    ['ellipse with layer opacity', { ...current, decorations: [dotDecoration({ opacity: 50 })] }],
    ['ellipse with non-standard path', { ...current, decorations: [dotDecoration({
      points: ellipsePoints().map((point, i) => i === 0 ? { ...point, curveFrom: { x: 0.8, y: 1 } } : point)
    })] }],
    ['ellipse rotated or flipped', { ...current, decorations: [dotDecoration({ rotation: 45 })] }],
    ['ellipse with clipping mask', { ...current, decorations: [dotDecoration({ hasClippingMask: true })] }],
    ['ellipse with child layers', { ...current, decorations: [dotDecoration({ layers: [dotDecoration({ id: 'child' })] })] }],
    ['ellipse exported as its own image', { ...current, decorations: [dotDecoration({
      exportable: true, ddsImage: { imageUrl: 'https://assets.test/dot.png', size: { width: 8, height: 8 } }
    })] }],
    ['ellipse with a noisy fill', { ...current, decorations: [dotDecoration({
      fills: [{ ...solid(255, 87, 87), noiseIntensity: 1, noiseIndex: 0 }]
    })] }],
    ['ellipse with noisy fill index', { ...current, decorations: [dotDecoration({
      fills: [{ ...solid(255, 87, 87), noiseIntensity: 0, noiseIndex: 2 }]
    })] }],
    ['ellipse outside the frame', { ...current, decorations: [dotDecoration({
      layerOriginFrame: { x: 830, y: 554, width: 8, height: 8 },
      ddsOriginFrame: { x: 830, y: 554, width: 8, height: 8 }
    })] }],
    ['ellipse overlapping the 1px line band', { ...current, decorations: [dotDecoration({
      layerOriginFrame: { x: 809.5227272727279, y: 545, width: 8, height: 8 },
      ddsOriginFrame: { x: 809.5227272727279, y: 545, width: 8, height: 8 }
    })] }],
    ['overlapping extra shapes', { ...current, decorations: [dotDecoration(), dotDecoration({
      id: 'deco-dot-2'
    })] }],
    ['extra shape before the plate in source order', { ...current,
      decorations: [dotDecoration()], prependDecorations: true }],
    ['non-uniform badge corner radii', { ...holiday, decorations: [badgeDecoration({
      radius: [9, 4, 4, 4],
      points: straightPoints().map((point, i) => ({ ...point, cornerRadius: i ? 4 : 9 }))
    })] }],
    ['badge with extra fill', { ...holiday, decorations: [badgeDecoration({
      fills: [solid(255, 87, 87), solid(0, 0, 0)]
    })] }],
    ['badge with dashed border options', { ...holiday, decorations: [badgeDecoration({
      borderOptions: { dashPattern: [2, 2], lineCapStyle: 0, lineJoinStyle: 0, isEnabled: true }
    })] }],
    ['extra decoration on an exact integer frame', {
      frame: { x: 600, y: 379, width: 76, height: 83 },
      exported: { x: 600, y: 379, width: 76, height: 83 },
      background: `url(${SLICE}) 0px 0px no-repeat`, backgroundSize: '76px 83px',
      decorations: [dotDecoration({
        layerOriginFrame: { x: 640, y: 388, width: 8, height: 8 },
        ddsOriginFrame: { x: 640, y: 388, width: 8, height: 8 }
      })]
    }, 76]
  ];
  for (const [name, options, width] of cases) {
    const { node } = fractionalRow(options);
    if (width) assert.equal(node.style.width, width, name);
    assert.match(String(node.style.background ?? node.style.backgroundImage), /row-edge-slice\.png/, name);
    assert.equal(node.style.backgroundColor, undefined, name);
  }
});

test('pixel-rounded decoration probe resolves base paint without a node style', () => {
  const resolver = createVectorPaintResolver({ urlKeys: (value) => [String(value)] });
  const layer = {
    type: 'shape', ddsType: 'rectangle', id: 'probe-edge', isVisible: true, opacity: 100, blendMode: 0,
    layerOriginFrame: { ...CURRENT_CELL.frame }, ddsOriginFrame: { ...CURRENT_CELL.exported },
    ddsImage: { imageUrl: SLICE, size: { width: 77, height: 83 } },
    fills: [], borders: [], shadow: [], layers: [],
    edgeLinePaint: { side: 'top', color: 'rgba(243,243,243,1)', edge: 'rgba(231,231,231,1)', pixelRounded: true,
      decorations: [{ kind: 'ellipse', x: 49, y: 9, width: 8, height: 8, radius: 0, color: 'rgba(255,87,87,1)' }] }
  };
  const styles = resolver(`url("${SLICE}")`, { [SLICE]: layer });
  assert.equal(styles?.backgroundColor, 'rgba(243,243,243,1)');
  assert.equal(styles?.backgroundImage, LINE);
  assert.equal(styles?.backgroundSize, '100% 1px');
  assert.equal(styles?.backgroundPosition, 'top');
  assert.equal(styles?.backgroundRepeat, 'no-repeat');
});

test('pixel-rounded fractional slices convert to CSS with explicit px placement', () => {
  const cases = [
    ['fractional x offset 0', { background: `url(${SLICE}) 0px 0px no-repeat` }, '100% 1px', 'top'],
    ['fractional x offset -1px', {
      frame: FRACTIONAL_X_OFFSET, exported: FRACTIONAL_X_OFFSET_EXPORT,
      background: `url(${SLICE}) -1px 0px no-repeat`, backgroundSize: '77px 83px'
    }, '100% 1px', 'top'],
    ['fractional packed 100% 100% with y float noise', {
      frame: FRACTIONAL_X_PACKED, exported: FRACTIONAL_X_PACKED_EXPORT,
      background: `url(${SLICE}) 100% no-repeat`, backgroundSize: '100% 100%'
    }, '100% 1px', 'top'],
    ['fractional bottom line', {
      exported: FRACTIONAL_X_EXPORT,
      shadow: { offsetX: 0, offsetY: -1, blurRadius: 0, spread: 0 },
      stripFrame: { x: FRACTIONAL_X.x, y: FRACTIONAL_X.y + FRACTIONAL_X.height - 10,
        width: FRACTIONAL_X.width, height: 10 }
    }, '100% 1px', 'bottom'],
    ['fractional vertical left line', {
      frame: FRACTIONAL_Y, exported: FRACTIONAL_Y_EXPORT,
      shadow: { offsetX: 1, offsetY: 0, blurRadius: 0, spread: 0 },
      stripFrame: { x: FRACTIONAL_Y.x, y: FRACTIONAL_Y.y, width: 10, height: FRACTIONAL_Y.height },
      background: `url(${SLICE}) 0px 0px no-repeat`, backgroundSize: '83px 77px'
    }, '1px 100%', 'left']
  ];
  for (const [name, options, size, position] of cases) {
    const { node } = fractionalRow(options);
    assert.equal(node.style.backgroundColor, 'rgba(243,243,243,1)', name);
    assert.equal(node.style.backgroundImage, LINE, name);
    assert.equal(node.style.backgroundSize, size, name);
    assert.equal(node.style.backgroundPosition, position, name);
    assert.equal(node.style.backgroundRepeat, 'no-repeat', name);
    assert.equal(node.style.background, undefined, name);
    assert.equal(node.style.width, Math.round((options.frame ?? FRACTIONAL_X).width), name);
    assert.equal(node.style.height, Math.round((options.frame ?? FRACTIONAL_X).height), name);
    assert.equal(node.convertedFrom.sourceImage, SLICE, name);
  }
});

test('pixel-rounded slices accept equivalent background declarations', () => {
  const cases = [
    ['shorthand slash size', {
      background: `url(${SLICE}) 0 0 / 77px 83px no-repeat`, withoutBackgroundSize: true
    }],
    ['repeated natural-size tile cannot overflow the box', {
      background: `url(${SLICE}) 0px 0px repeat`, backgroundSize: '77px 83px'
    }],
    ['backgroundImage with position/repeat longhands', {
      backgroundImageOnly: true, background: `url(${SLICE})`, backgroundSize: '77px 83px',
      style: { backgroundPosition: '0px 0px', backgroundRepeat: 'no-repeat' }
    }],
    ['single width token preserves ratio', { backgroundSize: '77px' }],
    ['auto size and explicit zero position', {
      background: `url(${SLICE}) 0px 0px no-repeat`, backgroundSize: 'auto'
    }],
    ['explicit default scroll/box/blend longhands', {
      style: { backgroundAttachment: 'scroll', backgroundClip: 'border-box',
        backgroundOrigin: 'padding-box', backgroundBlendMode: 'normal' }
    }]
  ];
  for (const [name, options] of cases) {
    const { node } = fractionalRow(options);
    assert.equal(node.style.backgroundColor, 'rgba(243,243,243,1)', name);
    assert.equal(node.style.backgroundImage, LINE, name);
    assert.equal(node.style.backgroundSize, '100% 1px', name);
    assert.equal(node.style.backgroundPosition, 'top', name);
    assert.equal(node.style.background, undefined, name);
  }
});

test('pixel-rounded slices stay bitmaps when the proof is incomplete', () => {
  const cases = [
    ['export uses rounded width instead of pixel bounding box', {
      exported: { x: 600, y: 379, width: 76, height: 83 }, imageSize: { width: 76, height: 83 },
      background: `url(${SLICE}) 100% no-repeat`, backgroundSize: '100% 100%'
    }],
    ['image size differs from export frame', {
      exported: FRACTIONAL_X_EXPORT, imageSize: { width: 76, height: 83 }, backgroundSize: '76px 83px'
    }],
    ['node box wider than the rounded frame', { nodeWidth: 77 }],
    ['node box narrower than the rounded frame', { nodeWidth: 75 }],
    ['non-integer cross-axis origin', {
      frame: { ...FRACTIONAL_X, y: 379.5 }, exported: { x: 600, y: 379, width: 77, height: 84 },
      imageSize: { width: 77, height: 84 }, nodeHeight: 84, backgroundSize: '77px 84px',
      stripFrame: { x: FRACTIONAL_X.x, y: 379.5, width: FRACTIONAL_X.width, height: 10 }
    }],
    ['non-integer cross-axis height', {
      frame: { ...FRACTIONAL_X, height: 82.5 }, exported: { x: 600, y: 379, width: 77, height: 83 },
      imageSize: { width: 77, height: 83 }, nodeHeight: 83, backgroundSize: '77px 83px'
    }],
    ['100% size scales a 77px export in a 76px box', {
      background: `url(${SLICE}) 0px 0px no-repeat`, backgroundSize: '100% 100%'
    }],
    ['background size does not cover the box', { backgroundSize: '70px 83px' }],
    ['position leaves a gap on the left', { background: `url(${SLICE}) 1px 0px no-repeat` }],
    ['cover/contain scale the bitmap', { backgroundSize: 'cover' }],
    ['space repetition cannot prove a single tile', {
      background: `url(${SLICE}) 0 0 / 77px 83px space`, withoutBackgroundSize: true
    }],
    ['shorthand and longhand sizes conflict', {
      background: `url(${SLICE}) 0px 0px / 77px 83px no-repeat`, backgroundSize: '100% 100%'
    }],
    ['background-clip text', { style: { backgroundClip: 'text' } }],
    ['non-normal blend mode', { style: { backgroundBlendMode: 'multiply' } }],
    ['fixed background attachment', { style: { backgroundAttachment: 'fixed' } }]
  ];
  for (const [name, options] of cases) keepsSlice(name, options);
});

test('pixel-rounded edge line fact reads geometry accessors without early caching or mutation', () => {
  const group = rowGroup({ id: 'rounded-group', layerOriginFrame: { ...FRACTIONAL_X },
    ddsOriginFrame: { ...FRACTIONAL_X_EXPORT },
    ddsImage: { imageUrl: SLICE, size: { width: 77, height: 83 } } });
  const plateLayer = plate({ id: 'rounded-plate', parentID: 'rounded-group',
    layerOriginFrame: { ...FRACTIONAL_X }, ddsOriginFrame: { ...FRACTIONAL_X } });
  const stripLayer = strip({ id: 'rounded-strip', parentID: 'rounded-group' },
    { offsetY: 1 }, { x: FRACTIONAL_X.x, y: FRACTIONAL_X.y, width: FRACTIONAL_X.width, height: 10 });
  stripLayer.ddsOriginFrame = { x: FRACTIONAL_X.x, y: FRACTIONAL_X.y, width: FRACTIONAL_X.width, height: 10 };
  const before = JSON.stringify({ group, plateLayer, stripLayer });
  const raw = indexRawLayers({ info: [group, plateLayer, stripLayer] });
  const reads = [];
  const tracedFrame = {};
  for (const [key, value] of Object.entries(FRACTIONAL_X)) {
    Object.defineProperty(tracedFrame, key, { enumerable: true, get() { reads.push(`frame.${key}`); return value; } });
  }
  const tracedExported = {};
  for (const [key, value] of Object.entries(FRACTIONAL_X_EXPORT)) {
    Object.defineProperty(tracedExported, key, { enumerable: true,
      get() { reads.push(`exported.${key}`); return value; } });
  }
  const tracedSize = {};
  for (const [key, value] of Object.entries({ width: 77, height: 83 })) {
    Object.defineProperty(tracedSize, key, { enumerable: true,
      get() { reads.push(`size.${key}`); return value; } });
  }
  Object.defineProperty(group, 'layerOriginFrame', {
    enumerable: true, get() { reads.push('group.layerOriginFrame'); return tracedFrame; } });
  Object.defineProperty(group, 'ddsOriginFrame', {
    enumerable: true, get() { reads.push('group.ddsOriginFrame'); return tracedExported; } });
  Object.defineProperty(group, 'ddsImage', {
    enumerable: true, get() { reads.push('group.ddsImage'); return { imageUrl: SLICE, size: tracedSize }; } });
  const result = resolveEdgeLineGroup(group, raw.childrenByParent, raw.idCounts, raw);
  assert.deepEqual(result?.edgeLinePaint,
    { side: 'top', color: 'rgba(243,243,243,1)', edge: 'rgba(231,231,231,1)', pixelRounded: true });
  assert.deepEqual(reads, [
    'group.layerOriginFrame', 'group.ddsOriginFrame', 'group.ddsImage', 'group.ddsImage',
    'frame.x', 'frame.y', 'frame.width', 'frame.height', 'frame.width', 'frame.height',
    'exported.x', 'exported.y', 'exported.width', 'exported.height', 'exported.width', 'exported.height',
    'size.width', 'size.height', 'size.width', 'frame.width',
    'frame.x', 'frame.y', 'frame.x', 'frame.width', 'frame.y', 'frame.height',
    'exported.x', 'exported.y', 'exported.width', 'exported.height',
    'size.width', 'exported.width', 'size.height', 'exported.height',
    'frame.x', 'frame.y', 'frame.width', 'frame.height',
    'frame.x', 'frame.width', 'frame.y', 'frame.y', 'frame.height',
    'group.layerOriginFrame', 'group.ddsOriginFrame', 'group.ddsImage'
  ]);
  assert.equal(JSON.stringify({ group, plateLayer, stripLayer }), before);
});