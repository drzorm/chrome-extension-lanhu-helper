const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const textEdges = path.join(root, 'scripts/validation/validation-text-edges.js');
const imageAudit = path.join(root, 'scripts/validation/validation-image-audit.js');
const directory = (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-text-edges-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
};
// 20x10 image = 10x5 CSS at DPR2; dark glyph box at CSS (1,1)-(3,3).
const writeImages = (folder, offset) => {
  fs.mkdirSync(path.join(folder, 'actual'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'evidence'), { recursive: true });
  const make = (file) => {
    const png = new PNG({ width: 20, height: 10 });
    for (let y = 0; y < 10; y += 1) {
      for (let x = 0; x < 20; x += 1) {
        const i = (y * 20 + x) * 4;
        const ink = x >= 2 + offset && x <= 6 + offset && y >= 2 && y <= 3;
        png.data.set(ink ? [20, 20, 20, 255] : [245, 245, 245, 255], i);
      }
    }
    fs.writeFileSync(file, PNG.sync.write(png));
  };
  make(path.join(folder, 'actual/01-reference.png'));
  make(path.join(folder, 'actual/02-actual.png'));
};
const writeGeometry = (folder) => fs.writeFileSync(path.join(folder, 'actual/geometry.json'), JSON.stringify({
  schemaVersion: 1, kind: 'json-render', viewport: { width: 10, height: 5, deviceScaleFactor: 2 },
  nodes: [{ path: '0', rect: { left: 1, top: 1, width: 4, height: 2 } }],
}));
const run = (tool, ...args) => spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: 'utf8' });

test('text edges measure fragment boundaries at the case DPR without writing extra files', (t) => {
  const folder = directory(t);
  writeImages(folder, 0);
  writeGeometry(folder);
  const manifest = path.join(folder, 'edges.json');
  fs.writeFileSync(manifest, JSON.stringify({ threshold: 128, regions: [{ name: 'row', path: '0', polarity: 'dark' }] }));
  const first = run(textEdges, folder, manifest);
  assert.equal(first.status, 0, first.stderr);
  const receipt = JSON.parse(first.stdout);
  const summary = JSON.parse(fs.readFileSync(receipt.summary, 'utf8'));
  const region = summary.regions[0];
  assert.deepEqual(region.rectImage, { x: 2, y: 2, width: 8, height: 4 });
  assert.deepEqual(region.reference.row.extent, [2, 6]);
  assert.deepEqual(region.actual.row.extent, [2, 6]);
  assert.equal(region.deltaCssPx.rowStart, 0);
  assert.equal(summary.images.scale, 2);
  assert.equal(summary.deltaDirection.includes('actual - reference'), true);
  const second = run(textEdges, folder, manifest);
  assert.equal(second.status, 1);
  assert.match(second.stderr, /EEXIST|已存在/);
});

test('text edges keep a real one-CSS-pixel shift visible at DPR2', (t) => {
  const folder = directory(t);
  writeImages(folder, 0);
  writeGeometry(folder);
  const manifest = path.join(folder, 'edges.json');
  fs.writeFileSync(manifest, JSON.stringify({ regions: [{ name: 'row', path: '0' }] }));
  assert.equal(run(textEdges, folder, manifest).status, 0);
  // Rewrite the actual image with a 2-device-pixel shift (= 1 CSS px at DPR2).
  const shifted = directory(t);
  writeImages(shifted, 2);
  fs.rmSync(path.join(shifted, 'actual/01-reference.png'));
  fs.renameSync(path.join(folder, 'actual/01-reference.png'), path.join(shifted, 'actual/01-reference.png'));
  fs.copyFileSync(path.join(folder, 'actual/geometry.json'), path.join(shifted, 'actual/geometry.json'));
  const manifest2 = path.join(shifted, 'edges.json');
  fs.writeFileSync(manifest2, JSON.stringify({ regions: [{ name: 'row', path: '0' }] }));
  const result = run(textEdges, shifted, manifest2);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(fs.readFileSync(JSON.parse(result.stdout).summary, 'utf8'));
  assert.equal(summary.regions[0].deltaImagePx.rowStart, 2);
  assert.equal(summary.regions[0].deltaCssPx.rowStart, 1);
});

