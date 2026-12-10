const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const fixture = () => {
  const frame = { x: 107, y: 9, width: 22, height: 28 };
  const layer = { id: 'counter', parentID: 'row', type: 'text', textBehaviour: 0,
    layerOriginFrame: frame, ddsOriginFrame: frame,
    font: { content: '1/6', size: 14, line: 28, styles: [{ content: '1/6', size: '14',
      minimumLineHeight: 28, maximumLineHeight: 28 }] } };
  const schema = { type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'row', width: 285 } }, children: [
    { type: 'lanhutext', layerId: 'counter', rowDims: { left: 107, top: 9, width: 22, height: 28 },
      style: { fontSize: 14, lineHeight: 28 }, data: { value: '1/6' }, props: { lines: 1, text: '1/6',
        style: { width: 22, height: 28, fontSize: 14, lineHeight: 28, overflowWrap: 'break-word' } } }
  ] };
  return { layer, schema, parent: { id: 'row', type: 'layer-group' } };
};
const parse = ({ layer, schema, parent, extra = [] }) => buildTreeData(schema, null,
  { layerDataIndex: buildLayerDataIndex({ info: [parent, layer, ...extra] }) })[0].children[0];

test('source auto-width text with one fixed line preserves the complete counter without wrapping', () => {
  const f = fixture(), before = JSON.stringify(f), node = parse(f);
  assert.equal(node.style.whiteSpace, 'nowrap');
  assert.equal(node.text, '1/6');
  assert.equal(node.style.width, 22);
  assert.equal(node.style.height, 28);
  assert.equal(node.style.lineHeight, 28);
  assert.equal(node.style.overflowWrap, 'break-word');
  assert.equal(node.style.flexShrink, undefined);
  assert.equal(JSON.stringify(f), before);
});

test('single-line restoration requires unique source text, auto-width and exact fixed-line geometry', () => {
  for (const change of [
    f => { f.layer.textBehaviour = 1; },
    f => { delete f.layer.font.styles[0].minimumLineHeight; },
    f => { f.layer.font.styles[0].maximumLineHeight = 56; },
    f => { f.layer.font.styles[0].content = '1/7'; },
    f => { f.layer.font.styles.push({ ...f.layer.font.styles[0], content: '' }); },
    f => { f.layer.ddsOriginFrame = { ...f.layer.ddsOriginFrame, width: 21 }; },
    f => { f.layer.font.line = 14; },
    f => { f.layer.font.size = 12; },
    f => { f.extra = [{ ...f.layer }]; },
    f => { f.layer.id = 'other'; },
    f => { f.schema.children[0].rowDims.width = 21; },
    f => { f.schema.children[0].props.style.width = 21; },
    f => { f.schema.children[0].props.style.lineHeight = 14; },
    f => { f.schema.children[0].props.lines = 2; },
    f => { f.schema.children[0].data.value = '1/7'; },
    f => { f.schema.children[0].data.value = '1/<br>6'; },
    f => { f.schema.children[0].data.value = 'item.counter'; },
    f => { f.schema.children[0].styleObj = { color: 'red' }; },
    f => { f.schema.children[0].props.styleObj = { width: 24 }; },
    f => { f.schema.props.style.flexDirection = 'column'; }
  ]) {
    const f = fixture(); change(f);
    assert.equal(parse(f).style.whiteSpace, undefined);
  }
  for (const whiteSpace of ['normal', 'pre-wrap', 'nowrap']) {
    const f = fixture(); f.schema.children[0].props.style.whiteSpace = whiteSpace;
    assert.equal(parse(f).style.whiteSpace, whiteSpace);
  }
});
