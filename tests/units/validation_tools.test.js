const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync, spawnSync } = require('node:child_process');
const { compareJson, compareGeometry } = require('../../scripts/validation/validation-compare');

const geometry = (path, left = 0) => ({ path, tag: 'DIV', rect: { left, top: 0, width: 10, height: 20 } });
test('fixed JSON comparison ignores key order but preserves null, missing keys, arrays and zero', () => {
  assert.equal(compareJson({ b: 0, a: 1 }, { a: 1, b: 0 }).changeCount, 0);
  const result = compareJson({ 'a/b': { '~x': 0 }, a: null, children: [1, 2] }, { 'a/b': { '~x': 1 }, children: [2] });
  assert.equal(result.changeCount, 4);
  assert.ok(result.changes.some((row) => row.path === '/a~1b/~0x' && row.before === 0));
  assert.ok(result.changes.some((row) => row.path === '/a' && row.kind === 'removed' && row.before === null));
  assert.ok(result.changes.some((row) => row.path === '/children/1' && row.kind === 'removed'));
});

test('fixed geometry comparison reports signed deltas and unmatched paths without index pairing', () => {
  const result = compareGeometry([geometry('0'), geometry('0/1')], [geometry('0', 1), geometry('0/2')]);
  assert.equal(result.compared, 1);
  assert.equal(result.overTolerance, 1);
  assert.equal(result.rows[0].delta.left, 1);
  assert.deepEqual(result.unmatchedBefore, ['0/1']);
  assert.deepEqual(result.unmatchedAfter, ['0/2']);
  assert.equal(compareGeometry([geometry('0')], [geometry('0', 0.5)]).overTolerance, 0);
  assert.throws(() => compareGeometry([geometry('0'), geometry('0')], []), /重复/);
  assert.throws(() => compareGeometry([{ path: '0', rect: {} }], []), /rect/);
  assert.throws(() => compareGeometry([], [], -1), /容差/);
});

test('official geometry requires a one-to-one explicit mapping', () => {
  const before = { kind: 'official-dom', nodes: [geometry('0/5')] };
  const after = { kind: 'json-render', nodes: [geometry('0/2', 2)] };
  assert.throws(() => compareGeometry(before, after), /对应表/);
  const pairs = [{ before: '0/5', after: '0/2' }];
  assert.equal(compareGeometry(before, after, 0.5, pairs).maxDelta, 2);
  assert.throws(() => compareGeometry(before, after, 0.5, [...pairs, ...pairs]), /重复/);
  assert.throws(() => compareGeometry(before, after, 0.5, [{ before: 'missing', after: '0/2' }]), /未知/);
});

test('geometry comparison rejects falsy non-array mappings instead of auto-pairing official nodes', () => {
  const nodes = [geometry('0')];
  for (const mapping of [null, false, 0, '']) {
    for (const before of [nodes, { kind: 'official-dom', nodes }]) {
      assert.throws(() => compareGeometry(before, nodes, 0.5, mapping), /对应表/);
    }
  }
  const explicit = compareGeometry({ kind: 'official-dom', nodes }, nodes, 0.5, []);
  assert.equal(explicit.matching, 'explicit-map');
  assert.equal(explicit.compared, 0);
  assert.deepEqual(explicit.unmatchedBefore, ['0']);
  assert.deepEqual(explicit.unmatchedAfter, ['0']);
});

test('geometry CLI refuses null mapping without writing a comparison report', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-geometry-map-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = path.join(dir, 'a.json'), b = path.join(dir, 'b.json');
  const mapping = path.join(dir, 'map.json'), out = path.join(dir, 'out.json');
  fs.writeFileSync(a, JSON.stringify({ kind: 'official-dom', nodes: [geometry('0')] }));
  fs.writeFileSync(b, JSON.stringify({ kind: 'json-render', nodes: [geometry('0')] }));
  fs.writeFileSync(mapping, 'null');
  const result = spawnSync(process.execPath, ['scripts/validation/validation-compare.js',
    'geometry', a, b, out, '0.5', mapping], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /对应表/);
  assert.equal(fs.existsSync(out), false);
  assert.equal(fs.readFileSync(mapping, 'utf8'), 'null');
});

