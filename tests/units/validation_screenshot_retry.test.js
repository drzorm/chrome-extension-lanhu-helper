const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { planRetry, retryScreenshot } = require('../../scripts/validation/validation-screenshot-retry');

const root = path.resolve(__dirname, '../..');
const script = path.join(root, 'scripts/validation/validation-screenshot-retry.js');
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
};
const fixture = (t, { error = '专用 Chrome WebSocket 连接失败', sourceKind = 'raw-cache-regression' } = {}) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-shot-retry-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const cache = path.join(directory, 'cache');
  fs.mkdirSync(cache);
  write(path.join(directory, 'case.json'), {
    projectId: 'p', imageId: 'i', sourceKind, url: 'https://lanhuapp.com/web/#/item/project/detailDetach?pid=p&image_id=i',
  });
  write(path.join(directory, 'evidence/acquisition-receipt.json'), { cacheDirectory: cache });
  write(path.join(directory, 'evidence/headless-capture.json'), { status: 'blocked', error });
  return { directory, cache };
};

test('retry planning accepts only an interrupted CDP connect on a cache-regression case', t => {
  const { directory, cache } = fixture(t);
  assert.deepEqual(planRetry(directory), { retry: true, caseDirectory: directory, cacheDirectory: cache,
    url: 'https://lanhuapp.com/web/#/item/project/detailDetach?pid=p&image_id=i' });
  fs.mkdirSync(path.join(directory, 'actual'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'actual/02-actual.png'), 'captured');
  assert.equal(planRetry(directory).reason, 'CAPTURE_ALREADY_STARTED');
  fs.unlinkSync(path.join(directory, 'actual/02-actual.png'));
  write(path.join(directory, 'evidence/headless-capture.json'), { status: 'blocked', error: '页面资源请求或脚本失败' });
  assert.equal(planRetry(directory).reason, 'NOT_CONNECT_FAILURE');
  write(path.join(directory, 'evidence/headless-capture.json'), { status: 'blocked', error: '专用 Chrome WebSocket 连接失败' });
  const copy = fixture(t, { sourceKind: 'real-plugin-copy' });
  assert.equal(planRetry(copy.directory).reason, 'NON_CACHE_SOURCE');
  fs.rmSync(cache, { recursive: true, force: true });
  assert.equal(planRetry(directory).reason, 'CACHE_UNAVAILABLE');
});

test('retry creates a linked case through the fixed prepare and screenshot entries only', t => {
  const { directory, cache } = fixture(t);
  const before = ['case.json', 'evidence/headless-capture.json', 'evidence/acquisition-receipt.json']
    .map(file => fs.readFileSync(path.join(directory, file)));
  const calls = [];
  const run = (tool, args) => {
    calls.push({ tool: path.basename(tool), args });
    if (path.basename(tool) === 'validation-screenshot.js' && calls.length === 1) {
      return { status: 1, stderr: '专用 Chrome WebSocket 连接失败', stdout: '' };
    }
    if (path.basename(tool) === 'validation-prepare.js') {
      return { status: 0, stderr: '', stdout: JSON.stringify({ caseDirectory: path.join(directory, 'new-case') }) };
    }
    return { status: 0, stderr: '', stdout: JSON.stringify({ status: 'captured' }) };
  };
  const result = retryScreenshot(directory, ['--chrome', 'chrome.exe', '--width', '10', '--height', '10', '--dpr', '1'], run);
  assert.equal(result.status, 'captured-after-retry');
  assert.equal(result.firstCase, directory);
  assert.equal(result.caseDirectory, path.join(directory, 'new-case'));
  assert.deepEqual(calls.map(call => call.tool), ['validation-screenshot.js', 'validation-prepare.js', 'validation-screenshot.js']);
  assert.deepEqual(calls[1].args, [cache, 'https://lanhuapp.com/web/#/item/project/detailDetach?pid=p&image_id=i']);
  assert.deepEqual(calls[2].args, [path.join(directory, 'new-case'), '--chrome', 'chrome.exe', '--width', '10', '--height', '10', '--dpr', '1']);
  assert.deepEqual(['case.json', 'evidence/headless-capture.json', 'evidence/acquisition-receipt.json']
    .map(file => fs.readFileSync(path.join(directory, file))), before);
});

test('retry does not prepare a new case for non-connect failures or failed prepare output', t => {
  const { directory } = fixture(t);
  const calls = [];
  const noRetry = retryScreenshot(directory, [], (tool) => {
    calls.push(path.basename(tool));
    return { status: 0, stdout: JSON.stringify({ status: 'captured' }) };
  });
  assert.equal(noRetry.status, 'captured');
  assert.deepEqual(calls, ['validation-screenshot.js']);

  const { directory: other } = fixture(t, { error: '页面资源请求或脚本失败' });
  const calls2 = [];
  const failed = retryScreenshot(other, [], (tool) => {
    calls2.push(path.basename(tool));
    return { status: 1, stderr: '页面资源请求或脚本失败', stdout: '' };
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.retry, false);
  assert.equal(failed.reason, 'NOT_CONNECT_FAILURE');
  assert.deepEqual(calls2, ['validation-screenshot.js']);

  const { directory: brokenPrepare } = fixture(t);
  const calls3 = [];
  const prepareFailed = retryScreenshot(brokenPrepare, [], (tool) => {
    calls3.push(path.basename(tool));
    if (path.basename(tool) === 'validation-screenshot.js') return { status: 1, stderr: '专用 Chrome WebSocket 连接失败', stdout: '' };
    return { status: 1, stderr: 'prepare failed', stdout: '' };
  });
  assert.equal(prepareFailed.status, 'failed');
  assert.equal(prepareFailed.reason, 'PREPARE_FAILED');
  assert.deepEqual(calls3, ['validation-screenshot.js', 'validation-prepare.js']);
});

test('retry CLI requires an explicit case and never defaults to a hidden retry', () => {
  const result = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /用法/);
});