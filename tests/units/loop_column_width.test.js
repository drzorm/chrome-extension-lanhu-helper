const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const text = (value, width) => ({
  type: 'lanhutext',
  data: { value },
  props: {
    style: { width, fontSize: 16, lineHeight: 22, whiteSpace: 'nowrap', display: 'inline' },
  },
  rowDims: { left: 32, top: 212, width: 80, height: 22 },
});

const column = () => ({
  type: 'lanhublock',
  style: { position: 'static', left: 32, top: 212, width: 80, height: 60 },
  rowDims: { left: 32, top: 212, width: 80, height: 60 },
  props: { style: { display: 'flex', flexDirection: 'column' } },
  children: [text('this.item.lanhutext0', 149), text('this.item.lanhutext1', 155)],
});

const row = () => ({
  type: 'lanhublock',
  loopType: true,
  loopData: [
    { lanhutext0: '开始时间：', lanhutext1: '结束时间：' },
    { lanhutext0: '2026-11-18 10:01:12', lanhutext1: '2026-11-18 10:03:40' },
  ],
  style: { width: 235, height: 60, display: 'flex', flexDirection: 'row', justifyContent: 'space-between' },
  props: {
    style: { width: 235, height: 60, display: 'flex', flexDirection: 'row', justifyContent: 'space-between' },
  },
  rowDims: { left: 32, top: 212, width: 235, height: 60 },
  children: [column()],
});

test('restores the template column width only on the first loop instance', () => {
  const schema = row();
  const before = JSON.stringify(schema);
  const [root] = buildTreeData(schema);
  assert.equal(root.children.length, 2);
  assert.equal(root.children[0].style.width, 80);
  assert.equal(root.children[1].style.width, undefined);
  // Generated text widths stay untouched; only the column box is restored.
  assert.deepEqual(root.children[0].children.map((child) => child.style.width), [149, 155]);
  assert.equal(root.children[1].children[0].text, '2026-11-18 10:01:12');
  assert.equal(JSON.stringify(schema), before);
});

test('keeps generated sizing when the source column box is missing or conflicts', () => {
  for (const change of [
    (schema) => { schema.children[0].style.width = 81; },
    (schema) => { delete schema.children[0].style.width; },
    (schema) => { delete schema.children[0].rowDims.width; },
    (schema) => { schema.children[0].rowDims.width = 81; },
    (schema) => { schema.children[0].props.style.width = 80; },
    (schema) => { schema.children[0].props.style.flex = '1'; },
    (schema) => { schema.children[0].props.style.flexShrink = 0; },
    (schema) => { schema.children[0].props.style.minWidth = 60; },
    (schema) => { schema.children[0].props.style.display = 'block'; },
    (schema) => { schema.children[0].props.style.flexDirection = 'row'; },
    (schema) => { schema.props.style.flexDirection = 'column'; },
    (schema) => { schema.props.style.display = 'block'; },
    (schema) => { schema.loopType = false; schema.loopData = []; },
  ]) {
    const schema = row();
    change(schema);
    const [root] = buildTreeData(schema);
    assert.equal(root.children[0].style.width, schema.children[0].props.style.width, change.toString());
  }
});

test('does not copy the template width to a later instance when the child repeats the parent loop array', () => {
  const schema = row();
  schema.children[0].loop = JSON.parse(JSON.stringify(schema.loopData));
  const before = JSON.stringify(schema);
  const [root] = buildTreeData(schema);
  assert.equal(root.children.length, 2);
  assert.equal(root.children[0].style.width, 80);
  assert.equal(root.children[1].style.width, undefined);
  assert.deepEqual(root.children[0].children.map((child) => child.style.width), [149, 155]);
  assert.equal(JSON.stringify(schema), before);
});

test('restores repeated child-loop column width when loopRow proves equal-size cells', () => {
  const schema = row();
  schema.children[0].layerId = 'cell-0';
  schema.children[0].loop = JSON.parse(JSON.stringify(schema.loopData));
  const before = JSON.stringify(schema);
  const cells = Array.from({ length: 2 }, (_, index) => ({
    layerId: `cell-${index}`,
    frame: { x: 24 + index * 117, y: 212, width: 80, height: 60 },
    fill: [248, 248, 248, 1],
    border: null,
  }));
  const [root] = buildTreeData(schema, {}, { layerDataIndex: { 'loopRow:cell-0': { cells } } });
  assert.deepEqual(root.children.map((child) => child.style.width), [80, 80]);
  assert.deepEqual(root.children[0].children.map((child) => child.style.width), [149, 155]);
  assert.equal(JSON.stringify(schema), before);

  const uneven = JSON.parse(JSON.stringify(cells));
  uneven[1].frame.width = 81;
  const [mismatch] = buildTreeData(schema, {}, { layerDataIndex: { 'loopRow:cell-0': { cells: uneven } } });
  assert.deepEqual(mismatch.children.map((child) => child.style.width), [80, undefined]);
  const [short] = buildTreeData(schema, {}, { layerDataIndex: { 'loopRow:cell-0': { cells: cells.slice(0, 1) } } });
  assert.deepEqual(short.children.map((child) => child.style.width), [80, undefined]);
});

test('leaves a normal loop card alone when the generated style already carries the width', () => {
  const schema = row();
  schema.children[0].props.style.width = 80;
  schema.children[0].style.width = 80;
  const [root] = buildTreeData(schema);
  assert.deepEqual(root.children.map((child) => child.style.width), [80, 80]);
});

const nestedButton = () => ({
  type: 'lanhublock',
  style: { position: 'static', left: 276, top: 412, width: 72, height: 34 },
  rowDims: { left: 276, top: 412, width: 72, height: 34 },
  props: { style: { display: 'flex', flexDirection: 'column', padding: '6px 22px' } },
  children: [],
});

const nestedCard = (button = nestedButton()) => ({
  type: 'lanhublock',
  loop: [{}, {}],
  style: { width: 160, height: 34 },
  rowDims: { left: 188, top: 412, width: 160, height: 34 },
  props: { style: { display: 'flex', flexDirection: 'row', justifyContent: 'space-between', width: 160 } },
  children: [button],
});

const nestedCards = (card = nestedCard()) => ({
  type: 'lanhublock',
  loopType: true,
  loopData: [{}, {}],
  props: { style: { display: 'flex', flexDirection: 'column' } },
  children: [card],
});

test('restores fixed column width for every repeated card template with scoped loop data', () => {
  const schema = nestedCards();
  const before = JSON.stringify(schema);
  const [root] = buildTreeData(schema);
  assert.equal(root.children.length, 2);
  assert.deepEqual(root.children.map((card) => card.children[0].style.width), [72, 72]);
  assert.equal(JSON.stringify(schema), before);

  const unscopedCard = nestedCard();
  delete unscopedCard.loop;
  const [plain] = buildTreeData(nestedCards(unscopedCard));
  assert.deepEqual(plain.children.map((card) => card.children[0].style.width), [72, undefined]);

  const conflicting = nestedCard();
  conflicting.children[0].rowDims.width = 73;
  const [mismatch] = buildTreeData(nestedCards(conflicting));
  assert.deepEqual(mismatch.children.map((card) => card.children[0].style.width), [undefined, undefined]);
});

test('does not restore a non-column or non-flex parent template', () => {
  const schema = row();
  schema.children[0].props.style.flexDirection = 'row';
  assert.equal(buildTreeData(schema)[0].children[0].style.width, undefined);

  const parent = row();
  parent.props.style.display = 'block';
  parent.style.display = 'block';
  assert.equal(buildTreeData(parent)[0].children[0].style.width, undefined);
});
