const test = require('node:test');
const assert = require('node:assert/strict');
const { adaptDdsConversionInput, createDdsSourceAdapter } = require('../../src/core/source/adapters/dds-conversion.mts');
const { adaptVectorDocument } = require('../../src/core/source/adapters/vector-document.mts');
const { runConversionPipeline } = require('../../src/core/conversion/pipeline.mts');
const { createImageLookupKeys } = require('../../src/core/assets/image-url.mts');

test('DDS conversion adapter retains raw references and does not enumerate the schema', () => {
  const reads = [];
  const schema = new Proxy(
    {},
    {
      get(_, key) {
        reads.push(String(key));
        throw new Error(`schema read: ${String(key)}`);
      },
      ownKeys() {
        throw new Error('schema enumerated');
      },
    }
  );
  const imageData = { entries: new Map() };
  const options = { layerDataIndex: { 'fact:root': true }, imageScale: 2 };
  const input = adaptDdsConversionInput({ schema, imageData, options });
  assert.equal(input.schema, schema);
  assert.equal(input.imageData, imageData);
  assert.equal(input.options, options);
  assert.deepEqual(reads, []);

  const defaults = adaptDdsConversionInput({ schema: null });
  assert.equal(defaults.schema, null);
  assert.equal(defaults.imageData, undefined);
  assert.deepEqual(defaults.options, {});
});

test('conversion pipeline keeps source, tree, page band and output pass order', () => {
  const input = adaptDdsConversionInput({ schema: {}, options: { layerDataIndex: 'index' } });
  const prepared = { sourceLayoutStyles: new Map(), completeExports: new Map(), omittedArtworkNodes: new Set() };
  const root = { children: [] };
  const calls = [];
  const stages = {
    prepare(received) {
      assert.equal(received, input);
      calls.push('prepare');
      return prepared;
    },
    parse(received, facts) {
      assert.equal(received, input);
      assert.equal(facts, prepared);
      calls.push('parse');
      return root;
    },
    insertPageBand(node, index) {
      assert.equal(node, root);
      assert.equal(index, 'index');
      calls.push('band');
    },
    insertOmittedLines(node, index) {
      assert.equal(node, root);
      assert.equal(index, 'index');
      calls.push('line');
    },
    applyWrapperShadows(node, index) {
      assert.equal(node, root);
      assert.equal(index, 'index');
      calls.push('shadow');
    },
    finish(node) {
      assert.equal(node, root);
      calls.push('finish');
    },
  };
  assert.deepEqual(runConversionPipeline(input, stages), [root]);
  assert.deepEqual(calls, ['prepare', 'parse', 'band', 'line', 'shadow', 'finish']);

  const stopped = [];
  assert.deepEqual(
    runConversionPipeline(input, {
      prepare() {
        stopped.push('prepare');
        return prepared;
      },
      parse() {
        stopped.push('parse');
        return null;
      },
      insertPageBand() {
        stopped.push('band');
      },
      insertOmittedLines() {
        stopped.push('line');
      },
      applyWrapperShadows() {
        stopped.push('shadow');
      },
      finish() {
        stopped.push('finish');
      },
    }),
    []
  );
  assert.deepEqual(stopped, ['prepare', 'parse']);
});

test('DDS source adapter owns the image index and conversion input boundary', () => {
  const adapter = createDdsSourceAdapter(createImageLookupKeys(URL));
  const schema = { id: 'root' };
  const raw = {
    info: [
      {
        image: { imageUrl: 'https://assets.test/a.png', width: 10, height: 20 },
        ddsImage: { imageUrl: 'https://preview.test/a.png' },
      },
    ],
  };
  const input = adapter.adaptConversionInput({ schema, imageData: raw, options: { imageScale: 2 } });
  assert.equal(input.schema, schema);
  assert.equal(input.imageData, raw);
  assert.equal(input.options.imageScale, 2);
  assert.ok(adapter.normalizeImageData(raw).entries.size > 0);
  assert.ok(adapter.readImageMappings({ 'https://assets.test/a.png': { image: 'https://cdn.test/a.png' } }).entries.size > 0);
});

test('vector document adapter exposes raw identity indexes without rewriting the input', () => {
  const firstChild = { id: 'child', parentID: 'dup' };
  const secondChild = { id: 'child', parentID: 'dup' };
  const firstDuplicate = { id: 'dup', layers: [firstChild, secondChild] };
  const secondDuplicate = { id: 'dup' };
  const shared = { id: 'shared' };
  const document = { info: [firstDuplicate, secondDuplicate, shared, shared, null], ArtboardID: 'dup' };
  const before = JSON.stringify(document);

  const adapted = adaptVectorDocument(document);
  assert.equal(adapted.document, document);
  assert.equal(adapted.rawIndex.nodes.length, 5);
  assert.deepEqual(adapted.nodes, [firstDuplicate, firstChild, secondChild, secondDuplicate, shared]);
  assert.equal(adapted.nodes[0], firstDuplicate);
  assert.equal(adapted.nodes[1], firstChild);
  assert.equal(adapted.counts.get('dup'), 2);
  assert.equal(adapted.counts.get('child'), 2);
  assert.equal(adapted.counts.get('shared'), 1);
  assert.deepEqual(adapted.childrenByParent.get('dup'), [firstChild, secondChild]);
  assert.equal(JSON.stringify(document), before);

  const empty = adaptVectorDocument(null);
  assert.equal(empty.document, null);
  assert.deepEqual(empty.nodes, []);
  assert.equal(empty.childrenByParent.size, 0);
  assert.equal(empty.counts.size, 0);
});

test('vector document adapter keeps cycle termination and shared-reference identity', () => {
  const cycle = { id: 'cycle' };
  cycle.layers = [cycle];
  const adapted = adaptVectorDocument({ info: [cycle] });
  assert.equal(adapted.nodes.length, 1);
  assert.equal(adapted.nodes[0], cycle);
  assert.equal(adapted.childrenByParent.size, 0);
});