const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { PNG } = require('pngjs');

const root = path.resolve(__dirname, '../..');
const script = path.join(root, 'scripts/validation/validation-probes.js');
const writePng = (file, offset) => {
  const png = new PNG({ width: 40, height: 20 });
  for (let y = 0; y < 20; y += 1) {
    for (let x = 0; x < 40; x += 1) {
      const i = (y * 40 + x) * 4;
      const white = x >= 5 + offset && x <= 14 + offset && y >= 5 && y <= 14;
      const value = white ? 255 : 200;
      png.data[i] = value;
      png.data[i + 1] = value;
      png.data[i + 2] = value;
      png.data[i + 3] = 255;
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
};
const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

test('probes record geometry, white runs and edge samples from fixed pixel reads', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-probes-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  writePng(path.join(directory, 'actual/01-reference.png'), 0);
  writePng(path.join(directory, 'actual/02-actual.png'), 1);
  fs.writeFileSync(path.join(directory, 'actual/geometry.json'), JSON.stringify({ nodes: [
    { path: '0', rect: { left: 5, top: 5, width: 10, height: 10 } },
    { path: '0/0', rect: { left: 3, top: 3, width: 14, height: 14 } },
  ] }));
  const manifest = path.join(directory, 'probes.json');
  fs.writeFileSync(manifest, JSON.stringify({
    whiteThreshold: 250,
    probes: [
      { name: 'box', path: '0', source: {
        frame: { x: 5, y: 5, width: 10, height: 10 },
        paint: { x: 3, y: 3, width: 14, height: 14 },
      }, samples: { row: 10, column: 10 } },
      { name: 'shifted-source', path: '0', source: {
        frame: { x: 4, y: 5, width: 10, height: 10 },
        paint: { x: 2, y: 3, width: 14, height: 14 },
      }, samples: { row: 10, column: 10 } },
    ],
  }));

  const result = run(directory, manifest);
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.match(receipt.summary, /probes-[0-9a-f]{8}\.json$/);
  const summary = JSON.parse(fs.readFileSync(receipt.summary, 'utf8'));
  assert.equal(summary.deltaDirection, 'actual - reference');
  assert.equal(summary.probes.length, 2);
  const probe = summary.probes[0];
  assert.deepEqual(probe.logical, { x: 5, y: 5, width: 10, height: 10 });
  assert.deepEqual(probe.decoration, { x: 3, y: 3, width: 14, height: 14 });
  assert.equal(probe.geometry.frameMatches, true);
  assert.equal(probe.geometry.paintMatchesDecoration, true);
  assert.deepEqual(probe.white.row.reference.extent, [5, 14]);
  assert.deepEqual(probe.white.row.actual.extent, [6, 15]);
  assert.deepEqual(probe.white.row.delta, { start: 1, end: 1, width: 0 });
  assert.deepEqual(probe.white.column.reference.extent, [5, 14]);
  assert.deepEqual(probe.white.column.actual.extent, [5, 14]);
  assert.equal(probe.maxEdgeDelta, 55);
  const shifted = summary.probes[1];
  assert.equal(shifted.geometry.frameMatches, false);
  assert.deepEqual(shifted.geometry.frameDelta, { x: 1, y: 0, width: 0, height: 0 });
  assert.equal(shifted.geometry.paintMatchesDecoration, false);
  assert.deepEqual(shifted.geometry.decorationDelta, { x: 1, y: 0, width: 0, height: 0 });

  const again = run(directory, manifest);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /拒绝覆盖/);

  const badManifest = path.join(directory, 'bad.json');
  fs.writeFileSync(badManifest, JSON.stringify({ probes: [{ name: 'missing', path: '9' }] }));
  const bad = run(directory, badManifest);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /没有节点/);

  const duplicate = path.join(directory, 'duplicate.json');
  fs.writeFileSync(duplicate, JSON.stringify({ probes: [{ name: 'box', path: '0' }, { name: 'box', path: '0' }] }));
  const duplicateRun = run(directory, duplicate);
  assert.equal(duplicateRun.status, 1);
  assert.match(duplicateRun.stderr, /重复探针名/);

  const badThreshold = path.join(directory, 'threshold.json');
  fs.writeFileSync(badThreshold, JSON.stringify({ whiteThreshold: 300, probes: [{ name: 'box', path: '0' }] }));
  const thresholdRun = run(directory, badThreshold);
  assert.equal(thresholdRun.status, 1);
  assert.match(thresholdRun.stderr, /whiteThreshold/);

  const outOfBounds = path.join(directory, 'out-of-bounds.json');
  fs.writeFileSync(outOfBounds, JSON.stringify({ probes: [{ name: 'box', path: '0', samples: { row: 100, column: 10 } }] }));
  const boundsRun = run(directory, outOfBounds);
  assert.equal(boundsRun.status, 1);
  assert.match(boundsRun.stderr, /越界/);
});

