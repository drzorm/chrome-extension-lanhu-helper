const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { execFileSync, spawnSync } = require('node:child_process');
const { inspectCase, compareCase, writeResults, runCase, summarizeCase, saveMeasurement, readMeasurement } = require('../../scripts/validation/validation-workflow');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fixture = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '验证 workflow-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'case.json'), '{"status":"pending"}');
  fs.writeFileSync(path.join(dir, 'report.md'), '# Report <script>alert(1)</script>');
  fs.writeFileSync(path.join(dir, 'issues.md'), '## ISSUE-001：待确认 & 检查');
  return dir;
};
const input = (dir) => fs.writeFileSync(path.join(dir, 'plugin.json'), ' {"type":"page","style":{"fontSize":0}}\r\n');

test('workflow pauses at real acquisition, then renders once and returns a standard file URI', (t) => {
  const dir = fixture(t);
  assert.match(runCase(dir).next, /采集/);
  assert.equal(fs.existsSync(path.join(dir, 'plugin.json')), false);
  input(dir);
  assert.equal(inspectCase(dir).next, 'render');
  const before = hash(path.join(dir, 'plugin.json'));
  const state = runCase(dir);
  assert.equal(state.recordedStatus, 'pending');
  assert.equal(state.renderCurrent, true);
  assert.match(state.next, /设计原图/);
  assert.equal(fileURLToPath(state.renderUrl), path.join(dir, 'render.html'));
  assert.match(state.renderUrl, /%20/);
  assert.equal(hash(path.join(dir, 'plugin.json')), before);
  const rendered = hash(path.join(dir, 'render.html'));
  runCase(dir);
  assert.equal(hash(path.join(dir, 'render.html')), rendered);
  assert.notEqual(spawnSync(process.execPath, ['scripts/validation/validation-workflow.js', 'render', dir]).status, 0);
});

test('structured stages distinguish successful inspection from permission to continue', (t) => {
  const dir = fixture(t);
  assert.equal(inspectCase(dir).stage, 'acquire');
  input(dir);
  assert.deepEqual(inspectCase(dir).allowedActions, ['render']);
  assert.equal(runCase(dir).stage, 'reference');
  fs.mkdirSync(path.join(dir, 'actual'));
  fs.writeFileSync(path.join(dir, 'actual/01-reference.png'), 'test');
  assert.equal(summarizeCase(dir).stage, 'screenshot');
  fs.appendFileSync(path.join(dir, 'plugin.json'), ' ');
  const cli = spawnSync(process.execPath, ['scripts/validation/validation-workflow.js', 'run', dir, '--summary'], { encoding: 'utf8' });
  assert.equal(cli.status, 0); // Successful inspection is not an authorization to screenshot.
  const state = JSON.parse(cli.stdout);
  assert.equal(state.stage, 'blocked');
  assert.equal(state.blocked, true);
  assert.deepEqual(state.reasonCodes, ['RENDER_STALE']);
  assert.equal(state.allowedActions.includes('screenshot'), false);
  fs.writeFileSync(path.join(dir, 'evidence/headless-capture-start.json'), '{}');
  assert.equal(summarizeCase(dir).reasonCodes[0], 'HEADLESS_EVIDENCE_INVALID');
});

test('workflow identifies malformed inputs, stale rendering and missing screenshot without repairing them', (t) => {
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'plugin.json'), '{"type":"lanhupage"}');
  assert.match(runCase(dir).next, /阻塞/);
  assert.equal(fs.existsSync(path.join(dir, 'render.html')), false);
  input(dir); runCase(dir);
  fs.mkdirSync(path.join(dir, 'actual'));
  fs.writeFileSync(path.join(dir, 'actual/01-reference.png'), 'placeholder');
  assert.match(inspectCase(dir).next, /截图/);
  fs.appendFileSync(path.join(dir, 'plugin.json'), ' ');
  assert.equal(inspectCase(dir).renderCurrent, false);
  assert.match(runCase(dir).next, /阻塞/);
  assert.throws(() => compareCase(dir), /当前渲染证据/);
});

