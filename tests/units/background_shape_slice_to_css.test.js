const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const SLICE = 'https://assets.test/merge/pill-mergeImage.png';
const OWN = 'https://assets.test/export/pill.png';
const COMPLETE = 'https://assets.test/complete/pill-complete.png';
const FRAME = { x: 121, y: 1034, width: 168, height: 32 };
const FILL = { r: 242, g: 243, b: 245, a: 1, value: 'rgba(242,243,245,1)' };
const MERGE_BACKGROUND = `url(${SLICE}) 100% no-repeat`;
const CIRCLE_FRAME = { x: 415, y: 648, width: 20, height: 20 };

// Sketch stores a rounded rectangle as a four-vertex unit square whose corners all carry
// the same `cornerRadius`; with curveMode 4 the Bezier handles still sit on their anchors.
const roundedPoints = (radius) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({
  point: { x, y }, curveFrom: { x, y }, curveTo: { x, y }, curveMode: 4,
  hasCurveFrom: true, hasCurveTo: true, cornerRadius: radius
}));

const K = 0.2761423749153967;
// A standard four-segment circle: cardinal anchors with Sketch's Bezier handles.
const circlePoints = () => [
  { point: { x: 1, y: 0.5 }, curveFrom: { x: 1, y: 0.5 + K }, curveTo: { x: 1, y: 0.5 - K } },
  { point: { x: 0.5, y: 1 }, curveFrom: { x: 0.5 - K, y: 1 }, curveTo: { x: 0.5 + K, y: 1 } },
  { point: { x: 0, y: 0.5 }, curveFrom: { x: 0, y: 0.5 - K }, curveTo: { x: 0, y: 0.5 + K } },
  { point: { x: 0.5, y: 0 }, curveFrom: { x: 0.5 + K, y: 0 }, curveTo: { x: 0.5 - K, y: 0 } }
].map((vertex) => ({ ...vertex, hasCurveFrom: true, hasCurveTo: true, curveMode: 4, cornerRadius: 0 }));

const shape = (over = {}) => ({
  id: 'slice-shape',
  type: 'shape',
  ddsType: 'rectangle',
  isClosed: true,
  booleanOperation: -1,
  points: roundedPoints(2),
  radius: [2],
  fills: [{ type: 'color', fillType: 0, isEnabled: true, opacity: 1, color: { ...FILL } }],
  borders: [],
  shadow: [],
  opacity: 100,
  blendMode: 0,
  isVisible: true,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  exportable: false,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  layers: [],
  layerOriginFrame: { ...FRAME },
  ddsOriginFrame: { ...FRAME },
  ddsImage: { imageUrl: OWN, size: { width: FRAME.width, height: FRAME.height } },
  ...over
});

const circleShape = (over = {}) => shape({
  points: circlePoints(), radius: undefined,
  layerOriginFrame: { ...CIRCLE_FRAME }, ddsOriginFrame: { ...CIRCLE_FRAME },
  ddsImage: { imageUrl: OWN, size: { width: CIRCLE_FRAME.width, height: CIRCLE_FRAME.height } },
  ...over
});

const textNode = () => ({
  type: 'lanhutext',
  layerId: 'label',
  rowDims: { left: 133, top: 1039, width: 136, height: 22 },
  style: { zIndex: 49, position: 'static', left: 133, top: 1039, width: 136, height: 22,
    color: 'rgba(29,33,41,1)', fontSize: 14, fontFamily: 'PingFangSC-Regular', lineHeight: 22 },
  data: { value: '搜索' },
  children: []
});

