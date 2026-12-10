const test = require('node:test');
const assert = require('node:assert/strict');

const { createSchemaRelay } = require('../../tests/background-relay-fixture.cjs');

test('A8 pushes and pulls an explicit warning flag until matched image data arrives', async () => {
  const sent = [];
  const relay = createSchemaRelay({
    fetchImpl: async url => ({ ok: true, json: async () => url === 'schema'
      ? { layerId: 'root' } : { ArtboardID: 'root', info: [] } }),
    sendMessage: async (tab, payload) => sent.push(payload)
  });
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema' });
  assert.equal(sent.at(-1).imageDataMissing, true);
  assert.equal(relay.handleRuntimeMessage({ type: 'GET_SCHEMA' }, { tab: { id: 1 } }).imageDataMissing, true);
  await relay.handleRequestCompleted({ tabId: 1, url: 'image', requestType: 'image' });
  assert.equal(sent.at(-1).imageDataMissing, false);
  assert.equal(relay.handleRuntimeMessage({ type: 'GET_SCHEMA' }, { tab: { id: 1 } }).imageDataMissing, false);
});

test('stores schema by tab id and pushes message before optional image data arrives', async () => {
  const sentMessages = [];
  const relay = createSchemaRelay({
    fetchImpl: async (url) => ({
      ok: true,
      json: async () => (
        url.includes('schema.json')
          ? { id: 'root-node' }
          : { images: ['image-a'] }
      )
    }),
    sendMessage: async (tabId, payload) => {
      sentMessages.push({ tabId, payload });
    }
  });

  const schemaResult = await relay.handleRequestCompleted({
    tabId: 12,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema.json',
    requestType: 'schema'
  });

  assert.equal(schemaResult.status, 'ok');
  assert.deepEqual(relay.getSchemaForTab(12), { id: 'root-node' });
  assert.deepEqual(relay.getDataForTab(12), {
    type: 'SCHEMA_DATA',
    data: { id: 'root-node' },
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema.json',
    imageData: null,
    imageDataMissing: true,
    imageUrl: '',
    layerDataIndex: null
  });
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].payload.type, 'SCHEMA_DATA');
  assert.deepEqual(sentMessages[0].payload.data, { id: 'root-node' });
  assert.equal(sentMessages[0].payload.imageData, null);

  const imageResult = await relay.handleRequestCompleted({
    tabId: 12,
    url: 'https://lanhuapp.com/api/project/image?pid=1',
    requestType: 'image'
  });

  assert.equal(imageResult.status, 'ok');
  assert.deepEqual(relay.getDataForTab(12), {
    type: 'SCHEMA_DATA',
    data: { id: 'root-node' },
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema.json',
    imageData: { images: ['image-a'] },
    imageDataMissing: false,
    imageUrl: 'https://lanhuapp.com/api/project/image?pid=1',
    layerDataIndex: null
  });
  assert.equal(sentMessages.length, 2);
  assert.equal(sentMessages[1].payload.type, 'SCHEMA_DATA');
  assert.deepEqual(sentMessages[1].payload.data, { id: 'root-node' });
  assert.deepEqual(sentMessages[1].payload.imageData, { images: ['image-a'] });
});

test('omits credentials for static JSON resources and includes them for Lanhu API requests', async () => {
  const fetchCalls = [];
  const relay = createSchemaRelay({
    fetchImpl: async (url, options) => {
      fetchCalls.push({ url, options });

      if (url.includes('/api/project/image?')) {
        return {
          ok: true,
          json: async () => ({
            result: {
              versions: [
                {
                  json_url: 'https://alipic.lanhuapp.com/SketchJSONURL68af277fdfee94123ad012d3298f13298ee843a55f691917c82bd0ebed056158'
                }
              ]
            }
          })
        };
      }

      return {
        ok: true,
        json: async () => (
          url.includes('schema.json')
            ? { id: 'root-node' }
            : { images: ['image-a'] }
        )
      };
    },
    sendMessage: async () => {}
  });

  await relay.handleRequestCompleted({
    tabId: 12,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema.json',
    requestType: 'schema'
  });

  await relay.handleRequestCompleted({
    tabId: 12,
    url: 'https://lanhuapp.com/api/project/image?pid=1',
    requestType: 'image'
  });

  assert.equal(fetchCalls[0].options.credentials, 'omit');
  assert.equal(fetchCalls[1].options.credentials, 'include');
  assert.equal(fetchCalls[2].url, 'https://alipic.lanhuapp.com/SketchJSONURL68af277fdfee94123ad012d3298f13298ee843a55f691917c82bd0ebed056158');
  assert.equal(fetchCalls[2].options.credentials, 'omit');
});