test('workflow rejects modified render HTML even when input and renderer hashes still match', (t) => {
  const dir = fixture(t);
  input(dir); runCase(dir);
  const stableFiles = ['plugin.json', 'case.json', 'evidence/render-info.json'];
  const hashes = stableFiles.map((file) => hash(path.join(dir, file)));
  const htmlFile = path.join(dir, 'render.html');
  fs.appendFileSync(htmlFile, '<style>#artboard{transform:scale(0.5)}</style>');
  const modified = fs.readFileSync(htmlFile, 'utf8');
  const state = inspectCase(dir);
  assert.equal(state.renderCurrent, false);
  assert.equal(state.stage, 'blocked');
  assert.deepEqual(state.reasonCodes, ['RENDER_STALE']);
  assert.equal(runCase(dir).stage, 'blocked');
  assert.throws(() => compareCase(dir), /当前渲染证据/);
  const cli = JSON.parse(execFileSync(process.execPath,
    ['scripts/validation/validation-workflow.js', 'status', dir, '--summary'], { encoding: 'utf8' }));
  assert.equal(cli.renderCurrent, false);
  assert.equal(cli.blocked, true);
  assert.equal(fs.readFileSync(htmlFile, 'utf8'), modified);
  assert.deepEqual(stableFiles.map((file) => hash(path.join(dir, file))), hashes);
  assert.equal(fs.existsSync(path.join(dir, 'actual')), false);
});

test('results are escaped, refreshable presentation and leave recorded evidence and issues unchanged', (t) => {
  const dir = fixture(t);
  const original = ['case.json', 'report.md', 'issues.md'].map((file) => hash(path.join(dir, file)));
  const url = writeResults(dir);
  const html = fs.readFileSync(fileURLToPath(url), 'utf8');
  assert.match(html, /ISSUE-001/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /Content-Security-Policy/);
  assert.equal(fs.existsSync(path.join(dir, 'compare.html')), false);
  writeResults(dir);
  assert.deepEqual(['case.json', 'report.md', 'issues.md'].map((file) => hash(path.join(dir, file))), original);
});

test('summary flags stale results.html without blocking and results refresh clears it', (t) => {
  const dir = fixture(t);
  writeResults(dir);
  const report = path.join(dir, 'report.md');
  fs.utimesSync(report, new Date(), new Date(Date.now() + 5000));
  assert.match(summarizeCase(dir).warnings.join(' '), /results\.html 早于 report\.md/);
  fs.utimesSync(report, new Date(), new Date(Date.now() - 5000));
  writeResults(dir);
  assert.doesNotMatch(summarizeCase(dir).warnings.join(' '), /results\.html 早于/);
});

test('workflow validates metrics hashes and refuses partial existing output or group traversal', (t) => {
  const dir = fixture(t);
  input(dir); runCase(dir);
  const group = path.join(dir, 'actual');
  fs.mkdirSync(group);
  for (const file of ['01-reference.png', '02-actual.png', '03-t0.diff.png', '03-t0.overlay.png']) fs.writeFileSync(path.join(group, file), file);
  assert.throws(() => compareCase(dir), /已存在/);
  assert.throws(() => compareCase(dir, '../outside'), /非法/);
  const metrics = { algorithmVersion: 'rgba-white-v2', tolerance: 0, mismatchRatio: 0.2, meanAbsoluteError: 3,
    width: 1, height: 1, referenceSha256: hash(path.join(group, '01-reference.png')),
    actualSha256: hash(path.join(group, '02-actual.png')), toolSha256: hash('scripts/validation/validation-pixels.js') };
  fs.writeFileSync(path.join(group, '03-t0.metrics.json'), JSON.stringify(metrics));
  assert.equal(inspectCase(dir).groups[0].current, true);
  assert.equal(inspectCase(dir).next, 'compare');
  assert.equal(inspectCase(dir).groups[0].t4.current, false);
  const oldMetrics = JSON.stringify({ ...metrics, algorithmVersion: 'rgba-white-v1' });
  fs.writeFileSync(path.join(group, '03-t0.metrics.json'), oldMetrics);
  assert.equal(inspectCase(dir).groups[0].current, false);
  assert.match(runCase(dir).next, /阻塞/);
  assert.equal(fs.readFileSync(path.join(group, '03-t0.metrics.json'), 'utf8'), oldMetrics);
  assert.throws(() => compareCase(dir), /已存在/);
  fs.writeFileSync(path.join(group, '03-t0.metrics.json'), JSON.stringify(metrics));
  fs.appendFileSync(path.join(group, '02-actual.png'), 'changed');
  assert.equal(inspectCase(dir).groups[0].current, false);
  assert.match(runCase(dir).next, /阻塞/);
  assert.match(fs.readFileSync(path.join(dir, 'results.html'), 'utf8'), /历史指标/);
});

