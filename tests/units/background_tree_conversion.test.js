const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createTreeConversionHandler, isTreeConversionRequest } = require('../../src/extension/background/tree-conversion.mts');
const { buildTreeData, normalizeImageData, getImageRewriteStats } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { stripRuntimeIndexSlots } = require('../../src/core/source/vector-index.mts');
const { createSchemaRelay } = require('../background-relay-fixture.cjs');
const { isTreeConversionResponse } = require('../../src/extension/content/platform/tree-response.mts');
const wire = (value) => JSON.parse(JSON.stringify(value));
const request = (overrides = {}) => ({ type: 'CONVERT_TREE', requestId: 1, imageScale: 1, imageFormat: 'png', ...overrides });

test('conversion cache never retains stale version proof for the same object and URL', () => {
  const snapshot = { url: 'same', data: { type: 'lanhupage', children: [] }, imageData: null, layerDataIndex: null };
  const convert = createTreeConversionHandler(() => snapshot);
  const sender = { tab: { id: 7 }, frameId: 0 };
  const initial = convert(request(), sender);
  assert.equal(initial.status, 'ok');
  assert.equal(initial.schemaVersion, undefined);
  for (const version of ['a', 'b', undefined]) {
    snapshot.schemaVersion = version;
    const reply = convert(request(), sender);
    assert.equal(reply.tree, initial.tree);
    assert.equal(reply.schemaVersion, version);
    assert.equal(isTreeConversionResponse(wire(reply)), true);
  }
  for (const schemaVersion of ['', 1, null]) {
    assert.equal(isTreeConversionResponse({ ...initial, schemaVersion }), false);
  }
});

// Compare the Worker handler with a direct Core conversion: normalize images,
// convert, then count references on that tree.
test('background conversion matches direct Core conversion byte-for-byte across public schemas and settings', () => {
  const fixtures = path.join(__dirname, '../fixtures');
  let cases = 0;
  let comparisons = 0;
  for (const file of fs.readdirSync(fixtures).filter((name) => name.endsWith('.json'))) {
    const raw = JSON.parse(fs.readFileSync(path.join(fixtures, file), 'utf8'));
    const schemas = raw.schema ? [raw.schema] : Array.isArray(raw.nodes) ? raw.nodes : raw.type ? [raw] : [];
    if (!schemas.length) continue;
    const before = JSON.stringify(raw);
    const index = stripRuntimeIndexSlots(buildLayerDataIndex(raw));
    for (const schema of schemas) {
      cases += 1;
      for (const layerDataIndex of [null, index]) {
        const snapshot = { data: schema, imageData: raw, layerDataIndex, url: `fixture:${file}` };
        const convert = createTreeConversionHandler((tabId) => tabId === 7 ? snapshot : null);
        for (const imageScale of [1, 2, 3]) {
          for (const imageFormat of ['png', 'jpg', 'webp', 'svg']) {
            const options = { imageScale, imageFormat };
            const source = wire(snapshot);
            const images = normalizeImageData(source.imageData);
            const expected = buildTreeData(source.data, images, { ...options, layerDataIndex: source.layerDataIndex || null });
            const result = convert(request(options), { tab: { id: 7 } });
            assert.equal(result.status, 'ok', `${file}: ${imageScale}/${imageFormat}`);
            assert.equal(isTreeConversionResponse(wire(result)), true, `complete response contract: ${file}`);
            assert.equal(JSON.stringify(result.tree), JSON.stringify(expected), `${file}: ${imageScale}/${imageFormat}`);
            assert.equal(JSON.stringify(wire(result).tree), JSON.stringify(wire(expected)), 'final message serialization');
            const totals = Object.values(result.imageStatsByKey).reduce((sum, stats) => ({
              total: sum.total + stats.total, rewritten: sum.rewritten + stats.rewritten,
            }), { total: 0, rewritten: 0 });
            // Content rebuilds the warning total from these per-node counts.
            assert.deepEqual(totals, getImageRewriteStats(expected, images, options), `per-node warning counts: ${file}`);
            assert.equal(result.designKey, JSON.stringify([source.url, source.data?.layerId || source.data?.id || '']));
            comparisons += 1;
          }
        }
      }
    }
    assert.equal(JSON.stringify(raw), before, `input mutation: ${file}`);
  }
  assert.ok(cases >= 32, `only ${cases} public schema cases`);
  assert.equal(comparisons, cases * 24);
});

