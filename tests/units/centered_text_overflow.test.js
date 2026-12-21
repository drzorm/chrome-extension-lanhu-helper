const test = require('node:test');
const assert = require('node:assert/strict');
const { compileCenteredTextOverflows } = require('../../src/core/source/centered-text-overflow.mts');
const { applyCenteredTextOverflow } = require('../../src/core/conversion/rules/typography/centered-text-overflow.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');

const FRAME = { left: 100, top: 200, width: 28, height: 16 };
const TEXT = '（台）';
const makeLayer = (over = {}) => ({
  id: 9001,
  type: 'textLayer',
  name: TEXT,
  visible: true,
  clipped: false,
  left: FRAME.left,
  top: FRAME.top,
  width: FRAME.width,
  height: FRAME.height,
  _orgBounds: { left: FRAME.left, top: FRAME.top, right: FRAME.left + FRAME.width, bottom: FRAME.top + FRAME.height },
  textInfo: {
    text: TEXT,
    justification: 'center',
    size: 16,
    fontPostScriptName: 'MicrosoftYaHei',
    tracking: null,
    horizontalScale: null,
    verticalScale: null,
    bounds: { left: -25.741, top: -14.7, right: 25.741, bottom: 4.38 },
    boundingBox: { left: -16, top: -14, right: 13, bottom: 3 },
    textShape: [{ orientation: 'horizontal', rowCount: 1, columnCount: 1 }],
  },
  ...over,
});
const rawDocument = (over = {}) => {
  const layer = makeLayer(over.layer);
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
  return { board, info: [layer, { ...layer }] };
};
const evidence = {
  frame: { x: 100, y: 200, width: 28, height: 16 },
  textWidth: 51.482,
  fontSize: 16,
  text: TEXT,
  inkShiftX: 1.5,
};

test('canonical board publishes centered overflow text facts for proven text layers', () => {
  const data = rawDocument();
  const before = JSON.stringify(data);
  const sources = compileCenteredTextOverflows(data);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].layerId, 9001);
  assert.deepEqual(sources[0].evidence, evidence);
  assert.equal(JSON.stringify(data), before);
  const index = buildLayerDataIndex(data);
  assert.deepEqual(index['centeredTextOverflow:9001'], evidence);
  const rejected = [
    { layer: { type: 'shapeLayer' } },
    { layer: { visible: false } },
    { layer: { isVisible: false } },
    { layer: { clipped: true } },
    { layer: { left: Number.NaN } },
    { layer: { top: undefined } },
    { layer: { width: 0 } },
    { layer: { height: -1 } },
    { layer: { _orgBounds: null } },
    { layer: { _orgBounds: { left: 101, top: 200, right: 129, bottom: 216 } } },
    { layer: { _orgBounds: { left: 100, top: 200, right: 100, bottom: 216 } } },
    { layer: { textInfo: null } },
    { layer: { textInfo: { ...makeLayer().textInfo, justification: 'left' } } },
    { layer: { textInfo: { ...makeLayer().textInfo, text: '' } } },
    { layer: { textInfo: { ...makeLayer().textInfo, text: '（台）\n' } } },
    { layer: { textInfo: { ...makeLayer().textInfo, text: 42 } } },
    { layer: { textInfo: { ...makeLayer().textInfo, size: 0 } } },
    { layer: { textInfo: { ...makeLayer().textInfo, size: Number.NaN } } },
    { layer: { textInfo: { ...makeLayer().textInfo, tracking: 1 } } },
    { layer: { textInfo: { ...makeLayer().textInfo, letterSpacing: 1 } } },
    { layer: { textInfo: { ...makeLayer().textInfo, horizontalScale: 2 } } },
    { layer: { textInfo: { ...makeLayer().textInfo, verticalScale: 0.5 } } },
    { layer: { textInfo: { ...makeLayer().textInfo, bounds: null } } },
    { layer: { textInfo: { ...makeLayer().textInfo, bounds: { left: 0, right: 0 } } } },
    { layer: { textInfo: { ...makeLayer().textInfo, bounds: { left: -15.3, right: 15.3 } } } },
    { layer: { textInfo: { ...makeLayer().textInfo, bounds: { left: -25.741, right: 24.741 } } } },
    { layer: { textInfo: { ...makeLayer().textInfo, boundingBox: null } } },
    { layer: { textInfo: { ...makeLayer().textInfo, boundingBox: { left: -15, right: Number.NaN } } } },
    { layer: { textInfo: { ...makeLayer().textInfo, boundingBox: { left: 13, right: -15 } } } },
    { layer: { textInfo: { ...makeLayer().textInfo, boundingBox: { left: -30, right: 13 } } } },
    { layer: { textInfo: { ...makeLayer().textInfo, boundingBox: { left: -15, right: 30 } } } },
    { layer: { textInfo: { ...makeLayer().textInfo, textShape: null } } },
    { layer: { textInfo: { ...makeLayer().textInfo, textShape: [] } } },
    { layer: { textInfo: { ...makeLayer().textInfo, textShape: [{ orientation: 'horizontal', rowCount: 1, columnCount: 1 }, { orientation: 'horizontal', rowCount: 1, columnCount: 1 }] } } },
    { layer: { textInfo: { ...makeLayer().textInfo, textShape: [{ orientation: 'horizontal', rowCount: 2, columnCount: 1 }] } } },
    { layer: { textInfo: { ...makeLayer().textInfo, textShape: [{ orientation: 'horizontal', rowCount: 1, columnCount: 2 }] } } },
    { layer: { textInfo: { ...makeLayer().textInfo, textShape: [{ orientation: 'vertical', rowCount: 1, columnCount: 1 }] } } },
  ];
  for (const [indexCase, over] of rejected.entries()) {
    assert.deepEqual(compileCenteredTextOverflows(rawDocument(over)), [], `rejected case ${indexCase}`);
  }
  const duplicate = rawDocument();
  duplicate.board.layers.push(makeLayer({ id: 9001 }));
  assert.deepEqual(compileCenteredTextOverflows(duplicate), []);
});