// The DDS merged slice is not declared by any source layer, so the node box and the
// proven shape layer are the only tie between the bitmap and its source geometry.
const rowNode = (over = {}) => ({
  type: 'lanhublock',
  layerId: 'slice-shape',
  rowDims: { left: FRAME.x, top: FRAME.y, width: FRAME.width, height: FRAME.height },
  style: { zIndex: 47, position: 'static', left: FRAME.x, top: FRAME.y,
    width: FRAME.width, height: FRAME.height, background: MERGE_BACKGROUND,
    backgroundSize: '100% 100%', marginTop: 0, marginLeft: 0 },
  props: { className: 'row', style: { width: FRAME.width, height: FRAME.height,
    background: MERGE_BACKGROUND, backgroundSize: '100% 100%', flexDirection: 'row', display: 'flex' } },
  children: [textNode()],
  ...over
});

const render = (schema, layers) => buildTreeData(schema,
  normalizeImageData({ info: layers }), { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

const renderCase = (mutateLayer = () => {}, mutateNode = () => {}) => {
  const layer = shape();
  const node = rowNode();
  mutateLayer(layer);
  mutateNode(node);
  return { node: render(node, [layer]), source: node, baseline: baselineOf(node) };
};

// Baseline: the same node with a shape the rule can never accept (an inside stroke), so the
// kept slice is the unchanged converter output for this fixture.
const unprovableLayer = () => shape({ borders: [{ type: 'color', isEnabled: true, position: 'inside',
  thickness: 1, opacity: 1, color: { r: 231, g: 231, b: 231, a: 1 } }] });
const baselineOf = (node) => render(node, [unprovableLayer()]);

// A refused case must keep the exact expression and every other style value unchanged.
const assertKeepsSlice = ({ node, baseline, source }, message = '', expectedBackground = source.style.background) => {
  assert.equal(node.style.background, expectedBackground, message);
  // A bound colour may arrive as an expression, so only the proven fill must be absent.
  assert.notEqual(node.style.backgroundColor, 'rgba(242,243,245,1)', message);
  // Everything else is identical to the unchanged conversion output for this fixture.
  const withoutBackground = (style) => {
    const copy = { ...style };
    delete copy.background;
    return copy;
  };
  assert.deepEqual(withoutBackground(node.style), withoutBackground(baseline.style), message);
  assert.deepEqual(node.children.map((child) => child.text), baseline.children.map((child) => child.text), message);
};

const assertConverted = (node, radius, message = '') => {
  assert.equal(node.style.backgroundColor, 'rgba(242,243,245,1)', message);
  assert.equal(node.style.borderRadius, radius, message);
  for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
    assert.equal(node.style[key], undefined, `${message} ${key}`);
  }
};

test('a solid slice whose only transparency is one uniform corner radius becomes CSS paint', () => {
  const source = shape();
  const before = JSON.stringify(source);
  const node = render(rowNode(), [source]);
  assertConverted(node, '2px');
  // Everything except the background declaration is the baseline style.
  const baseline = render(rowNode(), [shape({ layers: [{ id: 'icon', type: 'bitmap' }] })]);
  const expected = { ...baseline.style };
  for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
    delete expected[key];
  }
  expected.backgroundColor = 'rgba(242,243,245,1)';
  expected.borderRadius = '2px';
  assert.deepEqual(node.style, expected);
  assert.equal(node.children.length, 1);
  assert.equal(node.children[0].text, '搜索');
  assert.deepEqual(baseline.children.map((child) => child.text), node.children.map((child) => child.text));
  assert.equal(node.convertedFrom.sourceImage, SLICE);
  // Only reads source data; never mutates the capture.
  assert.equal(JSON.stringify(source), before);
});

test('a proven circle becomes a 50% radius paint', () => {
  const node = render(rowNode({ rowDims: { left: CIRCLE_FRAME.x, top: CIRCLE_FRAME.y, width: CIRCLE_FRAME.width, height: CIRCLE_FRAME.height },
    style: { ...rowNode().style, left: CIRCLE_FRAME.x, top: CIRCLE_FRAME.y,
      width: CIRCLE_FRAME.width, height: CIRCLE_FRAME.height },
    props: { className: 'row', style: { ...rowNode().props.style,
      width: CIRCLE_FRAME.width, height: CIRCLE_FRAME.height } } }), [circleShape()]);
  assertConverted(node, '50%');
  assert.equal(node.children.length, 1);
});

