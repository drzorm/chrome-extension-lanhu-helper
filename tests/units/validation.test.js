const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { VALIDATION_RULE_VERSION, parseDesignUrl, initCase, assertNodes, renderCase, serve } = require('../../scripts/validation/validate-json');
const { createRenderHtml, createCompareHtml } = require('../../scripts/validation/validation_page');
const targets = require('../../validation/targets.example.json');

test('public target examples have names and synthetic identities, and reject invalid sources', () => {
  assert.ok(Array.isArray(targets) && targets.length > 0);
  for (const { name, url } of targets) {
    assert.equal(typeof name, 'string');
    assert.ok(name.length > 0);
    const result = parseDesignUrl(url);
    assert.match(result.projectId, /^[a-f0-9-]+$/);
    assert.match(result.imageId, /^[a-f0-9-]+$/);
    assert.equal(result.url, url);
    assert.match(result.projectId, /^00000000-0000-0000-0000-00000000000\d$/);
    assert.match(result.imageId, /^00000000-0000-0000-0000-00000000000\d$/);
  }
  for (const url of ['https://example.com/#/?pid=a&image_id=b', 'https://lanhuapp.com/#/?pid=a',
    'https://lanhuapp.com/#/?pid=a&image_id=../bad']) assert.throws(() => parseDesignUrl(url));
});

test('validation initializes pending cases without overwriting a same-day run', (t) => {
  const url = `https://lanhuapp.com/web/#/item/project/detailDetach?pid=test&image_id=${randomUUID()}`;
  const dirs = [];
  t.after(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    const parent = path.dirname(dirs[0]);
    if (!fs.readdirSync(parent).length) fs.rmdirSync(parent);
  });
  dirs.push(initCase(url, '2000-01-01'));
  dirs.push(initCase(url, '2000-01-01'));
  assert.notEqual(dirs[0], dirs[1]);
  const metadata = JSON.parse(fs.readFileSync(path.join(dirs[0], 'case.json')));
  assert.equal(metadata.status, 'pending');
  assert.match(VALIDATION_RULE_VERSION, /^\d{4}-\d{2}-\d{2}\.\d+$/);
  assert.equal(metadata.validationRuleVersion, VALIDATION_RULE_VERSION);
  assert.deepEqual(metadata.review, { referenceViewed: null, actualViewed: null, regions: [],
    environmentVerified: null, hardGatesVerified: null, issuesReviewed: null });
  const report = fs.readFileSync(path.join(dirs[0], 'report.md'), 'utf8');
  assert.ok(report.includes(VALIDATION_RULE_VERSION));
  assert.match(report, /人工复核清单/);
  assert.match(report, /browserZoom/);
  assert.deepEqual(fs.readdirSync(dirs[0]).sort(), ['case.json', 'issues.md', 'report.md']);
  assert.equal(fs.existsSync(path.join(dirs[0], 'plugin.json')), false);
  const issues = fs.readFileSync(path.join(dirs[0], 'issues.md'), 'utf8');
  assert.match(issues, /待评估/);
  assert.match(issues, /issue-template\.md/);
  assert.match(issues, /只读验证不自动修复/);
  assert.match(issues, /loop-validate-lanhu-json 按循环流程处理/);
  assert.throws(() => initCase(url, '../outside'));
  assert.throws(() => initCase(url, '2026-02-30'));
});

test('validation rejects raw schema and malformed children', () => {
  for (const input of [[], null, { type: 'lanhutext' }, { type: 'block', children: {} },
    { type: 'block', style: [] }, { type: 'block', children: [null] }]) assert.throws(() => assertNodes(input));
  assert.doesNotThrow(() => assertNodes([{ type: 'block', children: [{ type: 'text', text: 'hi' }] }]));
});

test('validation accepts page roots and arrays without accepting nested pages or raw schema', () => {
  const page = { type: 'page', style: { width: 1440, height: 935, display: 'flex' },
    children: [{ type: 'block', children: [{ type: 'text', text: 'hi' }] }] };
  assert.doesNotThrow(() => assertNodes(page));
  assert.doesNotThrow(() => assertNodes([page, { type: 'block' }]));
  assert.throws(() => assertNodes({ type: 'block', children: [page] }), /不支持的节点类型/);
  assert.throws(() => assertNodes({ type: 'page', children: [page] }), /不支持的节点类型/);
  assert.throws(() => assertNodes({ type: 'lanhupage' }), /不支持的节点类型/);
});

