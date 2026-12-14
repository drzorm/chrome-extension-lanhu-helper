const test = require('node:test');
const assert = require('node:assert/strict');
const { runConversionPipeline } = require('../../src/core/conversion/pipeline.mts');

const facts = () => ({ sourceLayoutStyles: new Map(), completeExports: new Map(), omittedArtworkNodes: new Set() });

test('a null parsed root skips the index getter and both remaining pipeline stages', () => {
  const calls = [];
  const input = {
    schema: null,
    get options() { throw new Error('no root must not read options for page-band insertion'); },
  };
  const prepared = facts();
  const result = runConversionPipeline(input, {
    prepare(value) { assert.equal(value, input); calls.push('prepare'); return prepared; },
    parse(value, received) {
      assert.equal(value, input);
      assert.equal(received, prepared);
      calls.push('parse');
      return null;
    },
    insertPageBand() { throw new Error('page-band must not run'); },
    insertOmittedLines() { throw new Error('omitted-lines must not run'); },
    applyWrapperShadows() { throw new Error('wrapper-shadow must not run'); },
    finish() { throw new Error('finish must not run'); },
  });
  assert.deepStrictEqual(result, []);
  assert.deepStrictEqual(calls, ['prepare', 'parse']);
});

test('pipeline reads the current index only after parse and retains the same root through both final stages', () => {
  const calls = [];
  const root = { children: [] };
  const band = { id: 'band' };
  const index = {};
  const input = {
    options: { get layerDataIndex() { throw new Error('pre-parse index must not be cached'); } },
  };
  const result = runConversionPipeline(input, {
    prepare() { calls.push('prepare'); return facts(); },
    parse() {
      calls.push('parse');
      input.options = { get layerDataIndex() { calls.push('index'); return index; } };
      return root;
    },
    insertPageBand(node, value) {
      assert.equal(node, root);
      assert.equal(value, index);
      calls.push('band');
      node.children.unshift(band);
    },
    insertOmittedLines(node, value) {
      assert.equal(node, root);
      assert.equal(value, index);
      calls.push('line');
    },
    applyWrapperShadows(node, value) {
      assert.equal(node, root);
      assert.equal(value, index);
      calls.push('shadow');
    },
    finish(node) {
      assert.equal(node, root);
      assert.equal(node.children[0], band);
      calls.push('finish');
      node.done = true;
    },
  });
  assert.equal(result[0], root);
  assert.equal(root.done, true);
  assert.deepStrictEqual(calls, ['prepare', 'parse', 'index', 'band', 'line', 'shadow', 'finish']);
});

for (const stop of ['prepare', 'parse', 'index', 'band', 'line', 'shadow', 'finish']) {
  test(`pipeline propagates the exact ${stop} failure without downstream work or empty-success fallback`, () => {
    const calls = [];
    const failure = new Error(`failure at ${stop}`);
    const step = name => {
      calls.push(name);
      if (name === stop) throw failure;
    };
    const input = { options: { get layerDataIndex() { step('index'); return {}; } } };
    const stages = {
      prepare() { step('prepare'); return facts(); },
      parse() { step('parse'); return { children: [] }; },
      insertPageBand() { step('band'); },
      insertOmittedLines() { step('line'); },
      applyWrapperShadows() { step('shadow'); },
      finish() { step('finish'); },
    };
    assert.throws(() => runConversionPipeline(input, stages), error => error === failure);
    const order = ['prepare', 'parse', 'index', 'band', 'line', 'shadow', 'finish'];
    assert.deepStrictEqual(calls, order.slice(0, order.indexOf(stop) + 1));
  });
}
