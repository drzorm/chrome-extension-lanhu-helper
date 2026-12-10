const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseArgs, colorMetadata, browserArgs, assertReady, capture, tagSrgb, waitForDevToolsEndpoint } = require('../../scripts/validation/validation-screenshot');
const { PNG } = require('pngjs');
const { crc32 } = require('node:zlib');
const { renderCase } = require('../../scripts/validation/validate-json');
const { inspectCase, compareCase } = require('../../scripts/validation/validation-workflow');
const { assertZoom, assertZoomEvidence } = require('../../scripts/validation/validation-zoom');

const endpointText = '43210\r\n/devtools/browser/test-id';

// Minimal untagged PNG: tagging must add color chunks only.
const untaggedPng = (width = 3, height = 2) => {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = i % 251; png.data[i + 1] = (i * 3) % 253; png.data[i + 2] = (i * 7) % 249; png.data[i + 3] = 255;
  }
  return PNG.sync.write(png, { colorType: 6 });
};
const chunkList = (buffer) => {
  const types = [];
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const size = buffer.readUInt32BE(offset);
    types.push(buffer.toString('ascii', offset + 4, offset + 8));
    offset += size + 12;
  }
  return types;
};

test('sRGB tagging inserts color chunks without touching image data', () => {
  const original = untaggedPng();
  assert.deepEqual(chunkList(original), ['IHDR', 'IDAT', 'IEND']);
  const tagged = tagSrgb(original);
  assert.equal(tagged.inserted, true);
  assert.deepEqual(chunkList(tagged.bytes), ['IHDR', 'gAMA', 'cHRM', 'sRGB', 'IDAT', 'IEND']);
  // IDAT and IEND bytes must be byte-identical: no re-encode, no pixel change.
  const tailOf = (buffer) => buffer.subarray(buffer.indexOf(Buffer.from('IDAT', 'ascii')) - 4);
  assert.deepEqual(tailOf(tagged.bytes), tailOf(original));
  assert.deepEqual(PNG.sync.read(tagged.bytes).data, PNG.sync.read(original).data);
  const color = colorMetadata(tagged.bytes);
  assert.deepEqual(color.chunks, ['gAMA', 'cHRM', 'sRGB']);
  assert.equal(color.srgbIntent, 0);
  assert.equal(color.gamma, 0.45455);
  // CRC must be valid for every inserted chunk.
  let offset = 8;
  while (offset + 12 <= tagged.bytes.length) {
    const size = tagged.bytes.readUInt32BE(offset);
    const typeAndData = tagged.bytes.subarray(offset + 4, offset + 8 + size);
    const expected = tagged.bytes.readUInt32BE(offset + 8 + size);
    assert.equal(crc32(typeAndData) >>> 0, expected, tagged.bytes.toString('ascii', offset + 4, offset + 8));
    offset += size + 12;
  }
});

test('sRGB tagging is idempotent and rejects non-PNG input', () => {
  const tagged = tagSrgb(untaggedPng());
  const again = tagSrgb(tagged.bytes);
  assert.equal(again.inserted, false);
  assert.deepEqual(again.bytes, tagged.bytes);
  assert.deepEqual(chunkList(again.bytes), ['IHDR', 'gAMA', 'cHRM', 'sRGB', 'IDAT', 'IEND']);
  assert.throws(() => tagSrgb(Buffer.from('not a png')), /不是 PNG/);
  assert.throws(() => tagSrgb('string'), /不是 PNG/);
});
const pngChunk = (type, data = Buffer.alloc(0)) => {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4, 'ascii');
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)) >>> 0, bytes.length - 4);
  return bytes;
};
const insertAfterHeader = (png, ...chunks) => Buffer.concat([png.subarray(0, 33), ...chunks, png.subarray(33)]);