test('summary is read-only, compact and reports missing evidence without inventing a verdict', (t) => {
  const dir = fixture(t);
  const files = fs.readdirSync(dir);
  const before = files.map(file => hash(path.join(dir, file)));
  const state = summarizeCase(dir);
  assert.equal(state.recordedStatus, 'pending');
  assert.equal(state.sourceKind, null);
  assert.equal(state.capture, null);
  assert.equal(state.review, null);
  assert.deepEqual(state.groups, []);
  assert.equal(state.evidence['plugin.json'], null);
  assert.equal(state.evidence['case.json'], path.join(dir, 'case.json'));
  assert.match(state.next, /采集/);
  assert.deepEqual(fs.readdirSync(dir), files);
  assert.deepEqual(files.map(file => hash(path.join(dir, file))), before);
  assert.throws(() => summarizeCase(path.join(dir, 'missing')), /ENOENT/);
  const cli = JSON.parse(execFileSync(process.execPath, ['scripts/validation/validation-workflow.js', 'summary', dir], { encoding: 'utf8' }));
  assert.deepEqual(cli, state);
});

test('summary preserves headless failure and interruption gates even with a claimed captured receipt', (t) => {
  const dir = fixture(t);
  input(dir); runCase(dir);
  const checkpoint = path.join(dir, 'evidence/headless-capture-start.json');
  const receipt = path.join(dir, 'evidence/headless-capture.json');
  fs.writeFileSync(checkpoint, '{}');
  assert.match(summarizeCase(dir).next, /阻塞：headless/);
  assert.equal(summarizeCase(dir).capture, null);
  for (const text of ['not json', '{"status":"captured","browserZoomVerified":true,"colorSpaceVerified":true}']) {
    fs.writeFileSync(receipt, text);
    const state = summarizeCase(dir);
    assert.match(state.next, /阻塞：headless/);
    assert.equal(state.capture.evidenceCurrent, false);
    assert.equal(state.recordedStatus, 'pending');
    assert.equal(state.capture.readiness, null);
  }
  const state = JSON.parse(execFileSync(process.execPath, ['scripts/validation/validation-workflow.js', 'status', dir, '--summary'], { encoding: 'utf8' }));
  assert.equal(state.capture.evidenceCurrent, false);
  assert.equal(state.capture.browserZoomVerified, true); // Recorded claim, not an override of the failed gate.
  assert.equal(state.evidence['evidence/headless-capture.json'], receipt);
});

