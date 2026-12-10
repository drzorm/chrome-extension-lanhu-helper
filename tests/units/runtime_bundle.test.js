const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const esbuild = require('esbuild');

const bundle = (entry, debug = false, minify = false) => esbuild.buildSync({ entryPoints: [entry], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'chrome102', metafile: true, minify,
  define: { __LANHU_DEBUG__: debug ? 'true' : 'false', __LANHU_UI_CSS__: JSON.stringify('') } });

test('background bundle runs conversion without importScripts and excludes Content UI/state modules', async () => {
  const result = bundle('src/extension/background/entry.mts');
  const inputs = Object.keys(result.metafile.inputs);
  assert.ok(inputs.some((file) => file.endsWith('src/extension/background/schema-relay.mts')));
  assert.ok(inputs.includes('src/extension/platform/verify-vector-assets.mts'));
  assert.equal(inputs.some((file) => file.startsWith('src/extension/content/')), false);
  const output = Object.values(result.metafile.outputs)[0];
  for (const file of ['src/extension/background/tree-conversion.mts', 'src/core/conversion/pipeline.mts',
    'src/core/conversion/rules/layout/image-consumption.mts']) {
    assert.ok(output.inputs[file]?.bytesInOutput > 0, `missing background conversion: ${file}`);
  }
  const listeners = {};
  const pushed = [];
  const storage = {};
  const context = {
    URL, AbortController, structuredClone, setTimeout, clearTimeout,
    console: { log() {}, warn() {}, error(message, error) { throw error || new Error(message); } },
    fetch: async () => ({ ok: true, json: async () => ({ id: 'bundled-schema', type: 'lanhupage' }) }),
    chrome: {
      storage: { session: { get: async () => storage, set: async (value) => Object.assign(storage, value),
        remove: async (key) => { delete storage[key]; } } },
      tabs: { query: async () => [{ id: 7 }], sendMessage: async (id, payload) => pushed.push({ id, payload }),
        onRemoved: { addListener: (callback) => { listeners.removed = callback; } } },
      webRequest: { onCompleted: { addListener: (callback) => { listeners.request = callback; } } },
      runtime: { onMessage: { addListener: (callback) => { listeners.message = callback; } } }
    }
  };
  vm.runInNewContext(result.outputFiles[0].text, context);
  await listeners.request({ tabId: 7, url: 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/test/schema.json' });
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].id, 7);
  assert.equal(JSON.stringify(pushed[0].payload), JSON.stringify({ type: 'SCHEMA_CHANGED' }));
  assert.equal(listeners.message({ type: 'GET_SCHEMA' }, { tab: { id: 7 } }, () => {
    throw new Error('GET_SCHEMA pull must not be answered');
  }), false);
  const converted = await new Promise((resolve) => {
    assert.equal(listeners.message({ type: 'CONVERT_TREE', requestId: 3, imageScale: 2, imageFormat: 'webp' },
      { tab: { id: 7 } }, resolve), true);
  });
  assert.equal(converted.status, 'ok');
  assert.equal(converted.requestId, 3);
  assert.equal(converted.tree[0].id, 'bundled-schema');
  assert.deepEqual(Object.keys(converted).sort(), ['designKey', 'imageStatsByKey', 'requestId', 'status', 'tree']);
  const missingTab = await new Promise((resolve) => {
    assert.equal(listeners.message({ type: 'CONVERT_TREE', requestId: 4, imageScale: 1, imageFormat: 'png' },
      { tab: { id: 8 } }, resolve), true);
  });
  assert.equal(missingTab.status, 'empty');
});

test('release bundles mount a closed ShadowRoot while dev bundles stay inspectable', () => {
  for (const [debug, mode] of [[false, 'closed'], [true, 'open']]) {
    const output = bundle('src/extension/content/entry.mts', debug, true).outputFiles[0].text;
    assert.ok(output.includes(`attachShadow({mode:${JSON.stringify(mode)}})`),
      `unexpected ShadowRoot mode for debug=${debug}`);
  }
});

test('context bundles emit no shared runtime modules', () => {
  const background = Object.values(bundle('src/extension/background/entry.mts').metafile.outputs)[0];
  const content = Object.values(bundle('src/extension/content/entry.mts').metafile.outputs)[0];
  const shared = Object.keys(background.inputs).filter(file =>
    background.inputs[file].bytesInOutput > 0 && (content.inputs[file]?.bytesInOutput ?? 0) > 0);
  assert.deepEqual(shared, []);
});

test('content dependency graph consumes the strict TS state and excludes the relay', () => {
  const result = bundle('src/extension/content/entry.mts');
  const inputs = Object.keys(result.metafile.inputs);
  assert.ok(inputs.some((file) => file.endsWith('src/extension/content/state/tree-state.ts')));
  assert.equal(inputs.some((file) => file.startsWith('src/extension/background/')), false);
  for (const file of ['verify-vector-assets.mts', 'vector-asset-loader.mts', 'card-svg.mts', 'bitmap-pixels.mts', 'gradient-card-asset.mts']) {
    assert.equal(inputs.some((input) => input.endsWith(`/${file}`)), false, `worker-only dependency ${file}`);
  }
  assert.ok(inputs.some((file) => file.endsWith('src/core/output/json.mts')));
  for (const name of ['extension/design-conversion', 'core/conversion/pipeline', 'core/conversion/parse-node']) {
    assert.equal(inputs.includes(`src/${name}.mts`), false, `converter leaked into Content: ${name}`);
  }
  assert.equal(inputs.includes('src/extension/vector-composition.mts'), false);
  const output = Object.values(result.metafile.outputs)[0];
  for (const file of ['build-vector-index.mts', 'vector-groups.mts', 'vector-merge-groups.mts', 'export-evidence.mts', 'export-groups.mts', 'rounded-shape.mts', 'source-background.mts', 'page-band.mts', 'clipped-card-row.mts', 'omitted-dividers.mts', 'ps/canonical-board.mts', 'ps/notch-card.mts', 'ps/text-and-stroke.mts', 'dds/padded-image.mts']) {
    assert.equal(output.inputs[`src/core/source/${file}`]?.bytesInOutput ?? 0, 0, `index-only code emitted in content: ${file}`);
  }
  assert.equal(output.inputs['src/core/assets/vector-equivalence.mts']?.bytesInOutput ?? 0, 0);
  assert.doesNotMatch(result.outputFiles[0].text, /buildLayerDataIndex|buildTreeData|createTreeConverter|compileExportedSlice|compileNotchCard|compilePsPointText|compileTextEffects|compileFrameEffect/);
  for (const [file, input] of Object.entries(output.inputs)) {
    if (file.startsWith('src/core/conversion/') || file.startsWith('src/core/source/') ||
      file.startsWith('src/core/assets/')) assert.equal(input.bytesInOutput, 0, `conversion/source/asset code emitted: ${file}`);
  }
  assert.ok(inputs.some((file) => file.endsWith('src/extension/content/ui/mount.mts')));
  for (const file of ['page/selection.mts', 'ui/tree-selection.mts', 'ui/tree-renderer.mts', 'ui/panel.mts', 'ui/remarks.mts', 'platform/clipboard.mts', 'platform/settings.mts', 'platform/tree-feed.mts']) {
    assert.ok(inputs.some((input) => input.endsWith(`src/extension/content/${file}`)));
  }
});
