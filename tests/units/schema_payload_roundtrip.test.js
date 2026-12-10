const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { stripRuntimeIndexSlots } = require('../../src/core/source/vector-index.mts');

// The index still crosses chrome.storage.session, which serializes to JSON, and the
// Worker converts its restored copy. A round-tripped payload must convert exactly
// like the in-memory one: no prototypes, no symbol slots, own null alias authoritative.
const fixtures = ['audit-tab.json', 'svg-panel.json', 'ps-text-and-point-effects.json'];
const cases = (data) => (data.schema ? [data.schema] : Array.isArray(data.nodes) ? data.nodes : data.type ? [data] : []);

test('a JSON round-trip keeps the restored snapshot conversion byte-identical', () => {
  let built = 0;
  let converted = 0;
  for (const name of fixtures) {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', name), 'utf8'));
    const index = stripRuntimeIndexSlots(buildLayerDataIndex(data));
    // Node-only fixtures (no info/layers) publish no index; they still convert.
    if (!index) continue;
    built += 1;
    const wire = JSON.parse(JSON.stringify(index));
    // Serialization must preserve every own alias/fact key; prototypes are not part of
    // the contract (the in-memory index is null-prototype, the wire object is plain).
    assert.deepEqual(Object.keys(wire).sort(), Object.keys(index).sort(), name);
    assert.equal(Object.getOwnPropertySymbols(wire).length, 0, name);
    const imageData = normalizeImageData(data);
    for (const schema of cases(data)) {
      converted += 1;
      for (const imageScale of [1, 2]) {
        const options = { imageScale, imageFormat: 'webp' };
        const direct = buildTreeData(schema, imageData, { ...options, layerDataIndex: index });
        const received = buildTreeData(schema, imageData, { ...options, layerDataIndex: wire });
        assert.equal(JSON.stringify(received), JSON.stringify(direct), `${name}@${imageScale}`);
      }
    }
    // Inputs stay untouched by serialization.
    assert.equal(JSON.stringify(data), JSON.stringify(JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', name), 'utf8'))));
  }
  assert.ok(built > 0, 'no fixture published an index');
  assert.ok(converted > 0, 'no fixture published a schema case');
});

test('the stored snapshot has no runtime containers', () => {
  for (const name of fixtures) {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures', name), 'utf8'));
    const raw = buildLayerDataIndex(data);
    const payload = stripRuntimeIndexSlots(raw);
    const visit = (value, at) => {
      if (value instanceof Map || value instanceof Set || typeof value === 'function' || typeof value === 'symbol') {
        assert.fail(`non-JSON value at ${at}`);
      }
      if (Array.isArray(value)) value.forEach((entry, i) => visit(entry, `${at}[${i}]`));
      else if (value && typeof value === 'object') {
        for (const key of Object.keys(value)) visit(value[key], `${at}.${key}`);
      }
    };
    visit(payload, name);
    assert.doesNotThrow(() => JSON.stringify(payload), name);
  }
});