test('summary exposes recorded capture fields and duration but keeps stale and invalid zoom evidence blocked', (t) => {
  const dir = fixture(t);
  input(dir); runCase(dir);
  const viewport = { width: 128, height: 96, dpr: 1 };
  const zoom = {
    cssLayoutViewport: { pageX: 0, pageY: 0, clientWidth: 128, clientHeight: 96 },
    cssVisualViewport: { pageX: 0, pageY: 0, offsetX: 0, offsetY: 0, clientWidth: 128, clientHeight: 96, scale: 1, zoom: 1 },
  };
  fs.mkdirSync(path.join(dir, 'actual'));
  for (const file of ['01-reference.png', '02-actual.png', 'geometry.json']) fs.writeFileSync(path.join(dir, 'actual', file), 'test');
  const receipt = {
    status: 'captured', viewport, browser: { product: 'Chrome/test' }, browserZoomVerified: true,
    zoomVerification: { method: 'cdp-css-viewport-v1', before: zoom, after: zoom },
    toolSha256: hash('scripts/validation/validation-screenshot.js'),
    measureSha256: hash('scripts/validation/validation-measure.js'),
    zoomToolSha256: hash('scripts/validation/validation-zoom.js'),
    actualSha256: hash(path.join(dir, 'actual/02-actual.png')),
    geometrySha256: hash(path.join(dir, 'actual/geometry.json')),
    inputs: { pluginSha256: hash(path.join(dir, 'plugin.json')), htmlSha256: hash(path.join(dir, 'render.html')),
      referenceSha256: hash(path.join(dir, 'actual/01-reference.png')) },
    readiness: { ready: true, errors: [], fontsStatus: 'loaded', badImages: 0, imageCount: 2, ...viewport },
    colorSpaceVerified: false, resourceFailures: [], scriptExceptions: [],
    startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:02.500Z',
  };
  const file = path.join(dir, 'evidence/headless-capture.json');
  fs.writeFileSync(file, JSON.stringify(receipt));
  const before = hash(file);
  const state = summarizeCase(dir);
  assert.equal(state.capture.evidenceCurrent, true);
  assert.equal(state.capture.durationMs, 2500);
  assert.equal(state.capture.browser, 'Chrome/test');
  assert.equal(state.capture.colorSpaceVerified, false);
  assert.equal(state.capture.readiness.imageCount, 2);
  assert.deepEqual(state.capture.zoomVerification.before, zoom.cssVisualViewport);
  assert.equal(state.recordedStatus, 'pending');
  assert.equal(hash(file), before);
  receipt.finishedAt = 'not a time';
  receipt.zoomVerification.after = { ...zoom, cssVisualViewport: { ...zoom.cssVisualViewport, zoom: 1.25 } };
  fs.writeFileSync(file, JSON.stringify(receipt));
  assert.equal(summarizeCase(dir).capture.durationMs, null);
  assert.equal(summarizeCase(dir).capture.evidenceCurrent, false);
  receipt.zoomVerification.after = zoom;
  fs.writeFileSync(file, JSON.stringify(receipt));
  fs.appendFileSync(path.join(dir, 'actual/02-actual.png'), 'changed');
  assert.equal(summarizeCase(dir).capture.evidenceCurrent, false);
  assert.match(summarizeCase(dir).next, /阻塞：headless/);
  for (const args of [['summary', dir, '--summary'], ['status', dir, '--summary', '--summary'], ['results', dir, '--summary']]) {
    assert.notEqual(spawnSync(process.execPath, ['scripts/validation/validation-workflow.js', ...args]).status, 0);
  }
});

test('measurement recording rejects undefined/incomplete data and never overwrites saved geometry', (t) => {
  const dir = fixture(t);
  for (const data of [undefined, null, {}, { schemaVersion: 1, kind: 'json-render', nodes: [] },
    { schemaVersion: 1, kind: 'official-dom', nodes: [{}], viewport: {} }]) {
    assert.throws(() => saveMeasurement(dir, data), /测量/);
  }
  assert.equal(fs.existsSync(path.join(dir, 'actual')), false);
  const snapshot = { schemaVersion: 1, kind: 'json-render', url: 'file:///render.html',
    viewport: { width: 375, height: 997, deviceScaleFactor: 2 }, errors: [], fontsStatus: 'loaded',
    nodes: [{ path: '0', rect: { left: 0, top: 0, width: 375, height: 997 } }] };
  const output = saveMeasurement(dir, snapshot);
  assert.equal(output, path.join(dir, 'actual/geometry.json'));
  const before = hash(output);
  assert.throws(() => saveMeasurement(dir, snapshot), /已存在/);
  assert.equal(hash(output), before);
  assert.equal(saveMeasurement(dir, { ...snapshot, kind: 'official-dom' }), path.join(dir, 'actual/official-geometry.json'));
});

