const test = require('node:test');
const assert = require('node:assert/strict');
const { createSchemaRelay } = require('../../src/extension/background/schema-relay.mts');

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const waitFor = async predicate => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > 1000) throw new Error('condition not reached');
    await new Promise(resolve => setImmediate(resolve));
  }
};
const createStorage = () => ({
  data: {},
  writes: [],
  async get() { return structuredClone(this.data); },
  async set(values) {
    Object.assign(this.data, structuredClone(values));
    this.writes.push(...Object.values(values).map(value => JSON.parse(value)));
  },
  async remove(key) { delete this.data[key]; },
});
const schemaUrl = version => `https://schema.test/${version}/schema.json`;
const apiUrl = version => `https://lanhuapp.com/api/project/image?version=${version}`;
const imageUrl = version => `https://assets.test/${version}.json`;
const createFixture = (rootMode = 'rootless', storage = createStorage(), overrides = {}) => {
  const bodies = new Map();
  for (const version of ['a', 'b', 'c']) {
    const root = rootMode === 'unique-root' ? version : 'reused-root';
    bodies.set(schemaUrl(version), { tag: version, layerId: rootMode === 'rootless' ? -17 : root });
    bodies.set(apiUrl(version), { result: { versions: [{ id: version, json_url: imageUrl(version) }] } });
    bodies.set(imageUrl(version), {
      tag: version,
      ...(rootMode === 'rootless' ? {} : { ArtboardID: root }),
      info: [],
    });
  }
  const fixture = {
    storage, bodies, fetched: [], resolved: [], prepared: [], sent: [],
    resolve: async version => schemaUrl(version),
    read: async url => {
      assert.ok(bodies.has(url), `unexpected URL ${url}`);
      return bodies.get(url);
    },
    prepare: async image => ({ tag: image.tag, prepared: true }),
  };
  fixture.options = {
    storage,
    resolveSchemaUrl: async version => {
      fixture.resolved.push(version);
      return fixture.resolve(version);
    },
    fetchImpl: async url => {
      fixture.fetched.push(url);
      return { ok: true, json: () => fixture.read(url) };
    },
    prepareLayerIndex: async image => {
      fixture.prepared.push(image.tag);
      return fixture.prepare(image);
    },
    sendMessage: async (_, payload) => fixture.sent.push(structuredClone(payload)),
    ...overrides,
  };
  fixture.relay = createSchemaRelay(fixture.options);
  return fixture;
};
const imageRequest = (relay, version) => relay.handleRequestCompleted({ tabId: 1, url: apiUrl(version), requestType: 'image' });
const captureSchema = (relay, version) => relay.handleRequestCompleted({ tabId: 1, url: schemaUrl(version) });
const assertImage = (relay, version) => {
  const snapshot = relay.getDataForTab(1);
  assert.equal(snapshot.data.tag, version);
  assert.equal(snapshot.imageDataMissing, false);
  assert.equal(snapshot.imageData.tag, version);
  assert.deepEqual(snapshot.layerDataIndex, { tag: version, prepared: true });
};
const assertNoMixedSources = fixture => {
  for (const payload of fixture.sent) {
    if (!payload.imageDataMissing) {
      assert.equal(payload.imageData.tag, payload.data.tag);
      assert.equal(payload.layerDataIndex.tag, payload.data.tag);
    }
  }
  for (const entry of fixture.storage.writes) {
    if (entry.hasImage) {
      assert.equal(entry.image.tag, entry.schema.tag);
      assert.equal(entry.layerDataIndex.tag, entry.schema.tag);
    }
  }
};
const loadA = async fixture => {
  await fixture.relay.ensureSchema(1, 'a');
  await imageRequest(fixture.relay, 'a');
  assertImage(fixture.relay, 'a');
};

