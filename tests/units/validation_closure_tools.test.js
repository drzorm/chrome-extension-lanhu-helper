const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const tool = (name) => path.join(root, 'scripts/validation', name);
const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-closure-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const run = (script, ...args) => spawnSync(process.execPath, [tool(script), ...args], { cwd: root, encoding: 'utf8' });

test('geometry audit reports per-block edge deltas at the case DPR', (t) => {
  const dir = folder(t);
  fs.mkdirSync(path.join(dir, 'actual'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
  const draw = (file, shift) => {
    const png = new PNG({ width: 40, height: 20 });
    for (let y = 0; y < 20; y += 1) for (let x = 0; x < 40; x += 1) {
      const left = 6 + shift, right = 30 + shift;
      const value = x === left || x === right ? 40 : x > left && x < right ? 220 : 255;
      png.data.set([value, value, value, 255], (y * 40 + x) * 4);
    }
    fs.writeFileSync(file, PNG.sync.write(png));
  };
  draw(path.join(dir, 'actual/01-reference.png'), 0);
  draw(path.join(dir, 'actual/02-actual.png'), 2);
  fs.writeFileSync(path.join(dir, 'actual/geometry.json'), JSON.stringify({
    viewport: { width: 20, height: 10, deviceScaleFactor: 2 },
    nodes: [{ path: '0', rect: { left: 2, top: 2, width: 16, height: 6 } }],
  }));
  const manifest = path.join(dir, 'blocks.json');
  fs.writeFileSync(manifest, JSON.stringify({ threshold: 24, blocks: [{ name: 'card', path: '0' }] }));
  const first = run('validation-geometry-audit.js', dir, manifest);
  assert.equal(first.status, 0, first.stderr);
  const summary = JSON.parse(fs.readFileSync(JSON.parse(first.stdout).summary, 'utf8'));
  const block = summary.blocks[0];
  assert.deepEqual(block.rectImage, { x: 4, y: 4, width: 32, height: 12, clamped: false, raw: { x: 4, y: 4, width: 32, height: 12 } });
  assert.equal(block.deltaImagePx.left, 2);
  assert.equal(block.deltaCssPx.left, 1);
  assert.equal(block.reference.row.left.position, 6);
  assert.equal(block.actual.row.left.position, 8);
  assert.equal(summary.scale, 2);
  const again = run('validation-geometry-audit.js', dir, manifest);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /EEXIST|已存在/);
});

test('font audit maps declared families to actual platform fonts', (t) => {
  const dir = folder(t);
  fs.mkdirSync(path.join(dir, 'actual'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ type: 'text', text: 'A',
    style: { fontFamily: 'PingFangSC-Medium, sans-serif' },
    children: [{ type: 'text', text: 'B', style: { fontFamily: 'MissingFont' } }] }));
  fs.writeFileSync(path.join(dir, 'actual/geometry.json'), JSON.stringify({
    viewport: { width: 100, height: 50, deviceScaleFactor: 1 },
    nodes: [{ path: '0', tag: 'SPAN', text: 'A', rect: { left: 0, top: 0, width: 10, height: 10 } },
      { path: '0/0', tag: 'SPAN', text: 'B', rect: { left: 0, top: 10, width: 10, height: 10 } }],
  }));
  fs.writeFileSync(path.join(dir, 'evidence/headless-capture.json'), JSON.stringify({
    status: 'captured',
    glyphEvidence: { method: 'cdp-css-platform-fonts-v1', nodes: [
      { path: '0', status: 'ok', families: [{ familyName: 'PingFangSC-Medium', glyphCount: 1, isCustomFont: false }] },
      { path: '0/0', status: 'ok', families: [{ familyName: 'Arial', glyphCount: 1, isCustomFont: false }] },
    ] },
  }));
  const result = run('validation-font-audit.js', dir);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(fs.readFileSync(JSON.parse(result.stdout).summary, 'utf8'));
  assert.deepEqual(summary.counts, { declaredTextNodes: 2, comparedTextNodes: 2,
    matchedNodes: 1, fallbackNodes: 1, unknownNodes: 0 });
  const fallback = summary.nodes.find((node) => node.declaredRaw === 'MissingFont');
  assert.equal(fallback.matchedDeclaredFamily, false);
  assert.deepEqual(fallback.actual.map((family) => family.familyName), ['Arial']);
  assert.equal(summary.families.find((family) => family.declaredFamily === 'MissingFont').fallback, 1);
});

