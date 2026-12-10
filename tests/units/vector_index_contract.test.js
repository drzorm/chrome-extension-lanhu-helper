const test = require('node:test');
const assert = require('node:assert/strict');
const { buildVectorIndex, VECTOR_ANALYZER_KEYS } = require('../../src/core/source/build-vector-index.mts');
const composition = require('../../src/extension/vector-composition.mts');

const stub = () => new Proxy({}, { get: () => () => null });

test('the composition provides every analyzer port and builds an empty index without errors', () => {
  assert.equal(composition.buildLayerDataIndex({ info: [] }), null);
  assert.equal(composition.buildLayerDataIndex(null), null);
  assert.ok(VECTOR_ANALYZER_KEYS.length > 0);
  assert.equal(new Set(VECTOR_ANALYZER_KEYS).size, VECTOR_ANALYZER_KEYS.length);
});

test('a missing analyzer port fails fast with the missing key instead of failing later or never', () => {
  for (const missing of ['compile_notch_card', 'resolve_merged_plate', 'url_keys', 'compile_page_band']) {
    const table = new Proxy(
      {},
      {
        get: (_, key) => (key === missing ? undefined : () => null),
      }
    );
    assert.throws(
      () => buildVectorIndex({ info: [] }, table),
      (error) => error instanceof TypeError && error.message === `vector index analyzer missing: ${missing}`,
      missing
    );
  }
  // All ports present: the guard passes and the empty document returns null.
  assert.equal(buildVectorIndex({ info: [] }, stub()), null);
});