const test = require('node:test');
const assert = require('node:assert/strict');
const { createTreeState } = require('../helpers/test-module').treeStateModule();
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');

const loopSchema = () => ({ id: 'root', type: 'lanhublock', loopType: true,
  loop: [{ name: 'A' }, { name: 'B' }], children: [
    { id: 'shared', type: 'lanhublock', children: [
      { id: 'text', type: 'lanhutext', value: 'item.name' }
    ] }
  ] });

test('tree keys are deterministic, unique through nested loops and independent of image parameters', () => {
  const input = loopSchema();
  input.children[0].loopType = true;
  input.children[0].loop = [{ name: 'inner-A' }, { name: 'inner-B' }];
  const state = createTreeState();
  state.replace(buildTreeData(input), 'a');
  assert.equal(state.nodes.size, 7);
  const keys = [...state.nodes.keys()];
  state.replace(buildTreeData(input, {}, { imageScale: 3, imageFormat: 'webp' }), 'a');
  assert.deepEqual([...state.nodes.keys()], keys);
  assert.equal(state.byId.get('text').length, 4);
  for (const key of state.byId.get('text')) assert.equal(state.path(key).length, 3);
});

test('notes survive rebuild without mutating source schema', () => {
  const input = loopSchema();
  const original = JSON.stringify(input);
  const state = createTreeState();
  state.replace(buildTreeData(input), 'a');
  const [first, second] = state.byId.get('text');
  state.describe(second, 'second only');
  state.replace(buildTreeData(input), 'a');
  assert.equal(state.nodes.has(first), true);
  assert.equal(state.nodes.get(second).description, 'second only');
  assert.equal(JSON.stringify(input), original);
  assert.equal(state.describe('missing', 'x'), false);
});

test('different designs reset all edit and view state', () => {
  const state = createTreeState();
  state.replace(buildTreeData(loopSchema()), 'a');
  const key = state.byId.get('text')[0];
  state.describe(key, 'note');
  state.collapsed.add('0:root');
  state.scrollTop = 42;
  state.selectedKey = '0:root';
  state.replace(buildTreeData(loopSchema()), 'b');
  assert.equal(state.nodes.has(key), true);
  assert.equal(state.descriptions.size, 0);
  assert.equal(state.collapsed.size, 0);
  assert.equal(state.scrollTop, 0);
  assert.equal(state.selectedKey, '');
});

test('decoration keys do not shift raw child keys and can be copied and annotated without original ids', () => {
  const state = createTreeState();
  const tree = buildTreeData(loopSchema());
  const rawKey = tree[0].children[0].treeKey;
  const decoration = { treeKey: `${tree[0].treeKey}/d0`, id: '', type: 'block', children: [] };
  tree[0].children.unshift(decoration);
  state.replace(tree, 'a');
  state.describe(decoration.treeKey, 'paint');
  assert.equal(state.nodes.get(rawKey).id, 'shared');
  assert.equal(state.byId.has(''), false);
  for (const includeNodeIds of [true, false]) {
    const copy = JSON.parse(stringifyNodeForCopy(tree[0], { includeNodeIds }));
    assert.equal(copy.treeKey, undefined);
    assert.equal(copy.children[0].treeKey, undefined);
    assert.equal(copy.children[0].description, 'paint');
    assert.equal(copy.children[1].treeKey, undefined);
  }
});

test('raw child identity changes cannot inherit notes belonging to the old node', () => {
  const state = createTreeState();
  const input = loopSchema();
  state.replace(buildTreeData(input), 'a');
  const key = state.byId.get('text')[0];
  state.describe(key, 'old');
  input.children[0].children[0].id = 'replacement';
  state.replace(buildTreeData(input), 'a');
  assert.equal(state.nodes.has(key), false);
  assert.equal(state.nodes.get(state.byId.get('replacement')[0]).description, undefined);
});