test('fixed JSON CLI records hashes and never overwrites evidence', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-tools-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = path.join(dir, 'a.json'), b = path.join(dir, 'b.json'), out = path.join(dir, 'out.json');
  fs.writeFileSync(a, '{"type":"block"}'); fs.writeFileSync(b, '{"type":"text"}');
  const args = ['scripts/validation/validation-compare.js', 'json', a, b, out];
  execFileSync(process.execPath, args);
  const result = JSON.parse(fs.readFileSync(out));
  assert.equal(result.changeCount, 1);
  assert.match(result.inputs.before.sha256, /^[0-9a-f]{64}$/);
  assert.match(result.toolSha256, /^[0-9a-f]{64}$/);
  const contents = fs.readFileSync(out, 'utf8');
  assert.notEqual(spawnSync(process.execPath, args).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), contents);
});

test('fixed browser measurement script observes without changing the DOM', () => {
  const source = fs.readFileSync('scripts/validation/validation-measure.js', 'utf8');
  const nodes = [geometry('0')];
  const snapshot = vm.runInNewContext(source, {
    window: { validation: { ready: true, errors: ['missing font'], measure: () => nodes } },
    location: { href: 'http://localhost/render.html' }, innerWidth: 100, innerHeight: 200,
    devicePixelRatio: 2, scrollX: 0, scrollY: 3, document: { fonts: { status: 'loaded' } }
  })();
  assert.equal(snapshot.kind, 'json-render');
  assert.equal(snapshot.nodes, nodes);
  assert.equal(snapshot.viewport.scrollY, 3);
  assert.equal(snapshot.errors[0], 'missing font');
  const fn = vm.runInNewContext(source, { window: {} });
  assert.throws(() => fn(), /root|uid|render/);
});

const { PNG } = require('pngjs');
const { runPixels, parseArgs } = require('../../scripts/validation/validation-pixels');
const pixelScript = path.resolve('scripts/validation/validation-pixels.js');
const writePng = (file, width, height, data) => fs.writeFileSync(file, PNG.sync.write({ width, height, data: Buffer.from(data) }));

test('pixel diff requires an explicit nonblank output and never writes default cwd files', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-pixels-no-out-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of ['a.png', 'b.png']) writePng(path.join(dir, file), 1, 1, [255, 0, 0, 255]);
  const files = ['.diff.png', '.overlay.png'];
  for (const file of files) fs.writeFileSync(path.join(dir, file), 'sentinel');
  for (const output of [[], ['-Out', ''], ['-Out', '  ']]) {
    const result = spawnSync(process.execPath, [pixelScript, '-A', './a.png', '-B', './b.png', ...output], { cwd: dir, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Out/);
    for (const file of files) assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), 'sentinel');
  }
  assert.deepEqual(fs.readdirSync(dir).sort(), ['.diff.png', '.overlay.png', 'a.png', 'b.png']);
});

test('fixed Node pixel CLI computes the same white RGB metric and supports inspection', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-pixels-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = path.join(dir, 'a.png'), b = path.join(dir, 'b.png'), out = path.join(dir, 'result');
  writePng(a, 2, 2, [0, 0, 0, 0, 10, 20, 30, 255, ...Array(8).fill(255)]);
  writePng(b, 2, 2, [255, 255, 255, 255, 13, 20, 30, 255, ...Array(8).fill(255)]);
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, [pixelScript, ...args], { encoding: 'utf8' }));
  const result = cli('-A', a, '-B', b, '-Out', out);
  assert.equal(result.algorithmVersion, 'rgba-white-v2');
  assert.equal(result.mismatchedPixels, 1);
  assert.equal(result.meanAbsoluteError, 0.25);
  assert.deepEqual(result.diffBounds, { x: 1, y: 0, width: 1, height: 1 });
  assert.equal(cli('-A', a, '-B', b, '-Tolerance', '3', '-Out', path.join(dir, 'tolerance3')).mismatchedPixels, 0);
  const crop = path.join(dir, 'crop.png');
  cli('-Mode', 'crop', '-A', a, '-Out', crop, '-X', '1', '-Y', '0', '-W', '1', '-H', '1');
  assert.equal(cli('-Mode', 'info', '-A', crop).width, 1);
  assert.equal(cli('-Mode', 'px', '-A', a, '-Points', '1,0')[0].r, 10);
  assert.deepEqual([...PNG.sync.read(fs.readFileSync(out + '.diff.png')).data.subarray(4, 8)], [255, 0, 80, 255]);
  assert.deepEqual([...PNG.sync.read(fs.readFileSync(out + '.overlay.png')).data.subarray(4, 8)], [12, 20, 30, 255]);
  const before = fs.readFileSync(out + '.metrics.json');
  assert.throws(() => runPixels({ a, b, out }), /已存在/);
  assert.deepEqual(fs.readFileSync(out + '.metrics.json'), before);
  assert.throws(() => runPixels({ a, b: crop, out: path.join(dir, 'size') }), /尺寸不一致/);
  assert.throws(() => runPixels({ mode: 'crop', a, out: crop, w: 1, h: 1 }), /已存在/);
  for (const rect of [{ x: -1, w: 1, h: 1 }, { w: 0, h: 1 }, { w: 3, h: 1 }, { x: 0.5, w: 1, h: 1 }]) {
    assert.throws(() => runPixels({ mode: 'crop', a, out: path.join(dir, 'invalid.png'), ...rect }));
  }
  for (const points of ['2,0', '-1,0', '0,0;', 'abc']) assert.throws(() => runPixels({ mode: 'px', a, points }));
  for (const tolerance of [-1, 256, NaN, Infinity]) assert.throws(() => runPixels({ a, b, out, tolerance }), /Tolerance/);
});

