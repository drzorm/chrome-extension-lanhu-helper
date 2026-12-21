const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const sourceLayer = (over = {}) => ({
  id: 1224,
  type: 'textLayer',
  _orgBounds: { top: 2688, left: 2196, bottom: 2720, right: 2483 },
  left: 2196,
  top: 385,
  width: 287,
  height: 32,
  textInfo: { text: '请输入姓名或者电话' },
  blendOptions: { opacity: { value: 60, units: 'percentUnit' } },
  ...over,
});

const schemaNode = (over = {}) => ({
  type: 'lanhutext',
  layerId: 1224,
  rowDims: { left: 2196, top: 385, width: 287, height: 32 },
  data: { value: '请输入姓名或者电话' },
  props: {
    text: '请输入姓名或者电话',
    style: {
      width: 287,
      height: 32,
      color: 'rgba(59,105,163,1)',
      fontSize: 32,
      lineHeight: 32,
      whiteSpace: 'nowrap',
    },
  },
  ...over,
});

const build = (schema, layers) =>
  buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

test('PS text layer opacity applies to opaque plain text and keeps frame/text/color intact', () => {
  const layer = sourceLayer();
  const schema = schemaNode();
  const before = JSON.stringify({ layer, schema });
  const index = buildLayerDataIndex({ info: [layer] });
  assert.deepEqual(index.textEffects[0].layerBounds, { left: 2196, top: 385, right: 2483, bottom: 417 });
  assert.equal(index.textEffects[0].opacity, 0.6);
  const node = buildTreeData(schema, null, { layerDataIndex: index })[0];
  assert.equal(node.style.opacity, 0.6);
  assert.equal(node.style.color, 'rgba(59,105,163,1)');
  assert.deepEqual(node.bounds, { left: 2196, top: 385, width: 287, height: 32 });
  assert.equal(node.text, '请输入姓名或者电话');
  assert.equal(JSON.stringify({ layer, schema }), before);
});

test('PS text layer opacity rejects malformed, mismatched, ambiguous and non-plain cases', () => {
  for (const blendOptions of [
    { opacity: { value: 100, units: 'percentUnit' } },
    { opacity: { value: 60, units: 'ratio' } },
    { opacity: null },
    undefined,
  ]) {
    const node = build(schemaNode(), [sourceLayer({ blendOptions })]);
    assert.equal(node.style.opacity, undefined, JSON.stringify(blendOptions));
  }
  for (const [schema, layer] of [
    [schemaNode(), sourceLayer({ top: 386 })],
    [schemaNode(), sourceLayer({ textInfo: { text: '另一个文案' } })],
    [schemaNode({ styleObj: { color: 'item.c' } }), sourceLayer()],
    [schemaNode({ loopType: true }), sourceLayer()],
    [schemaNode({ props: { ...schemaNode().props, style: { ...schemaNode().props.style, opacity: 0.4 } } }), sourceLayer()],
    [schemaNode({ props: { ...schemaNode().props, style: { ...schemaNode().props.style, color: 'rgba(59,105,163,0.7)' } } }), sourceLayer()],
    [schemaNode({ props: { ...schemaNode().props, style: { ...schemaNode().props.style, WebkitBackgroundClip: 'text' } } }), sourceLayer()],
    [schemaNode({ props: { ...schemaNode().props, style: { ...schemaNode().props.style, backgroundImage: 'linear-gradient(black, white)' } } }), sourceLayer()],
  ]) {
    const node = build(schema, [layer]);
    assert.equal(node.style.opacity, schema.props.style.opacity, JSON.stringify({ schema: schema.props.style, layer: layer.top }));
  }
  const ambiguous = build(schemaNode(), [
    sourceLayer(),
    sourceLayer({ id: 1225, blendOptions: { opacity: { value: 80, units: 'percentUnit' } } }),
  ]);
  assert.equal(ambiguous.style.opacity, undefined);
  const duplicate = build(schemaNode(), [sourceLayer(), sourceLayer({ id: 1225 })]);
  assert.equal(duplicate.style.opacity, 0.6);
});

test('PS text layer opacity multiplies an applied ancestor group opacity once', () => {
  const layer = sourceLayer({
    id: 'placeholder',
    parentID: 'group',
    textInfo: { text: '请输入姓名或者电话' },
    font: { content: '请输入姓名或者电话' },
  });
  const schema = schemaNode({ layerId: 'placeholder' });
  const index = buildLayerDataIndex({ info: [{ id: 'group', opacity: 50 }, layer] });
  const node = buildTreeData(schema, null, { layerDataIndex: index })[0];
  assert.equal(node.style.opacity, 0.3);
});