for (const mode of ['rootless', 'shared-root', 'unique-root']) {
  for (const order of ['image-first', 'schema-first']) {
    test(`${mode} ${order} pairs the prepared index only with the resolved version`, async () => {
      const fixture = createFixture(mode);
      const { relay } = fixture;
      await loadA(fixture);
      if (order === 'image-first') {
        const gate = deferred();
        fixture.resolve = async version => { await gate.promise; return schemaUrl(version); };
        assert.equal((await imageRequest(relay, 'b')).status, 'pending');
        assertImage(relay, 'a');
        const saved = JSON.parse(fixture.storage.data['lanhu-schema:1']);
        assert.equal(saved.pendingImage.versionId, 'b');
        assert.deepEqual(saved.pendingImage.index, { tag: 'b', prepared: true });
        const lookup = relay.ensureSchema(1, 'b');
        gate.resolve();
        await lookup;
      } else {
        await relay.ensureSchema(1, 'b');
        assert.equal(relay.getDataForTab(1).imageDataMissing, true);
        await imageRequest(relay, 'b');
      }
      assertImage(relay, 'b');
      assert.deepEqual(fixture.prepared, ['a', 'b'], 'staging never rebuilds an index');
      assertNoMixedSources(fixture);
    });
  }
}

test('a code capture is not assigned the latest image version without a resolved URL', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  const gate = deferred();
  fixture.resolve = async version => { await gate.promise; return schemaUrl(version); };
  await imageRequest(fixture.relay, 'b');
  await captureSchema(fixture.relay, 'b');
  assert.equal(fixture.relay.getDataForTab(1).imageDataMissing, true);
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).schemaVersion, '');
  const lookup = fixture.relay.ensureSchema(1, 'b');
  gate.resolve();
  await lookup;
  assertImage(fixture.relay, 'b');
  assert.equal(fixture.fetched.filter(url => url === schemaUrl('b')).length, 1, 'the same captured schema URL is not fetched again');
  assertNoMixedSources(fixture);
});

test('an unrelated captured URL cannot consume staged layers with the same schema root', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  const gate = deferred();
  fixture.resolve = async version => { await gate.promise; return schemaUrl(version); };
  await imageRequest(fixture.relay, 'b');
  const lookup = fixture.relay.ensureSchema(1, 'b');
  await captureSchema(fixture.relay, 'c');
  assert.equal(fixture.relay.getDataForTab(1).imageDataMissing, true);
  gate.resolve();
  assert.equal((await lookup).status, 'stale');
  assert.equal(fixture.relay.getDataForTab(1).data.tag, 'c');
  assert.equal(fixture.relay.getDataForTab(1).imageDataMissing, true);
  await fixture.relay.ensureSchema(1, 'b');
  assertImage(fixture.relay, 'b');
  assertNoMixedSources(fixture);
});

test('a captured code schema can establish version evidence without a prior panel request', async () => {
  const fixture = createFixture();
  await captureSchema(fixture.relay, 'a');
  await imageRequest(fixture.relay, 'a');
  await waitFor(() => !fixture.relay.getDataForTab(1).imageDataMissing);
  assertImage(fixture.relay, 'a');
  assert.deepEqual(fixture.resolved, ['a']);
  assert.equal(fixture.fetched.filter(url => url === schemaUrl('a')).length, 1);
});

test('an image captured before the code schema waits for its URL binding', async () => {
  const fixture = createFixture();
  await imageRequest(fixture.relay, 'a');
  assert.deepEqual(fixture.resolved, [], 'a layer capture alone does not fetch a schema');
  await captureSchema(fixture.relay, 'a');
  await waitFor(() => !fixture.relay.getDataForTab(1).imageDataMissing);
  assertImage(fixture.relay, 'a');
});

test('URL discovery for a code capture never navigates back to an older image version', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  await captureSchema(fixture.relay, 'b');
  // The image API for B has not arrived: imageVersion still names A.
  await waitFor(() => fixture.resolved.length === 2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.relay.getDataForTab(1).data.tag, 'b');
  assert.equal(fixture.relay.getDataForTab(1).imageDataMissing, true);
  assert.equal(fixture.fetched.filter(url => url === schemaUrl('a')).length, 1);
  await imageRequest(fixture.relay, 'b');
  await fixture.relay.ensureSchema(1, 'b');
  assertImage(fixture.relay, 'b');
  assertNoMixedSources(fixture);
});

test('a code-only URL lookup stages another version until its actual schema is captured', async () => {
  const fixture = createFixture();
  await captureSchema(fixture.relay, 'a');
  await imageRequest(fixture.relay, 'a');
  await waitFor(() => !fixture.relay.getDataForTab(1).imageDataMissing);
  await imageRequest(fixture.relay, 'b');
  await waitFor(() => fixture.resolved.includes('b'));
  await new Promise(resolve => setImmediate(resolve));
  assertImage(fixture.relay, 'a');
  assert.equal(fixture.fetched.includes(schemaUrl('b')), false);
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).schemaRequested, false);
  await captureSchema(fixture.relay, 'b');
  assertImage(fixture.relay, 'b');
  assertNoMixedSources(fixture);
});