test('pixel CLI rejects invalid options, corrupt PNGs and partial existing output', (t) => {
  assert.deepEqual(parseArgs(['--mode', 'info', '--a', 'a.png']), { mode: 'info', a: 'a.png' });
  for (const args of [['--bad', '1'], ['-A'], ['-A', 'a', '--a', 'b']]) assert.throws(() => parseArgs(args));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-pixel-reject-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = path.join(dir, 'a.png'), out = path.join(dir, 'partial');
  fs.writeFileSync(a, 'not PNG');
  assert.throws(() => runPixels({ mode: 'info', a }));
  writePng(a, 1, 1, [10, 20, 30, 128]);
  fs.writeFileSync(out + '.overlay.png', 'sentinel');
  assert.throws(() => runPixels({ a, b: a, out }), /已存在/);
  assert.equal(fs.readFileSync(out + '.overlay.png', 'utf8'), 'sentinel');
  assert.equal(fs.existsSync(out + '.diff.png'), false);
  assert.equal(fs.existsSync(out + '.metrics.json'), false);
  const crop = path.join(dir, 'crop.png');
  runPixels({ mode: 'crop', a, out: crop, w: 1, h: 1 });
  assert.deepEqual(runPixels({ mode: 'px', a: crop, points: '0,0' }), [{ x: 0, y: 0, r: 10, g: 20, b: 30, a: 128 }]);
});

