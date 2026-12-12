const test = require('node:test');
const assert = require('node:assert/strict');
const { createSchemaRelay } = require('../../tests/background-relay-fixture.cjs');

const createStorage = () => {
  const data = {};
  return {
    data,
    async get() { return structuredClone(data); },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(key) { delete data[key]; }
  };
};
const fetchImpl = async url => ({ ok: true, json: async () => url.startsWith('schema')
  ? { id: url, layerId: 'root' } : { ArtboardID: 'root', info: [] } });
const request = (relay, url, requestType = 'schema') => relay.handleRequestCompleted({ tabId: 1, url, requestType });

test('new worker recovers schema, image and sequence state without re-fetching', async () => {
  const storage = createStorage();
  const first = createSchemaRelay({ storage, fetchImpl });
  await request(first, 'schema-a');
  await request(first, 'image', 'image');
  const previous = first.getDataForTab(1);
  const second = createSchemaRelay({ storage, fetchImpl: async () => assert.fail('recovery should not fetch') });
  await second.ready;
  assert.deepEqual(second.getDataForTab(1), previous);
  assert.equal(second.handleRuntimeMessage({ type: 'GET_SCHEMA' }, { tab: { id: 1 } }).status, 'ok');
  const third = createSchemaRelay({ storage, fetchImpl });
  // Incoming events must wait for restore and receive sequence numbers after restored requests.
  await request(third, 'schema-b');
  assert.equal(third.getDataForTab(1).data.id, 'schema-b');
  assert.equal(third.getDataForTab(1).imageData, null);
});

test('startup prunes closed tabs and never restores a tab removed during hydration', async () => {
  const storage = createStorage();
  const first = createSchemaRelay({ storage, fetchImpl });
  await request(first, 'schema-a');
  const second = createSchemaRelay({ storage, fetchImpl, getOpenTabIds: async () => new Set() });
  await second.ready;
  assert.equal(second.getDataForTab(1), null);
  assert.deepEqual(storage.data, {});
  await request(first, 'schema-b');
  const saved = structuredClone(storage.data);
  let finishRead;
  storage.get = () => new Promise(resolve => { finishRead = () => resolve(saved); });
  const third = createSchemaRelay({ storage, fetchImpl });
  const clearing = third.clearTab(1);
  finishRead();
  await clearing;
  assert.equal(third.getDataForTab(1), null);
  assert.deepEqual(storage.data, {});
});

test('serialized writes cannot resurrect cleared tabs', async () => {
  const storage = createStorage();
  let releaseWrite;
  let startedWrite;
  const started = new Promise(resolve => { startedWrite = resolve; });
  storage.set = values => new Promise(resolve => {
    releaseWrite = () => { Object.assign(storage.data, structuredClone(values)); resolve(); };
    startedWrite();
  });
  const relay = createSchemaRelay({ storage, fetchImpl });
  const pending = request(relay, 'schema-a');
  await started;
  const clearing = relay.clearTab(1);
  releaseWrite();
  assert.equal((await pending).status, 'stale');
  await clearing;
  assert.equal(relay.getDataForTab(1), null);
  assert.deepEqual(storage.data, {});
});

test('quota failure stores schema-only instead of leaving a previous design snapshot', async () => {
  const storage = createStorage();
  const set = storage.set.bind(storage);
  const warnings = [];
  storage.set = async values => {
    // Saved entries are JSON text; decode before judging quota pressure.
    if (Object.values(values).some(entry => JSON.parse(entry).hasImage)) throw new Error('quota exceeded');
    return set(values);
  };
  const first = createSchemaRelay({ storage, fetchImpl, warn: error => warnings.push(error) });
  await request(first, 'schema-a');
  await request(first, 'image', 'image');
  assert.equal(first.getDataForTab(1).imageDataMissing, false);
  const second = createSchemaRelay({ storage });
  await second.ready;
  assert.equal(second.getDataForTab(1).data.id, 'schema-a');
  assert.equal(second.getDataForTab(1).imageData, null);
  assert.equal(warnings.length, 1);
});

test('storage failures do not break live schema delivery', async () => {
  const warnings = [];
  const fail = async () => { throw new Error('storage unavailable'); };
  const relay = createSchemaRelay({ storage: { get: fail, set: fail, remove: fail }, fetchImpl,
    warn: error => warnings.push(error) });
  assert.equal((await request(relay, 'schema-a')).status, 'ok');
  assert.equal(relay.getDataForTab(1).data.id, 'schema-a');
  assert.ok(warnings.length >= 2);
});

