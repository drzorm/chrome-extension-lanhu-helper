const test = require('node:test');
const assert = require('node:assert/strict');
const { compilePsDashedBorders } = require('../../src/core/source/dashed-border.mts');
const { applyPsDashedBorder } = require('../../src/core/conversion/rules/paint/ps-dashed-border.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');

const FRAME = { left: 100, top: 200, width: 234, height: 110 };
const R = FRAME.left + FRAME.width;
const B = FRAME.top + FRAME.height;
const makeLayer = (over = {}) => ({
  id: 9001,
  type: 'shapeLayer',
  name: 'dashed rect',
  visible: true,
  clipped: false,
  left: FRAME.left,
  top: FRAME.top,
  width: FRAME.width,
  height: FRAME.height,
  _orgBounds: { left: FRAME.left, top: FRAME.top, right: R, bottom: B },
  blendOptions: { fillOpacity: { value: 60, units: 'percentUnit' } },
  path: {
    bounds: { left: FRAME.left, top: FRAME.top, right: R, bottom: B },
    pathComponents: [
      {
        shapeOperation: 'add',
        subpathListKey: [
          {
            closedSubpath: true,
            points: [
              { anchor: { x: FRAME.left, y: FRAME.top } },
              { anchor: { x: R, y: FRAME.top } },
              { anchor: { x: R, y: B } },
              { anchor: { x: FRAME.left, y: B } },
            ],
          },
        ],
        origin: { type: 'rect', bounds: { top: FRAME.top, left: FRAME.left, bottom: B, right: R } },
      },
    ],
  },
  strokeStyle: {
    strokeEnabled: true,
    fillEnabled: false,
    strokeStyleLineWidth: 2,
    strokeStyleLineDashOffset: { value: 0, units: 'pointsUnit' },
    strokeStyleMiterLimit: 100,
    strokeStyleLineCapType: 'strokeStyleButtCap',
    strokeStyleLineJoinType: 'strokeStyleMiterJoin',
    strokeStyleLineAlignment: 'strokeStyleAlignInside',
    strokeStyleScaleLock: false,
    strokeStyleStrokeAdjust: false,
    strokeStyleLineDashSet: [4, 2],
    strokeStyleBlendMode: 'normal',
    strokeStyleOpacity: { value: 100, units: 'percentUnit' },
    strokeStyleContent: { color: { red: 147.998, green: 253, blue: 249 } },
  },
  ...over,
});
const rawDocument = (over = {}) => {
  const layer = makeLayer(over.layer);
  const board = { id: 3, type: 'artboardSection', visible: true, left: 0, top: 0, width: 1920, height: 1080, layers: [layer], ...over.board };
  return { board, info: [layer, { ...layer }] };
};
const evidence = {
  frame: { x: FRAME.left, y: FRAME.top, width: FRAME.width, height: FRAME.height },
  lineWidth: 2,
  dash: [4, 2],
  color: [148, 253, 249],
  alpha: 0.6,
};
const strokeOver = (over) => ({ layer: { strokeStyle: { ...makeLayer().strokeStyle, ...over } } });
const pathOver = (path) => ({ layer: { path } });

