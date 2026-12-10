const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const fixture = () => {
  const frame = (x, width, y = 499, height = 220) => ({ x, y, width, height });
  const group = (id, parentID, x, width, y, height) => ({ id, parentID, type: 'layer-group',
    layerOriginFrame: frame(x, width, y, height), ddsOriginFrame: frame(x, width, y, height) });
  const first = { id: 'first-bg', parentID: 'first', type: 'shape', ddsType: 'rectangle',
    layerOriginFrame: frame(16, 280), ddsOriginFrame: frame(16, 280) };
  const second = { ...first, id: 'second-bg', parentID: 'second', layerOriginFrame: frame(308, 280), ddsOriginFrame: frame(308, 67) };
  const bar = { id: 'bar', parentID: 'title', type: 'shape', ddsType: 'rectangle',
    layerOriginFrame: frame(324, 3, 520, 12), ddsOriginFrame: frame(324, 3, 520, 12) };
  const text = { id: 'text', parentID: 'title', type: 'text',
    layerOriginFrame: frame(335, 74, 515, 22), ddsOriginFrame: frame(335, 74, 515, 22) };
  const progress = { id: 'progress', parentID: 'second', type: 'shape', ddsType: 'rectangle',
    layerOriginFrame: frame(324, 143, 583, 10), ddsOriginFrame: frame(324, 51, 583, 10) };
  const data = { ArtboardID: 'board', info: [
    { id: 'board', ddsType: 'artboard-group', left: 0, top: 0, width: 375, height: 1557 },
    group('strip', 'board', 16, 1448), group('first', 'strip', 16, 280), first,
    group('second', 'strip', 308, 280), second, group('title', 'second', 324, 85, 515, 22), bar, text, progress
  ] };
  const box = (f) => ({ left: f.x, top: f.y, width: f.width, height: f.height });
  const schema = { type: 'lanhublock', rowDims: { left: 16, top: 499, width: 359, height: 220 },
    props: { style: { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', width: 359 } }, children: [
      { type: 'lanhublock', layerId: first.id, rowDims: box(first.ddsOriginFrame),
        props: { style: { display: 'flex', flexDirection: 'column', padding: '16px 16px 22px 16px' } }, children: [] },
      { type: 'lanhublock', layerId: second.id, rowDims: box(second.ddsOriginFrame),
        props: { style: { display: 'flex', flexDirection: 'column', padding: '16px 0 22px 16px' } }, children: [
          { type: 'lanhublock', layerId: 'synthetic-title', rowDims: { left: 324, top: 515, width: 51, height: 22 },
            props: { style: { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', width: 51 } }, children: [
              { type: 'lanhublock', layerId: 'bar', rowDims: box(bar.ddsOriginFrame), props: { style: { width: 3, height: 12 } } },
              { type: 'lanhutext', layerId: 'text', data: { value: '城关库房2' }, rowDims: { left: 335, top: 515, width: 40, height: 22 },
                props: { style: { whiteSpace: 'nowrap', fontSize: 16 } } }
            ] },
          { type: 'lanhutext', data: { value: '工业索类火工品' }, props: { style: { whiteSpace: 'nowrap' } } },
          { type: 'lanhublock', layerId: 'progress', rowDims: box(progress.ddsOriginFrame),
            props: { style: { width: 51, height: 10, borderRadius: '20px', backgroundColor: 'green' } } }
        ] }
    ] };
  return { data, schema, first, second, text };
};
const render = f => buildTreeData(f.schema, null, { layerDataIndex: buildLayerDataIndex(f.data) })[0];

test('source-proven artboard-cut card row keeps the visible fragment, source gap, title and original text', () => {
  const f = fixture();
  const before = JSON.stringify(f);
  const node = render(f);
  assert.equal(node.children[0].style.width, 280);
  assert.equal(node.children[0].style.flexShrink, 0);
  assert.equal(node.children[1].style.width, 67);
  assert.equal(node.children[1].style.flexShrink, 0);
  assert.equal(node.children[1].style.overflow, 'hidden');
  assert.equal(node.children[1].children[0].style.width, 85);
  assert.equal(node.children[1].children[0].children[0].style.flexShrink, 0);
  assert.equal(node.children[1].children[0].children[1].text, '城关库房2');
  assert.equal(node.children[1].children[1].text, '工业索类火工品');
  assert.equal(node.children[1].children[2].style.width, 143);
  assert.equal(node.children[1].children[2].style.flexShrink, 0);
  assert.equal(node.style.width, 359);
  assert.equal(JSON.stringify(f), before);
});

test('clipped row recovery rejects unproven crop, identities, dynamic or conflicting layout', () => {
  for (const change of [
    f => { f.second.ddsOriginFrame.width--; },
    f => { f.second.layerOriginFrame.width = 67; },
    f => { f.data.info.push({ ...f.second }); },
    f => { f.schema.children[1].props.style.width = 67; },
    f => { f.schema.props.style.flexWrap = 'wrap'; },
    f => { f.schema.props.style.direction = 'rtl'; },
    f => { f.schema.children[1].children[0].children[1].condition = 'item.active'; },
    f => { f.schema.children[1].props.styleObj = { width: 'item.width' }; },
    f => { f.data.info.find(n => n.id === 'title').rotation = 1; },
    f => { f.schema.children[1].children[0].props.style.width = 50; }
  ]) {
    const f = fixture(); change(f);
    const node = render(f);
    assert.notEqual(node.children[0].style.width, 280, change.toString());
    assert.equal(node.children[1].style.overflow, undefined, change.toString());
  }
});
