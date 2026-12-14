const test = require('node:test');
const assert = require('node:assert/strict');

const { createSchemaRelay } = require('../../tests/background-relay-fixture.cjs');

const schemaUrl = versionId => `https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/${versionId}/schema.json`;
const imageApi = 'https://lanhuapp.com/api/project/image?image_id=1';
const imageJson = 'https://alipic.lanhuapp.com/image.json';

const waitFor = async (predicate, timeoutMs = 1000) => {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('condition not reached');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
};

const createFixture = (options = {}) => {
  const sent = [];
  const fetched = [];
  const resolved = [];
  const fetchImpl = async url => {
    fetched.push(url);
    if (url.startsWith(imageApi)) {
      return { ok: true, json: async () => ({ result: { latest_version: 'v1', versions: [{ id: 'v1', json_url: imageJson }] } }) };
    }
    if (url === imageJson) return { ok: true, json: async () => ({ ArtboardID: 'root', info: [] }) };
    return { ok: true, json: async () => ({ layerId: url.includes('v2') ? 'root-v2' : 'root' }) };
  };
  const relay = createSchemaRelay({
    fetchImpl,
    resolveSchemaUrl: async versionId => {
      resolved.push(versionId);
      return schemaUrl(versionId);
    },
    sendMessage: async (tabId, payload) => sent.push({ tabId, payload }),
    ...options
  });
  return { relay, sent, fetched, resolved };
};

test('loads the resolved schema without the code tab', async () => {
  const { relay, sent, fetched, resolved } = createFixture();
  const result = await relay.ensureSchema(5, 'v1');
  assert.equal(result.status, 'ok');
  assert.deepEqual(resolved, ['v1']);
  assert.deepEqual(fetched, [schemaUrl('v1')]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].tabId, 5);
  assert.equal(relay.getDataForTab(5).url, schemaUrl('v1'));
  assert.deepEqual(relay.getDataForTab(5).data, { layerId: 'root' });
});