test('source paint facts keep the CSS-equivalence claim narrow', (t) => {
  const dir = folder(t);
  const imageData = path.join(dir, 'image-data.json');
  fs.writeFileSync(imageData, JSON.stringify({ info: [
    { id: 'flat', type: 'shape', name: 'flat', layerOriginFrame: { x: 0, y: 0, width: 10, height: 4 },
      fills: [{ type: 'color', color: [0, 0, 0, 1], opacity: 1 }], borders: [], shadow: [], radius: [2, 2, 2, 2], layers: [] },
    { id: 'capped', type: 'shape', name: 'capsule', layerOriginFrame: { x: 0, y: 0, width: 10, height: 4 },
      fills: [{ type: 'color', color: [0, 0, 0, 1], opacity: 1 }], borders: [{ type: 'color', color: [1, 1, 1, 1], thickness: 1, position: 'inside', isEnabled: true }],
      shadow: [], radius: 2, layers: [] },
    { id: 'photo', type: 'bitmap', name: 'photo', layerOriginFrame: { x: 0, y: 0, width: 10, height: 4 },
      fills: [], borders: [], shadow: [], layers: [] },
    { id: 313, type: 'shapeLayer', name: 'underline',
      _orgBounds: { top: 248, left: 6800, bottom: 256, right: 6938 },
      realFrame: { left: 6800, top: 248, width: 138, height: 8 },
      fill: { color: { red: 114, green: 255, blue: 230 }, class: 'solidColorLayer' },
      layerEffects: { gradientFill: { enabled: true, type: 'linear' }, outerGlow: { enabled: true, color: { red: 0, green: 198, blue: 255 } } },
      path: { bounds: { top: 248, left: 6800, bottom: 256, right: 6938 }, pathComponents: [] },
    },
  ] }));
  const manifest = path.join(dir, 'layers.json');
  fs.writeFileSync(manifest, JSON.stringify({ imageData: 'image-data.json', layers: [
    { id: 'flat', role: 'bottom-bar' }, { id: 'capped' }, { id: 'missing' }, { id: 313, role: 'underline' }] }));
  const result = run('validation-source-paint.js', manifest);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(fs.readFileSync(JSON.parse(result.stdout).summary, 'utf8'));
  const byId = Object.fromEntries(summary.layers.map((layer) => [layer.id, layer]));
  assert.equal(byId.flat.facts.simpleFlatPaintCandidate, true);
  assert.equal(byId.capped.facts.simpleFlatPaintCandidate, false);
  assert.equal(byId.capped.facts.borders.length, 1);
  assert.equal(byId.missing.status, 'not-found');
  assert.equal(byId['313'].status, 'found');
  assert.equal(byId['313'].facts.ps.fill.class, 'solidColorLayer');
  assert.equal(byId['313'].facts.ps.layerEffects.gradientFill.enabled, true);
  assert.equal(byId['313'].facts.ps.layerEffects.outerGlow.color.green, 198);
  assert.match(summary.limitations.join(' '), /不设|等于/);
});
test('map corner tool emits deterministic corners, row/col edges and machine provenance', (t) => {
  const dir = folder(t);
  const draw = (file, value) => {
    const png = new PNG({ width: 320, height: 320 });
    for (let y = 0; y < 320; y += 1) for (let x = 0; x < 320; x += 1) {
      png.data.set([value, value, value, 255], (y * 320 + x) * 4);
    }
    fs.writeFileSync(file, PNG.sync.write(png));
  };
  draw(path.join(dir, 'reference.png'), 100);
  draw(path.join(dir, 'actual.png'), 104);
  draw(path.join(dir, 'merge.png'), 120);
  const output = path.join(dir, 'corners.json');
  const result = run('validation-map-corners.js', path.join(dir, 'reference.png'), path.join(dir, 'actual.png'),
    path.join(dir, 'merge.png'), output, '10', '10', '300', '300', '240');
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(fs.readFileSync(output, 'utf8'));
  assert.equal(data.algorithmVersion, 'map-corners-rgb-v1');
  assert.match(data.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.match(data.tool.sha256, /^[0-9a-f]{64}$/);
  assert.match(data.inputs.reference.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(data.corners), ['tl', 'tr', 'bl', 'br']);
  for (const corner of Object.values(data.corners)) {
    assert.equal(corner.edgeRows.length, 240);
    assert.equal(corner.edgeCols.length, 240);
    assert.equal(corner.referenceVsActual.meanAbsoluteError, 4);
    assert.equal(corner.referenceVsMerge.meanAbsoluteError, 20);
  }
  assert.equal(data.corners.br.page.x, 70);
  assert.equal(data.corners.br.page.y, 70);
});