test('a full panel request can follow an in-flight code-only URL discovery', async () => {
  const fixture = createFixture();
  await captureSchema(fixture.relay, 'a');
  const gate = deferred();
  fixture.resolve = async version => { await gate.promise; return schemaUrl(version); };
  await imageRequest(fixture.relay, 'b');
  const full = fixture.relay.ensureSchema(1, 'b');
  gate.resolve();
  await full;
  assertImage(fixture.relay, 'b');
});

test('a staged version, URL binding and prepared index survive Worker replacement', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  const gate = deferred();
  const read = fixture.read;
  let fetching = false;
  fixture.read = async url => {
    if (url === schemaUrl('b')) { fetching = true; await gate.promise; }
    return read(url);
  };
  await imageRequest(fixture.relay, 'b');
  const oldLookup = fixture.relay.ensureSchema(1, 'b');
  await waitFor(() => fetching);
  const saved = JSON.parse(fixture.storage.data['lanhu-schema:1']);
  assert.deepEqual(saved.resolvedSchema, { versionId: 'b', url: schemaUrl('b') });
  assert.equal(saved.pendingImage.versionId, 'b');
  const restored = createSchemaRelay({
    ...fixture.options,
    resolveSchemaUrl: () => assert.fail('the saved URL binding must suffice for a matching code capture'),
    prepareLayerIndex: () => assert.fail('the staged index must not be rebuilt'),
    fetchImpl: async url => ({ ok: true, json: async () => fixture.bodies.get(url) }),
  });
  await restored.ready;
  assertImage(restored, 'a');
  await captureSchema(restored, 'b');
  assertImage(restored, 'b');
  gate.resolve();
  await oldLookup;
  assertNoMixedSources(fixture);
});

for (const delayedStage of ['image-json', 'layer-index']) {
  test(`a superseded ${delayedStage} result cannot replace newer staged image/index evidence`, async () => {
    const fixture = createFixture();
    await loadA(fixture);
    const gate = deferred();
    let waiting = false;
    if (delayedStage === 'image-json') {
      const read = fixture.read;
      fixture.read = async url => {
        if (url === imageUrl('b')) { waiting = true; await gate.promise; }
        return read(url);
      };
    } else {
      const prepare = fixture.prepare;
      fixture.prepare = async image => {
        if (image.tag === 'b') { waiting = true; await gate.promise; }
        return prepare(image);
      };
    }
    const old = imageRequest(fixture.relay, 'b');
    await waitFor(() => waiting);
    await imageRequest(fixture.relay, 'c');
    await fixture.relay.ensureSchema(1, 'c');
    gate.resolve();
    assert.equal((await old).status, 'stale');
    assertImage(fixture.relay, 'c');
    assertNoMixedSources(fixture);
  });
}

for (const delayedStage of ['image-json', 'layer-index']) {
  test(`matching rootless layers finishing after their schema during ${delayedStage} are retained`, async () => {
    const fixture = createFixture();
    await loadA(fixture);
    const gate = deferred();
    let waiting = false;
    if (delayedStage === 'image-json') {
      const read = fixture.read;
      fixture.read = async url => {
        if (url === imageUrl('b')) { waiting = true; await gate.promise; }
        return read(url);
      };
    } else {
      const prepare = fixture.prepare;
      fixture.prepare = async image => {
        if (image.tag === 'b') { waiting = true; await gate.promise; }
        return prepare(image);
      };
    }
    const image = imageRequest(fixture.relay, 'b');
    await waitFor(() => waiting);
    await fixture.relay.ensureSchema(1, 'b');
    gate.resolve();
    assert.equal((await image).status, 'ok');
    assertImage(fixture.relay, 'b');
    assertNoMixedSources(fixture);
  });
}