test('an existing radius that already matches the shape keeps the conversion idempotent', () => {
  for (const [name, radius, expected] of [
    ['single value', '2px', '2px'],
    ['four longhands', '2px 2px 2px 2px', '2px']]) {
    const rendered = renderCase(() => {}, (source) => {
      source.style.borderRadius = radius;
      source.props.style.borderRadius = radius;
    });
    assertConverted(rendered.node, expected, name);
  }
  const circle = render(rowNode({ rowDims: { left: CIRCLE_FRAME.x, top: CIRCLE_FRAME.y, width: CIRCLE_FRAME.width, height: CIRCLE_FRAME.height },
    style: { ...rowNode().style, left: CIRCLE_FRAME.x, top: CIRCLE_FRAME.y,
      width: CIRCLE_FRAME.width, height: CIRCLE_FRAME.height, borderRadius: '50%' },
    props: { className: 'row', style: { ...rowNode().props.style,
      width: CIRCLE_FRAME.width, height: CIRCLE_FRAME.height, borderRadius: '50%' } } }), [circleShape()]);
  assertConverted(circle, '50%');
});

test('inconvertible shapes keep the original slice expression byte for byte', () => {
  const cases = [
    ['four different radii', (layer) => {
      layer.points = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({ point: { x, y },
        cornerRadius: y === 0 ? (x === 0 ? 2 : 4) : (x === 0 ? 6 : 8),
        curveFrom: { x, y }, curveTo: { x, y }, curveMode: 4, hasCurveFrom: true, hasCurveTo: true }));
      layer.radius = [2, 4, 8, 6];
    }],
    ['a capsule whose height is exactly twice the radius', (layer) => {
      layer.points = roundedPoints(16);
      layer.radius = [16];
    }],
    ['a radius wider than the box', (layer) => {
      layer.points = roundedPoints(20);
      layer.radius = [20];
    }],
    ['a five-vertex arrow instead of a square', (layer) => {
      layer.points = [[0, 0], [0.5, 0], [1, 0.5], [0.5, 1], [0, 1]].map(([x, y]) => ({
        point: { x, y }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius: 0 }));
      layer.radius = undefined;
    }],
    ['a curve handle that leaves its anchor', (layer) => {
      layer.points = roundedPoints(2);
      layer.points[0] = { ...layer.points[0], curveFrom: { x: 0.2, y: 0 } };
    }],
    ['an inside stroke on the shape', (layer) => {
      layer.borders = [{ type: 'color', isEnabled: true, position: 'inside', thickness: 1,
        opacity: 1, color: { r: 231, g: 231, b: 231, a: 1 } }];
    }],
    ['a layer effect', (layer) => {
      layer.shadow = [{ type: '外阴影', isEnabled: true, offsetX: 0, offsetY: 1, blurRadius: 2, spread: 0,
        opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } }];
    }],
    ['a blurred shape', (layer) => { layer.blur = { isEnabled: true, radius: 4 }; }],
    ['a second fill on top', (layer) => {
      layer.fills.push({ type: 'color', isEnabled: true, opacity: 1, color: { r: 0, g: 0, b: 0, a: 1 } });
    }],
    ['a gradient instead of a solid colour', (layer) => {
      layer.fills = [{ type: 'gradient', fillType: 1, isEnabled: true, opacity: 1,
        gradient: { type: 'linear', from: { x: 0, y: 0 }, to: { x: 0, y: 1 },
          colorStops: [{ position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
            { position: 1, color: { r: 255, g: 255, b: 255, a: 1 } }] } }];
    }],
    ['a translucent colour', (layer) => {
      layer.fills[0].color = { r: 242, g: 243, b: 245, a: 0.5, value: 'rgba(242,243,245,0.5)' };
    }],
    ['a translucent fill opacity', (layer) => { layer.fills[0].opacity = 0.5; }],
    ['a translucent layer', (layer) => { layer.opacity = 50; }],
    ['a clipping mask', (layer) => { layer.hasClippingMask = true; }],
    ['a rotating shape', (layer) => { layer.rotation = 45; }],
    ['a flipped shape', (layer) => { layer.isFlippedHorizontal = true; }],
    ['an export larger than the box (shadow padding)', (layer) => {
      layer.ddsOriginFrame = { x: 115, y: 1028, width: 180, height: 44 };
      layer.ddsImage.size = { width: 180, height: 44 };
    }],
    ['a cropped export one pixel short of the shape', (layer) => {
      layer.layerOriginFrame = { x: 121, y: 1034, width: 169, height: 33 };
      layer.ddsOriginFrame = { x: 121, y: 1034, width: 168, height: 32 };
      layer.ddsImage.size = { width: 168, height: 32 };
    }],
    ['a slice that does not cover the box', (layer) => {
      layer.ddsImage.size = { width: 168, height: 20 };
    }],
    ['a shape with painted children', (layer) => {
      layer.layers = [{ id: 'icon', type: 'bitmap' }];
    }],
    ['a declared radius the corners do not carry', (layer) => { layer.radius = [4]; }]
  ];
  for (const [name, mutate] of cases) {
    assertKeepsSlice(renderCase(mutate), name);
  }
});

