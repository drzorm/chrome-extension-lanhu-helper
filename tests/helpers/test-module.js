// Test-side module adaptation only. Runtime bundles never import this file.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const vm = require('node:vm');
const esbuild = require('esbuild');
const projectRoot = path.resolve(__dirname, '../..');
const stateFile = path.resolve(__dirname, '../../src/extension/content/state/tree-state.ts');
let state;
function treeStateModule() {
  if (!state) {
    const compiled = new Module(stateFile, module);
    const code = esbuild.transformSync(fs.readFileSync(stateFile, 'utf8'), { loader: 'ts', format: 'cjs' }).code;
    compiled._compile(code, stateFile);
    state = compiled.exports;
  }
  return state;
}
function runContentFixture(source, context, options = {}) {
  const code = esbuild.transformSync(source, { loader: 'ts', format: 'cjs' }).code;
  const base = path.join(projectRoot, 'src/extension/content');
  context.require = (specifier) => {
    const file = './' + path.relative(projectRoot, path.resolve(base, specifier)).split(path.sep).join('/');
    if (file === './src/extension/content/platform/tree-feed.mts') return require('../../src/extension/content/platform/tree-feed.mts');
    if (file === './src/extension/content/state/tree-state.ts') return treeStateModule();
    if (file === './src/extension/content/ui/mount.mts') {
      // Lifecycle tests opt into the real shadow mount; other fixtures keep the
      // flat body stub used by panel-level tests.
      if (options.realMount) return require('../../src/extension/content/ui/mount.mts');
      return {
        mountExtensionUI: () => ({ host: {}, root: {
          appendChild: (node) => context.document.body.appendChild(node),
          querySelector: (selector) => context.document.querySelector(selector)
        }, overlay: context.document.body,
          signal: new AbortController().signal, onDispose() {}, schedule: setTimeout, dispose() {} })
      };
    }
    if (file === './src/extension/content/platform/settings.mts') return require('../../src/extension/content/platform/settings.mts');
    if (file === './src/extension/content/platform/schema-source.mts') return require('../../src/extension/content/platform/schema-source.mts');
    if (file === './src/extension/content/platform/clipboard.mts') return context.clipboard ?? require('../../src/extension/content/platform/clipboard.mts');
    if (file === './src/extension/content/page/selection.mts') return require('../../src/extension/content/page/selection.mts');
    if (file === './src/extension/content/page/host-mode.mts') return require('../../src/extension/content/page/host-mode.mts');
    if (file === './src/extension/content/page/annotation-panel.mts') return require('../../src/extension/content/page/annotation-panel.mts');
    if (file === './src/extension/content/tree-page-link.mts') return require('../../src/extension/content/tree-page-link.mts');
    if (file === './src/extension/content/tree-view.mts') return require('../../src/extension/content/tree-view.mts');
    if (file === './src/extension/content/webmcp/register.mts') return require('../../src/extension/content/webmcp/register.mts');
    if (file === './src/extension/content/copy-node.mts') return require('../../src/extension/content/copy-node.mts');
    if (file === './src/extension/content/ui/tree-selection.mts') return require('../../src/extension/content/ui/tree-selection.mts');
    if (file === './src/extension/content/ui/panel.mts') return require('../../src/extension/content/ui/panel.mts');
    if (file === './src/extension/content/ui/events.mts') return require('../../src/extension/content/ui/events.mts');
    if (file === './src/extension/content/ui/toast.mts') return require('../../src/extension/content/ui/toast.mts');
    if (file === './src/extension/content/ui/remarks.mts') return require('../../src/extension/content/ui/remarks.mts');
    throw new Error(`unexpected fixture dependency ${file}`);
  };
  return vm.runInNewContext(code, context);
}
module.exports = { treeStateModule, runContentFixture };