const schemaDocument = (over = {}) => {
  const style = {
    zIndex: 5,
    position: 'static',
    width: 28,
    height: 16,
    color: 'rgba(250,177,11,1)',
    fontSize: 16,
    fontFamily: 'MicrosoftYaHei',
    fontWeight: 'normal',
    textAlign: 'center',
    whiteSpace: 'nowrap',
    lineHeight: 16,
    margin: '2px 0 0 10px',
    ...over.style,
  };
  return {
    type: 'lanhublock',
    props: { style: { display: 'flex', flexDirection: 'row', width: 200, height: 24, ...over.parentStyle } },
    children: [
      {
        type: 'lanhutext',
        id: 'Text__unit',
        layerId: 9001,
        rowDims: { left: FRAME.left, top: FRAME.top, width: FRAME.width, height: FRAME.height, ...over.rowDims },
        style,
        props: { text: TEXT, style, ...over.props },
        data: { value: TEXT },
        children: [],
        ...over.node,
      },
    ],
  };
};
const render = (over = {}) => {
  const raw = rawDocument(over.raw || {});
  const schema = schemaDocument(over);
  return buildTreeData(schema, normalizeImageData(raw), { layerDataIndex: buildLayerDataIndex(raw) })[0].children[0];
};

test('centered overflow conversion centers the text inside the unchanged box', () => {
  const node = render();
  assert.equal(node.type, 'text');
  assert.equal(node.text, TEXT);
  assert.equal(node.style.display, 'flex');
  assert.equal(node.style.justifyContent, 'center');
  assert.equal(node.style.paddingLeft, 3);
  assert.equal(node.style.paddingRight, undefined);
  assert.equal(node.style.width, 28);
  assert.equal(node.style.height, 16);
  assert.equal(node.style.margin, '2px 0 0 10px');
  assert.equal(node.style.zIndex, 5);
  assert.equal(node.style.lineHeight, 16);
  assert.equal(node.style.fontSize, 16);
  assert.equal(node.style.fontFamily, 'Microsoft YaHei');
  assert.equal(node.style.textAlign, 'center');
  assert.equal(node.style.whiteSpace, 'nowrap');
  assert.deepEqual(node.children, []);
});

const directFixture = (over = {}) => {
  const node = { type: 'lanhutext', layerId: 9001, ...over.node };
  const rendered = {
    type: 'text',
    text: TEXT,
    style: {
      display: 'inline',
      whiteSpace: 'nowrap',
      textAlign: 'center',
      width: 28,
      height: 16,
      boxSizing: 'border-box',
      color: 'rgba(250,177,11,1)',
      ...over.style,
    },
    children: [],
    ...over.rendered,
  };
  const index = over.index ?? { 'centeredTextOverflow:9001': structuredClone(evidence) };
  return { node, rendered, index };
};

test('centered overflow conversion rejects unproven text, boxes, dynamic styles and paint conflicts', () => {
  const cases = [
    ['missing fact', (f) => (f.index = {})],
    ['wrong layer', (f) => (f.index = { 'centeredTextOverflow:999': evidence })],
    ['layerId missing', (f) => delete f.node.layerId],
    ['block type', (f) => (f.rendered.type = 'block')],
    ['children', (f) => (f.rendered.children = [{ type: 'text' }])],
    ['loop', (f) => (f.node.loopType = true)],
    ['condition', (f) => (f.node.condition = 'item.show')],
    ['styleObj', (f) => (f.node.styleObj = { color: 'item.c' })],
    ['props styleObj', (f) => (f.node.props = { styleObj: { color: 'item.c' } })],
    ['text mismatch', (f) => (f.rendered.text = '（人）')],
    ['text missing', (f) => delete f.rendered.text],
    ['whiteSpace normal', (f) => (f.rendered.style.whiteSpace = 'normal')],
    ['textAlign left', (f) => (f.rendered.style.textAlign = 'left')],
    ['display block', (f) => (f.rendered.style.display = 'block')],
    ['gradient background', (f) => (f.rendered.style.backgroundImage = 'linear-gradient(red, blue)')],
    ['gradient clip', (f) => (f.rendered.style.WebkitBackgroundClip = 'text')],
    ['transparent fill', (f) => (f.rendered.style.WebkitTextFillColor = 'transparent')],
    ['transform', (f) => (f.rendered.style.transform = 'rotate(1deg)')],
    ['filter', (f) => (f.rendered.style.filter = 'blur(1px)')],
    ['width mismatch', (f) => (f.rendered.style.width = 29)],
    ['width missing', (f) => delete f.rendered.style.width],
    ['width percent', (f) => (f.rendered.style.width = '50%')],
    ['height mismatch', (f) => (f.rendered.style.height = 17)],
    ['height missing', (f) => delete f.rendered.style.height],
    ['height auto', (f) => (f.rendered.style.height = 'auto')],
    ['malformed ink shift', (f) => (f.index['centeredTextOverflow:9001'].inkShiftX = Number.NaN)],
    ['content box for nonzero shift', (f) => (f.rendered.style.boxSizing = 'content-box')],
    ['existing padding for nonzero shift', (f) => (f.rendered.style.padding = '1px')],
    ['existing paddingLeft for nonzero shift', (f) => (f.rendered.style.paddingLeft = '1px')],
  ];
  for (const [name, mutate] of cases) {
    const fixture = directFixture();
    mutate(fixture);
    const before = JSON.stringify(fixture.rendered);
    applyCenteredTextOverflow(fixture.node, fixture.rendered, fixture.index);
    assert.equal(JSON.stringify(fixture.rendered), before, name);
  }
});