for (const stage of ['revision', 'schema']) {
  for (const source of ['image', 'panel']) {
    test(`returning to cached A via ${source} revokes B during ${stage}`, async () => {
      const fixture = createFixture();
      const { relay, read } = fixture;
      await loadA(fixture);
      const gate = deferred();
      const waiting = deferred();
      const delay = async () => { waiting.resolve(); await gate.promise; };
      fixture.resolve = async version => {
        if (stage === 'revision' && version === 'b') await delay();
        return schemaUrl(version);
      };
      fixture.read = async url => {
        if (stage === 'schema' && url === schemaUrl('b')) await delay();
        return read(url);
      };
      await imageRequest(relay, 'b');
      await waiting.promise;
      const old = relay.ensureSchema(1, 'b');
      if (source === 'image') await imageRequest(relay, 'a');
      else await relay.ensureSchema(1, 'a');
      gate.resolve();
      assert.equal((await old).status, 'stale');
      assertImage(relay, 'a');
      assert.ok(fixture.sent.every(payload => payload.data.tag === 'a'));
      assert.ok(fixture.storage.writes.every(entry => entry.schema.tag === 'a'));
    });
  }
}

for (const stage of ['image-json', 'layer-index']) {
  test(`annotation loads schema independently of a stalled and failed ${stage}`, async () => {
    const fixture = createFixture();
    const { relay, read } = fixture;
    await relay.ensureSchema(1);
    const gate = deferred();
    const fail = async () => { await gate.promise; throw new Error('layer failure'); };
    if (stage === 'image-json') fixture.read = url => url === imageUrl('b') ? fail() : read(url);
    else fixture.prepare = fail;
    const image = assert.rejects(imageRequest(relay, 'b'), /layer failure/);
    try {
      await waitFor(() => fixture.sent.length === 1);
      assert.equal(fixture.sent[0].data.tag, 'b');
      assert.equal(fixture.sent[0].imageDataMissing, true);
      assert.equal(fixture.sent[0].layerDataIndex, null);
    } finally {
      gate.resolve();
      await image;
    }
    assert.deepEqual(fixture.resolved, ['b']);
    assert.equal(relay.getDataForTab(1).data.tag, 'b');
    assertNoMixedSources(fixture);
  });
}

test('annotation pulls require the route image and bound version, even after restart or layer failure', async () => {
  const fixture = createFixture();
  const { relay, bodies, read } = fixture;
  const capture = version => {
    const url = apiUrl(version) + '&image_id=image-' + version;
    bodies.set(url, bodies.get(apiUrl(version)));
    return relay.handleRequestCompleted({ tabId: 1, url, requestType: 'image' });
  };
  await relay.ensureSchema(1);
  await capture('a');
  await waitFor(() => relay.getDataForTab(1, 'image-a')?.imageData?.tag === 'a');
  assert.equal(relay.getDataForTab(1, 'image-b'), null);
  const gate = deferred();
  fixture.resolve = async version => { await gate.promise; return schemaUrl(version); };
  fixture.read = async url => {
    if (url === imageUrl('b')) throw new Error('missing layers');
    return read(url);
  };
  await assert.rejects(capture('b'), /missing layers/);
  assert.equal(relay.getDataForTab(1, 'image-b'), null);
  assertImage(relay, 'a');
  gate.resolve();
  await waitFor(() => relay.getDataForTab(1, 'image-b')?.data.tag === 'b');
  assert.equal(relay.getDataForTab(1, 'image-b').imageDataMissing, true);
  await waitFor(() => fixture.sent.at(-1).data.tag === 'b');
  const restored = createSchemaRelay(fixture.options);
  await restored.ready;
  assert.equal(restored.getDataForTab(1, 'image-a'), null);
  assert.equal(restored.getDataForTab(1, 'image-b').data.tag, 'b');
});

test('a newer staged version survives an older lookup completing first', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  const gate = deferred();
  fixture.resolve = async version => { if (version === 'b') await gate.promise; return schemaUrl(version); };
  await imageRequest(fixture.relay, 'b');
  await imageRequest(fixture.relay, 'c');
  const latest = fixture.relay.ensureSchema(1, 'c');
  gate.resolve();
  await latest;
  assertImage(fixture.relay, 'c');
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).pendingImage, null);
  assertNoMixedSources(fixture);
});

test('matching versions do not override an explicit artboard root conflict', async () => {
  const fixture = createFixture('unique-root');
  await loadA(fixture);
  await fixture.relay.ensureSchema(1, 'b');
  fixture.bodies.set(imageUrl('b'), { tag: 'b', ArtboardID: 'not-b', info: [] });
  assert.equal((await imageRequest(fixture.relay, 'b')).status, 'pending');
  assert.equal(fixture.relay.getDataForTab(1).imageDataMissing, true);
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).pendingImage.rootId, 'not-b');
});

