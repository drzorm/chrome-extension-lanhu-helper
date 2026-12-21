const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { compileFlippedRadius } = require('../../src/core/source/flipped-radius.mts');
const { isRectangle } = require('../../src/core/source/rectangle.mts');

const FRAME = { left: 0, top: 230, width: 375, height: 582 };
const cornerAnchors = (cssRadii, frame = FRAME) => {
  const [tl, tr, br, bl] = cssRadii;
  const left = frame.left, top = frame.top, right = left + frame.width, bottom = top + frame.height;
  const points = [];
  const add = (x, y) => points.push({ anchor: { x, y } });
  if (tl > 0) add(left + tl, top);
  else add(left, top);
  if (tr > 0) {
    add(right - tr, top);
    add(right, top + tr);
  } else add(right, top);
  if (br > 0) {
    add(right, bottom - br);
    add(right - br, bottom);
  } else add(right, bottom);
  if (bl > 0) {
    add(left + bl, bottom);
    add(left, bottom - bl);
  } else add(left, bottom);
  if (tl > 0) add(left, top + tl);
  return points;
};
const psLayer = ({
  id = 316,
  type = 'shapeLayer',
  frame = FRAME,
  cssRadii = [16, 16, 0, 0],
  rawRadii = null,
  anchors = null,
  fill = { class: 'solidColorLayer', color: { red: 255, green: 255, blue: 255 } },
  strokeStyle = { strokeEnabled: false },
  extra = {},
} = {}) => {
  const [tl, tr, br, bl] = cssRadii;
  // Photoshop roundedRect origin radii are ordered [TR, BR, BL, TL].
  const radii = rawRadii || [tr, br, bl, tl];
  const originBounds = { top: frame.top, left: frame.left, bottom: frame.top + frame.height, right: frame.left + frame.width };
  return {
    id,
    type,
    name: '矩形 1',
    visible: true,
    clipped: false,
    fill,
    strokeStyle,
    layerEffects: { dropShadow: { enabled: true, present: true, color: { red: 2, green: 96, blue: 213 }, opacity: { value: 32, units: 'percentUnit' } } },
    path: {
      pathComponents: [{
        shapeOperation: 'add',
        subpathListKey: [{ closedSubpath: true, points: anchors || cornerAnchors(cssRadii, frame) }],
        origin: { radii, type: 'roundedRect', bounds: originBounds },
      }],
      bounds: originBounds,
    },
    _orgBounds: originBounds,
    width: frame.width,
    height: frame.height,
    top: frame.top,
    left: frame.left,
    realFrame: { left: frame.left - 6, top: frame.top - 14, width: frame.width + 12, height: frame.height + 14 },
    ...extra,
  };
};
const schemaNode = (layer, overrides = {}) => {
  const { style: styleOverrides, props: propsOverrides, ...rest } = overrides;
  const style = {
    boxShadow: '3px 5px 43px 13px rgba(2,96,213,0.320000)',
    backgroundColor: 'rgba(255,255,255,1.000000)',
    borderRadius: '16px 0px 0px 16px',
    width: layer.width,
    height: layer.height,
    display: 'flex',
    flexDirection: 'column',
    margin: '230px 0 0 -375px',
    zIndex: 5,
    boxSizing: 'border-box',
    ...(styleOverrides || {}),
  };
  return {
    type: 'lanhublock',
    layerId: layer.id,
    rowDims: { left: layer.left, top: layer.top, width: layer.width, height: layer.height },
    style,
    props: { style, ...(propsOverrides || {}) },
    children: [],
    ...rest,
  };
};
const indexOf = (layer) => buildLayerDataIndex({ info: [layer], board: { isPage: true, id: 'board', layers: [layer] } });
const render = (layer, nodeOverrides = {}) => buildTreeData(schemaNode(layer, nodeOverrides), null, {
  layerDataIndex: indexOf(layer),
})[0];

test('PS roundedRect raw radii order is proved by path anchors and swapped to CSS corner order', () => {
  const layer = psLayer();
  const index = indexOf(layer);
  assert.deepEqual(index['radius:316'], {
    frame: { x: 0, y: 230, width: 375, height: 582 },
    radii: [16, 0, 0, 16],
    flipped: [16, 16, 0, 0],
    color: 'rgba(255,255,255,1)',
  });
  const node = render(layer);
  assert.equal(node.type, 'block');
  assert.equal(node.style.borderRadius, '16px 16px 0px 0px');
  assert.equal(node.style.backgroundColor, 'rgba(255,255,255,1.000000)');
  assert.equal(node.style.boxShadow, '3px 5px 43px 13px rgba(2,96,213,0.320000)');
  assert.equal(node.style.width, 375);
  assert.equal(node.style.height, 582);
  assert.equal(node.style.margin, '230px 0 0 -375px');
});

