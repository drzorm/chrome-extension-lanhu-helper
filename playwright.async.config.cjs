// Independent behavioral suite for the synthetic async UI fixture.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { defineConfig } = require('@playwright/test');
const { findValidationChrome } = require('./tests/helpers/validation-chrome');
const executablePath = findValidationChrome();
if (!executablePath) throw new Error('未安装 Playwright Chromium；请运行 pnpm exec playwright install chromium');
const worker = process.env.TEST_WORKER_INDEX !== undefined;
const run = worker ? process.env.LANHU_ASYNC_UI_RUN : fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-async-ui-'));
if (!run) throw new Error('Async UI worker is missing its run directory');
if (!worker) {
  process.env.LANHU_ASYNC_UI_RUN = run;
  console.log(`Async UI evidence: ${run}`);
}
module.exports = defineConfig({
  testDir: './tests/browser',
  testMatch: ['**/async-ui.spec.js', '**/webmcp.spec.js', '**/centered-stroke.spec.js'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 20000,
  expect: { timeout: 5000 },
  outputDir: path.join(run, 'artifacts'),
  reporter: [['list'], ['json', { outputFile: path.join(run, 'report.json') }]],
  use: {
    browserName: 'chromium', headless: true,
    viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1,
    locale: 'zh-CN', timezoneId: 'UTC', colorScheme: 'light',
    launchOptions: { executablePath, chromiumSandbox: true, args: ['--force-color-profile=srgb'] },
    screenshot: 'only-on-failure', trace: 'retain-on-failure',
  },
});