test('sRGB tagging refuses truncated, corrupt or incomplete PNG structures', () => {
  const original = untaggedPng();
  const corrupt = Buffer.from(original);
  corrupt[29] ^= 1; // IHDR CRC, without changing pixel bytes.
  for (const invalid of [original.subarray(0, -1), original.subarray(0, 33), corrupt,
    Buffer.concat([original.subarray(0, 33), pngChunk('IEND')]),
    Buffer.concat([original, Buffer.from('trailing')]),
    insertAfterHeader(original, original.subarray(8, 33))]) {
    assert.throws(() => tagSrgb(invalid), /PNG/);
  }
});

test('sRGB tagging refuses conflicting, duplicate or invalid color metadata without relabeling it', () => {
  const original = untaggedPng();
  const badGamma = Buffer.alloc(4); badGamma.writeUInt32BE(100000);
  const srgb = pngChunk('sRGB', Buffer.from([0]));
  for (const chunks of [
    [pngChunk('iCCP', Buffer.from('display-profile\0\0data'))],
    [pngChunk('cICP', Buffer.from([9, 16, 0, 1]))],
    [pngChunk('gAMA', badGamma)],
    [srgb, srgb],
    [pngChunk('sRGB', Buffer.from([4]))],
    [pngChunk('sRGB', Buffer.from([0, 0]))],
  ]) {
    const invalid = insertAfterHeader(original, ...chunks);
    const before = Buffer.from(invalid);
    assert.throws(() => tagSrgb(invalid), /色彩|PNG/);
    assert.deepEqual(invalid, before);
  }
  const lateTag = Buffer.concat([original.subarray(0, -12), srgb, original.subarray(-12)]);
  assert.throws(() => tagSrgb(lateTag), /色彩|PNG/);
});

test('sRGB tagging preserves compatible existing gamma and chromaticities without duplicate chunks', () => {
  const original = untaggedPng();
  const canonical = tagSrgb(original).bytes;
  // Reuse the canonical gAMA/cHRM chunks but omit sRGB.
  const existing = insertAfterHeader(original, canonical.subarray(33, 93));
  assert.deepEqual(chunkList(existing), ['IHDR', 'gAMA', 'cHRM', 'IDAT', 'IEND']);
  const tagged = tagSrgb(existing);
  const names = chunkList(tagged.bytes);
  for (const name of ['gAMA', 'cHRM', 'sRGB']) assert.equal(names.filter((type) => type === name).length, 1);
  assert.deepEqual(PNG.sync.read(tagged.bytes).data, PNG.sync.read(original).data);
  assert.deepEqual(colorMetadata(tagged.bytes).gamma, 0.45455);
});

test('DevTools endpoint waits through missing/busy files and incomplete writes before connecting', async () => {
  const missing = Object.assign(new Error('not yet created'), { code: 'ENOENT' });
  const busy = Object.assign(new Error('locked by writer'), { code: 'EBUSY' });
  const sequence = [missing, busy, '', '43210', '0\n/devtools/browser/test-id',
    '65536\n/devtools/browser/test-id', '43210\ninvalid', endpointText];
  const observed = [], waits = [];
  const result = await waitForDevToolsEndpoint('isolated/DevToolsActivePort', (lastError) => observed.push(lastError), {
    readFile: (file, encoding) => {
      assert.equal(file, 'isolated/DevToolsActivePort');
      assert.equal(encoding, 'utf8');
      const value = sequence.shift();
      if (value instanceof Error) throw value;
      return value;
    }, wait: async (ms) => waits.push(ms)
  });
  assert.deepEqual(result, { port: '43210', endpoint: '/devtools/browser/test-id' });
  assert.equal(sequence.length, 0);
  assert.deepEqual(waits, Array(7).fill(50));
  assert.equal(observed[1], missing);
  assert.equal(observed[2], busy);
  assert.match(observed[3].message, /尚未写完/);
});
test('DevTools endpoint stops at the startup deadline and exposes the last read failure', async () => {
  for (const value of [Object.assign(new Error('busy'), { code: 'EBUSY' }), '43210']) {
    let checks = 0, reads = 0, waits = 0;
    await assert.rejects(() => waitForDevToolsEndpoint('port', (lastError) => {
      if (++checks === 4) throw new Error('startup deadline', { cause: lastError });
    }, {
      readFile: () => { reads++; if (value instanceof Error) throw value; return value; },
      wait: async () => { waits++; }
    }), (error) => {
      assert.equal(error.message, 'startup deadline');
      if (value instanceof Error) assert.equal(error.cause, value);
      else assert.match(error.cause.message, /尚未写完/);
      return true;
    });
    assert.equal(reads, 3);
    assert.equal(waits, 3);
  }
});
test('DevTools endpoint does not retry unrelated read failures', async () => {
  for (const code of ['EACCES', 'EIO']) {
    const failure = Object.assign(new Error(code), { code });
    await assert.rejects(() => waitForDevToolsEndpoint('port', () => {}, {
      readFile: () => { throw failure; }, wait: async () => assert.fail('must not retry')
    }), (error) => error === failure);
  }
});
test('DevTools endpoint checks startup failure, browser exit and cancellation before another read', async () => {
  for (const failure of [new Error('spawn failed'), new Error('browser exited'), new Error('aborted')]) {
    let reads = 0;
    await assert.rejects(() => waitForDevToolsEndpoint('port', () => {
      if (reads) throw failure;
    }, {
      readFile: () => { reads++; throw Object.assign(new Error('busy'), { code: 'EBUSY' }); },
      wait: async (ms) => assert.equal(ms, 50)
    }), (error) => error === failure);
    assert.equal(reads, 1);
  }
});