test('repeated conversions of one cached snapshot stay identical and leave it untouched', () => {
  let checked = 0;
  for (const file of ['audit-tab.json', 'svg-panel.json', 'ps-text-and-point-effects.json']) {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', file), 'utf8'));
    const roots = raw.schema ? [raw.schema] : Array.isArray(raw.nodes) ? raw.nodes : raw.type ? [raw] : [];
    if (!roots.length) continue;
    const index = stripRuntimeIndexSlots(buildLayerDataIndex(raw));
    for (const data of roots) {
      const snapshot = { data, imageData: raw, layerDataIndex: index, url: `fixture:${file}` };
      const before = JSON.stringify(snapshot);
      const convert = createTreeConversionHandler(tabId => tabId === 7 ? snapshot : null);
      // The Worker now converts its long-lived snapshot instead of a per-request
      // clone, so later conversions must not observe mutations from earlier ones.
      const baseline = JSON.stringify(convert(request(), { tab: { id: 7 } }));
      assert.equal(JSON.stringify(convert(request(), { tab: { id: 7 } })), baseline, `${file} repeat`);
      // Vary the settings in between, then return to the original ones.
      for (const options of [{ imageScale: 2, imageFormat: 'webp' }, { imageScale: 3, imageFormat: 'svg' }]) {
        convert(request(options), { tab: { id: 7 } });
      }
      assert.equal(JSON.stringify(convert(request(), { tab: { id: 7 } })), baseline, `${file} after settings`);
      assert.equal(JSON.stringify(snapshot), before, `${file} snapshot mutation`);
      checked += 1;
    }
  }
  assert.ok(checked > 0, 'no fixture with a schema root');
});

test('conversion validates requests and never selects a caller-supplied tab', () => {
  let reads = 0;
  const convert = createTreeConversionHandler((tabId) => {
    reads += 1;
    return tabId === 7 ? { data: { id: 'root', type: 'lanhublock' }, imageData: null,
      layerDataIndex: null, url: 'schema-a' } : null;
  });
  for (const input of [null, {}, request({ requestId: -1 }), request({ requestId: Infinity }),
    request({ requestId: '1' }), request({ imageScale: 0 }), request({ imageScale: '2' }),
    request({ imageFormat: 'invalid' }), request({ type: 'GET_SCHEMA' })]) {
    assert.equal(isTreeConversionRequest(input), false);
    assert.deepEqual(convert(input, { tab: { id: 7 } }), { status: 'error', requestId: null });
  }
  assert.equal(reads, 0);
  for (const sender of [undefined, {}, { tab: { id: 8 } }]) {
    assert.deepEqual(convert({ ...request(), tabId: 7 }, sender), { status: 'empty', requestId: 1 });
  }
  const result = convert(request({ requestId: 9 }), { tab: { id: 7 } });
  assert.equal(result.status, 'ok');
  assert.equal(result.requestId, 9);
  // Local counts use a null prototype; messaging delivers a plain object.
  assert.deepEqual(wire(result.imageStatsByKey), {});
});

test('request boundary preserves short-circuit reads, inherited fields and native accessor failures', () => {
  const trace = [];
  const tracked = (values) => new Proxy(values, { get(target, key) {
    trace.push(String(key)); return target[key];
  } });
  assert.equal(isTreeConversionRequest(tracked(request())), true);
  assert.deepEqual(trace, ['type', 'requestId', 'requestId', 'requestId', 'imageScale', 'imageScale', 'imageFormat', 'imageFormat']);
  trace.length = 0;
  assert.equal(isTreeConversionRequest(tracked(request({ requestId: '1' }))), false);
  assert.deepEqual(trace, ['type', 'requestId']);
  assert.equal(isTreeConversionRequest(Object.create(request())), true, 'no own-property gate');
  const array = Object.assign([], request());
  assert.equal(isTreeConversionRequest(array), true, 'object view does not reject arrays with fields');
  for (const input of [false, 1, 'CONVERT_TREE', Symbol('request'), () => request(),
    request({ requestId: Number.MAX_SAFE_INTEGER + 1 }), request({ requestId: 0.5 }),
    request({ imageScale: new Number(1) }), request({ imageFormat: new String('png') })]) {
    assert.equal(isTreeConversionRequest(input), false);
  }
  const error = new Error('request getter');
  const convert = createTreeConversionHandler(() => { throw new Error('must not read snapshot'); });
  assert.throws(() => convert({ get type() { throw error; } }, {}), actual => actual === error);
  const snapshotError = new Error('snapshot lookup');
  assert.throws(() => createTreeConversionHandler(() => { throw snapshotError; })(request(), {}), actual => actual === snapshotError);
});

