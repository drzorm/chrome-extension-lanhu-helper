const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');
const { runPixels } = require('../../scripts/validation/validation-pixels');

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-pixels-edges-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
// 30x20: card from x 5..24 with a 1px dark border; inner fill light grey.
const cardPng = (file, shift = 0) => {
  const png = new PNG({ width: 30, height: 20 });
  for (let y = 0; y < 20; y += 1) {
    for (let x = 0; x < 30; x += 1) {
      const left = 5 + shift, right = 24 + shift;
      const border = (x === left || x === right) && y >= 3 && y <= 16;
      const inside = x > left && x < right && y >= 3 && y <= 16;
      const value = border ? 40 : inside ? 220 : 255;
      const i = (y * 30 + x) * 4;
      png.data.set([value, value, value, 255], i);
    }
  }
  fs.writeFileSync(file, PNG.sync.write(png));
};

test('edge mode reports absolute border positions on the mid row and column', (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'card.png');
  cardPng(file);
  const result = runPixels({ mode: 'edges', a: file, x: 0, y: 0, w: 30, h: 20, threshold: 24 });
  assert.equal(result.mode, 'edges');
  assert.equal(result.row.y, 10);
  // Both sides of each 1px border produce a gradient: first/last give the outline.
  assert.equal(result.row.first, 5);
  assert.equal(result.row.last, 25);
  assert.ok(result.row.count >= 4);
  // Vertical edges come from the top/bottom borders at the mid column.
  assert.equal(result.column.first, 3);
  assert.equal(result.column.last, 17);
  assert.match(result.method, /gradient-edges/);
});

test('edges detect a one-pixel block shift and honour the threshold', (t) => {
  const dir = folder(t);
  const base = path.join(dir, 'a.png'), shifted = path.join(dir, 'b.png');
  cardPng(base, 0); cardPng(shifted, 1);
  const left = runPixels({ mode: 'edges', a: base, x: 0, y: 0, w: 30, h: 20, threshold: 24 });
  const right = runPixels({ mode: 'edges', a: shifted, x: 0, y: 0, w: 30, h: 20, threshold: 24 });
  assert.equal(right.row.first - left.row.first, 1);
  assert.equal(right.row.last - left.row.last, 1);
  // A very high threshold suppresses the soft fill transition but keeps borders.
  const strict = runPixels({ mode: 'edges', a: base, x: 0, y: 0, w: 30, h: 20, threshold: 200 });
  assert.ok(strict.row.count <= left.row.count);
  assert.throws(() => runPixels({ mode: 'edges', a: base, x: 0, y: 0, w: 30, h: 20, threshold: 400 }), /Threshold/);
  assert.throws(() => runPixels({ mode: 'edges', a: base, x: 25, y: 0, w: 10, h: 5 }), /区域/);
});