const { test, expect } = require('@playwright/test');
const { buildSync } = require('esbuild');
const { cases, strokeFixture, assertStrokeOutput } = require('../helpers/centered-stroke');

test('Chromium decodes a shared stroke once and applies its verdict to every box and alias', async ({ page }) => {
  const bundle = buildSync({
    stdin: { resolveDir: process.cwd(), contents: `
      export { buildLayerDataIndex } from './src/extension/vector-composition.mts';
      export { verifySolidShapeGroups } from './src/extension/platform/verify-vector-assets.mts';
      export { buildTreeData } from './src/extension/design-conversion.mts';
    ` },
    bundle: true, write: false, format: 'iife', globalName: 'conversion',
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const kind of cases) {
    const { url, bytes, schema, imageData } = strokeFixture(kind);
    await page.route(url, route => route.fulfill({
      status: bytes ? 200 : 404, body: bytes || '', contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
    }));
    const result = await page.evaluate(async ({ schema, imageData, url }) => {
      const { buildLayerDataIndex, verifySolidShapeGroups, buildTreeData } = window.conversion;
      const index = buildLayerDataIndex(imageData);
      const single = buildLayerDataIndex({ info: imageData.info.slice(0, 1) });
      const decode = window.createImageBitmap;
      let count = 0;
      window.createImageBitmap = (...args) => { count++; return decode.call(window, ...args); };
      try {
        await verifySolidShapeGroups(index);
      } finally {
        window.createImageBitmap = decode;
      }
      const [root] = buildTreeData(schema, null, { layerDataIndex: JSON.parse(JSON.stringify(index)) });
      await verifySolidShapeGroups(single);
      return { root, count, alias: Boolean(single[url]), shared: index[url] };
    }, { schema, imageData, url });
    expect(result.count, kind).toBe(bytes ? 1 : 0);
    expect(result.alias, kind).toBe(kind === 'solid');
    expect(result.shared, kind).toBeNull();
    assertStrokeOutput(kind, result.root);
  }
});