test('node-side conditions keep the original slice expression byte for byte', () => {
  const cases = [
    ['an existing radius that conflicts with the shape', (node) => {
      node.style.borderRadius = '0px 0px 0px 0px';
      node.props.style.borderRadius = '0px 0px 0px 0px';
    }],
    ['an existing partial radius', (node) => {
      node.style.borderRadius = '2px 0 0 0';
      node.props.style.borderRadius = '2px 0 0 0';
    }],
    ['a background that does not cover the box', (node) => {
      node.style.backgroundSize = '168px 12px';
      node.props.style.backgroundSize = '168px 12px';
    }],
    ['an undeclared size that does not match the slice', (node) => {
      delete node.style.backgroundSize;
      delete node.props.style.backgroundSize;
      node.style.background = `url(${SLICE})`;
      node.props.style.background = `url(${SLICE})`;
      node.style.width = 200;
      node.props.style.width = 200;
    }],
    ['an independent background colour', (node) => {
      node.style.backgroundColor = 'rgba(255,255,255,1)';
      node.props.style.backgroundColor = 'rgba(255,255,255,1)';
    }],
    ['an existing border', (node) => {
      node.style.border = '1px solid rgba(231,231,231,1)';
      node.props.style.border = '1px solid rgba(231,231,231,1)';
    }],
    ['an existing per-side border', (node) => {
      node.style.borderBottom = '1px solid rgba(231,231,231,1)';
      node.props.style.borderBottom = '1px solid rgba(231,231,231,1)';
    }],
    ['an existing per-corner radius', (node) => {
      node.style.borderTopLeftRadius = '4px';
      node.props.style.borderTopLeftRadius = '4px';
    }],
    ['an existing shadow', (node) => {
      node.style.boxShadow = '0 1px 2px rgba(0,0,0,1)';
      node.props.style.boxShadow = '0 1px 2px rgba(0,0,0,1)';
    }],
    ['an existing outline', (node) => {
      node.style.outline = '1px solid rgba(231,231,231,1)';
      node.props.style.outline = '1px solid rgba(231,231,231,1)';
    }],
    ['a clip path', (node) => {
      node.style.clipPath = 'inset(0 0 2px 0)';
      node.props.style.clipPath = 'inset(0 0 2px 0)';
    }],
    ['a transform', (node) => {
      node.style.transform = 'scale(1.1)';
      node.props.style.transform = 'scale(1.1)';
    }],
    ['a filter', (node) => {
      node.style.filter = 'blur(1px)';
      node.props.style.filter = 'blur(1px)';
    }],
    ['a dynamic colour binding', (node) => { node.styleObj = { backgroundColor: 'this.item.color' }; }],
    ['a loop context', (node) => { node.loopType = true; node.loop = [{}, {}]; }],
    ['a node box that differs from the shape', (node) => {
      node.style.height = 34;
      node.props.style.height = 34;
      node.rowDims = { ...node.rowDims, height: 34 };
    }]
  ];
  for (const [name, mutateNode] of cases) {
    assertKeepsSlice(renderCase(() => {}, mutateNode), name);
  }
  // An explicit styleObj background stays authoritative over the source slice.
  assertKeepsSlice(renderCase(() => {}, (node) => {
    node.props.styleObj = { background: `url(${COMPLETE}) 100% no-repeat` };
  }), 'an explicit styleObj background', `url(${COMPLETE}) 100% no-repeat`);
});