test('text edges expose per-line ink bands so a wrap difference is visible', (t) => {
  const folder = directory(t);
  writeImages(folder, 0);
  writeGeometry(folder);
  const manifest = path.join(folder, 'edges.json');
  fs.writeFileSync(manifest, JSON.stringify({ regions: [{ name: 'row', path: '0' }] }));
  const first = run(textEdges, folder, manifest);
  assert.equal(first.status, 0, first.stderr);
  const before = JSON.parse(fs.readFileSync(JSON.parse(first.stdout).summary, 'utf8')).regions[0];
  assert.equal(before.rowBands.referenceCount, 1);
  // Draw a second line in the actual image only: the band count must change, which
  // the old single max-ink row comparison could not show.
  const wrapped = directory(t);
  writeImages(wrapped, 0);
  fs.copyFileSync(path.join(folder, 'actual/01-reference.png'), path.join(wrapped, 'actual/01-reference.png'));
  fs.copyFileSync(path.join(folder, 'actual/geometry.json'), path.join(wrapped, 'actual/geometry.json'));
  const { PNG } = require('pngjs');
  const png = PNG.sync.read(fs.readFileSync(path.join(wrapped, 'actual/02-actual.png')));
  for (let y = 5; y <= 5; y += 1) for (let x = 3; x <= 6; x += 1) {
    const i = (y * png.width + x) * 4;
    png.data.set([20, 20, 20, 255], i);
  }
  fs.writeFileSync(path.join(wrapped, 'actual/02-actual.png'), PNG.sync.write(png));
  const manifest2 = path.join(wrapped, 'edges.json');
  fs.writeFileSync(manifest2, JSON.stringify({ regions: [{ name: 'row', path: '0' }] }));
  const result = run(textEdges, wrapped, manifest2);
  assert.equal(result.status, 0, result.stderr);
  const after = JSON.parse(fs.readFileSync(JSON.parse(result.stdout).summary, 'utf8')).regions[0];
  assert.equal(after.rowBands.actualCount, 2);
  assert.equal(after.rowBands.referenceCount, 1);
});

test('text edges reject unknown nodes, oversized regions and missing evidence', (t) => {
  const folder = directory(t);
  writeImages(folder, 0);
  writeGeometry(folder);
  const unknown = path.join(folder, 'unknown.json');
  fs.writeFileSync(unknown, JSON.stringify({ regions: [{ name: 'x', path: '9' }] }));
  assert.match(run(textEdges, folder, unknown).stderr, /几何中没有节点/);
  const bad = path.join(folder, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ threshold: 300, regions: [{ name: 'x', path: '0' }] }));
  assert.match(run(textEdges, folder, bad).stderr, /threshold/);
  fs.rmSync(path.join(folder, 'actual/02-actual.png'));
  const manifest = path.join(folder, 'edges.json');
  fs.writeFileSync(manifest, JSON.stringify({ regions: [{ name: 'x', path: '0' }] }));
  assert.match(run(textEdges, folder, manifest).stderr, /缺少固定证据/);
});

test('image audit compares decoded source sizes with required device pixels', (t) => {
  const folder = directory(t);
  writeImages(folder, 0);
  writeGeometry(folder);
  const receipt = {
    schemaVersion: 3, status: 'captured',
    glyphEvidence: { method: 'cdp-css-platform-fonts-v1' },
    imageSources: { method: 'browser-image-decode-v1', truncatedNodes: false, truncatedUrls: false,
      nodes: [{ path: '0', kind: 'img', url: 'https://assets.test/icon.png', naturalWidth: 4, naturalHeight: 2 }],
      decoded: [{ url: 'https://assets.test/icon.png', status: 'ok', naturalWidth: 4, naturalHeight: 2 }] },
  };
  fs.writeFileSync(path.join(folder, 'evidence/headless-capture.json'), JSON.stringify(receipt));
  const result = run(imageAudit, folder);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(fs.readFileSync(JSON.parse(result.stdout).summary, 'utf8'));
  assert.equal(summary.counts.sources, 1);
  assert.equal(summary.counts.sourceResolutionInsufficient, 1);
  const row = summary.sources[0];
  assert.deepEqual(row.natural, { width: 4, height: 2 });
  assert.equal(row.upscaleFactor, 2);
  assert.equal(row.sourceResolutionSufficient, false);
  assert.ok(row.energy && row.energy.reference > 0);
  assert.equal(summary.capture.glyphMethod, 'cdp-css-platform-fonts-v1');
  const again = run(imageAudit, folder);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /EEXIST|已存在/);
});

test('image audit refuses receipts without capture or without imageSources', (t) => {
  const folder = directory(t);
  writeImages(folder, 0);
  writeGeometry(folder);
  const file = path.join(folder, 'evidence/headless-capture.json');
  fs.writeFileSync(file, JSON.stringify({ status: 'blocked' }));
  assert.match(run(imageAudit, folder).stderr, /不是 captured/);
  fs.writeFileSync(file, JSON.stringify({ status: 'captured' }));
  assert.match(run(imageAudit, folder).stderr, /缺少 imageSources/);
});