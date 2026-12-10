const test = require('node:test');
const assert = require('node:assert/strict');
const { VECTOR_CONFLICTS } = require('../../src/core/source/vector-aliases.mts');
const { stripRuntimeIndexSlots } = require('../../src/core/source/vector-index.mts');

test('the stored/sent vector index drops Worker-only symbol slots and stays JSON-pure', () => {
  const alias = { id: 'layer' };
  const facts = { 'crop:layer': { proof: true }, textEffects: [{ text: 'a' }] };
  const index = Object.assign(Object.create(null), facts, { 'https://assets.test/a.png': alias });
  const source = Object.create(null);
  index[VECTOR_CONFLICTS] = new Map([['https://assets.test/a.png', [source, alias]]]);
  const before = JSON.stringify(index);

  const stripped = stripRuntimeIndexSlots(index);
  assert.equal(stripped, index, 'strips in place, like the relay boundary');
  assert.deepStrictEqual(Object.getOwnPropertySymbols(index), []);
  assert.equal(Object.getPrototypeOf(index), null, 'null-prototype wire shape is preserved');
  assert.equal(index['https://assets.test/a.png'], alias, 'alias values stay by reference');
  assert.equal(JSON.stringify(index), before, 'JSON bytes are unchanged by dropping symbols');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(index)), JSON.parse(before));
});

test('non-object or empty indexes pass through the boundary unchanged', () => {
  for (const value of [null, undefined, 0, '', 'index', false]) {
    assert.equal(stripRuntimeIndexSlots(value), value);
  }
  const empty = Object.create(null);
  assert.equal(stripRuntimeIndexSlots(empty), empty);
  assert.deepStrictEqual(Object.getOwnPropertySymbols(empty), []);
  const plain = { 'box:a': null };
  assert.equal(stripRuntimeIndexSlots(plain), plain);
  assert.equal(JSON.stringify(plain), '{"box:a":null}');
});