test('canonical board publishes PS dashed inside-rectangle border facts', () => {
  const data = rawDocument();
  const before = JSON.stringify(data);
  const sources = compilePsDashedBorders(data);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].layerId, 9001);
  assert.deepEqual(sources[0].evidence, evidence);
  assert.equal(JSON.stringify(data), before);
  const index = buildLayerDataIndex(data);
  assert.deepEqual(index['dashedBorder:9001'], evidence);
  const basePath = makeLayer().path;
  const baseComp = basePath.pathComponents[0];
  const baseSub = baseComp.subpathListKey[0];
  const rejected = [
    { layer: { type: 'textLayer' } },
    { layer: { visible: false } },
    { layer: { isVisible: false } },
    { layer: { clipped: true } },
    { layer: { hasClippingMask: true } },
    { layer: { shouldBreakMaskChain: true } },
    { layer: { rotation: 10 } },
    { layer: { isFlippedHorizontal: true } },
    { layer: { isFlippedVertical: true } },
    { layer: { opacity: 60 } },
    { layer: { blendMode: 'screen' } },
    { layer: { layerEffects: { frameFX: {} } } },
    { layer: { blur: { isEnabled: true } } },
    { layer: { layers: [{ id: 1 }] } },
    { layer: { left: Number.NaN } },
    { layer: { width: 0 } },
    { layer: { height: -1 } },
    { layer: { _orgBounds: { left: 101, top: 200, right: R, bottom: B } } },
    { layer: { _orgBounds: null } },
    pathOver(null),
    pathOver({ ...basePath, pathComponents: [baseComp, baseComp] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, shapeOperation: 'subtract' }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, subpathListKey: [] }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, subpathListKey: 1 }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, subpathListKey: [{ ...baseSub, closedSubpath: false }] }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, subpathListKey: [{ ...baseSub, points: baseSub.points.slice(0, 3) }] }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, subpathListKey: [{ ...baseSub, points: [{ anchor: baseSub.points[0].anchor, forward: { x: 1, y: 2 } }, ...baseSub.points.slice(1)] }] }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, subpathListKey: [{ ...baseSub, points: [{ anchor: { x: 101, y: 200 } }, ...baseSub.points.slice(1)] }] }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, subpathListKey: [{ ...baseSub, points: [baseSub.points[0], baseSub.points[3], baseSub.points[2], baseSub.points[1]] }] }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, origin: { type: 'ellipse', bounds: baseComp.origin.bounds } }] }),
    pathOver({ ...basePath, pathComponents: [{ ...baseComp, origin: { type: 'rect', bounds: { ...baseComp.origin.bounds, right: R + 1 } } }] }),
    pathOver({ ...basePath, pathComponents: [null] }),
    { layer: { strokeStyle: null } },
    strokeOver({ strokeEnabled: false }),
    strokeOver({ fillEnabled: true }),
    strokeOver({ strokeStyleLineAlignment: 'strokeStyleAlignCenter' }),
    strokeOver({ strokeStyleLineCapType: 'strokeStyleRoundCap' }),
    strokeOver({ strokeStyleLineJoinType: 'strokeStyleRoundJoin' }),
    strokeOver({ strokeStyleBlendMode: 'overlay' }),
    strokeOver({ strokeStyleScaleLock: true }),
    strokeOver({ strokeStyleStrokeAdjust: true }),
    strokeOver({ strokeStyleLineDashOffset: { value: 1, units: 'pointsUnit' } }),
    strokeOver({ strokeStyleLineDashOffset: { value: 0, units: 'pixelsUnit' } }),
    strokeOver({ strokeStyleLineDashOffset: null }),
    strokeOver({ strokeStyleLineWidth: 0 }),
    strokeOver({ strokeStyleLineWidth: Number.NaN }),
    strokeOver({ strokeStyleLineDashSet: null }),
    strokeOver({ strokeStyleLineDashSet: [4] }),
    strokeOver({ strokeStyleLineDashSet: [4, 2, 1] }),
    strokeOver({ strokeStyleLineDashSet: [4, 0] }),
    strokeOver({ strokeStyleLineDashSet: [4, -2] }),
    strokeOver({ strokeStyleOpacity: { value: 0, units: 'percentUnit' } }),
    strokeOver({ strokeStyleOpacity: { value: 101, units: 'percentUnit' } }),
    strokeOver({ strokeStyleOpacity: { value: 100, units: 'pixelUnit' } }),
    strokeOver({ strokeStyleContent: null }),
    strokeOver({ strokeStyleContent: { color: { red: 147, green: 253, blue: 249 }, extra: 1 } }),
    strokeOver({ strokeStyleContent: { color: { red: 300, green: 0, blue: 0 } } }),
    strokeOver({ strokeStyleContent: { color: null } }),
    { layer: { blendOptions: { fillOpacity: { value: 60, units: 'percentUnit' }, extra: 1 } } },
    { layer: { blendOptions: { fillOpacity: { value: 101, units: 'percentUnit' } } } },
    { layer: { blendOptions: { fillOpacity: { value: 60, units: 'bad' } } } },
    { layer: { blendOptions: [] } },
    { layer: { blendOptions: { fillOpacity: null } } },
  ];
  for (const [indexCase, over] of rejected.entries()) {
    assert.deepEqual(compilePsDashedBorders(rawDocument(over)), [], `rejected case ${indexCase}`);
  }
  // Opaque width-1 dashed stroke and omitted blendOptions are allowed.
  const opaque = rawDocument({
    layer: {
      width: 116,
      height: 66,
      _orgBounds: { left: 100, top: 200, right: 216, bottom: 266 },
      blendOptions: undefined,
      path: {
        bounds: { left: 100, top: 200, right: 216, bottom: 266 },
        pathComponents: [{ ...baseComp, subpathListKey: [{ ...baseSub, points: [baseSub.points[0], { anchor: { x: 216, y: 200 } }, { anchor: { x: 216, y: 266 } }, { anchor: { x: 100, y: 266 } }] }], origin: { type: 'rect', bounds: { left: 100, top: 200, right: 216, bottom: 266 } } }],
      },
      strokeStyle: { ...makeLayer().strokeStyle, strokeStyleLineWidth: 1, strokeStyleContent: { color: { red: 3.00385, green: 147.002, blue: 139.002 } } },
    },
  });
  assert.deepEqual(compilePsDashedBorders(opaque)[0].evidence, {
    frame: { x: 100, y: 200, width: 116, height: 66 },
    lineWidth: 1,
    dash: [4, 2],
    color: [3, 147, 139],
    alpha: 1,
  });
  const duplicate = rawDocument();
  duplicate.board.layers.push(makeLayer({ id: 9001 }));
  assert.deepEqual(compilePsDashedBorders(duplicate), []);
});

