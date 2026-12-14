const path = require('node:path');
const esbuild = require('esbuild');
const { test: base, expect } = require('@playwright/test');
const root = path.resolve(__dirname, '../..');
const build = (entry, extra = {}) => esbuild.buildSync({
  absWorkingDir: root, entryPoints: [entry], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'chrome102', ...extra,
}).outputFiles[0].text;
// Same CSS bundling and Content entry as the release build, held in memory.
// No dist writes, alternate production entry or access to the helper instance.
// Release bundles attach a closed ShadowRoot (正式包 policy), which Playwright
// locators cannot pierce. This behavior suite needs DOM access, so it uses the
// dev define (open root); ui_mount/runtime_bundle also freeze release=closed.
const css = esbuild.buildSync({ absWorkingDir: root,
  entryPoints: ['src/extension/content/ui/styles/content.css'], bundle: true,
  write: false, minify: true, target: 'chrome102', loader: { '.svg': 'dataurl' },
}).outputFiles[0].text;
const content = build('src/extension/content/entry.mts', {
  minify: true, define: { __LANHU_DEBUG__: 'true', __LANHU_UI_CSS__: JSON.stringify(css) },
});
const harness = build('tests/helpers/async-ui-browser-harness.mjs');
const pageUrl = 'https://dds.lanhuapp.com/__async_ui_fixture__';
const schema = (text = 'applied text', extraRows = 0) => ({
  id: 'root', layerId: 'board', type: 'lanhupage', children: [
    { id: 'group', type: 'lanhublock', children: [
      { id: 'text', type: 'lanhutext', value: text },
      { id: 'image', type: 'lanhuimage', value: 'https://assets.test/unresolved.png' },
    ] },
    ...Array.from({ length: extraRows }, (_, index) => ({ id: `extra-${index}`, type: 'lanhutext', value: `Extra ${index}` })),
  ],
});
const item = (page, id) => page.locator(`.lanhu-helper-tree-item[data-id="${id}"]`);
const row = (page, id) => item(page, id).locator(':scope > .lanhu-helper-tree-node');
const pending = page => page.evaluate(() => window.__asyncUI.requests.filter(entry => !entry.delivered).map(entry => entry.message));
const deliver = async (page, requestId, mode = 'ok') => {
  return page.evaluate(({ requestId, mode }) => window.__asyncUI.deliver(requestId, mode), { requestId, mode });
};
const push = async (page, input, notify = true, imageData = null) => {
  await page.evaluate(({ input, notify, imageData }) => {
    window.__asyncUI.setSource(input, 'synthetic-design', imageData);
    if (notify) window.__asyncUI.notify();
  }, { input, notify, imageData });
};
const remount = async page => {
  const host = await page.locator('lanhu-helper').elementHandle();
  await host.evaluate(element => element.remove());
  await expect(page.locator('lanhu-helper')).toHaveCount(1);
  await expect.poll(() => page.locator('lanhu-helper').evaluate((element, old) => element !== old, host)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__asyncUI.listenerCount)).toBe(1);
  return host;
};
const settleCopy = async (page, index, success) => {
  await page.evaluate(async ({ index, success }) => {
    window.__asyncUI.settleCopy(index, success);
    // Cross a task boundary after settlement so both .then and .catch callbacks
    // have run before asserting the absence of stale UI effects.
    await new Promise(resolve => setTimeout(resolve, 0));
  }, { index, success });
};
const initializePage = async page => {
  await page.addScriptTag({ content: harness });
  await push(page, schema(), false);
  await page.addScriptTag({ content });
  const [initial] = await pending(page);
  expect(initial).toMatchObject({ type: 'CONVERT_TREE', imageScale: 1, imageFormat: 'png' });
  await deliver(page, initial.requestId);
  await expect(row(page, 'text')).toContainText('applied text');
};
const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      if (route.request().url() === pageUrl) return route.fulfill({ contentType: 'text/html; charset=utf-8', body:
        '<!doctype html><html><body><button id="text" style="position:absolute;right:40px;top:40px">page text</button></body></html>' });
      if (route.request().url() === 'https://assets.test/unresolved.png'
        || route.request().url().startsWith('https://origin.test/original.png?')) return route.fulfill({
        contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPwmfj/PwAF5QLcGqlI+AAAAABJRU5ErkJggg==', 'base64'),
      });
      return route.abort('blockedbyclient');
    });
    await page.goto(pageUrl + '#/?version_id=v1');
    await initializePage(page);
    await use(page);
    expect(errors).toEqual([]);
  },
});
module.exports = { test, expect, schema, item, row, pending, deliver, push, remount, settleCopy, initializePage };