const zoomMetrics = () => ({
  cssLayoutViewport: { pageX: 0, pageY: 0, clientWidth: 128, clientHeight: 96 },
  cssVisualViewport: { pageX: 0, pageY: 0, offsetX: 0, offsetY: 0, clientWidth: 128, clientHeight: 96, scale: 1, zoom: 1 }
});
test('browser zoom requires explicit CDP CSS zoom, separate from DPR and pinch scale', () => {
  const viewport = { width: 128, height: 96, dpr: 2 };
  assert.doesNotThrow(() => assertZoom(zoomMetrics(), viewport));
  for (const change of [{ zoom: undefined }, { zoom: 1.25 }, { zoom: 0.8 }, { zoom: '1' },
    { scale: 1.1 }, { clientWidth: 127 }, { clientHeight: 95 }, { pageX: 1 }, { offsetY: 1 }]) {
    const metrics = zoomMetrics();
    Object.assign(metrics.cssVisualViewport, change);
    assert.throws(() => assertZoom(metrics, viewport), /原生缩放/);
  }
  for (const metrics of [null, {}, { visualViewport: zoomMetrics().cssVisualViewport },
    { ...zoomMetrics(), cssLayoutViewport: { ...zoomMetrics().cssLayoutViewport, clientWidth: 127 } }]) {
    assert.throws(() => assertZoom(metrics, viewport), /原生缩放/);
  }
  const receipt = { viewport, browserZoomVerified: true, zoomVerification: {
    method: 'cdp-css-viewport-v1', before: zoomMetrics(), after: zoomMetrics() } };
  assert.doesNotThrow(() => assertZoomEvidence(receipt));
  assert.throws(() => assertZoomEvidence({ ...receipt, browserZoomVerified: false }));
  receipt.zoomVerification.after.cssVisualViewport.zoom = 1.25;
  assert.throws(() => assertZoomEvidence(receipt), /原生缩放/);
});

const args = ['case', '--chrome', process.execPath, '--width', '128', '--height', '96'];
test('headless arguments are explicit, bounded and reject ambiguity', () => {
  assert.equal(parseArgs(args).dpr, 1);
  assert.equal(parseArgs(args).timeout, 30000);
  for (const extra of [['--dpr', '0'], ['--dpr', 'NaN'], ['--dpr', '1.01'], ['--timeout', '0'],
    ['--width', '10'], ['--remote-debugging-port', '9222'], ['--foo'], ['--height', '0']]) {
    assert.throws(() => parseArgs([...args, ...extra]));
  }
  assert.throws(() => parseArgs(['case', '--chrome', 'chrome']));
  const flags = browserArgs('isolated profile');
  assert.ok(flags.includes('--force-color-profile=srgb'));
  assert.ok(flags.includes('--remote-debugging-port=0'));
  assert.ok(flags.includes('--user-data-dir=isolated profile'));
  assert.ok(!flags.some(f => /disable-web-security|ignore-certificate|no-sandbox/.test(f)));
});