test('pushes message after schema data arrives when image data was cached first', async () => {
  const sentMessages = [];
  const relay = createSchemaRelay({
    fetchImpl: async (url) => ({
      ok: true,
      json: async () => (
        url.includes('schema.json')
          ? { id: 'late-schema' }
          : { images: ['early-image'] }
      )
    }),
    sendMessage: async (tabId, payload) => {
      sentMessages.push({ tabId, payload });
    }
  });

  const imageResult = await relay.handleRequestCompleted({
    tabId: 7,
    url: 'https://lanhuapp.com/api/project/image?pid=2',
    requestType: 'image'
  });

  assert.equal(imageResult.status, 'pending');
  assert.equal(sentMessages.length, 0);

  const schemaResult = await relay.handleRequestCompleted({
    tabId: 7,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/b/schema.json',
    requestType: 'schema'
  });

  assert.equal(schemaResult.status, 'ok');
  assert.equal(sentMessages.length, 1);
  assert.deepEqual(sentMessages[0].payload.data, { id: 'late-schema' });
  assert.deepEqual(sentMessages[0].payload.imageData, { images: ['early-image'] });
});

test('returns cached schema to late content scripts before optional image data completes', async () => {
  const relay = createSchemaRelay({
    fetchImpl: async (url) => ({
      ok: true,
      json: async () => (
        url.includes('schema.json')
          ? { id: 'cached-root' }
          : { images: ['cached-image'] }
      )
    }),
    sendMessage: async () => {}
  });

  await relay.handleRequestCompleted({
    tabId: 3,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/b/schema.json',
    requestType: 'schema'
  });

  assert.deepEqual(relay.handleRuntimeMessage({ type: 'GET_SCHEMA' }, { tab: { id: 3 } }), {
    status: 'ok',
    data: { id: 'cached-root' },
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/b/schema.json',
    imageData: null,
    imageDataMissing: true,
    imageUrl: '',
    layerDataIndex: null
  });

  await relay.handleRequestCompleted({
    tabId: 3,
    url: 'https://lanhuapp.com/api/project/image?pid=3',
    requestType: 'image'
  });

  assert.deepEqual(relay.handleRuntimeMessage({ type: 'GET_SCHEMA' }, { tab: { id: 3 } }), {
    status: 'ok',
    data: { id: 'cached-root' },
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/b/schema.json',
    imageData: { images: ['cached-image'] },
    imageDataMissing: false,
    imageUrl: 'https://lanhuapp.com/api/project/image?pid=3',
    layerDataIndex: null
  });
});

test('clears previous image data when a newer schema arrives', async () => {
  const sentMessages = [];
  const relay = createSchemaRelay({
    fetchImpl: async (url) => ({
      ok: true,
      json: async () => {
        if (url.includes('schema-v1.json')) {
          return { id: 'schema-v1' };
        }

        if (url.includes('schema-v2.json')) {
          return { id: 'schema-v2' };
        }

        if (url.includes('pid=v1')) {
          return { images: ['image-v1'] };
        }

        return { images: ['image-v2'] };
      }
    }),
    sendMessage: async (tabId, payload) => {
      sentMessages.push({ tabId, payload });
    }
  });

  await relay.handleRequestCompleted({
    tabId: 5,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema-v1.json',
    requestType: 'schema'
  });

  await relay.handleRequestCompleted({
    tabId: 5,
    url: 'https://lanhuapp.com/api/project/image?pid=v1',
    requestType: 'image'
  });

  assert.equal(sentMessages.length, 2);
  assert.deepEqual(sentMessages[0].payload.data, { id: 'schema-v1' });
  assert.equal(sentMessages[0].payload.imageData, null);
  assert.deepEqual(sentMessages[1].payload.data, { id: 'schema-v1' });
  assert.deepEqual(sentMessages[1].payload.imageData, { images: ['image-v1'] });
  assert.deepEqual(relay.getDataForTab(5).imageData, { images: ['image-v1'] });

  const schemaResult = await relay.handleRequestCompleted({
    tabId: 5,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema-v2.json',
    requestType: 'schema'
  });

  assert.equal(schemaResult.status, 'ok');
  assert.deepEqual(relay.getDataForTab(5), {
    type: 'SCHEMA_DATA',
    data: { id: 'schema-v2' },
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema-v2.json',
    imageData: null,
    imageDataMissing: true,
    imageUrl: '',
    layerDataIndex: null
  });
  assert.deepEqual(relay.getSchemaForTab(5), { id: 'schema-v2' });

  await relay.handleRequestCompleted({
    tabId: 5,
    url: 'https://lanhuapp.com/api/project/image?pid=v2',
    requestType: 'image'
  });

  assert.equal(sentMessages.length, 4);
  assert.deepEqual(sentMessages[2].payload.data, { id: 'schema-v2' });
  assert.equal(sentMessages[2].payload.imageData, null);
  assert.deepEqual(sentMessages[3].payload.data, { id: 'schema-v2' });
  assert.deepEqual(sentMessages[3].payload.imageData, { images: ['image-v2'] });
});

