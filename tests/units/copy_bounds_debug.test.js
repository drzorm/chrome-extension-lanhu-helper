const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');

// Build the real serializer with the same compile-time constant scripts/build.js
// uses, so the release branch is exercised instead of the Node default.
const bundle = (define) => {
  const result = esbuild.buildSync({
    absWorkingDir: path.resolve(__dirname, '../..'),
    entryPoints: ['src/core/output/json.mts'],
    bundle: true, write: false, format: 'iife', globalName: 'lanhuCopyFormatter',
    platform: 'neutral', target: 'chrome102',
    define: { __LANHU_DEBUG__: define }
  });
  const text = result.outputFiles[0].text;
  assert.doesNotMatch(text, /typeof __LANHU_DEBUG__/, 'build constant must be substituted');
  const context = { console };
  vm.runInNewContext(text, context);
  return { stringifyNodeForCopy: context.lanhuCopyFormatter.stringifyNodeForCopy, text };
};

const node = () => ({
  type: 'block', id: 'root', bounds: { left: 10, top: 20, width: 30, height: 40 },
  style: { display: 'block' }, children: [
    { type: 'text', text: 'hi', bounds: { left: 12, top: 22, width: 5, height: 8 } },
    { type: 'block', children: [], _meta: { bounds: { left: 0, top: 0, width: 1, height: 1 } } }
  ]
});

test('release bundles omit source bounds at every level and keep the rest of the payload', () => {
  const copied = JSON.parse(bundle('false').stringifyNodeForCopy(node()));
  assert.equal(Object.hasOwn(copied, 'bounds'), false);
  assert.equal(Object.hasOwn(copied.children[0], 'bounds'), false);
  assert.equal(Object.hasOwn(copied.children[1]._meta, 'bounds'), false, 'nested metadata follows the same key rule');
  assert.equal(copied.style.display, 'block');
  assert.equal(copied.children[0].text, 'hi');
  assert.equal(copied.id, undefined);
});

test('the serializer default keeps source bounds in dev builds and drops them on request', () => {
  const { stringifyNodeForCopy } = bundle('true');
  const copied = JSON.parse(stringifyNodeForCopy(node()));
  assert.deepEqual(copied.bounds, { left: 10, top: 20, width: 30, height: 40 });
  assert.deepEqual(copied.children[0].bounds, { left: 12, top: 22, width: 5, height: 8 });
  assert.equal(Object.hasOwn(JSON.parse(stringifyNodeForCopy(node(), { includeBounds: false })), 'bounds'), false);
});