test('an annotation request without a version waits for the project image API', async () => {
  const sent = [];
  const { relay, resolved } = createFixture({
    sendMessage: async (tabId, payload) => sent.push({ tabId, payload })
  });
  assert.equal((await relay.ensureSchema(5)).status, 'pending');
  assert.deepEqual(resolved, []);

  assert.equal((await relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' })).status, 'pending');
  await waitFor(() => relay.getDataForTab(5)?.imageDataMissing === false);
  assert.deepEqual(resolved, ['v1']);
  assert.equal(relay.getDataForTab(5).url, schemaUrl('v1'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.type, 'SCHEMA_DATA');
  assert.equal(sent[0].payload.imageDataMissing, false);
});

test('an annotation activation with a cached code schema enables updates to the next design', async () => {
  let version = 'v1';
  const { relay, resolved } = createFixture({
    fetchImpl: async url => {
      if (url.startsWith(imageApi)) {
        return { ok: true, json: async () => ({ result: { versions: [{ id: version, json_url: imageJson }] } }) };
      }
      if (url === imageJson) return { ok: true, json: async () => ({ ArtboardID: 'root-v2', info: [] }) };
      return { ok: true, json: async () => ({ layerId: url.includes('v2') ? 'root-v2' : 'root' }) };
    }
  });
  await relay.handleRequestCompleted({ tabId: 5, url: schemaUrl('v1'), requestType: 'schema' });
  assert.ok(relay.getDataForTab(5));
  assert.equal((await relay.ensureSchema(5)).status, 'pending');
  version = 'v2';
  await relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
  await waitFor(() => relay.getDataForTab(5)?.url === schemaUrl('v2'));
  assert.deepEqual(resolved, ['v2']);
  assert.equal(relay.getDataForTab(5).data.layerId, 'root-v2');
  assert.equal(relay.getDataForTab(5).imageDataMissing, false);
});

test('image requests do not resolve schemas until the panel asks for one', async () => {
  const { relay, resolved } = createFixture();
  await relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(resolved, []);
});

test('uses the image data version and pairs the cached image with the schema', async () => {
  const { relay, resolved } = createFixture({
    fetchImpl: async url => {
      if (url.startsWith(imageApi)) {
        return { ok: true, json: async () => ({ result: { latest_version: 'v1', versions: [{ id: 'v2', json_url: imageJson }] } }) };
      }
      if (url === imageJson) return { ok: true, json: async () => ({ ArtboardID: 'root-v2', info: [] }) };
      return { ok: true, json: async () => ({ layerId: 'root-v2' }) };
    }
  });
  await relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
  assert.equal((await relay.ensureSchema(5)).status, 'ok');
  assert.deepEqual(resolved, ['v2']);
  assert.deepEqual(relay.getDataForTab(5).data, { layerId: 'root-v2' });
  assert.equal(relay.getDataForTab(5).imageDataMissing, false);
});

test('repeated panel loads and code-tab captures reuse the known source', async () => {
  const { relay, fetched, resolved } = createFixture();
  await relay.ensureSchema(5, 'v1');
  await relay.ensureSchema(5, 'v1');
  assert.deepEqual(resolved, ['v1']);
  assert.equal(fetched.length, 1);

  const captured = createFixture();
  await captured.relay.handleRequestCompleted({ tabId: 6, url: schemaUrl('v1'), requestType: 'schema' });
  assert.deepEqual(captured.fetched, [schemaUrl('v1')]);
  assert.equal(captured.relay.getDataForTab(6).schemaVersion, undefined);
  await captured.relay.ensureSchema(6, 'v1');
  assert.equal(captured.relay.getDataForTab(6).schemaVersion, 'v1');
  assert.equal(captured.sent.length, 2, 'binding an already captured URL wakes the DDS panel');
  assert.deepEqual(captured.fetched, [schemaUrl('v1')], 'the same schema URL is not fetched twice');
  await captured.relay.ensureSchema(6, 'v1');
  assert.deepEqual(captured.resolved, ['v1']);
});

test('shared URL cannot relabel another version or publish a failed refresh', async () => {
  const reads = [];
  let body = 'v1';
  const shared = schemaUrl('shared');
  const { relay, sent } = createFixture({
    resolveSchemaUrl: async () => shared,
    fetchImpl: async (url, init) => {
      reads.push(init.cache);
      assert.equal(url, shared);
      return { ok: Boolean(body), json: async () => ({ layerId: 'same', text: body }) };
    },
  });
  await relay.ensureSchema(5, 'v1');
  body = '';
  await assert.rejects(relay.ensureSchema(5, 'v2'), /schema request failed/);
  assert.equal(relay.getDataForTab(5).schemaVersion, 'v1');
  assert.equal(relay.getDataForTab(5).data.text, 'v1');
  assert.equal(sent.length, 1);
  body = 'v2';
  await relay.ensureSchema(5, 'v2');
  await relay.ensureSchema(5, 'v2');
  assert.deepEqual(reads, [undefined, 'no-store', 'no-store']);
  assert.deepEqual(sent.map(({ payload }) => [payload.schemaVersion, payload.data.text]), [['v1', 'v1'], ['v2', 'v2']]);
  assert.equal((await relay.ensureSchema(5, 'v1', shared)).status, 'pending');
  assert.equal(relay.getDataForTab(5).schemaVersion, 'v2');
});

test('a restored unbound capture must be fetched again before the first URL binding', async () => {
  const storage = {
    data: {}, async get() { return structuredClone(this.data); },
    async set(values) { Object.assign(this.data, structuredClone(values)); },
  };
  const first = createFixture({ storage, fetchImpl: async () => ({ ok: true, json: async () => ({ layerId: 'old' }) }) });
  await first.relay.handleRequestCompleted({ tabId: 5, url: schemaUrl('v1') });
  const restored = createFixture({ storage });
  await restored.relay.ensureSchema(5, 'v1');
  assert.deepEqual(restored.fetched, [schemaUrl('v1')]);
  assert.equal(restored.relay.getDataForTab(5).data.layerId, 'root');
  assert.equal(restored.relay.getDataForTab(5).schemaVersion, 'v1');
});

test('a different design version replaces the schema and drops the old image', async () => {
  const { relay, sent } = createFixture();
  await relay.ensureSchema(5, 'v1');
  await relay.ensureSchema(5, 'v2');
  assert.deepEqual(relay.getDataForTab(5).data, { layerId: 'root-v2' });
  assert.equal(relay.getDataForTab(5).imageDataMissing, true);
  assert.equal(sent.length, 2);
});

test('concurrent requests for one version share a lookup and a fetch', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const resolved = [];
  const { relay } = createFixture({
    resolveSchemaUrl: async versionId => {
      resolved.push(versionId);
      await gate;
      return schemaUrl(versionId);
    }
  });
  const first = relay.ensureSchema(5, 'v1');
  const second = relay.ensureSchema(5, 'v1');
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.status, 'ok');
  assert.deepEqual(a, b);
  assert.deepEqual(resolved, ['v1']);
});

test('missing or failed revisions keep the previous schema and stay retryable', async () => {
  const { relay, sent } = createFixture({
    resolveSchemaUrl: async versionId => {
      if (versionId === 'missing') return null;
      if (versionId === 'broken') throw new Error('revision request failed');
      return schemaUrl(versionId);
    }
  });
  assert.equal((await relay.ensureSchema(5, 'missing')).status, 'pending');
  await assert.rejects(relay.ensureSchema(5, 'broken'), /revision request failed/);
  assert.equal(relay.getDataForTab(5), null);
  assert.equal((await relay.ensureSchema(5, 'v1')).status, 'ok');
  assert.equal(relay.getDataForTab(5).data.layerId, 'root');
  assert.equal(sent.length, 1);
});

test('invalid requests and cleared tabs never reach the revision endpoint', async () => {
  const { relay, resolved } = createFixture();
  for (const [tabId, versionId] of [[null, 'v1'], [5, 7], [5, 'x'.repeat(129)]]) {
    assert.equal((await relay.ensureSchema(tabId, versionId)).status, 'ignored');
  }
  assert.deepEqual(resolved, []);

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const slow = createFixture({
    resolveSchemaUrl: async versionId => {
      await gate;
      return schemaUrl(versionId);
    }
  });
  const pending = slow.relay.ensureSchema(5, 'v1');
  await slow.relay.clearTab(5);
  release();
  assert.equal((await pending).status, 'stale');
  assert.equal(slow.sent.length, 0);
  assert.equal(slow.relay.getDataForTab(5), null);
});

test('annotation activation of a captured schema survives a worker restart and updates the next design', async () => {
  const storage = {
    data: {},
    async get() { return structuredClone(this.data); },
    async set(values) { Object.assign(this.data, structuredClone(values)); },
    async remove(key) { delete this.data[key]; }
  };
  let version = 'v1';
  const fetchImpl = async url => ({ ok: true, json: async () => {
    if (url === imageApi) return { result: { versions: [{ id: version, json_url: imageJson }] } };
    if (url === imageJson) return { ArtboardID: `root-${version}`, info: [] };
    return { layerId: url.includes('v2') ? 'root-v2' : 'root-v1' };
  } });
  const first = createFixture({ storage, fetchImpl });
  await first.relay.ready;
  await first.relay.handleRequestCompleted({ tabId: 5, url: schemaUrl('v1') });
  await first.relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
  await first.relay.ensureSchema(5);
  const saved = JSON.parse(storage.data['lanhu-schema:5']);
  assert.equal(saved.schemaRequested, true);
  assert.equal(saved.schemaVersion, 'v1');

  const restored = createFixture({ storage, fetchImpl });
  await restored.relay.ready;
  await restored.relay.ensureSchema(5);
  assert.deepEqual(restored.resolved, [], 'the captured version was persisted');
  version = 'v2';
  await restored.relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
  await waitFor(() => restored.relay.getDataForTab(5)?.url === schemaUrl('v2'));
  assert.deepEqual(restored.resolved, ['v2']);
  assert.equal(restored.relay.getDataForTab(5).imageData.ArtboardID, 'root-v2');
});

for (const delayedStage of ['image-json', 'layer-index']) {
  test(`an older schema lookup cannot discard the next design during ${delayedStage}`, async () => {
    let releaseRevision;
    let releaseImage;
    let imageWaiting;
    const revisionGate = new Promise(resolve => { releaseRevision = resolve; });
    const imageGate = new Promise(resolve => { releaseImage = resolve; });
    const waiting = new Promise(resolve => { imageWaiting = resolve; });
    const delayImage = async () => { imageWaiting(); await imageGate; };
    const { relay, resolved } = createFixture({
      resolveSchemaUrl: async versionId => {
        resolved.push(versionId);
        if (versionId === 'v1') await revisionGate;
        return schemaUrl(versionId);
      },
      fetchImpl: async url => ({ ok: true, json: async () => {
        if (url === imageApi) return { result: { versions: [{ id: 'v2', json_url: imageJson }] } };
        if (url === imageJson) {
          if (delayedStage === 'image-json') await delayImage();
          return { ArtboardID: 'root-v2', info: [] };
        }
        return { layerId: url.includes('v2') ? 'root-v2' : 'root-v1' };
      } }),
      prepareLayerIndex: async () => {
        if (delayedStage === 'layer-index') await delayImage();
        return { marker: 'v2-index' };
      },
    });
    await relay.handleRequestCompleted({ tabId: 5, url: schemaUrl('v0') });
    const oldLookup = relay.ensureSchema(5, 'v1');
    const nextImage = relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
    await waiting;
    releaseRevision();
    await oldLookup;
    releaseImage();
    assert.notEqual((await nextImage).status, 'stale');
    await waitFor(() => relay.getDataForTab(5)?.url === schemaUrl('v2'));
    assert.deepEqual(resolved, ['v1', 'v2']);
    assert.equal(relay.getDataForTab(5).imageData.ArtboardID, 'root-v2');
    assert.deepEqual(relay.getDataForTab(5).layerDataIndex, { marker: 'v2-index' });
  });
}

test('the resolved version survives worker restarts without another lookup', async () => {
  const storage = {
    data: {},
    async get() { return structuredClone(this.data); },
    async set(values) { Object.assign(this.data, structuredClone(values)); },
    async remove(key) { delete this.data[key]; }
  };
  const first = createFixture({ storage });
  await first.relay.ensureSchema(5, 'v1');
  const restored = createFixture({
    storage,
    resolveSchemaUrl: async () => assert.fail('restored version must not resolve')
  });
  await restored.relay.ready;
  const result = await restored.relay.ensureSchema(5, 'v1');
  assert.equal(result.status, 'ok');
  assert.equal(restored.relay.getDataForTab(5).url, schemaUrl('v1'));
});

test('a versionless request ignores an image version older than the applied schema', async () => {
  let releaseImage;
  const imageGate = new Promise(resolve => { releaseImage = resolve; });
  let notifyWaiting;
  const imageWaiting = new Promise(resolve => { notifyWaiting = resolve; });
  let imageRequests = 0;
  const { relay } = createFixture({
    fetchImpl: async url => {
      if (url.startsWith(imageApi) && ++imageRequests === 2) {
        notifyWaiting();
        await imageGate;
      }
      if (url.startsWith(imageApi)) {
        return { ok: true, json: async () => ({ result: { versions: [{ id: 'v1', json_url: imageJson }] } }) };
      }
      if (url === imageJson) return { ok: true, json: async () => ({ ArtboardID: 'root', info: [] }) };
      return { ok: true, json: async () => ({ layerId: url.includes('v2') ? 'root-v2' : 'root' }) };
    }
  });
  await relay.ensureSchema(5, 'v1');
  await relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
  assert.equal(relay.getDataForTab(5).imageDataMissing, false);

  // The image API still answers with the previous design's version while the
  // code tab captures a newer unversioned schema.
  const lateImage = relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });
  await imageWaiting;
  await relay.handleRequestCompleted({ tabId: 5, url: schemaUrl('v2'), requestType: 'schema' });
  releaseImage();
  assert.equal((await lateImage).status, 'pending', 'the stale versioned capture is staged, not dropped');
  assert.equal(relay.getDataForTab(5).url, schemaUrl('v2'));

  assert.equal((await relay.ensureSchema(5)).status, 'pending', 'the stale image version must not resolve a source');
  assert.equal(relay.getDataForTab(5).url, schemaUrl('v2'));
  assert.equal(relay.getDataForTab(5).imageDataMissing, true);
});

test('a versionless request still follows an image version newer than the applied schema', async () => {
  const { relay } = createFixture({
    fetchImpl: async url => {
      if (url.startsWith(imageApi)) {
        return { ok: true, json: async () => ({ result: { versions: [{ id: 'v2', json_url: imageJson }] } }) };
      }
      if (url === imageJson) return { ok: true, json: async () => ({ ArtboardID: 'root-v2', info: [] }) };
      return { ok: true, json: async () => ({ layerId: url.includes('v2') ? 'root-v2' : 'root' }) };
    }
  });
  await relay.handleRequestCompleted({ tabId: 5, url: schemaUrl('v1'), requestType: 'schema' });
  await relay.handleRequestCompleted({ tabId: 5, url: imageApi, requestType: 'image' });

  assert.equal((await relay.ensureSchema(5)).status, 'ok');
  assert.equal(relay.getDataForTab(5).url, schemaUrl('v2'));
  assert.equal(relay.getDataForTab(5).data.layerId, 'root-v2');
  assert.equal(relay.getDataForTab(5).imageDataMissing, false);
});