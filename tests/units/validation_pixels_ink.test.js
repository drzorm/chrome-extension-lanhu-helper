const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');
const { runPixels } = require('../../scripts/validation/validation-pixels');

const directory = (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-pixels-ink-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
};
// 12x8 opaque canvas: white background with a dark rectangle at x 3..6, y 2..3.
const writeTextPng = (file, { dark = false } = {}) => {
  const png = new PNG({ width: 12, height: 8 });
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 12; x += 1) {
      const i = (y * 12 + x) * 4;
      const ink = x >= 3 && x <= 6 && y >= 2 && y <= 3;
      const value = ink ? (dark ? 245 : 20) : dark ? 20 : 245;
      png.data[i] = value; png.data[i + 1] = value; png.data[i + 2] = value; png.data[i + 3] = 255;
    }
  }
  fs.writeFileSync(file, PNG.sync.write(png));
};

test('ink mode measures fragment extents and runs without writing evidence', (t) => {
  const folder = directory(t);
  const file = path.join(folder, 'text.png');
  writeTextPng(file);
  const before = fs.readdirSync(folder).sort();
  const result = runPixels({ mode: 'ink', a: file, x: 0, y: 0, w: 12, h: 8, threshold: 128, polarity: 'dark' });
  assert.equal(result.mode, 'ink');
  // The max-ink row/column is chosen deterministically (topmost/leftmost on ties).
  assert.equal(result.row.y, 2);
  assert.equal(result.row.inkPixels, 4);
  assert.deepEqual(result.row.extent, [3, 6]);
  assert.equal(result.row.segmentCount, 1);
  assert.deepEqual(result.column.extent, [2, 3]);
  assert.match(result.method, /ink-extent-v1/);
  assert.deepEqual(fs.readdirSync(folder).sort(), before, 'no output files');
  // The same image read with light polarity finds the background instead of the glyph.
  const light = runPixels({ mode: 'ink', a: file, x: 3, y: 2, w: 4, h: 2, threshold: 128, polarity: 'light' });
  assert.equal(light.row.segmentCount, 0);
  assert.equal(light.row.extent, null);
});

test('light polarity reads light glyphs on a dark plate', (t) => {
  const folder = directory(t);
  const file = path.join(folder, 'status.png');
  writeTextPng(file, { dark: true });
  const result = runPixels({ mode: 'ink', a: file, x: 0, y: 0, w: 12, h: 8, threshold: 200, polarity: 'light' });
  assert.deepEqual(result.row.extent, [3, 6]);
  assert.deepEqual(result.column.extent, [2, 3]);
});

test('energy mode reports high-frequency facts and stays zero on a flat region', (t) => {
  const folder = directory(t);
  const file = path.join(folder, 'text.png');
  writeTextPng(file);
  const flat = runPixels({ mode: 'energy', a: file, x: 0, y: 5, w: 12, h: 3 });
  assert.equal(flat.meanAbsoluteLaplacian, 0);
  assert.equal(flat.maxAbsoluteLaplacian, 0);
  const edged = runPixels({ mode: 'energy', a: file, x: 0, y: 0, w: 12, h: 8 });
  assert.ok(edged.meanAbsoluteLaplacian > 0);
  assert.ok(edged.maxAbsoluteLaplacian > 0);
  assert.match(edged.method, /laplacian/);
  assert.equal(edged.pixels, 10 * 6);
});

test('ink and energy reject invalid regions, thresholds and polarity', (t) => {
  const folder = directory(t);
  const file = path.join(folder, 'text.png');
  writeTextPng(file);
  for (const options of [
    { x: 10, y: 0, w: 5, h: 3 },
    { x: -1, y: 0, w: 3, h: 3 },
    { x: 0, y: 0, w: 0, h: 3 },
  ]) {
    assert.throws(() => runPixels({ mode: 'ink', a: file, ...options, threshold: 128, polarity: 'dark' }), /区域/);
    assert.throws(() => runPixels({ mode: 'energy', a: file, ...options }), /区域/);
  }
  // A one-pixel box is a legal scan region but has no Laplacian interior.
  assert.throws(() => runPixels({ mode: 'energy', a: file, x: 0, y: 0, w: 1, h: 1 }), /区域太小/);
  assert.throws(() => runPixels({ mode: 'ink', a: file, x: 0, y: 0, w: 4, h: 4, threshold: 300 }), /Threshold/);
  assert.throws(() => runPixels({ mode: 'ink', a: file, x: 0, y: 0, w: 4, h: 4, polarity: 'auto' }), /Polarity/);
});