test('conversion uses restored relay snapshots and reports empty after tab removal', async () => {
  const saved = {};
  const storage = { get: async () => saved, set: async (value) => Object.assign(saved, wire(value)),
    remove: async (key) => { delete saved[key]; } };
  const relay = createSchemaRelay({ storage, fetchImpl: async () => ({ ok: true,
    json: async () => ({ id: 'restored-root', type: 'lanhublock' }) }) });
  await relay.ready;
  await relay.handleRequestCompleted({ tabId: 7, url: 'schema-a', requestType: 'schema' });
  const restored = createSchemaRelay({ storage, getOpenTabIds: async () => new Set([7]) });
  await restored.ready;
  const convert = createTreeConversionHandler(restored.getDataForTab);
  const result = convert(request(), { tab: { id: 7 } });
  assert.equal(result.status, 'ok');
  assert.equal(result.tree[0].id, 'restored-root');
  restored.clearTab(7);
  assert.deepEqual(convert(request(), { tab: { id: 7 } }), { status: 'empty', requestId: 1 });
});

test('frames sharing a tab receive independent trees with their own image settings', () => {
  const snapshot = { data: { id: 'root', type: 'lanhublock', children: [
    { id: 'image', type: 'lanhuimage', value: 'https://dds.test/a.png' },
  ] }, imageData: { info: [{ image: { imageUrl: 'https://origin.test/a.png', width: 10, height: 20 },
    ddsImage: { imageUrl: 'https://dds.test/a.png' } }] }, layerDataIndex: null, url: 'schema-a' };
  const before = JSON.stringify(snapshot);
  const convert = createTreeConversionHandler(tabId => tabId === 7 ? snapshot : null);
  const first = convert(request({ imageScale: 2 }), { tab: { id: 7 }, frameId: 0 });
  const second = convert(request({ imageScale: 3, imageFormat: 'webp' }), { tab: { id: 7 }, frameId: 1 });
  assert.equal(first.status, 'ok');
  assert.equal(second.status, 'ok');
  assert.match(first.tree[0].children[0].src, /w_20,h_40\/format,png/);
  assert.match(second.tree[0].children[0].src, /w_30,h_60\/format,webp/);
  first.tree[0].description = 'frame-local edit';
  assert.equal(second.tree[0].description, undefined);
  assert.equal(JSON.stringify(snapshot), before);
  assert.equal(JSON.stringify(wire(second).imageStatsByKey), JSON.stringify(second.imageStatsByKey));
});

test('a matching frame reuses the cached tree and keeps request ids independent', () => {
  const snapshot = { data: { id: 'root', type: 'lanhublock', children: [
    { id: 'text', type: 'lanhutext', value: 'cached' },
  ] }, imageData: {}, layerDataIndex: null, url: 'cache-schema' };
  const convert = createTreeConversionHandler(tabId => tabId === 7 ? snapshot : null);
  const first = convert(request({ requestId: 1, imageScale: 2, imageFormat: 'webp' }), { tab: { id: 7 }, frameId: 0 });
  const second = convert(request({ requestId: 2, imageScale: 2, imageFormat: 'webp' }), { tab: { id: 7 }, frameId: 1 });
  assert.equal(first.status, 'ok');
  assert.equal(second.status, 'ok');
  assert.equal(second.requestId, 2);
  assert.equal(second.tree, first.tree);
  assert.deepEqual(second.imageStatsByKey, first.imageStatsByKey);
});