for (const kind of ['json-render', 'official-dom']) {
  test(`measurement recording rejects duplicate ${kind} paths before creating evidence`, (t) => {
    const dir = fixture(t);
    const node = { path: '0', rect: { left: 0, top: 0, width: 100, height: 200 } };
    const snapshot = { schemaVersion: 1, kind, url: 'file:///synthetic.html',
      viewport: { width: 100, height: 200, deviceScaleFactor: 1 }, errors: [],
      nodes: [node, { ...node, rect: { ...node.rect, left: 5 } }] };
    const before = hash(path.join(dir, 'case.json'));
    assert.throws(() => saveMeasurement(dir, snapshot), /测量.*重复/);
    assert.equal(fs.existsSync(path.join(dir, 'actual')), false);
    assert.equal(hash(path.join(dir, 'case.json')), before);
  });
}

test('measurement reader unwraps MCP response and rejects error or malformed responses', () => {
  const data = { schemaVersion: 1, kind: 'json-render' };
  assert.deepEqual(readMeasurement(JSON.stringify(data)), data);
  assert.deepEqual(readMeasurement(JSON.stringify({ content: [{ type: 'text',
    text: 'Script ran on page and returned:\n```json\n' + JSON.stringify(data) + '\n```' }] })), data);
  for (const source of ['undefined', '{}', JSON.stringify({ isError: true, content: [] }),
    JSON.stringify({ content: [{ type: 'text', text: 'Timed out' }] })]) {
    assert.throws(() => readMeasurement(source));
  }
});

test('workflow compare invokes fixed Node pixels and run is repeatable without overwriting metrics', (t) => {
  const dir = fixture(t);
  input(dir); runCase(dir);
  fs.mkdirSync(path.join(dir, 'actual'));
  const { PNG } = require('pngjs');
  const image = PNG.sync.write({ width: 2, height: 2, data: Buffer.from([255, 0, 0, 255, ...Array(12).fill(0)]) });
  for (const file of ['01-reference.png', '02-actual.png']) fs.writeFileSync(path.join(dir, 'actual', file), image);
  const state = runCase(dir);
  assert.equal(state.groups[0].metrics.mismatchRatio, 0);
  assert.equal(state.groups[0].t4.metrics.tolerance, 4);
  assert.equal(state.groups[0].t4.current, true);
  assert.equal(state.groups[0].pixelConditionsMet, true);
  assert.equal(fs.existsSync(path.join(dir, 'actual/05-t4.overlay.png')), false);
  assert.equal(state.groups[0].current, true);
  assert.equal(state.recordedStatus, 'pending');
  const summary = summarizeCase(dir);
  assert.equal(summary.groups[0].t0.metrics.mismatchRatio, 0);
  assert.equal(summary.groups[0].t4.current, true);
  assert.equal(summary.groups[0].pixelConditionsMet, true);
  assert.equal(summary.recordedStatus, 'pending');
  assert.equal(summary.groups[0].t4.metrics.referenceSha256, undefined);
  const cli = JSON.parse(execFileSync(process.execPath, ['scripts/validation/validation-workflow.js', 'run', dir, '--summary'], { encoding: 'utf8' }));
  assert.deepEqual(cli, summary);
  const metricFile = path.join(dir, 'actual/03-t0.metrics.json');
  const before = hash(metricFile);
  runCase(dir);
  assert.equal(hash(metricFile), before);
  assert.throws(() => compareCase(dir), /已存在/);
  fs.copyFileSync(path.join(dir, 'actual/03-t0.overlay.png'), path.join(dir, 'actual/05-t4.overlay.png'));
  fs.appendFileSync(path.join(dir, 'actual/05-t4.overlay.png'), 'tampered');
  assert.equal(inspectCase(dir).groups[0].t4.current, false);
  assert.equal(summarizeCase(dir).groups[0].pixelConditionsMet, false);
  assert.match(summarizeCase(dir).next, /阻塞/);
  assert.match(runCase(dir).next, /阻塞/);
  assert.match(inspectCase(dir).warnings.join(' '), /overlay 哈希不一致/);
});
