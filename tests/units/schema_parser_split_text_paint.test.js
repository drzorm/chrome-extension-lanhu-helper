const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

// One source text layer split into mixed-font inline runs, not a layout group.
const fixture = () => {
  const frame = { x: 30, y: 40, width: 180, height: 24 };
  const box = { left: 30, top: 40, width: 180, height: 24 };
  const values = ['Complete&nbsp;', '2', '&nbsp;items'];
  const text = { type: 'lanhublock', layerId: 'source-text', rowDims: { ...box },
    style: { zIndex: 129 }, data: { value: values.join('') },
    props: { style: { width: 180, height: 24, fontSize: 0, lineHeight: 24 } },
    children: values.map((value, i) => ({ type: 'lanhutext', layerId: `source-text-${i}`,
      rowDims: { ...box }, style: { zIndex: 'auto' }, data: { value },
      props: { style: { width: 180, height: 24, fontSize: 16, lineHeight: 24,
        fontFamily: i === 1 ? 'DIN' : 'Example', color: '#123456' } }, children: [] })) };
  return { schema: { type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'row' } },
    children: [{ type: 'lanhublock', style: { zIndex: 125 },
      props: { style: { width: 180, height: 24, backgroundColor: '#abcdef' } } }, text] },
  data: { info: [{ id: 'owner', type: 'layer-group' }, { id: 'source-text', parentID: 'owner', type: 'text',
    layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
    font: { content: 'Complete 2 items', styles: values.map(value => ({ content: value.replace(/&nbsp;/g, ' ') })) } }] } };
};
const render = f => buildTreeData(f.schema, null, { layerDataIndex: buildLayerDataIndex(f.data) })[0];

test('a complete source text split into inline runs retains its paint order above a sibling background', () => {
  const f = fixture(), before = JSON.stringify(f);
  const root = render(f);
  assert.equal(root.children[0].style.zIndex, 125);
  assert.equal(root.children[1].style.zIndex, 129);
  assert.deepEqual(root.children[1].children.map(n => n.style.zIndex), [undefined, undefined, undefined]);
  assert.equal(root.children[1].style.fontSize, 0);
  assert.equal(JSON.stringify(f), before);
});

test('DDS whitespace omissions in runs keep the source paint layer and restore only missing separators', () => {
  const f = fixture();
  f.schema.children[1].children[0].data.value = 'Complete';
  f.schema.children[1].children[2].data.value = 'items';
  const before = JSON.stringify(f);
  const root = render(f);
  assert.equal(root.children[1].style.zIndex, 129);
  assert.deepEqual(root.children[1].children.map(n => n.text), ['Complete', '&nbsp;2', '&nbsp;items']);
  assert.equal(JSON.stringify(f), before);
});

test('split-text spacing uses code-point indexes for emoji and supplementary CJK runs', () => {
  for (const [text, values, expected] of [
    ['😀 A', ['😀', 'A'], ['😀', '&nbsp;A']],
    ['A 😀 B', ['A', '😀', 'B'], ['A', '&nbsp;😀', '&nbsp;B']],
    ['𠮷 名 ', ['𠮷', '名'], ['𠮷', '&nbsp;名&nbsp;']],
    [' 😀 A', ['😀', 'A'], ['&nbsp;😀', '&nbsp;A']],
  ]) {
    const f = fixture(), wrapper = f.schema.children[1];
    wrapper.data.value = text;
    f.data.info[1].font.content = text;
    wrapper.children = values.map(value => ({ ...structuredClone(wrapper.children[0]), data: { value } }));
    const before = JSON.stringify(f);
    assert.deepEqual(render(f).children[1].children.map(n => n.text), expected, text);
    assert.equal(JSON.stringify(f), before);
  }
});

test('split-text spacing does not duplicate existing whitespace-only runs', () => {
  for (const [text, values, expected] of [
    ['A B', ['A', '&nbsp;', 'B'], ['A', '&nbsp;', 'B']],
    [' A B ', ['&nbsp;', 'A', '&nbsp;', 'B', '&nbsp;'], ['&nbsp;', 'A', '&nbsp;', 'B', '&nbsp;']],
    ['A B C', ['A', '&nbsp;', '', 'B', 'C'], ['A', '&nbsp;', '', 'B', '&nbsp;C']],
    ['😀 A B', ['😀', '&nbsp;', 'A', 'B'], ['😀', '&nbsp;', 'A', '&nbsp;B']],
  ]) {
    const f = fixture(), wrapper = f.schema.children[1];
    wrapper.data.value = text;
    f.data.info[1].font.content = text;
    wrapper.children = values.map(value => ({ ...structuredClone(wrapper.children[0]), data: { value } }));
    const before = JSON.stringify(f);
    assert.deepEqual(render(f).children[1].children.map(n => n.text), expected, text);
    assert.equal(JSON.stringify(f), before);
  }
});

test('split-text paint proof rejects layout groups, ambiguous identity, incomplete content and independent runs', () => {
  for (const change of [
    f => { f.data.info[1].type = 'layer-group'; },
    f => { f.data.info.push(structuredClone(f.data.info[1])); },
    f => { f.data.info[1].font.content = 'Different'; },
    f => { f.data.info[1].ddsOriginFrame.width++; },
    f => { f.schema.children.push(structuredClone(f.schema.children[1])); },
    f => { f.schema.children[1].data.value = 'Different'; },
    f => { f.schema.children[1].children[0].data.value = 'Different'; },
    f => { f.schema.children[1].children[0].rowDims.width++; },
    f => { f.schema.children[1].props.style.width++; },
    f => { f.schema.children[1].children[0].props.style.position = 'absolute'; },
    f => { f.schema.children[1].children[0].props.style.transform = 'translateX(1px)'; },
    f => { f.schema.children[1].children[0].props.style.zIndex = 3; },
    f => { f.schema.children[1].children[0].condition = 'item.active'; },
    f => { f.schema.children[1].children[0].styleObj = { color: 'item.color' }; },
    f => { f.schema.children[1].children[0].data.value = '<b>Complete</b>'; },
    f => { f.schema.children[1].loopType = true; },
    f => { f.schema.props.style.display = 'block'; }
  ]) {
    const f = fixture(); change(f);
    assert.equal(render(f).children[1].style.zIndex, undefined, change.toString());
  }
});

test('a static text wrapper inside an expanded loop does not acquire inferred paint order', () => {
  const f = fixture();
  f.schema.loopType = true;
  f.schema.loopData = [{}, {}];
  const root = render(f);
  assert.equal(root.children.length, 4);
  assert.equal(root.children[1].style.zIndex, undefined);
  assert.equal(root.children[3].style.zIndex, undefined);
});

test('explicit split-text order wins and absent source proof never guesses a context', () => {
  for (const zIndex of [0, -1, 'auto', 7]) {
    const f = fixture(); f.schema.children[1].props.style.zIndex = zIndex;
    assert.equal(render(f).children[1].style.zIndex, zIndex);
  }
  const f = fixture();
  assert.equal(buildTreeData(f.schema)[0].children[1].style.zIndex, undefined);
});