test('a complete exported slice still wins over the shape paint', () => {
  const { node } = renderCase((layer) => {
    layer.exportable = true;
    layer.ddsImage.imageUrl = SLICE;
    layer.image = { imageUrl: COMPLETE, size: { width: FRAME.width, height: FRAME.height } };
  }, (source) => { source.children = []; });
  assert.match(String(node.style.background), /pill-complete\.png/, 'complete export stays authoritative');
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.style.borderRadius, undefined);
});

test('a slice URL another source layer proves keeps that layer in charge', () => {
  const other = shape({ id: 'other-shape', layerOriginFrame: { x: 0, y: 0, width: 40, height: 40 },
    ddsOriginFrame: { x: 0, y: 0, width: 40, height: 40 },
    ddsImage: { imageUrl: SLICE, size: { width: 40, height: 40 } },
    points: roundedPoints(4), radius: [4] });
  assertKeepsSlice({ node: render(rowNode(), [shape(), other]), baseline: baselineOf(rowNode()), source: rowNode() });
});

test('a slice its own layer declares stays with the existing slice rules', () => {
  // The same proven shape keeps its bitmap while the declared export URL is owned by the
  // solid/ellipse/rectangle rules, so this rule never opens a second conversion path.
  const declared = shape({ ddsImage: { imageUrl: SLICE, size: { width: FRAME.width, height: FRAME.height } } });
  const node = render(rowNode(), [declared]);
  assert.equal(node.style.background, MERGE_BACKGROUND);
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.style.borderRadius, undefined);
});

test('an ellipse that is not circular keeps the slice', () => {
  const frame = { x: CIRCLE_FRAME.x, y: CIRCLE_FRAME.y, width: 20, height: 18 };
  const node = render(rowNode({ rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
    style: { ...rowNode().style, left: frame.x, top: frame.y, width: frame.width, height: frame.height },
    props: { className: 'row', style: { ...rowNode().props.style, width: frame.width, height: frame.height } } }),
  [circleShape({ layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
    ddsImage: { imageUrl: OWN, size: { width: frame.width, height: frame.height } } })]);
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.style.background, MERGE_BACKGROUND);
});

test('a duplicate layer id keeps the slice', () => {
  const duplicate = shape({ id: 'slice-shape', layers: [{ id: 'extra', type: 'bitmap' }] });
  const node = render(rowNode(), [shape(), duplicate]);
  assert.equal(node.style.background, MERGE_BACKGROUND);
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.style.borderRadius, undefined);
});

test('converting a shape slice also clears backgroundPosition', () => {
  const node = render(rowNode({
    style: { ...rowNode().style, backgroundPosition: 'center' },
    props: { className: 'row', style: { ...rowNode().props.style, backgroundPosition: 'center' } }
  }), [shape()]);
  assertConverted(node, '2px');
});