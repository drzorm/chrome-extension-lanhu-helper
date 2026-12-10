const test = require('node:test');
const assert = require('node:assert/strict');
const { bindTreeMessages, requestLatestTree } = require('../../src/extension/content/platform/tree-feed.mts');
const { createHelper } = require('../helpers/dom_fixture');

const mount = () => {
  const controller = new AbortController();
  const cleanups = [];
  return { signal: controller.signal, onDispose: fn => cleanups.push(fn), dispose() {
    controller.abort(); for (const fn of cleanups) fn();
  } };
};
const fixture = () => {
  const replies = [], listeners = new Set(), accepted = [], transportErrors = [];
  const host = { runtime: {
    onMessage: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) },
    sendMessage: (message, reply) => replies.push({ message, reply }),
  } };
  const state = { ui: mount(), schemaRevision: 0, treeRequestId: 0, imageScale: 1, imageFormat: 'png',
    handleSchemaData() { this.schemaRevision++; requestLatestTree(this, host); },
    acceptTree: response => accepted.push(response),
    reportTransportError: message => transportErrors.push(message) };
  const respond = (index, overrides = {}) => replies[index].reply({ status: 'ok',
    designKey: 'test', tree: [], imageStatsByKey: {},
    requestId: replies[index].message.requestId, ...overrides });
  return { state, host, replies, listeners, accepted, transportErrors, respond };
};

test('tree feed rejects out-of-order responses, changed settings and obsolete schema revisions', () => {
  const f = fixture();
  requestLatestTree(f.state, f.host);
  f.state.imageScale = 2;
  requestLatestTree(f.state, f.host);
  f.respond(1); f.respond(0);
  assert.deepEqual(f.accepted.map(r => r.requestId), [2]);
  assert.deepEqual(f.replies[1].message, { type: 'CONVERT_TREE', requestId: 2, imageScale: 2, imageFormat: 'png' });
  requestLatestTree(f.state, f.host);
  f.state.imageFormat = 'webp';
  f.respond(2);
  requestLatestTree(f.state, f.host);
  f.state.schemaRevision++;
  f.respond(3);
  assert.equal(f.accepted.length, 1);
});

test('tree feed notifications and replies belong to one live mount and release listeners', () => {
  const f = fixture();
  bindTreeMessages(f.state, f.host);
  const [listener] = f.listeners;
  requestLatestTree(f.state, f.host, true);
  listener({ type: 'SCHEMA_CHANGED' });
  f.respond(0);
  assert.equal(f.accepted.length, 0);
  f.respond(1);
  assert.equal(f.accepted.length, 1);
  requestLatestTree(f.state, f.host);
  const old = f.state.ui;
  old.dispose();
  assert.equal(f.listeners.size, 0);
  f.state.ui = mount();
  f.respond(2);
  listener({ type: 'SCHEMA_CHANGED' });
  assert.equal(f.replies.length, 3);
  assert.equal(f.accepted.length, 1);
  bindTreeMessages(f.state, f.host);
  requestLatestTree(f.state, f.host, true);
  f.respond(3);
  assert.equal(f.state.schemaRevision, 2);
  assert.equal(f.accepted.length, 2);
});

test('tree feed reports messaging failures as transport errors instead of conversion failures', () => {
  const f = fixture();
  requestLatestTree(f.state, f.host);
  f.host.runtime.lastError = { message: 'worker unavailable' };
  f.respond(0);
  delete f.host.runtime.lastError;
  requestLatestTree(f.state, f.host);
  f.replies[1].reply(undefined);
  requestLatestTree(f.state, f.host);
  f.respond(2, { requestId: 999 });
  f.host.runtime.sendMessage = () => { throw new Error('disconnected'); };
  requestLatestTree(f.state, f.host);
  assert.deepEqual(f.accepted, [], 'no tree response is fabricated');
  assert.deepEqual(f.transportErrors, ['worker unavailable', '后台转换响应无效', '后台转换响应无效', 'disconnected']);
  // Genuine Worker conversion errors still reach the tree application path.
  requestLatestTree(f.state, f.host);
  assert.equal(f.accepted.length, 0);
  const worker = fixture();
  requestLatestTree(worker.state, worker.host);
  worker.replies[0].reply({ status: 'error', requestId: 1, error: { name: 'Error', message: 'bad source' } });
  assert.equal(worker.accepted[0].status, 'error');
  assert.equal(worker.transportErrors.length, 0);
});