const directFixture = (over = {}) => {
  const node = { type: 'lanhublock', layerId: 9001, ...over.node };
  const rendered = {
    type: 'block',
    style: {
      boxSizing: 'border-box',
      width: 234,
      height: 110,
      border: '2px dashed rgba(148,253,249,1)',
      ...over.style,
    },
    children: [],
    ...over.rendered,
  };
  const index = over.index ?? { 'dashedBorder:9001': structuredClone(evidence) };
  return { node, rendered, index };
};

test('PS dashed rectangle becomes an exact inside SVG stroke background', () => {
  const fixture = directFixture();
  applyPsDashedBorder(fixture.node, fixture.rendered, fixture.index);
  const style = fixture.rendered.style;
  assert.equal(style.border, '2px solid transparent');
  assert.equal(style.backgroundSize, '100% 100%');
  assert.equal(style.backgroundRepeat, 'no-repeat');
  assert.equal(style.backgroundOrigin, 'border-box');
  assert.equal(style.backgroundClip, 'border-box');
  assert.equal(style.width, 234);
  assert.equal(style.height, 110);
  assert.equal(style.boxSizing, 'border-box');
  const prefix = 'url("data:image/svg+xml,';
  assert.ok(style.backgroundImage.startsWith(prefix));
  assert.ok(style.backgroundImage.endsWith('")'));
  const encoded = style.backgroundImage.slice(prefix.length, -2);
  assert.equal(/[()]/.test(encoded), false);
  const svg = decodeURIComponent(encoded);
  assert.equal(
    svg,
    '<svg xmlns="http://www.w3.org/2000/svg" width="234" height="110" viewBox="0 0 234 110"><path d="M234 110 H0 V0 H234 Z" fill="none" stroke="rgb(148,253,249)" stroke-opacity="0.6" stroke-width="4" stroke-dasharray="8 4"/></svg>'
  );
  // Opaque width-1 card keeps integer channels/scaled dash.
  const opaque = directFixture({
    style: { width: 116, height: 66, border: '1px dashed rgba(3,147,139,1)' },
    index: { 'dashedBorder:9001': { ...evidence, frame: { x: 100, y: 200, width: 116, height: 66 }, lineWidth: 1, dash: [4, 2], color: [3, 147, 139], alpha: 1 } },
  });
  applyPsDashedBorder(opaque.node, opaque.rendered, opaque.index);
  assert.equal(opaque.rendered.style.border, '1px solid transparent');
  assert.ok(decodeURIComponent(opaque.rendered.style.backgroundImage).includes('stroke="rgb(3,147,139)" stroke-opacity="1" stroke-width="2" stroke-dasharray="4 2"'));
});