test('schema timeout aborts stalled fetch and JSON parsing without replacing cached schema', async () => {
  let signal;
  const relay = createSchemaRelay({ fetchTimeoutMs: 10, fetchImpl: async (url, options) => {
    if (url === 'schema-a') return fetchImpl(url);
    signal = options.signal;
    return { ok: true, json: () => new Promise(() => {}) };
  } });
  await request(relay, 'schema-a');
  await assert.rejects(request(relay, 'schema-b'), /timed out/);
  assert.equal(signal.aborted, true);
  assert.equal(relay.getDataForTab(1).data.id, 'schema-a');
});

test('background runtime awaits session restore and does not reply to GET_SCHEMA pulls', async () => {
  const storage = createStorage();
  const first = createSchemaRelay({ storage, fetchImpl });
  await request(first, 'schema-a');
  const listeners = {};
  const context = {
    URL,
    structuredClone,
    console: { log() {}, error() {}, warn() {} },
    fetch: async () => assert.fail('runtime recovery must not refetch'),
    chrome: {
      storage: { session: storage },
      tabs: { query: async () => [{ id: 1 }], sendMessage: async () => {},
        onRemoved: { addListener: listener => { listeners.removed = listener; } } },
      webRequest: { onCompleted: { addListener: listener => { listeners.request = listener; } } },
      runtime: { onMessage: { addListener: listener => { listeners.message = listener; } } }
    }
  };
  const code = require('esbuild').buildSync({ entryPoints: ['src/extension/background/entry.mts'],
    bundle: true, write: false, platform: 'browser', format: 'iife', target: 'chrome102' }).outputFiles[0].text;
  require('node:vm').runInNewContext(code, context);
  assert.equal(listeners.message({ type: 'UNRELATED' }, {}, () => assert.fail()), false);
  // Issue conversion while hydration is still pending, before the response settles.
  let asynchronous;
  const converted = await new Promise(resolve => {
    asynchronous = listeners.message({ type: 'CONVERT_TREE', requestId: 5, imageScale: 1, imageFormat: 'png' },
      { tab: { id: 1 } }, resolve);
  });
  assert.equal(asynchronous, true);
  // GET_SCHEMA pulls are not answered: no response channel is claimed for them.
  assert.equal(listeners.message({ type: 'GET_SCHEMA' }, { tab: { id: 1 } }, () => {
    assert.fail('GET_SCHEMA must not be answered');
  }), false);
  // Detail pages can request a source without a version; with no image version
  // yet the Worker answers pending and does not invent a schema URL.
  const ensured = await new Promise((resolve) => {
    const asynchronous = listeners.message({ type: 'ENSURE_SCHEMA' }, { tab: { id: 1 } }, resolve);
    assert.equal(asynchronous, true);
  });
  assert.equal(ensured.status, 'pending');
  assert.equal(converted.status, 'ok');
  assert.equal(converted.requestId, 5);
  assert.equal(converted.tree[0].id, 'schema-a');
});

test('failed schema-only persistence removes obsolete snapshots', async () => {
  const storage = createStorage();
  const warnings = [];
  const relay = createSchemaRelay({ storage, fetchImpl, warn: error => warnings.push(error) });
  await request(relay, 'schema-a');
  storage.set = async () => { throw new Error('quota'); };
  assert.equal((await request(relay, 'schema-b')).status, 'ok');
  assert.equal(relay.getDataForTab(1).data.id, 'schema-b');
  assert.equal(storage.data['lanhu-schema:1'], undefined);
  assert.equal(warnings.length, 2);
});

test('pending matching image survives worker replacement and is paired only with its schema', async () => {
  const storage = createStorage();
  const fetchData = async url => ({ ok: true, json: async () => url === 'image-b'
    ? { ArtboardID: 'b', info: [] } : { id: url, layerId: url === 'schema-b' ? 'b' : 'a' } });
  const first = createSchemaRelay({ storage, fetchImpl: fetchData });
  await request(first, 'schema-a');
  assert.equal((await request(first, 'image-b', 'image')).status, 'pending');
  const second = createSchemaRelay({ storage, fetchImpl: fetchData });
  await second.ready;
  assert.equal(second.getDataForTab(1).imageData, null);
  await request(second, 'schema-b');
  assert.equal(second.getDataForTab(1).imageData.ArtboardID, 'b');
});
