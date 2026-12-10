const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { VECTOR_FACT_PREFIXES } = require('../../src/core/source/vector-index.mts');

const productionFiles = [];
const walk = (directory) => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name).replaceAll('\\', '/');
    if (entry.isDirectory()) walk(file);
    else if (/\.(mts|mjs|ts)$/.test(entry.name)) productionFiles.push(file);
  }
};
walk('src');

// Slot literals are written as `prefix:${id}` in producers and as the first
// argument of the typed accessor in consumers. A typo in either form silently
// disables a rule, so the set used in source must equal the declared set.
const slotPattern = new RegExp('`([A-Za-z][A-Za-z0-9]*):\\$\\{', 'g');
const accessorPattern = /readVectorFact\([^,]+,\s*'([A-Za-z][A-Za-z0-9]*)'/g;

test('vector index slot literals match the declared fact prefixes exactly', () => {
  const used = new Map();
  for (const file of productionFiles) {
    if (file.endsWith('src/core/source/vector-index.mts')) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(slotPattern)) {
      const files = used.get(match[1]) || [];
      files.push(file);
      used.set(match[1], files);
    }
    for (const match of source.matchAll(accessorPattern)) {
      const files = used.get(match[1]) || [];
      files.push(file);
      used.set(match[1], files);
    }
  }
  assert.deepStrictEqual(
    [...used.keys()].sort(),
    [...VECTOR_FACT_PREFIXES].sort(),
    `slot prefixes: ${JSON.stringify(Object.fromEntries(used))}`
  );
  for (const [prefix, files] of used) {
    assert.ok(files.length >= 2, `slot ${prefix} needs a producer and a consumer: ${files.join(', ')}`);
  }
});

test('the runtime prefix list stays test-only and no production module imports it', () => {
  for (const file of productionFiles) {
    if (file.endsWith('src/core/source/vector-index.mts')) continue;
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /VECTOR_FACT_PREFIXES/, `${file} imports the test-only list`);
  }
});