test('thin PS dashed lines drop the transparent border placeholder instead of inflating the box to border height', () => {
  const thin = directFixture({
    style: { width: 898, height: 2, border: '2px dashed rgba(254,0,0,1)' },
    index: { 'dashedBorder:9001': {
      ...evidence, frame: { x: 100, y: 200, width: 898, height: 2 }, lineWidth: 2, dash: [4, 4], color: [254, 0, 0], alpha: 1,
    } },
  });
  applyPsDashedBorder(thin.node, thin.rendered, thin.index);
  assert.equal(thin.rendered.style.border, '0px solid transparent');
  assert.equal(thin.rendered.style.width, 898);
  assert.equal(thin.rendered.style.height, 2);
  assert.match(decodeURIComponent(thin.rendered.style.backgroundImage), /stroke-width="4" stroke-dasharray="8 8"/);

  // Boundary: a 4px-high box can still host 2px top+bottom transparent borders.
  const boundary = directFixture({
    style: { width: 4, height: 4, border: '2px dashed rgba(254,0,0,1)' },
    index: { 'dashedBorder:9001': {
      ...evidence, frame: { x: 100, y: 200, width: 4, height: 4 }, lineWidth: 2, dash: [4, 4], color: [254, 0, 0], alpha: 1,
    } },
  });
  applyPsDashedBorder(boundary.node, boundary.rendered, boundary.index);
  assert.equal(boundary.rendered.style.border, '2px solid transparent');
});

test('PS dashed border conversion rejects unproven nodes, layouts, paints and malformed facts', () => {
  const cases = [
    ['missing fact', (f) => (f.index = {})],
    ['wrong layer', (f) => (f.index = { 'dashedBorder:999': evidence })],
    ['layerId missing', (f) => delete f.node.layerId],
    ['text node', (f) => (f.rendered.type = 'text')],
    ['converted node', (f) => (f.rendered.convertedFrom = ['x'])],
    ['loop', (f) => (f.node.loopType = true)],
    ['condition', (f) => (f.node.condition = 'item.show')],
    ['styleObj', (f) => (f.node.styleObj = { border: 'x' })],
    ['props styleObj', (f) => (f.node.props = { styleObj: { border: 'x' } })],
    ['content box', (f) => (f.rendered.style.boxSizing = 'content-box')],
    ['opacity', (f) => (f.rendered.style.opacity = 0.5)],
    ['background', (f) => (f.rendered.style.background = 'red')],
    ['backgroundColor', (f) => (f.rendered.style.backgroundColor = 'red')],
    ['backgroundImage', (f) => (f.rendered.style.backgroundImage = 'none')],
    ['boxShadow', (f) => (f.rendered.style.boxShadow = 'none')],
    ['outline', (f) => (f.rendered.style.outline = '0')],
    ['transform', (f) => (f.rendered.style.transform = 'translateX(1px)')],
    ['filter', (f) => (f.rendered.style.filter = 'blur(1px)')],
    ['backdropFilter', (f) => (f.rendered.style.backdropFilter = 'blur(1px)')],
    ['clipPath', (f) => (f.rendered.style.clipPath = 'none')],
    ['mask', (f) => (f.rendered.style.mask = 'none')],
    ['mixBlendMode', (f) => (f.rendered.style.mixBlendMode = 'screen')],
    ['borderTop', (f) => (f.rendered.style.borderTop = '1px solid red')],
    ['borderWidth', (f) => (f.rendered.style.borderWidth = 2)],
    ['borderRadius', (f) => (f.rendered.style.borderRadius = 4)],
    ['border missing', (f) => delete f.rendered.style.border],
    ['border solid', (f) => (f.rendered.style.border = '2px solid rgba(148,253,249,1)')],
    ['border dotted', (f) => (f.rendered.style.border = '2px dotted rgba(148,253,249,1)')],
    ['thickness mismatch', (f) => (f.rendered.style.border = '1px dashed rgba(148,253,249,1)')],
    ['color mismatch', (f) => (f.rendered.style.border = '2px dashed rgba(149,253,249,1)')],
    ['color malformed', (f) => (f.rendered.style.border = '2px dashed rgba(148,253,249,a)')],
    ['width mismatch', (f) => (f.rendered.style.width = 235)],
    ['width missing', (f) => delete f.rendered.style.width],
    ['width percent', (f) => (f.rendered.style.width = '50%')],
    ['height mismatch', (f) => (f.rendered.style.height = 109)],
    ['height missing', (f) => delete f.rendered.style.height],
    ['height auto', (f) => (f.rendered.style.height = 'auto')],
    ['fact bad lineWidth', (f) => (f.index['dashedBorder:9001'].lineWidth = 0)],
    ['fact bad dash odd', (f) => (f.index['dashedBorder:9001'].dash = [4])],
    ['fact bad dash empty', (f) => (f.index['dashedBorder:9001'].dash = [])],
    ['fact bad dash value', (f) => (f.index['dashedBorder:9001'].dash = [4, -2])],
    ['fact bad color', (f) => (f.index['dashedBorder:9001'].color = [300, 0, 0])],
    ['fact bad alpha', (f) => (f.index['dashedBorder:9001'].alpha = 0)],
    ['fact bad alpha high', (f) => (f.index['dashedBorder:9001'].alpha = 1.5)],
    ['fact bad frame', (f) => (f.index['dashedBorder:9001'].frame.width = 0)],
  ];
  for (const [name, mutate] of cases) {
    const fixture = directFixture();
    mutate(fixture);
    const before = JSON.stringify(fixture.rendered);
    applyPsDashedBorder(fixture.node, fixture.rendered, fixture.index);
    assert.equal(JSON.stringify(fixture.rendered), before, name);
  }
});