test('headless PNG inspection only reports color metadata, never verifies color space', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=', 'base64');
  const metadata = colorMetadata(png);
  assert.equal(metadata.comparisonSpaceVerified, false);
  assert.equal(metadata.iccProfileName, null);
  assert.throws(() => colorMetadata(Buffer.from('not png')), /PNG/);
  assert.throws(() => colorMetadata(png.subarray(0, 20)), /PNG/);
});

test('headless readiness checks identity, resources, font status and exact viewport without repairing them', () => {
  const options = parseArgs(args), url = 'file:///render.html';
  const ready = { url, ready: true, errors: [], fontsStatus: 'loaded', failedFontFaces: 0, badImages: 0,
    width: 128, height: 96, dpr: 1, visualScale: 1, scrollX: 0, scrollY: 0 };
  assert.doesNotThrow(() => assertReady(ready, options, url));
  for (const change of [{ url: 'https://lanhuapp.com/' }, { ready: false }, { errors: ['background failed'] },
    { fontsStatus: 'loading' }, { failedFontFaces: 1 }, { badImages: 1 }, { width: 127 }, { height: 95 },
    { dpr: 2 }, { visualScale: 0.5 }, { scrollX: 1 }, { scrollY: 1 }]) {
    assert.throws(() => assertReady({ ...ready, ...change }, options, url), /门槛/);
  }
});

const fixture = (t, width = 128, height = 96, broken = false) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-headless-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'case.json'), '{"status":"pending"}');
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ type: 'block', style: { width, height, background: '#008000' },
    ...(broken ? { children: [{ type: 'image', src: 'file:///missing-validation-image.png' }] } : {}) }));
  renderCase(dir);
  return dir;
};
test('headless capture refuses overwritten or modified render evidence before launching a process', async (t) => {
  for (const output of ['actual/02-actual.png', 'actual/geometry.json', 'evidence/headless-capture.json', 'evidence/headless-capture-start.json']) {
    const dir = fixture(t), file = path.join(dir, output);
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'sentinel');
    await assert.rejects(capture({ ...parseArgs(args), directory: dir }), /证据已存在/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'sentinel');
  }
  const dir = fixture(t);
  fs.appendFileSync(path.join(dir, 'render.html'), '<!-- modified -->');
  await assert.rejects(capture({ ...parseArgs(args), directory: dir }), /机械渲染不一致/);
});

test('failed or malformed headless receipts block workflow comparison without changing recorded status', (t) => {
  const dir = fixture(t), receipt = path.join(dir, 'evidence/headless-capture.json');
  fs.writeFileSync(path.join(dir, 'evidence/headless-capture-start.json'), '{}');
  assert.match(inspectCase(dir).next, /阻塞：headless/);
  assert.throws(() => compareCase(dir), /截图证据/);
  for (const text of ['not json', '{"status":"blocked"}', '{"status":"captured"}']) {
    fs.writeFileSync(receipt, text);
    assert.match(inspectCase(dir).next, /阻塞：headless/);
    assert.throws(() => compareCase(dir), /截图证据/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'case.json'))).status, 'pending');
  }
});