test('missing version metadata cannot inherit the previous image version or attach rootless layers', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  fixture.bodies.set(apiUrl('b'), { result: { versions: [{ json_url: imageUrl('b') }] } });
  assert.equal((await imageRequest(fixture.relay, 'b')).status, 'pending');
  assertImage(fixture.relay, 'a');
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).imageVersion, '');
  assert.equal((await fixture.relay.ensureSchema(1)).status, 'pending');
  assertNoMixedSources(fixture);
});

test('a first version binding cannot bless a legacy rootless active image of unknown ownership', async () => {
  const fixture = createFixture();
  await captureSchema(fixture.relay, 'a');
  fixture.bodies.set(apiUrl('b'), { result: { versions: [{ json_url: imageUrl('b') }] } });
  await imageRequest(fixture.relay, 'b');
  assert.equal(fixture.relay.getDataForTab(1).imageData.tag, 'b', 'the legacy unversioned capture behavior is unchanged');
  await fixture.relay.ensureSchema(1, 'a');
  assert.equal(fixture.relay.getDataForTab(1).imageDataMissing, true, 'the new version evidence does not identify those old layers');
  await imageRequest(fixture.relay, 'a');
  assertImage(fixture.relay, 'a');
});

test('an unavailable revision retains the old pair and allows a later URL-based retry', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  fixture.resolve = async () => null;
  await imageRequest(fixture.relay, 'b');
  await fixture.relay.ensureSchema(1, 'b');
  assertImage(fixture.relay, 'a');
  fixture.resolve = async version => schemaUrl(version);
  await fixture.relay.ensureSchema(1, 'b');
  assertImage(fixture.relay, 'b');
  assertNoMixedSources(fixture);
});

test('a versioned image crossing a newer schema capture is staged for its own version lookup', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  fixture.resolve = async () => null;
  const gate = deferred();
  let waiting = false;
  const prepare = fixture.prepare;
  fixture.prepare = async image => {
    if (image.tag === 'b') { waiting = true; await gate.promise; }
    return prepare(image);
  };
  const image = imageRequest(fixture.relay, 'b');
  await waitFor(() => waiting);
  // The code page captures B's schema while B's layer index is still being
  // prepared, and the revision endpoint cannot confirm the version yet.
  await captureSchema(fixture.relay, 'b');
  gate.resolve();
  assert.equal((await image).status, 'pending');
  assert.equal(fixture.relay.getDataForTab(1).url, schemaUrl('b'));
  assert.equal(fixture.relay.getDataForTab(1).imageDataMissing, true);
  const saved = JSON.parse(fixture.storage.data['lanhu-schema:1']);
  assert.equal(saved.pendingImage.versionId, 'b');
  assert.deepEqual(saved.pendingImage.index, { tag: 'b', prepared: true }, 'the prepared index is kept');

  fixture.resolve = async version => schemaUrl(version);
  assert.equal((await fixture.relay.ensureSchema(1, 'b')).status, 'ok');
  assertImage(fixture.relay, 'b');
  assertNoMixedSources(fixture);
});

test('a code capture without version evidence still pairs its layers by root', async () => {
  const fixture = createFixture('shared-root');
  fixture.resolve = async () => null;
  await captureSchema(fixture.relay, 'a');
  assert.equal((await imageRequest(fixture.relay, 'a')).status, 'ok');
  assertImage(fixture.relay, 'a');
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).pendingImage, null);
});

test('a rootless versioned image waits for the optional revision lookup instead of guessing', async () => {
  const fixture = createFixture();
  fixture.resolve = async () => null;
  await captureSchema(fixture.relay, 'a');
  assert.equal((await imageRequest(fixture.relay, 'a')).status, 'pending');
  const snapshot = fixture.relay.getDataForTab(1);
  assert.equal(snapshot.data.tag, 'a');
  assert.equal(snapshot.imageDataMissing, true, 'rootless layers are never attached without version evidence');
  const saved = JSON.parse(fixture.storage.data['lanhu-schema:1']);
  assert.equal(saved.schemaVersion, '');
  assert.equal(saved.hasImage, false);
  assert.equal(saved.pendingImage.versionId, 'a');
  assert.deepEqual(saved.pendingImage.index, { tag: 'a', prepared: true }, 'the prepared index stays staged');

  // The lookup is the retry point; recovering it pairs the staged layers.
  fixture.resolve = async version => schemaUrl(version);
  assert.equal((await fixture.relay.ensureSchema(1, 'a')).status, 'ok');
  assertImage(fixture.relay, 'a');
  assertNoMixedSources(fixture);
});