const writeSizedPng = (file, width, height, isWhite) => {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const value = isWhite(x, y) ? 255 : 200;
      png.data[i] = value;
      png.data[i + 1] = value;
      png.data[i + 2] = value;
      png.data[i + 3] = 255;
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
};

test('probes scale CSS geometry to device pixels and clamp full-width edges', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-probes-dpr2-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  // 40x20 CSS at DPR2; the right/bottom edge sample would previously hit 80/40.
  writeSizedPng(path.join(directory, 'actual/01-reference.png'), 80, 40,
    (x, y) => x >= 60 && x <= 79 && y >= 10 && y <= 29);
  writeSizedPng(path.join(directory, 'actual/02-actual.png'), 80, 40,
    (x, y) => x >= 58 && x <= 77 && y >= 10 && y <= 29);
  fs.writeFileSync(path.join(directory, 'actual/geometry.json'), JSON.stringify({
    viewport: { width: 40, height: 20, deviceScaleFactor: 2, scrollX: 0, scrollY: 0 },
    nodes: [{ path: '0', rect: { left: 30, top: 5, width: 10, height: 10 } }],
  }));
  const manifest = path.join(directory, 'probes.json');
  fs.writeFileSync(manifest, JSON.stringify({
    probes: [{ name: 'edge', path: '0', source: { frame: { x: 30, y: 5, width: 10, height: 10 } } }],
  }));
  const result = run(directory, manifest);
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  const summary = JSON.parse(fs.readFileSync(receipt.summary, 'utf8'));
  assert.equal(summary.scale, 2);
  const probe = summary.probes[0];
  assert.equal(probe.scale, 2);
  assert.deepEqual(probe.logical, { x: 30, y: 5, width: 10, height: 10 });
  assert.deepEqual(probe.pixelLogical, { x: 60, y: 10, width: 20, height: 20 });
  assert.deepEqual(probe.white.row.reference.extent, [60, 79]);
  assert.deepEqual(probe.white.row.actual.extent, [60, 77]);
  assert.deepEqual(probe.white.row.delta, { start: 0, end: -2, width: -2 });
  assert.equal(probe.white.unit, 'image-px');
  assert.equal(probe.geometry.frameMatches, true);
  assert.equal(typeof probe.maxEdgeDelta, 'number');
});