test('the project reviewer has only read tools and validation docs default to isolated headless', () => {
  const definition = fs.readFileSync('.pi/agents/lanhu-reviewer.md', 'utf8');
  assert.match(definition, /^tools: read, grep, find, ls$/m);
  assert.match(definition, /^extensions:\s*$/m);
  assert.match(definition, /^defaultContext: fresh$/m);
  assert.match(definition, /^inheritSkills: false$/m);
  assert.match(definition, /visualReviewCompleted=false/);
  const skill = fs.readFileSync('.agents/skills/validate-lanhu-json/SKILL.md', 'utf8');
  assert.match(skill, /默认使用固定 `pnpm validate:screenshot`/);
  assert.match(skill, /validation\/execution.md/);
  for (const file of ['README.md', 'validation/README.md', 'validation/acquisition.md', 'validation/execution.md']) {
    const doc = fs.readFileSync(file, 'utf8');
    assert.match(doc, /pnpm validate:screenshot/, file);
    assert.match(doc, /headless/, file);
    assert.doesNotMatch(doc, /默认\s*MCP\s*截图|默认仍为MCP截图|可选隔离\s*headless|完成3稿真实对照前不切换默认/, file);
  }
});

const { findValidationChrome } = require('../helpers/validation-chrome');
const chrome = findValidationChrome();
const smoke = { skip: chrome ? false : '未安装 Playwright Chromium；请运行 pnpm playwright:install chromium' };
const reference = (dir, width, height) => {
  fs.mkdirSync(path.join(dir, 'actual'), { recursive: true });
  const { PNG } = require('pngjs');
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([0, 128, 0, 255], i);
  fs.writeFileSync(path.join(dir, 'actual/01-reference.png'), PNG.sync.write({ width, height, data }));
};
test('real isolated headless Chrome captures three local canvases with exact DPR dimensions', smoke, async (t) => {
  for (const [width, height, dpr] of [[128, 96, 1], [80, 200, 1], [96, 64, 2]]) {
    const dir = fixture(t, width, height); reference(dir, width * dpr, height * dpr);
    const result = await capture({ directory: dir, chrome, width, height, dpr });
    const receipt = JSON.parse(fs.readFileSync(result.receipt));
    assert.equal(result.status, 'captured');
    assert.equal(receipt.actual.width, width * dpr); assert.equal(receipt.actual.height, height * dpr);
    assert.equal(receipt.readiness.ready, true); assert.equal(receipt.colorSpaceVerified, false);
    assert.equal(receipt.schemaVersion, 3);
    assert.equal(receipt.glyphEvidence.method, 'cdp-css-platform-fonts-v1');
    assert.ok(Array.isArray(receipt.glyphEvidence.nodes));
    assert.equal(receipt.imageSources.method, 'browser-image-decode-v1');
    assert.ok(Array.isArray(receipt.imageSources.decoded));
    assert.equal(receipt.browserZoomVerified, true);
    assert.doesNotThrow(() => assertZoomEvidence(receipt));
    assert.equal(receipt.zoomVerification.before.cssVisualViewport.zoom, 1);
    assert.equal(receipt.zoomVerification.after.cssVisualViewport.zoom, 1);
    const measuredRoot = JSON.parse(fs.readFileSync(result.geometry)).nodes[0];
    assert.equal(measuredRoot.rect.height, height);
    assert.equal(measuredRoot.backgroundColor, 'rgb(0, 128, 0)');
    assert.equal(inspectCase(dir).next, 'compare');
    if (width === 128) {
      const original = fs.readFileSync(result.receipt, 'utf8');
      for (const field of ['actualSha256', 'geometrySha256', 'toolSha256', 'measureSha256', 'zoomToolSha256', 'browserZoomVerified', 'zoomVerification']) {
        fs.writeFileSync(result.receipt, JSON.stringify({ ...receipt, [field]: 'changed' }));
        assert.match(inspectCase(dir).next, /阻塞：headless/);
        assert.throws(() => compareCase(dir), /截图证据/);
      }
      fs.writeFileSync(result.receipt, original);
    }
    const profileArg = receipt.arguments.find(a => a.startsWith('--user-data-dir='));
    assert.match(profileArg, /isolated-temporary-profile/);
    // The existing pixel tool is the sole comparator and control-point sampler.
    const sample = spawnSync(process.execPath, ['scripts/validation/validation-pixels.js', '-Mode', 'px', '-A', result.screenshot, '-Points', '10,10'], { encoding: 'utf8' });
    assert.equal(sample.status, 0, sample.stderr);
    const point = JSON.parse(sample.stdout)[0];
    assert.deepEqual([point.r, point.g, point.b], [0, 128, 0]);
  }
});

