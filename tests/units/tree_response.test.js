const test = require('node:test');
const assert = require('node:assert/strict');
const { isTreeConversionResponse } = require('../../src/extension/content/platform/tree-response.mts');
const node = (treeKey = '0') => ({ treeKey, id: '', type: 'block', style: {}, children: [] });
const response = () => ({ status: 'ok', requestId: 1, designKey: 'design', tree: [node()], imageStatsByKey: {} });

test('tree response validates all statuses without projecting unknown JSON metadata', () => {
  for (const status of ['empty', 'error']) {
    assert.equal(isTreeConversionResponse({ status, requestId: 1 }), true);
    assert.equal(isTreeConversionResponse({ status, requestId: null, error: { name: 'Error', message: 'bad source' } }), true);
    assert.equal(isTreeConversionResponse({ status, requestId: 1, error: { name: 7, message: 'bad' } }), false);
  }
  const value = response();
  value.custom = { nested: [null, false, 0, 'unknown'] };
  value.tree[0].style = { customProperty: { arbitrary: true }, padding: null };
  value.tree[0].text = false;
  value.tree[0].src = { unknownSource: true };
  value.tree[0].convertedFrom = { sourceImage: false, sourceStyle: {}, rasterizedText: [null, 7], extra: 'kept' };
  const before = JSON.stringify(value);
  assert.equal(isTreeConversionResponse(value), true);
  assert.equal(JSON.stringify(value), before);
  assert.deepEqual(value.custom, { nested: [null, false, 0, 'unknown'] });
  value.tree = [];
  assert.equal(isTreeConversionResponse(value), true, 'successful empty tree is valid');
});

test('tree response rejects malformed node fields, unknown statuses and uncorrelatable identifiers', () => {
  for (const value of [null, false, [], {}, { status: 'other', requestId: 1 },
    { ...response(), requestId: null }, { ...response(), requestId: -1 }, { ...response(), requestId: 0.5 },
    { ...response(), requestId: Number.MAX_SAFE_INTEGER + 1 }, { ...response(), designKey: false },
    { ...response(), tree: null }, { ...response(), imageStatsByKey: [] }]) {
    assert.equal(isTreeConversionResponse(value), false);
  }
  const patches = [{ treeKey: '' }, { treeKey: 0 }, { id: 1 }, { type: 'custom' }, { type: ['block'] },
    { style: null }, { style: [] }, { children: null }, { children: {} }, { children: [null] },
    { bounds: null }, { bounds: { left: 0, top: 0, width: '1', height: 1 } },
    { bounds: { left: NaN, top: 0, width: 1, height: 1 } }, { layerId: 1 },
    { description: false }, { loopTemplate: false }, { loopItemCount: -1 }, { loopItemCount: 0.5 },
    { textFormat: 'text' }, { convertedFrom: [] }, { convertedFrom: { sourceStyle: [] } },
    { convertedFrom: { rasterizedText: {} } }];
  for (const patch of patches) {
    const value = response(); Object.assign(value.tree[0], patch);
    assert.equal(isTreeConversionResponse(value), false, JSON.stringify(patch));
  }
  for (const field of ['treeKey', 'id', 'type', 'style', 'children']) {
    const value = response(); delete value.tree[0][field];
    assert.equal(isTreeConversionResponse(value), false, `missing ${field}`);
  }
});

test('tree response enforces unique tree keys and consistent per-node image counts', () => {
  const value = response();
  value.tree[0].children.push(node('0/0'));
  value.imageStatsByKey['0/0'] = { total: 3, rewritten: 2 };
  assert.equal(isTreeConversionResponse(value), true);
  for (const stats of [null, [], { total: -1, rewritten: 0 }, { total: 1, rewritten: 2 },
    { total: 1.5, rewritten: 0 }, { total: 1, rewritten: '0' }]) {
    value.imageStatsByKey['0/0'] = stats;
    assert.equal(isTreeConversionResponse(value), false);
  }
  value.imageStatsByKey = { absent: { total: 1, rewritten: 0 } };
  assert.equal(isTreeConversionResponse(value), false);
  value.imageStatsByKey = {};
  value.tree.push(node('0/0'));
  assert.equal(isTreeConversionResponse(value), false);
});

test('tree response rejects non-JSON values, cycles and accessors without invoking getters', () => {
  for (const bad of [undefined, Infinity, NaN, 1n, Symbol('metadata'), () => 1, new Map(), new Date(), [, 1]]) {
    const value = response(); value.metadata = bad;
    assert.equal(isTreeConversionResponse(value), false);
  }
  const value = response();
  let reads = 0;
  Object.defineProperty(value.tree[0].style, 'color', { enumerable: true, get() { reads++; throw new Error('getter'); } });
  assert.equal(isTreeConversionResponse(value), false);
  assert.equal(reads, 0);
  assert.equal(isTreeConversionResponse(new Proxy({}, { ownKeys() { throw new Error('proxy'); } })), false);
  const cycle = response(); cycle.metadata = cycle;
  assert.equal(isTreeConversionResponse(cycle), false);
  const sharedNode = response(); sharedNode.tree.push(sharedNode.tree[0]);
  assert.equal(isTreeConversionResponse(sharedNode), false);
  const sharedStyle = response(); sharedStyle.tree.push({ ...node('1'), style: sharedStyle.tree[0].style });
  assert.equal(isTreeConversionResponse(sharedStyle), true, 'acyclic shared JSON metadata is not a cycle');
  const nullPrototype = response(); nullPrototype.imageStatsByKey = Object.create(null);
  assert.equal(isTreeConversionResponse(nullPrototype), true);
});

test('tree response requires own protocol fields and does not read polluted prototype accessors', () => {
  for (const [field, prepare] of [
    ['status', value => { delete value.status; }],
    ['designKey', value => { delete value.designKey; }],
    ['left', value => { value.tree[0].bounds = { top: 0, width: 1, height: 1 }; }],
    ['description', () => {}],
    ['total', value => { value.imageStatsByKey['0'] = { rewritten: 0 }; }],
  ]) {
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, field);
    let reads = 0;
    const value = response(); prepare(value);
    Object.defineProperty(Object.prototype, field, { configurable: true, get() { reads++; return 1; } });
    try {
      assert.equal(isTreeConversionResponse(value), false, field);
      assert.equal(reads, 0, field);
    } finally {
      if (previous) Object.defineProperty(Object.prototype, field, previous);
      else delete Object.prototype[field];
    }
  }
});

test('tree response traverses deep and wide messages iteratively without dropping nodes', () => {
  const value = response();
  let parent = value.tree[0];
  for (let i = 1; i <= 12000; i++) {
    const child = node(`deep-${i}`); parent.children.push(child); parent = child;
  }
  assert.equal(isTreeConversionResponse(value), true);
  parent.children.push(node('0'));
  assert.equal(isTreeConversionResponse(value), false, 'deep duplicate must still be found');
  const wide = response(); wide.tree = Array.from({ length: 20000 }, (_, i) => node(String(i)));
  assert.equal(isTreeConversionResponse(wide), true);
});
