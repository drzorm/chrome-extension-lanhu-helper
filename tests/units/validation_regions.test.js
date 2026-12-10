const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { PNG } = require('pngjs');
const { tolerancePrefix } = require('../../scripts/validation/validation-regions');

const root = path.resolve(__dirname, '../..');
const script = path.join(root, 'scripts/validation/validation-regions.js');
const writePng = (file, color, block) => {
  const png = new PNG({ width: 40, height: 20 });
  for (let y = 0; y < 20; y += 1) {
    for (let x = 0; x < 40; x += 1) {
      const i = (y * 40 + x) * 4;
      const value = block && x < 4 && y < 4 ? color : 240;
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

test('regions orchestrate fixed crops and T4 metrics without overwriting evidence', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-regions-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  writePng(path.join(directory, 'actual/01-reference.png'), 240, false);
  writePng(path.join(directory, 'actual/02-actual.png'), 0, true);
  const manifest = path.join(directory, 'regions.json');
  fs.writeFileSync(manifest, JSON.stringify([
    { name: 'actual-one', x: 2, y: 3, w: 10, h: 5 },
    { name: 'actual-two', x: 0, y: 0, w: 8, h: 8 },
  ]));

  const first = run(directory, manifest);
  assert.equal(first.status, 0, first.stderr);
  const result = JSON.parse(first.stdout);
  assert.equal(result.tolerance, 4);
  assert.equal(result.regions.length, 2);
  for (const region of result.regions) {
    assert.equal(region.metrics.tolerance, 4);
    for (const file of region.files) assert.ok(fs.existsSync(file), file);
    assert.ok(fs.existsSync(region.directory));
  }
  assert.ok(fs.existsSync(result.summary));
  const summary = JSON.parse(fs.readFileSync(result.summary, 'utf8'));
  assert.equal(summary.regions.length, 2);
  assert.match(summary.toolSha256, /^[0-9a-f]{64}$/);

  const second = run(directory, manifest);
  assert.equal(second.status, 1);
  assert.match(second.stderr, /拒绝覆盖/);

  const outOfBounds = path.join(directory, 'out-of-bounds.json');
  fs.writeFileSync(outOfBounds, JSON.stringify([{ name: 'actual-bad', x: 35, y: 0, w: 10, h: 5 }]));
  const bad = run(directory, outOfBounds);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /超出画布/);
});

test('region tolerance selects the established prefix', () => {
  assert.equal(tolerancePrefix(0), '03-t0');
  assert.equal(tolerancePrefix(4), '05-t4');
  assert.equal(tolerancePrefix(8), '04-t8');
  assert.equal(tolerancePrefix(2), '05-t2');
});