test('other asymmetric PS roundedRect radii and square corners follow the same path proof', () => {
  const layer = psLayer({
    id: 42,
    frame: { left: 10, top: 20, width: 40, height: 40 },
    cssRadii: [2, 4, 4, 2],
    rawRadii: [4, 4, 2, 2],
  });
  const node = render(layer, {
    layerId: 42,
    rowDims: { left: 10, top: 20, width: 40, height: 40 },
    style: {
      backgroundColor: 'rgba(255,255,255,1)',
      borderRadius: '4px 4px 2px 2px',
      width: 40,
      height: 40,
      boxSizing: 'border-box',
    },
  });
  assert.equal(node.style.borderRadius, '2px 4px 4px 2px');

  const top = psLayer({ id: 43, frame: { left: 0, top: 0, width: 100, height: 40 }, cssRadii: [4, 4, 0, 0], rawRadii: [4, 0, 0, 4] });
  const topNode = render(top, {
    layerId: 43,
    rowDims: { left: 0, top: 0, width: 100, height: 40 },
    style: { backgroundColor: 'rgba(255,255,255,1)', borderRadius: '4px 0px 0px 4px', width: 100, height: 40, boxSizing: 'border-box' },
  });
  assert.equal(topNode.style.borderRadius, '4px 4px 0px 0px');
});

test('PS path radius proof rejects mismatches, uniforms, effects and schema conflicts', () => {
  const base = psLayer();
  // Uniform radius needs no order change.
  assert.equal(compileFlippedRadius(psLayer({ cssRadii: [16, 16, 16, 16], rawRadii: [16, 16, 16, 16] }), isRectangle), null);
  // The target layer is accepted directly, while the schema still receives
  // the old tokens only when the geometry/schema proof fails.
  assert.ok(compileFlippedRadius(base, isRectangle));
  const cases = [
    ['uniform radii', psLayer({ cssRadii: [16, 16, 16, 16], rawRadii: [16, 16, 16, 16] })],
    ['not roundedRect', psLayer({ extra: { path: { pathComponents: [{ shapeOperation: 'add', subpathListKey: [{ closedSubpath: true, points: cornerAnchors([16, 16, 0, 0]) }], origin: { type: 'rect', radii: [16, 0, 0, 16], bounds: { top: 230, left: 0, bottom: 812, right: 375 } } }], bounds: { top: 230, left: 0, bottom: 812, right: 375 } } } })],
    ['not solid fill', psLayer({ fill: { class: 'gradientLayer', color: { red: 255, green: 255, blue: 255 } } })],
    ['fill opacity', psLayer({ fill: { class: 'solidColorLayer', opacity: 50, color: { red: 255, green: 255, blue: 255 } } })],
    ['stroke enabled', psLayer({ strokeStyle: { strokeEnabled: true } })],
    ['flipped', psLayer({ extra: { isFlippedHorizontal: true } })],
    ['rotated', psLayer({ extra: { rotation: 15 } })],
    ['clipping mask', psLayer({ extra: { hasClippingMask: true } })],
    ['opacity', psLayer({ extra: { opacity: 50 } })],
    ['wrong raw radii order values', psLayer({ rawRadii: [4, 4, 2, 2] })],
    ['missing corner anchor', psLayer({ anchors: cornerAnchors([16, 16, 0, 0]).slice(0, 5) })],
    ['offset anchor off edge', psLayer({ anchors: cornerAnchors([16, 16, 0, 0]).map((p, i) => i === 0 ? { anchor: { x: p.anchor.x, y: p.anchor.y + 1 } } : p) })],
    ['origin bounds mismatch', psLayer({ extra: { path: { ...base.path, pathComponents: [{ ...base.path.pathComponents[0], origin: { ...base.path.pathComponents[0].origin, bounds: { top: 231, left: 0, bottom: 812, right: 375 } } }] } } })],
  ];
  for (const [name, layer] of cases) {
    assert.equal(compileFlippedRadius(layer, isRectangle), null, name);
  }
  // Schema conflicts must keep the schema's declared radius unchanged even
  // though the source path proof itself is valid.
  const schemaCases = [
    { layerId: 317 },
    { style: { backgroundColor: 'rgba(254,255,255,1)', borderRadius: '16px 0px 0px 16px', width: 375, height: 582, boxSizing: 'border-box' } },
    { style: { backgroundColor: 'rgba(255,255,255,1)', borderRadius: '16px 0px 0px 16px', width: 375, height: 582, boxSizing: 'border-box', border: '1px solid transparent' } },
    { style: { backgroundColor: 'rgba(255,255,255,1)', borderRadius: '16px 0px 0px 16px', width: 375, height: 582, boxSizing: 'border-box', transform: 'translateX(1px)' } },
    { rowDims: { left: 0, top: 231, width: 375, height: 582 } },
    { props: { styleObj: { color: 'red' } } },
  ];
  for (const overrides of schemaCases) {
    const node = render(base, overrides);
    assert.equal(node.style.borderRadius, '16px 0px 0px 16px', JSON.stringify(overrides));
  }
});
