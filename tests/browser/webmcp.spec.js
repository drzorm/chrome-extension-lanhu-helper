const { test, expect, row, push, schema, pending, deliver, remount, initializePage } = require('./async-ui-fixture.cjs');
const smoke = require('node:fs').readFileSync(require.resolve('../../scripts/validation/validation-webmcp-page.js'), 'utf8');
const runSmoke = page => page.evaluate(`${smoke}()`);
const { findValidationChrome } = require('../helpers/validation-chrome');

test.use({ launchOptions: {
  executablePath: findValidationChrome(), chromiumSandbox: true, args: ['--enable-features=WebMCP'],
} });

const names = page => page.evaluate(async () => (await document.modelContext.getTools()).map(tool => tool.name));
const invoke = (page, name, input = {}) => page.evaluate(async ({ name, input }) => {
  const context = document.modelContext;
  const tool = (await context.getTools()).find(item => item.name === name);
  const output = JSON.parse(await context.executeTool(tool, input));
  return JSON.parse(output.content[0].text);
}, { name, input });
test('WebMCP: automatically register five native tools and replace them on tree refresh', async ({ page }) => {
  await expect(page.locator('.lanhu-helper-webmcp')).toHaveCount(0);
  await expect.poll(() => names(page)).toHaveLength(5);
  expect(await runSmoke(page)).toEqual({
    ok: true, mode: 'dds', nodeCount: 4,
    checks: { design: true, outline: true, search: true, context: true, export: true },
  });
  const info = await invoke(page, 'lanhu_get_design_info');
  expect(info).toMatchObject({ status: 'ready', nodeCount: 4, selection: null });
  const outline = await invoke(page, 'lanhu_get_outline', { depth: 1 });
  expect(outline.items.map(item => item.depth)).toEqual([0, 1]);
  const search = await invoke(page, 'lanhu_search_nodes', { query: 'APPLIED', type: 'text' });
  expect(search.items).toHaveLength(1);
  await row(page, 'text').click();
  const context = await invoke(page, 'lanhu_get_context');
  expect(context.node.nodeKey).toBe(search.items[0].nodeKey);
  expect(context.ancestors[1].nodeKey).toBe(info.root.nodeKey);
  expect(context.siblings[0].type).toBe('image');
  await page.locator('.lanhu-helper-include-ids').click();
  const exported = await invoke(page, 'lanhu_get_nodes', { target: 'selection' });
  expect(exported.text).toBe('applied text');
  expect(exported).not.toHaveProperty('id');
  await push(page, schema('refreshed'));
  await expect.poll(() => names(page)).toEqual([]);
  expect(await runSmoke(page)).toMatchObject({ ok: false, reason: 'missing-tools' });
  const [request] = await pending(page);
  await deliver(page, request.requestId);
  await expect.poll(() => names(page)).toHaveLength(5);
  expect((await invoke(page, 'lanhu_get_design_info')).root.nodeKey).not.toBe(info.root.nodeKey);
  expect((await invoke(page, 'lanhu_get_nodes', { nodeKeys: [info.root.nodeKey] })).error).toBe('UNKNOWN_NODE');
  await remount(page);
  await expect.poll(() => names(page)).toEqual([]);
});

test('WebMCP: DDS requires version proof, survives zoom, drops stale replies and resumes on matching data', async ({ page }) => {
  const id = (await invoke(page, 'lanhu_get_design_info')).root.nodeKey;
  const navigate = hash => page.evaluate(hash => history.replaceState(null, '', hash), hash);
  await navigate('#/?zoom=2&version_id=v1');
  expect((await invoke(page, 'lanhu_get_design_info')).root.nodeKey).toBe(id);
  expect(await pending(page)).toEqual([]);
  await push(page, schema('late v1'));
  await navigate('#/?version_id=v2');
  const [old, current] = await pending(page);
  await expect(row(page, 'text')).toHaveCount(0);
  await deliver(page, current.requestId);
  await expect(row(page, 'text')).toHaveCount(0);
  await deliver(page, old.requestId);
  await expect(row(page, 'text')).toHaveCount(0);
  expect(await names(page)).toEqual([]);
  expect(await page.evaluate(() => window.__asyncUI.sourceRequests)).toEqual(['v2']);
  const publish = async version => {
    await page.evaluate(({ data, version }) => {
      window.__asyncUI.setSource(data, 'same-url', null, version);
      window.__asyncUI.notify();
    }, { data: schema('version two'), version });
    const [request] = await pending(page);
    await deliver(page, request.requestId);
  };
  await publish('');
  await expect(row(page, 'text')).toContainText('version two');
  expect(await names(page)).toEqual([]);
  await publish('v2');
  await expect(row(page, 'text')).toContainText('version two');
  await expect.poll(() => names(page)).toHaveLength(5);
  expect((await invoke(page, 'lanhu_get_nodes', { nodeKeys: [id] })).error).toBe('UNKNOWN_NODE');
  await navigate('#/?zoom=1');
  expect(await names(page)).toEqual([]);
  const [unidentified] = await pending(page);
  await deliver(page, unidentified.requestId);
  expect(await names(page)).toEqual([]);
});

test('WebMCP: annotation identity ignores zoom but not an image switch', async ({ page }) => {
  await page.route('https://lanhuapp.com/web/**', route => route.fulfill({
    contentType: 'text/html', body: '<button id="text">page text</button>',
  }));
  await page.goto('https://lanhuapp.com/web/#/item/project/detailDetach?image_id=a');
  await initializePage(page);
  await expect.poll(() => names(page)).toHaveLength(5);
  const id = (await invoke(page, 'lanhu_get_design_info')).root.nodeKey;
  await page.evaluate(() => { location.hash += '&zoom=2'; });
  expect((await invoke(page, 'lanhu_get_design_info')).root.nodeKey).toBe(id);
  expect(await runSmoke(page)).toMatchObject({ ok: true, mode: 'annotation' });
  await page.evaluate(() => { location.hash = '#/item/project/detailDetach?image_id=b'; });
  await expect.poll(() => names(page)).toEqual([]);
  const [request] = await pending(page);
  expect(request.annotationImageId).toBe('b');
  await deliver(page, request.requestId);
  await expect.poll(() => names(page)).toHaveLength(5);
  expect((await invoke(page, 'lanhu_get_design_info')).root.nodeKey).not.toBe(id);
});

test('WebMCP: a name conflict rolls back only the extension registrations', async ({ page }) => {
  await push(page, schema());
  await expect.poll(() => names(page)).toEqual([]);
  await page.evaluate(() => document.modelContext.registerTool({
    name: 'lanhu_get_context', description: 'Existing tool', inputSchema: { type: 'object', properties: {} },
    execute: async () => ({ content: [] }),
  }));
  const [request] = await pending(page);
  await deliver(page, request.requestId);
  await expect.poll(() => names(page)).toEqual(['lanhu_get_context']);
  await expect(row(page, 'text')).toContainText('applied text');
});