test('suggest derives probe candidates from plugin bounds, geometry paths and cache source frames', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-probes-suggest-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const caseDirectory = path.join(directory, 'case');
  const cacheDirectory = path.join(directory, 'cache');
  writeSizedPng(path.join(caseDirectory, 'actual/01-reference.png'), 40, 20, (x, y) => x >= 5 && x <= 14 && y >= 5 && y <= 14);
  writeSizedPng(path.join(caseDirectory, 'actual/02-actual.png'), 40, 20, (x, y) => x >= 5 && x <= 14 && y >= 5 && y <= 14);
  fs.writeFileSync(path.join(caseDirectory, 'actual/geometry.json'), JSON.stringify({
    viewport: { width: 40, height: 20, deviceScaleFactor: 1, scrollX: 0, scrollY: 0 },
    nodes: [
      { path: '0', rect: { left: 0, top: 0, width: 40, height: 20 } },
      { path: '0/0', rect: { left: 5, top: 5, width: 10, height: 10 } },
      { path: '0/1', rect: { left: 20, top: 5, width: 10, height: 10 } },
    ],
  }));
  fs.writeFileSync(path.join(caseDirectory, 'case.json'), JSON.stringify({
    projectId: 'p', imageId: 'i', inputSource: { identity: { projectId: 'p', imageId: 'i', versionId: 'v', teamId: 't' } },
  }));
  fs.writeFileSync(path.join(caseDirectory, 'plugin.json'), JSON.stringify({ type: 'page', children: [
    { type: 'block', bounds: { left: 0, top: 0, width: 40, height: 20 }, children: [
      { type: 'block', bounds: { left: 5, top: 5, width: 10, height: 10 },
        style: { background: 'url("https://assets/SketchPngaaaa?x-oss-process=image") -1px -1px no-repeat', backgroundSize: '12px 12px' } },
      { type: 'block', style: { background: 'url(https://assets/SketchPngbbbb)' } },
      { type: 'block', bounds: { left: 20, top: 5, width: 10, height: 10 },
        style: { background: 'url(https://assets/SketchPngaaaa)' } },
    ] },
  ] }));
  fs.mkdirSync(path.join(cacheDirectory, 'snap'), { recursive: true });
  fs.writeFileSync(path.join(cacheDirectory, 'snap/manifest.json'), JSON.stringify({
    sourceKind: 'lanhu-raw-cache',
    identity: { teamId: 't', projectId: 'p', imageId: 'i', versionId: 'v' },
    observedAt: '2026-01-01T00:00:00.000Z', files: [],
  }));
  fs.writeFileSync(path.join(cacheDirectory, 'snap/image-data.json'), JSON.stringify({ info: [{
    ddsImage: { imageUrl: 'https://assets/SketchPngaaaa', size: { width: 12, height: 12 } },
    layerOriginFrame: { x: 5, y: 5, width: 10, height: 10 }, layers: [],
  }] }));
  fs.mkdirSync(path.join(caseDirectory, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(caseDirectory, 'evidence/acquisition-receipt.json'), JSON.stringify({ cacheDirectory: path.join(cacheDirectory, 'snap') }));

  const suggested = run('suggest', caseDirectory);
  assert.equal(suggested.status, 0, suggested.stderr);
  const receipt = JSON.parse(suggested.stdout);
  assert.equal(receipt.probeCount, 2);
  assert.equal(receipt.deviceScaleFactor, 1);
  assert.equal(receipt.skipped.length, 1);
  assert.match(receipt.skipped[0].reason, /bounds/);
  // A shared/cropped source frame at another position is not asserted against this instance.
  assert.equal(receipt.omittedFrames.length, 1);
  const manifest = JSON.parse(fs.readFileSync(receipt.manifest, 'utf8'));
  assert.equal(manifest.probes[0].path, '0/0');
  assert.equal(manifest.probes[1].path, '0/1');
  assert.equal(manifest.probes[1].source.frame, null);
  assert.deepEqual(manifest.probes[0].source, {
    frame: { x: 5, y: 5, width: 10, height: 10 },
    paint: { x: 4, y: 4, width: 12, height: 12 },
    export: { width: 12, height: 12 },
  });

  const probed = run(caseDirectory, receipt.manifest);
  assert.equal(probed.status, 0, probed.stderr);
  const summary = JSON.parse(fs.readFileSync(JSON.parse(probed.stdout).summary, 'utf8'));
  assert.equal(summary.probes[0].geometry.frameMatches, true);
  assert.equal(summary.probes[0].geometry.paintMatchesDecoration, null);
  assert.deepEqual(summary.probes[0].source.export, { width: 12, height: 12 });

  const overwrite = run('suggest', caseDirectory);
  assert.equal(overwrite.status, 1);
  assert.match(overwrite.stderr, /拒绝覆盖/);
});

test('suggest fails closed on cache identity mismatch and bad options', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-probes-suggest-bad-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const caseDirectory = path.join(directory, 'case');
  const cacheDirectory = path.join(directory, 'cache');
  writeSizedPng(path.join(caseDirectory, 'actual/01-reference.png'), 40, 20, () => false);
  writeSizedPng(path.join(caseDirectory, 'actual/02-actual.png'), 40, 20, () => false);
  fs.writeFileSync(path.join(caseDirectory, 'actual/geometry.json'), JSON.stringify({
    viewport: { width: 40, height: 20, deviceScaleFactor: 1, scrollX: 0, scrollY: 0 },
    nodes: [{ path: '0', rect: { left: 0, top: 0, width: 40, height: 20 } }],
  }));
  fs.writeFileSync(path.join(caseDirectory, 'case.json'), JSON.stringify({
    projectId: 'p', imageId: 'i', inputSource: { identity: { projectId: 'p', imageId: 'i', versionId: 'v', teamId: 't' } },
  }));
  fs.writeFileSync(path.join(caseDirectory, 'plugin.json'), JSON.stringify({ type: 'page', children: [
    { type: 'block', bounds: { left: 0, top: 0, width: 40, height: 20 }, style: { background: 'url(https://assets/SketchPngaaaa)' } },
  ] }));
  fs.mkdirSync(path.join(cacheDirectory, 'snap'), { recursive: true });
  fs.writeFileSync(path.join(cacheDirectory, 'snap/manifest.json'), JSON.stringify({
    sourceKind: 'lanhu-raw-cache',
    identity: { teamId: 't', projectId: 'p', imageId: 'other', versionId: 'v' },
    observedAt: '2026-01-01T00:00:00.000Z', files: [],
  }));
  const out = path.join(directory, 'out.json');
  const mismatch = run('suggest', caseDirectory, '--cache', path.join(cacheDirectory, 'snap'), '--out', out);
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /CACHE_IDENTITY_MISMATCH/);
  assert.equal(fs.existsSync(out), false);
  assert.equal(run('suggest', caseDirectory, '--cache').status, 1);
  assert.equal(run('suggest', caseDirectory, '--unknown', 'x').status, 1);
});