test('complete payload validation rejects invalid success/status data before revision or state changes', () => {
  // These payloads were accepted by correlation alone. Rejection is the explicit
  // behavior change requested for the message boundary, not a conversion change.
  for (const status of [undefined, null, false, 'unknown', 'ok']) {
    const f = fixture();
    requestLatestTree(f.state, f.host, true);
    const reply = { requestId: 1, status, tree: 'not validated', imageStatsByKey: null, extra: 17 };
    f.replies[0].reply(reply);
    assert.deepEqual(f.accepted, []);
    assert.equal(f.state.schemaRevision, 0);
    assert.deepEqual(f.transportErrors, ['后台转换响应无效']);
  }
  for (const status of ['empty', 'error']) {
    const f = fixture();
    requestLatestTree(f.state, f.host, true);
    const reply = { requestId: 1, status, extra: 17 };
    f.replies[0].reply(reply);
    assert.equal(f.accepted[0], reply, 'valid status responses retain unknown JSON metadata');
    assert.equal(f.state.schemaRevision, 0);
  }
  for (const reply of [null, undefined, false, 0, 'ok', {}, { requestId: '1' }]) {
    const f = fixture();
    requestLatestTree(f.state, f.host);
    f.replies[0].reply(reply);
    assert.deepEqual(f.accepted, []);
    assert.deepEqual(f.transportErrors, ['后台转换响应无效']);
  }
  const f = fixture();
  requestLatestTree(f.state, f.host, true);
  const trace = [];
  const inherited = Object.create({
    get requestId() { trace.push('requestId'); return 1; },
    get status() { trace.push('status'); return 'ok'; },
    get tree() { throw new Error('feed must not read the payload'); },
  });
  f.replies[0].reply(inherited);
  assert.deepEqual(f.accepted, []);
  assert.deepEqual(trace, [], 'live inherited/accessor fields are not Chrome JSON');
  assert.equal(f.state.schemaRevision, 0);
  assert.deepEqual(f.transportErrors, ['后台转换响应无效']);
});

test('obsolete replies consume lastError before ignoring all reply properties', () => {
  const f = fixture();
  const trace = [];
  Object.defineProperty(f.host.runtime, 'lastError', { get() { trace.push('lastError'); } });
  requestLatestTree(f.state, f.host);
  f.state.schemaRevision++;
  f.replies[0].reply(new Proxy({}, { get() { throw new Error('obsolete payload read'); } }));
  assert.deepEqual(trace, ['lastError']);
  assert.deepEqual(f.accepted, []);
  assert.deepEqual(f.transportErrors, []);
});

const schema = id => ({ id, layerId: id, type: 'lanhublock', children: [
  { id: 'text', type: 'lanhutext', value: id },
  { id: 'image', type: 'lanhuimage', value: 'https://assets.test/unresolved.png' },
] });

test('async tree application retains pending edits, row identity, selection, collapse and scroll', () => {
  const replies = [];
  const { helper } = createHelper({ deferTreeResponses: replies });
  replies.shift()(); // empty initial request
  helper.handleSchemaData(schema('a'), null, null, true, 'a');
  replies.shift()();
  const key = helper.treeState.byId.get('text')[0];
  const rootKey = helper.treeState.byId.get('a')[0];
  const row = helper.treeItems.get(key);
  const content = helper.panel.querySelector('.lanhu-helper-content');
  content.scrollTop = 33;
  helper.imageScale = 2;
  helper.renderTree();
  assert.equal(helper.panel.attributes['aria-busy'], 'true');
  helper.treeState.describe(key, 'edited while pending');
  helper.treeState.selectedKey = key;
  helper.treeState.collapsed.add(rootKey);
  replies.shift()();
  assert.equal(helper.panel.attributes['aria-busy'], 'false');
  assert.equal(helper.treeState.nodes.get(key).description, 'edited while pending');
  assert.equal(helper.treeState.selectedKey, key);
  assert.equal(helper.treeState.collapsed.has(rootKey), true);
  assert.equal(content.scrollTop, 33);
  assert.equal(helper.treeItems.get(key), row);
  assert.match(helper.panel.querySelector('.lanhu-helper-image-warning').textContent, /1处/);
  helper.handleSchemaData(schema('b'), null, null, true, 'b');
  replies.shift()();
  assert.equal(helper.treeState.descriptions.size, 0);
  assert.equal(content.scrollTop, 0);
});

test('a newer notification wins over the response of the design it replaced', () => {
  const replies = [];
  const { helper, copied } = createHelper({ deferTreeResponses: replies });
  replies.shift()();
  helper.handleSchemaData(schema('a'), null, null, true, 'a');
  replies.shift()();
  assert.equal(helper.treeData[0].id, 'a');
  // A refresh of design a is still in flight when design b is announced.
  helper.renderTree();
  const stale = replies.shift();
  helper.handleSchemaData(schema('b'), null, null, true, 'b');
  const current = replies.shift();
  // Copying while a refresh is in flight uses the still-applied tree, never a mix.
  helper.copyNodeAndChildren(helper.treeState.byId.get('text')[0]);
  assert.equal(copied.length, 1);
  assert.equal(copied[0].text, 'a');
  stale();
  current();
  assert.equal(helper.designKey, JSON.stringify(['b', 'b']));
  assert.equal(helper.treeData[0].id, 'b');
  assert.equal(helper.schemaRevision, 2);
});
