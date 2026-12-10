const test = require('node:test');
const assert = require('node:assert/strict');
const { runContentFixture } = require('../helpers/test-module');

test('Content fixture rejects direct serializer and renderer dependencies absent from its entry', () => {
  for (const [specifier, file] of [
    ['../../core/output/json.mts', './src/core/output/json.mts'],
    ['./ui/tree-renderer.mts', './src/extension/content/ui/tree-renderer.mts']
  ]) {
    assert.throws(
      () => runContentFixture(`import ${JSON.stringify(specifier)};`, {}),
      { message: `unexpected fixture dependency ${file}` }
    );
  }
});