test('centered overflow shift handles asymmetric ink boxes and <=1px padding gate', () => {
  const negative = directFixture({ index: { 'centeredTextOverflow:9001': { ...evidence, inkShiftX: -1.5 } } });
  applyCenteredTextOverflow(negative.node, negative.rendered, negative.index);
  assert.equal(negative.rendered.style.display, 'flex');
  assert.equal(negative.rendered.style.justifyContent, 'center');
  assert.equal(negative.rendered.style.paddingRight, 3);
  assert.equal(negative.rendered.style.paddingLeft, undefined);
  const tiny = directFixture({ index: { 'centeredTextOverflow:9001': { ...evidence, inkShiftX: 0.5 } }, style: { boxSizing: 'content-box' } });
  applyCenteredTextOverflow(tiny.node, tiny.rendered, tiny.index);
  assert.equal(tiny.rendered.style.display, 'flex');
  assert.equal(tiny.rendered.style.justifyContent, 'center');
  assert.equal(tiny.rendered.style.paddingLeft, undefined);
  assert.equal(tiny.rendered.style.paddingRight, undefined);
  const boundary = directFixture({ index: { 'centeredTextOverflow:9001': { ...evidence, inkShiftX: 1 } } });
  applyCenteredTextOverflow(boundary.node, boundary.rendered, boundary.index);
  assert.equal(boundary.rendered.style.display, 'flex');
  assert.equal(boundary.rendered.style.paddingLeft, undefined);
  const keptPadding = directFixture({ index: { 'centeredTextOverflow:9001': { ...evidence, inkShiftX: 0.5 } }, style: { boxSizing: 'content-box', paddingLeft: '1px' } });
  applyCenteredTextOverflow(keptPadding.node, keptPadding.rendered, keptPadding.index);
  assert.equal(keptPadding.rendered.style.display, 'flex');
  assert.equal(keptPadding.rendered.style.justifyContent, 'center');
  assert.equal(keptPadding.rendered.style.paddingLeft, '1px');
  assert.equal(keptPadding.rendered.style.paddingRight, undefined);
});

test('pipeline leaves unproven centered text unchanged and preserves source inputs', () => {
  const raw = rawDocument();
  const schema = schemaDocument();
  const rawBefore = JSON.stringify(raw);
  const schemaBefore = JSON.stringify(schema);
  const output = buildTreeData(schema, normalizeImageData(raw), { layerDataIndex: buildLayerDataIndex(raw) })[0].children[0];
  assert.equal(output.style.display, 'flex');
  assert.equal(output.style.justifyContent, 'center');
  assert.equal(output.style.paddingLeft, 3);
  assert.equal(JSON.stringify(raw), rawBefore);
  assert.equal(JSON.stringify(schema), schemaBefore);
  const rejected = [
    ['left aligned source', { raw: { layer: { textInfo: { ...makeLayer().textInfo, justification: 'left' } } } }],
    ['tiny overflow', { raw: { layer: { textInfo: { ...makeLayer().textInfo, bounds: { left: -15.3, right: 15.3 } } } } }],
    ['schema width mismatch', { style: { width: 29 }, props: { style: { width: 29, height: 16 } } }],
    ['schema text mismatch', { node: { data: { value: '（人）' } }, props: { text: '（人）' } }],
    ['transform conflict', { style: { transform: 'translateX(1px)' } }],
    ['gradient text', { style: { backgroundImage: 'linear-gradient(red, blue)', WebkitBackgroundClip: 'text' } }],
  ];
  for (const [name, over] of rejected) {
    const node = render(over);
    assert.equal(node.style.display, 'inline', name);
    assert.equal(node.style.justifyContent, undefined, name);
    assert.equal(node.style.paddingLeft, undefined, name);
  }
});