const schemaDocument = (over = {}) => {
  const style = {
    zIndex: 5,
    position: 'absolute',
    left: 23,
    top: 549,
    width: 234,
    height: 110,
    border: '2px dashed rgba(148,253,249,1)',
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    ...over.style,
  };
  return {
    type: 'lanhublock',
    props: { style: { display: 'flex', flexDirection: 'row', width: 1920, height: 1080 } },
    children: [
      {
        type: 'lanhublock',
        id: 'Dashed__rect',
        layerId: 9001,
        rowDims: { left: FRAME.left, top: FRAME.top, width: FRAME.width, height: FRAME.height },
        style,
        props: { style, ...over.props },
        children: [],
        ...over.node,
      },
    ],
  };
};

test('pipeline preserves layout and applies the dashed border SVG only when proven', () => {
  const raw = rawDocument();
  const schema = schemaDocument();
  const rawBefore = JSON.stringify(raw);
  const schemaBefore = JSON.stringify(schema);
  const output = buildTreeData(schema, normalizeImageData(raw), { layerDataIndex: buildLayerDataIndex(raw) })[0].children[0];
  assert.equal(output.type, 'block');
  assert.equal(output.style.border, '2px solid transparent');
  assert.equal(output.style.width, 234);
  assert.equal(output.style.height, 110);
  assert.ok(decodeURIComponent(output.style.backgroundImage).includes('stroke-dasharray="8 4"'));
  assert.equal(JSON.stringify(raw), rawBefore);
  assert.equal(JSON.stringify(schema), schemaBefore);
  const rejected = [
    ['schema color mismatch', { style: { border: '2px dashed rgba(1,2,3,1)' }, props: { style: { border: '2px dashed rgba(1,2,3,1)' } } }],
    ['schema width mismatch', { style: { width: 233 }, props: { style: { width: 233, height: 110, border: '2px dashed rgba(148,253,249,1)', boxSizing: 'border-box' } } }],
    ['schema background conflict', { style: { backgroundColor: 'rgba(0,0,0,1)' } }],
    ['schema borderRadius', { style: { borderRadius: 4 } }],
  ];
  for (const [name, over] of rejected) {
    const node = buildTreeData(schemaDocument(over), normalizeImageData(raw), { layerDataIndex: buildLayerDataIndex(raw) })[0].children[0];
    assert.equal(node.style.border, over.style?.border ?? '2px dashed rgba(148,253,249,1)', name);
    assert.equal(node.style.backgroundImage, undefined, name);
  }
});