test('a new image source identity invalidates the cached tree', () => {
  const data = { id: 'root', type: 'lanhublock', children: [
    { id: 'image', type: 'lanhuimage', value: 'https://dds.test/a.png' },
  ] };
  const firstImage = { info: [{ image: { imageUrl: 'https://origin.test/a.png', width: 10, height: 20 },
    ddsImage: { imageUrl: 'https://dds.test/a.png' } }] };
  const secondImage = { info: [{ image: { imageUrl: 'https://origin.test/b.png', width: 10, height: 20 },
    ddsImage: { imageUrl: 'https://dds.test/b.png' } }] };
  const snapshot = { data, imageData: firstImage, layerDataIndex: null, url: 'cache-image' };
  const convert = createTreeConversionHandler(tabId => tabId === 7 ? snapshot : null);
  const first = convert(request({ imageScale: 2 }), { tab: { id: 7 }, frameId: 0 });
  snapshot.imageData = secondImage;
  const second = convert(request({ imageScale: 2 }), { tab: { id: 7 }, frameId: 1 });
  assert.equal(first.status, 'ok');
  assert.equal(second.status, 'ok');
  assert.notEqual(first.tree[0].children[0].src, second.tree[0].children[0].src);
});

test('requests without a frame identity always rebuild after an in-place source update', () => {
  const data = { id: 'root', type: 'lanhublock', children: [
    { id: 'text', type: 'lanhutext', value: 'before' },
  ] };
  const snapshot = { data, imageData: null, layerDataIndex: null, url: 'no-frame' };
  const convert = createTreeConversionHandler(tabId => tabId === 7 ? snapshot : null);
  assert.equal(convert(request({ requestId: 1 }), { tab: { id: 7 } }).tree[0].children[0].text, 'before');
  data.children[0].value = 'after';
  assert.equal(convert(request({ requestId: 2 }), { tab: { id: 7 } }).tree[0].children[0].text, 'after');
});

test('conversion consumes exactly the source references that passed validation', () => {
  const reads = { data: 0, imageData: 0, layerDataIndex: 0, url: 0 };
  const data = { type: 'lanhublock', id: 'validated', children: [] };
  const values = { data, imageData: {}, layerDataIndex: null, url: 'same-source' };
  const snapshot = Object.fromEntries(Object.keys(reads).map(key => [key, undefined]));
  for (const key of Object.keys(reads)) Object.defineProperty(snapshot, key, { get() {
    reads[key]++;
    if (reads[key] > 1) throw new Error(`unvalidated second read: ${key}`);
    return values[key];
  } });
  const result = createTreeConversionHandler(() => snapshot)(request(), { tab: { id: 7 } });
  assert.equal(result.status, 'ok');
  assert.equal(result.tree[0].id, 'validated');
  assert.deepStrictEqual(reads, { data: 1, imageData: 1, layerDataIndex: 1, url: 1 });
});

test('the Worker validates source wire while direct Core calls retain existing metadata and accessor behavior', () => {
  // Core ignores unused BigInt metadata, but externally sourced Worker
  // snapshots must be data graphs. No stringify, cloning or field projection is
  // used to implement this policy.
  const data = { id: 'root', type: 'lanhublock', metadata: 10n,
    children: [{ id: 'text', type: 'lanhutext', value: 'T' }] };
  const core = buildTreeData(data, {}, { imageScale: 1, imageFormat: 'png' });
  assert.equal(core[0].children[0].id, 'text');
  const snapshot = { data, imageData: null, layerDataIndex: null, url: 'metadata' };
  let reads = 0;
  const throwing = { type: 'lanhublock', id: 'root' };
  Object.defineProperty(throwing, 'children', { enumerable: true, get() { reads++; throw new Error('source read failed'); } });
  const original = console.error;
  const errors = [];
  console.error = (...args) => errors.push(args);
  try {
    const result = createTreeConversionHandler(() => snapshot)(request(), { tab: { id: 7 } });
    assert.equal(result.status, 'error');
    assert.equal(result.requestId, 1);
    assert.equal(result.error.name, 'TypeError');
    assert.match(result.error.message, /data\["metadata"\]/);
    assert.equal(snapshot.data, data);
    const failed = createTreeConversionHandler(() => ({ data: throwing, imageData: null,
      layerDataIndex: null, url: 'broken' }))(request(), { tab: { id: 7 } });
    assert.equal(failed.status, 'error');
    assert.equal(failed.requestId, 1);
    assert.equal(failed.error.name, 'TypeError');
    assert.match(failed.error.message, /data\["children"\].*data/);
    assert.equal(reads, 0, 'the external guard must not execute getters');
    assert.equal(errors.length, 2);
    assert.throws(() => buildTreeData(throwing, {}), /source read failed/);
    assert.ok(reads > 0, 'direct Core retains its original accessor contract');
  } finally {
    console.error = original;
  }
});