test('ignores stale image data that completes after a newer schema request', async () => {
  let resolveOldImage;
  const sentMessages = [];
  const relay = createSchemaRelay({
    fetchImpl: async (url) => {
      if (url.includes('pid=old')) {
        return new Promise((resolve) => {
          resolveOldImage = () => resolve({
            ok: true,
            json: async () => ({ images: ['old-image'] })
          });
        });
      }

      return {
        ok: true,
        json: async () => (
          url.includes('schema-v2.json')
            ? { id: 'schema-v2' }
            : { id: 'schema-v1' }
        )
      };
    },
    sendMessage: async (tabId, payload) => {
      sentMessages.push({ tabId, payload });
    }
  });

  await relay.handleRequestCompleted({
    tabId: 6,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema-v1.json',
    requestType: 'schema'
  });

  const oldImageResultPromise = relay.handleRequestCompleted({
    tabId: 6,
    url: 'https://lanhuapp.com/api/project/image?pid=old',
    requestType: 'image'
  });

  await relay.handleRequestCompleted({
    tabId: 6,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/schema-v2.json',
    requestType: 'schema'
  });

  resolveOldImage();
  const oldImageResult = await oldImageResultPromise;

  assert.equal(oldImageResult.status, 'stale');
  assert.equal(sentMessages.length, 2);
  assert.deepEqual(sentMessages[0].payload.data, { id: 'schema-v1' });
  assert.deepEqual(sentMessages[1].payload.data, { id: 'schema-v2' });
  assert.equal(relay.getDataForTab(6).imageData, null);
  assert.deepEqual(relay.getSchemaForTab(6), { id: 'schema-v2' });
});

test('associates early layers with the matching next design without polluting the current design', async () => {
  const image = (id) => ({ ArtboardID: id, info: [{ id, ddsType: 'artboard-group' }] });
  const sent = [];
  const relay = createSchemaRelay({
    fetchImpl: async url => ({ ok: true, json: async () => url.startsWith('schema') ? { layerId: url.slice(7) } : image(url.slice(6)) }),
    sendMessage: async (tabId, payload) => sent.push(payload)
  });
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-old' });
  await relay.handleRequestCompleted({ tabId: 1, url: 'image-old', requestType: 'image' });
  assert.equal((await relay.handleRequestCompleted({ tabId: 1, url: 'image-new', requestType: 'image' })).status, 'pending');
  assert.deepEqual(relay.getDataForTab(1).imageData, image('old'));
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-new' });
  assert.deepEqual(relay.getDataForTab(1).imageData, image('new'));
  assert.equal(sent.at(-1).data.layerId, 'new');
  assert.equal(sent.at(-1).imageData.ArtboardID, 'new');
});

test('keeps matching new layers that finish after their schema and ignores superseded images', async () => {
  let finish;
  const relay = createSchemaRelay({ fetchImpl: async url => ({ ok: true, json: async () => {
    if (url === 'image-new') return new Promise(resolve => { finish = resolve; });
    return { layerId: url.slice(7) };
  } }) });
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-old' });
  const pending = relay.handleRequestCompleted({ tabId: 1, url: 'image-new', requestType: 'image' });
  await new Promise(resolve => setImmediate(resolve));
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-new' });
  finish({ ArtboardID: 'new', info: [] });
  assert.equal((await pending).status, 'ok');
  assert.equal(relay.getDataForTab(1).imageData.ArtboardID, 'new');
  const older = relay.handleRequestCompleted({ tabId: 1, url: 'image-new', requestType: 'image' });
  await new Promise(resolve => setImmediate(resolve));
  const newer = relay.handleRequestCompleted({ tabId: 1, url: 'image-new', requestType: 'image' });
  const finishOlder = finish;
  await new Promise(resolve => setImmediate(resolve));
  finish({ ArtboardID: 'new', info: [{ id: 'latest' }] });
  await newer;
  finishOlder({ ArtboardID: 'new', info: [{ id: 'old' }] });
  assert.equal((await older).status, 'stale');
  assert.equal(relay.getDataForTab(1).imageData.info[0].id, 'latest');
});