test('real headless capture records the platform font actually used for each text node', smoke, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-headless-text-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const width = 120, height = 60;
  fs.writeFileSync(path.join(dir, 'case.json'), '{"status":"pending"}');
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ type: 'text', text: 'Glyph 字体',
    style: { width, height, fontFamily: 'Arial', fontSize: 14, color: '#000000' } }));
  renderCase(dir);
  reference(dir, width, height);
  const result = await capture({ directory: dir, chrome, width, height, dpr: 1 });
  const receipt = JSON.parse(fs.readFileSync(result.receipt));
  assert.equal(receipt.status, 'captured');
  const textNode = receipt.glyphEvidence.nodes.find((node) => node.status === 'ok');
  assert.ok(textNode, 'text node must yield platform fonts');
  assert.ok(textNode.families.length > 0);
  for (const family of textNode.families) {
    assert.equal(typeof family.familyName, 'string');
    assert.ok(Number.isSafeInteger(family.glyphCount) && family.glyphCount > 0);
    assert.equal(typeof family.isCustomFont, 'boolean');
  }
  assert.ok(receipt.glyphEvidence.familySummary.length > 0);
  // The rendered image itself is reported with its decoded natural size.
  assert.ok(Array.isArray(receipt.imageSources.nodes));
});

test('headless failure cleans its profile and preserves a blocked receipt, never a passing case', smoke, async (t) => {
  const dir = fixture(t); reference(dir, 128, 96);
  const profiles = path.join(dir, 'profiles'); fs.mkdirSync(profiles, { recursive: true });
  await assert.rejects(capture({ directory: dir, chrome: process.execPath, width: 128, height: 96, timeout: 1000, profileParent: profiles }), /退出|超时/);
  const receipt = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/headless-capture.json')));
  assert.equal(receipt.status, 'blocked');
  assert.equal(fs.existsSync(path.join(dir, 'actual/02-actual.png')), false);
  assert.deepEqual(fs.readdirSync(profiles), []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'case.json'))).status, 'pending');
});

test('a screenshot write failure preserves geometry first and blocks reuse of partial evidence', smoke, async (t) => {
  const dir = fixture(t); reference(dir, 128, 96);
  const originalWrite = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', function (file, ...rest) {
    if (String(file) === path.join(dir, 'actual/02-actual.png')) throw new Error('simulated screenshot write failure');
    return originalWrite.call(this, file, ...rest);
  });
  await assert.rejects(capture({ directory: dir, chrome, width: 128, height: 96 }), /simulated screenshot/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'actual/geometry.json'))).kind, 'json-render');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'evidence/headless-capture.json'))).status, 'blocked');
  assert.match(inspectCase(dir).next, /阻塞：headless/);
});

test('an aborted capture cleans its isolated profile and records a blocked receipt', smoke, async (t) => {
  const dir = fixture(t); reference(dir, 128, 96);
  const profiles = path.join(dir, 'profiles'); fs.mkdirSync(profiles, { recursive: true });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('cancelled test capture')), 100);
  t.after(() => clearTimeout(timer));
  await assert.rejects(capture({ directory: dir, chrome, width: 128, height: 96, profileParent: profiles }, controller.signal), /cancelled test|已中断/);
  assert.deepEqual(fs.readdirSync(profiles), []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'evidence/headless-capture.json'))).status, 'blocked');
});

test('headless missing images block screenshot, retain evidence and do not retry into the user browser', smoke, async (t) => {
  const dir = fixture(t, 128, 96, true); reference(dir, 128, 96);
  await assert.rejects(capture({ directory: dir, chrome, width: 128, height: 96 }), /门槛|资源/);
  assert.equal(fs.existsSync(path.join(dir, 'actual/02-actual.png')), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'evidence/headless-capture.json'))).status, 'blocked');
});