test('validation render preserves original page JSON and records a reproducible digest', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-validation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = ' {"type":"page","style":{"width":1440,"height":935,"display":"flex","overflow":"hidden"},"children":[{"type":"text","textFormat":"html","text":"a&nbsp;<br/>b","style":{"fontSize":0,"display":"inline"}}]}\r\n ';
  fs.writeFileSync(path.join(dir, 'plugin.json'), input);
  renderCase(dir);
  assert.equal(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'), input);
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'evidence', 'render-info.json')));
  assert.equal(info.inputSha256, createHash('sha256').update(input).digest('hex'));
  assert.ok(fs.statSync(path.join(dir, 'render.html')).size > 1000);
  assert.equal(fs.existsSync(path.join(dir, 'compare.html')), false);
  assert.equal(fs.existsSync(path.join(dir, 'assets')), false);
});

test('direct renderer and CLI refuse complete or partial existing evidence before writing', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-render-guard-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const existing of ['both', 'render.html', 'evidence/render-info.json']) {
    const dir = path.join(root, existing.replaceAll('/', '-'));
    fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ type: 'text', text: 'before' }));
    if (existing === 'both') renderCase(dir);
    else fs.writeFileSync(path.join(dir, existing), 'sentinel');
    const outputs = ['render.html', 'evidence/render-info.json'];
    const before = outputs.map((file) => fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : null);
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ type: 'text', text: 'after' }));
    const cli = spawnSync(process.execPath, ['scripts/validation/validate-json.js', 'render', dir], { encoding: 'utf8' });
    assert.notEqual(cli.status, 0);
    assert.match(cli.stderr, /已存在/);
    assert.throws(() => renderCase(dir), /已存在/);
    assert.deepEqual(outputs.map((file) => fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : null), before);
  }
});

test('validation standalone scripts compile and JSON cannot break out of script', () => {
  for (const html of [createRenderHtml({ type: 'text', text: '</script><script>alert(1)</script>' }), createCompareHtml()]) {
    assert.equal((html.match(/<script /g) || []).length, 1);
    assert.equal((html.match(/<\/script>/g) || []).length, 1);
    const script = /<script nonce="validation">([\s\S]*)<\/script>/.exec(html)[1];
    assert.doesNotThrow(() => new vm.Script(script));
    assert.match(html, /Content-Security-Policy/);
  }
});

for (const rootType of ['block', 'page']) test(`${rootType} rendering preserves styles, hierarchy and geometry paths without defaults`, () => {
  const element = (tag) => ({
    tag, tagName: tag.toUpperCase(), dataset: {}, children: [],
    getBoundingClientRect() { return { left: 3, top: 4, width: 10, height: 20 }; },
    style: { setProperty(key, value) { this[key] = value; } },
    append(...children) { this.children.push(...children); }
  });
  const artboard = element('main');
  const data = { type: rootType, bounds: { left: 999, top: 999, width: 999, height: 999 },
    style: { display: 'flex', width: 100, height: 200, overflow: 'hidden', gap: 0, justifyContent: 'flex-center' }, children: [
      { type: 'text', text: 'zero', style: { display: 'block', fontSize: 0, marginLeft: -8 } },
      { type: 'text', text: 'default' }
    ] };
  const before = JSON.stringify(data);
  const window = {};
  const html = createRenderHtml(data);
  vm.runInNewContext(/<script nonce="validation">([\s\S]*)<\/script>/.exec(html)[1], {
    window, document: { createElement: element, querySelector: () => artboard,
      querySelectorAll: (selector) => selector === '#artboard [data-path]'
        ? [artboard.children[0], ...artboard.children[0].children] : [],
      images: [], fonts: { ready: Promise.resolve() } },
    getComputedStyle: (el) => el.style,
    CSS: { supports: (key, value) => value !== 'flex-center' },
    requestAnimationFrame: (callback) => callback()
  });
  const root = artboard.children[0];
  assert.equal(root.style.display, 'flex');
  assert.equal(root.tag, 'div');
  assert.equal(artboard.children.length, 1);
  assert.equal(root.style.width, '100px');
  assert.equal(root.style.height, '200px');
  assert.equal(root.style.overflow, 'hidden');
  assert.equal(root.style.gap, '0px');
  assert.equal(root.style['justify-content'], 'flex-center');
  assert.equal(root.style.left, undefined);
  assert.equal(root.style.position, undefined);
  const [explicit, implicit] = root.children;
  assert.equal(explicit.tag, 'span');
  assert.equal(explicit.style.display, 'block');
  assert.equal(explicit.style['font-size'], '0px');
  assert.equal(explicit.style['margin-left'], '-8px');
  assert.deepEqual(Object.keys(implicit.style), ['setProperty']);
  assert.equal(window.validation.errors.length, 1);
  const measured = window.validation.measure();
  assert.equal(measured.length, 3);
  assert.equal(measured[0].path, '0');
  assert.equal(measured[0].tag, 'DIV');
  assert.equal(measured[2].path, '0/1');
  assert.equal(measured[1].path, '0/0');
  assert.equal(measured[1].tag, 'SPAN');
  assert.equal(measured[1].rect.left, 3);
  assert.equal(explicit.style.display, 'block');
  assert.equal(JSON.stringify(data), before);
});