test('a versioned schema rejects another version image even when the root matches', async () => {
  const fixture = createFixture('shared-root');
  await captureSchema(fixture.relay, 'a');
  await imageRequest(fixture.relay, 'a');
  await waitFor(() => JSON.parse(fixture.storage.data['lanhu-schema:1']).schemaVersion === 'a');
  // A reused artboard root must not pair version b's layers with version a's schema.
  assert.equal((await imageRequest(fixture.relay, 'b')).status, 'pending');
  assertImage(fixture.relay, 'a');
  const saved = JSON.parse(fixture.storage.data['lanhu-schema:1']);
  assert.equal(saved.schemaVersion, 'a');
  assert.equal(saved.pendingImage.versionId, 'b');
  assert.equal(saved.pendingImage.rootId, 'reused-root');
});

test('a stale image waiting for its version never replaces the captured schema', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  const gate = deferred();
  let waiting = false;
  let reads = 0;
  const read = fixture.read;
  fixture.read = async url => {
    if (url === imageUrl('a') && ++reads === 1) { waiting = true; await gate.promise; }
    return read(url);
  };
  const stale = imageRequest(fixture.relay, 'a');
  await waitFor(() => waiting);
  // Design B's code schema arrives while the previous design's layers are late.
  await captureSchema(fixture.relay, 'b');
  const pushed = fixture.sent.length;
  gate.resolve();
  assert.equal((await stale).status, 'pending');
  await waitFor(() => fixture.resolved.length >= 3);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fixture.relay.getDataForTab(1).url, schemaUrl('b'), 'the captured schema stays authoritative');
  assert.equal(fixture.sent.length, pushed, 'a stale image version must not push another design');
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).pendingImage.versionId, 'a');
});

test('two versions explicitly resolving to one schema URL still replace the image/index pair', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  fixture.resolve = async () => schemaUrl('a');
  await imageRequest(fixture.relay, 'b');
  await fixture.relay.ensureSchema(1, 'b');
  const snapshot = fixture.relay.getDataForTab(1);
  assert.equal(snapshot.url, schemaUrl('a'));
  assert.equal(snapshot.imageData.tag, 'b');
  assert.deepEqual(snapshot.layerDataIndex, { tag: 'b', prepared: true });
  assert.equal(JSON.parse(fixture.storage.data['lanhu-schema:1']).schemaVersion, 'b');
});

test('clearing a tab during resolution discards staged version/index evidence', async () => {
  const fixture = createFixture();
  await loadA(fixture);
  const gate = deferred();
  fixture.resolve = async version => { await gate.promise; return schemaUrl(version); };
  await imageRequest(fixture.relay, 'b');
  const lookup = fixture.relay.ensureSchema(1, 'b');
  const sentBeforeClear = fixture.sent.length;
  await fixture.relay.clearTab(1);
  gate.resolve();
  assert.equal((await lookup).status, 'stale');
  assert.equal(fixture.relay.getDataForTab(1), null);
  assert.equal(fixture.sent.length, sentBeforeClear);
  assert.deepEqual(fixture.storage.data, {});
});

test('quota fallback drops bulky layers but retains the verified schema source identity', async () => {
  const storage = createStorage();
  const set = storage.set.bind(storage);
  storage.set = async values => {
    if (Object.values(values).some(raw => { const e = JSON.parse(raw); return e.hasImage || e.pendingImage; })) throw new Error('quota');
    await set(values);
  };
  const fixture = createFixture('rootless', storage, { warn: () => {} });
  await loadA(fixture);
  const restored = createSchemaRelay({
    ...fixture.options,
    resolveSchemaUrl: () => assert.fail('the schema-only snapshot retained its version'),
  });
  await restored.ready;
  await restored.ensureSchema(1, 'a');
  const saved = JSON.parse(storage.data['lanhu-schema:1']);
  assert.equal(saved.schemaVersion, 'a');
  assert.equal(saved.schemaRequested, true);
  assert.deepEqual(saved.resolvedSchema, { versionId: 'a', url: schemaUrl('a') });
  assert.equal(restored.getDataForTab(1).imageDataMissing, true);
});