test('does not attach pending layers to another design or restore a removed tab', async () => {
  let finish;
  const relay = createSchemaRelay({ fetchImpl: async url => ({ ok: true, json: async () => {
    if (url === 'delayed') return new Promise(resolve => { finish = resolve; });
    return url === 'image' ? { ArtboardID: 'a', info: [] } : { layerId: 'b' };
  } }) });
  await relay.handleRequestCompleted({ tabId: 1, url: 'image', requestType: 'image' });
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema' });
  assert.equal(relay.getDataForTab(1).imageData, null);
  const pending = relay.handleRequestCompleted({ tabId: 1, url: 'delayed', requestType: 'image' });
  await new Promise(resolve => setImmediate(resolve));
  relay.clearTab(1);
  finish({ ArtboardID: 'b', info: [] });
  assert.equal((await pending).status, 'stale');
  assert.equal(relay.getDataForTab(1), null);
});

test('ignores invalid tab ids and clears cache on tab removal', async () => {
  const relay = createSchemaRelay({
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ id: 'root-node' })
    }),
    sendMessage: async () => {}
  });

  await relay.handleRequestCompleted({
    tabId: -1,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/c/schema.json'
  });

  assert.equal(relay.getSchemaForTab(-1), null);

  await relay.handleRequestCompleted({
    tabId: 9,
    url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/d/schema.json'
  });

  relay.clearTab(9);
  assert.equal(relay.getSchemaForTab(9), null);
});

test('relays nested vector layers in pushes and cache pulls and clears them on navigation', async () => {
  const layer = { ddsType: 'rectangle', ddsImage: { imageUrl: 'https://dds.example.com/card.png' }, fills: [] };
  const sent = [];
  const relay = createSchemaRelay({
    fetchImpl: async (url) => ({ ok: true, json: async () => url.includes('schema') ? { id: url } : { info: [{ layers: [layer] }] } }),
    sendMessage: async (tabId, payload) => sent.push(payload)
  });
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-v1' });
  await relay.handleRequestCompleted({ tabId: 1, url: 'image', requestType: 'image' });
  assert.deepEqual(sent.at(-1).layerDataIndex[layer.ddsImage.imageUrl], layer);
  assert.deepEqual(relay.handleRuntimeMessage({ type: 'GET_SCHEMA' }, { tab: { id: 1 } }).layerDataIndex[layer.ddsImage.imageUrl], layer);
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-v2' });
  assert.equal(relay.getDataForTab(1).layerDataIndex, null);
});

test('keeps initial image data when the first schema arrives while image JSON is loading', async () => {
  let finishImage;
  const relay = createSchemaRelay({
    fetchImpl: async (url) => ({
      ok: true,
      json: async () => url === 'image' ? new Promise((resolve) => { finishImage = resolve; }) : { id: 'root' }
    })
  });
  const imagePending = relay.handleRequestCompleted({ tabId: 1, url: 'image', requestType: 'image' });
  await new Promise((resolve) => setImmediate(resolve));
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema' });
  finishImage({ info: [] });
  assert.equal((await imagePending).status, 'ok');
  assert.deepEqual(relay.getDataForTab(1).imageData, { info: [] });
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema' });
  assert.deepEqual(relay.getDataForTab(1).imageData, { info: [] });
});

test('drops images started before any schema when two different designs have since arrived', async () => {
  let finishImage;
  const relay = createSchemaRelay({
    fetchImpl: async (url) => ({
      ok: true, json: async () => url === 'image' ? new Promise((resolve) => { finishImage = resolve; }) : { id: url }
    })
  });
  const pending = relay.handleRequestCompleted({ tabId: 1, url: 'image', requestType: 'image' });
  await new Promise((resolve) => setImmediate(resolve));
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-v1' });
  await relay.handleRequestCompleted({ tabId: 1, url: 'schema-v2' });
  finishImage({ info: [] });
  assert.equal((await pending).status, 'stale');
});