test('comparison computes actual RGB differences, handles alpha and refuses resizing', async () => {
  const elements = Object.fromEntries(['referenceFile', 'actualFile', 'tolerance', 'status', 'save',
    'reference', 'actual', 'diff', 'overlay'].map((id) => [id, { value: '0' }]));
  for (const id of ['reference', 'actual', 'diff', 'overlay']) {
    const canvas = elements[id];
    const ctx = { canvas, drawImage(img) { this.image = img; },
      getImageData() { return { data: this.image.data }; },
      createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
      putImageData() {} };
    canvas.getContext = () => ctx;
  }
  const window = {};
  class Image {
    set src(file) { Object.assign(this, file); }
    decode() { return Promise.resolve(); }
  }
  const sandbox = { window, Image, document: { getElementById: (id) => elements[id] },
    URL: { createObjectURL: (file) => file, revokeObjectURL() {} }, setTimeout };
  vm.runInNewContext(/<script nonce="validation">([\s\S]*)<\/script>/.exec(createCompareHtml())[1], sandbox);
  const upload = async (name, data, width = 1) => {
    const file = { name: `${name}.png`, width, height: 1, data };
    elements[`${name}File`].files = [file];
    await elements[`${name}File`].onchange({ target: { files: [file] } });
  };
  await upload('reference', [10, 20, 30, 255]);
  await upload('actual', [10, 20, 30, 255]);
  assert.equal(window.validationComparison.mismatchRatio, 0);
  assert.equal(window.validationComparison.diffBounds, null);
  await upload('actual', [13, 20, 30, 255]);
  assert.equal(window.validationComparison.mismatchRatio, 1);
  assert.equal(window.validationComparison.meanAbsoluteError, 1);
  assert.equal(JSON.stringify(window.validationComparison.diffBounds), JSON.stringify({ x: 0, y: 0, width: 1, height: 1 }));
  elements.tolerance.value = '3';
  elements.tolerance.onchange();
  assert.equal(window.validationComparison.mismatchRatio, 0);
  await upload('reference', [0, 0, 0, 0]);
  await upload('actual', [255, 255, 255, 255]);
  assert.equal(window.validationComparison.meanAbsoluteError, 0);
  await upload('actual', [0, 0, 0, 255, 0, 0, 0, 255], 2);
  assert.equal(window.validationComparison, null);
  assert.match(elements.status.textContent, /尺寸不一致/);
  await upload('reference', [0, 0, 0, 255, 255, 255, 255, 255], 2);
  assert.equal(JSON.stringify(window.validationComparison.diffBounds), JSON.stringify({ x: 1, y: 0, width: 1, height: 1 }));
});

test('validation server serves local pages and rejects paths outside validation', async (t) => {
  // Reserve an ephemeral port before using the public CLI port validator.
  const net = require('node:net');
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const server = serve(port);
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  await new Promise((resolve) => server.once('listening', resolve));
  // Use node:http rather than fetch: an ephemeral port may fall in the Fetch
  // spec's blocked-port list, which made this test flaky without testing the server.
  const http = require('node:http');
  const request = (requestPath, method = 'GET') => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: requestPath, method,
      headers: { host: `127.0.0.1:${port}` } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
  // Tracked public file: this test must not depend on the ignored private targets.json.
  assert.equal(await request('/targets.example.json'), 200);
  assert.equal(await request('/%2e%2e%2fpackage.json'), 403);
  assert.equal(await request('/targets.json', 'POST'), 405);
  assert.throws(() => serve(0));
});