test('v2 normalizes every 16-bit PNG color type to RGBA8 for info, sampling, crop and diff', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-pixel-16bit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Explicit v2 boundary expectations, independent of any platform decoder.
  const values = [0, 1, 127, 128, 129, 255, 256, 257, 32767, 32768, 65534, 65535];
  const normalized = [0, 0, 0, 0, 1, 1, 1, 1, 127, 128, 255, 255];
  for (const colorType of [0, 2, 4, 6]) {
    const a = path.join(dir, `16bit-${colorType}.png`);
    const b = path.join(dir, `8bit-${colorType}.png`);
    const channels = [], expected = [];
    for (let i = 0; i < values.length; i++) {
      const green = (i + 3) % values.length, blue = (i + 7) % values.length, alpha = (i + 5) % values.length;
      if (colorType === 0) {
        channels.push(values[i]); expected.push(normalized[i], normalized[i], normalized[i], 255);
      } else if (colorType === 2) {
        channels.push(values[i], values[green], values[blue]); expected.push(normalized[i], normalized[green], normalized[blue], 255);
      } else if (colorType === 4) {
        channels.push(values[i], values[alpha]); expected.push(normalized[i], normalized[i], normalized[i], normalized[alpha]);
      } else {
        channels.push(values[i], values[green], values[blue], values[alpha]);
        expected.push(normalized[i], normalized[green], normalized[blue], normalized[alpha]);
      }
    }
    fs.writeFileSync(a, PNG.sync.write({ width: 4, height: 3, data: new Uint16Array(channels) },
      { bitDepth: 16, colorType, inputColorType: colorType }));
    assert.equal(PNG.sync.read(fs.readFileSync(a)).depth, 16);
    const original = fs.readFileSync(a);
    writePng(b, 4, 3, expected);
    assert.deepEqual(runPixels({ mode: 'info', a }), { file: a, width: 4, height: 3 });
    const points = values.map((_, i) => `${i % 4},${Math.floor(i / 4)}`).join(';');
    const samples = runPixels({ mode: 'px', a, points });
    assert.deepEqual(samples, values.map((_, i) => ({ x: i % 4, y: Math.floor(i / 4),
      r: expected[i * 4], g: expected[i * 4 + 1], b: expected[i * 4 + 2], a: expected[i * 4 + 3] })));
    const crop = path.join(dir, `crop-${colorType}.png`);
    runPixels({ mode: 'crop', a, out: crop, x: 1, y: 1, w: 2, h: 2 });
    const cut = PNG.sync.read(fs.readFileSync(crop));
    assert.equal(cut.depth, 8);
    assert.deepEqual([...cut.data], [...expected.slice(20, 28), ...expected.slice(36, 44)]);
    for (const [left, right, order] of [[a, b, 'forward'], [b, a, 'reverse']]) {
      const out = path.join(dir, `equal-${colorType}-${order}`);
      const result = runPixels({ a: left, b: right, out });
      assert.equal(result.algorithmVersion, 'rgba-white-v2');
      assert.equal(result.mismatchedPixels, 0);
      assert.equal(result.meanAbsoluteError, 0);
      assert.equal(result.diffBounds, null);
      assert.deepEqual([...PNG.sync.read(fs.readFileSync(out + '.diff.png')).data], Array(48).fill(255));
    }
    assert.deepEqual(fs.readFileSync(a), original);
    const cli = JSON.parse(execFileSync(process.execPath, [pixelScript, '-Mode', 'px', '-A', a, '-Points', points], { encoding: 'utf8' }));
    assert.deepEqual(cli, samples);
  }
});

test('v2 16-bit comparison uses rounded RGBA8 values, unchanged tolerances and white alpha composition', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-pixel-v2-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = path.join(dir, '16bit.png'), b = path.join(dir, '8bit.png');
  fs.writeFileSync(a, PNG.sync.write({ width: 2, height: 2,
    data: new Uint16Array([128, 255, 256, 65535, 65535, 0, 0, 0, 32768, 32767, 65535, 32768, 65535, 65535, 65535, 65535]) },
  { bitDepth: 16, colorType: 6, inputColorType: 6 }));
  writePng(b, 2, 2, [0, 0, 1, 255, 0, 255, 0, 0, 128, 127, 255, 128, 255, 255, 255, 255]);
  for (const tolerance of [0, 1, 4]) {
    const out = path.join(dir, 'diff-' + tolerance);
    const result = JSON.parse(execFileSync(process.execPath,
      [pixelScript, '-A', a, '-B', b, '-Out', out, '-Tolerance', String(tolerance)], { encoding: 'utf8' }));
    assert.equal(result.algorithmVersion, 'rgba-white-v2');
    assert.equal(result.mismatchedPixels, tolerance === 0 ? 1 : 0);
    assert.equal(result.mismatchRatio, tolerance === 0 ? 0.25 : 0);
    assert.equal(result.meanAbsoluteError, 1 / 12);
    assert.deepEqual(result.diffBounds, tolerance === 0 ? { x: 0, y: 0, width: 1, height: 1 } : null);
    assert.deepEqual([...PNG.sync.read(fs.readFileSync(out + '.overlay.png')).data],
      [0, 1, 1, 255, 255, 255, 255, 255, 191, 191, 255, 255, 255, 255, 255, 255]);
  }
});

test('fractional alpha is composited on white without rounding before comparison', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-alpha-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = path.join(dir, 'a.png'), b = path.join(dir, 'b.png');
  writePng(a, 1, 1, [10, 20, 30, 128]); writePng(b, 1, 1, [11, 20, 30, 128]);
  const result = runPixels({ a, b, out: path.join(dir, 'alpha'), tolerance: 0.5 });
  assert.equal(result.mismatchedPixels, 1);
  assert.equal(result.meanAbsoluteError, Math.abs((10 * 128 / 255 + 127) - (11 * 128 / 255 + 127)) / 3);
  const equal = runPixels({ a, b: a, out: path.join(dir, 'equal') });
  assert.equal(equal.mismatchRatio, 0); assert.equal(equal.diffBounds, null);
});

