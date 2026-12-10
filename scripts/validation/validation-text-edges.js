// Fixed text fragment-edge facts for key text blocks: one manifest, two images,
// identical ink threshold/polarity. Not a layout repair or an acceptance verdict.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const pixelsTool = path.join(__dirname, 'validation-pixels.js');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });
const runPixels = (args) => {
  const result = spawnSync(process.execPath, [pixelsTool, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (result.error || result.status !== 0) throw new Error(`固定像素工具失败：${result.error?.message || result.stderr || result.status}`);
  return JSON.parse(result.stdout);
};
const round = (value) => Math.round(value * 1000) / 1000;

const readManifest = (file) => {
  const value = readJson(file);
  const threshold = value?.threshold ?? 160;
  if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > 255) throw new Error('threshold 必须为 0–255 的整数');
  const regions = value?.regions;
  if (!Array.isArray(regions) || !regions.length) throw new Error('regions 需为非空数组');
  const names = new Set();
  const parsed = regions.map((region) => {
    const name = region?.name;
    if (typeof name !== 'string' || !name.trim() || names.has(name)) throw new Error(`region 名称非法或重复：${name}`);
    names.add(name);
    if (typeof region.path !== 'string' || !region.path) throw new Error(`${name}: 需要几何 path`);
    const polarity = region.polarity ?? 'dark';
    if (!['dark', 'light'].includes(polarity)) throw new Error(`${name}: polarity 必须为 dark 或 light`);
    return { name, path: region.path, polarity };
  });
  return { threshold, regions: parsed };
};

const run = (directory, manifestFile) => {
  directory = path.resolve(directory);
  manifestFile = path.resolve(manifestFile);
  const manifest = readManifest(manifestFile);
  const reference = path.join(directory, 'actual/01-reference.png');
  const actual = path.join(directory, 'actual/02-actual.png');
  const geometryFile = path.join(directory, 'actual/geometry.json');
  for (const file of [reference, actual, geometryFile]) if (!fs.existsSync(file)) throw new Error(`缺少固定证据：${file}`);
  const geometry = readJson(geometryFile);
  const viewport = geometry.viewport;
  if (!viewport || !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) || viewport.width <= 0 || viewport.height <= 0) {
    throw new Error('geometry.viewport 缺失或无效');
  }
  const referenceInfo = runPixels(['-Mode', 'info', '-A', reference]);
  const actualInfo = runPixels(['-Mode', 'info', '-A', actual]);
  if (referenceInfo.width !== actualInfo.width || referenceInfo.height !== actualInfo.height) throw new Error('参考图与实际图尺寸不一致；禁止缩放');
  const scaleX = referenceInfo.width / viewport.width, scaleY = referenceInfo.height / viewport.height;
  if (Math.abs(scaleX - scaleY) > 1e-9) throw new Error('图像与 CSS 视口的 X/Y 缩放不一致');
  const scale = scaleX;
  const nodes = new Map((geometry.nodes || []).map((node) => [node.path, node]));
  const results = manifest.regions.map((region) => {
    const node = nodes.get(region.path);
    if (!node || !node.rect) throw new Error(`${region.name}: 几何中没有节点 ${region.path}`);
    const box = node.rect;
    const x = Math.round(box.left * scale), y = Math.round(box.top * scale);
    const w = Math.round(box.width * scale), h = Math.round(box.height * scale);
    if (![x, y, w, h].every(Number.isSafeInteger) || w <= 0 || h <= 0
      || x < 0 || y < 0 || x + w > referenceInfo.width || y + h > referenceInfo.height) {
      throw new Error(`${region.name}: 节点区域超出画布或尺寸无效`);
    }
    const scan = (file) => runPixels(['-Mode', 'ink', '-A', file, '-X', String(x), '-Y', String(y),
      '-W', String(w), '-H', String(h), '-Threshold', String(manifest.threshold), '-Polarity', region.polarity]);
    const before = scan(reference), after = scan(actual);
    const delta = (left, right) => (left === null || right === null ? null : right - left);
    const rowStart = delta(before.row.extent?.[0] ?? null, after.row.extent?.[0] ?? null);
    const rowEnd = delta(before.row.extent?.[1] ?? null, after.row.extent?.[1] ?? null);
    const columnStart = delta(before.column.extent?.[0] ?? null, after.column.extent?.[0] ?? null);
    const columnEnd = delta(before.column.extent?.[1] ?? null, after.column.extent?.[1] ?? null);
    const bands = (left, right) => {
      const count = Math.max(left.rowBands.length, right.rowBands.length);
      const rows = [];
      for (let index = 0; index < count; index += 1) {
        const a = left.rowBands[index] ?? null, b = right.rowBands[index] ?? null;
        rows.push({ index, reference: a && { start: a.start, end: a.end, extent: a.extent },
          actual: b && { start: b.start, end: b.end, extent: b.extent },
          startDelta: a && b ? delta(a.extent?.[0] ?? null, b.extent?.[0] ?? null) : null,
          endDelta: a && b ? delta(a.extent?.[1] ?? null, b.extent?.[1] ?? null) : null });
      }
      return { referenceCount: left.rowBands.length, actualCount: right.rowBands.length, rows };
    };
    const rowBands = bands(before, after);
    const toCss = (value) => (value === null ? null : round(value / scale));
    return {
      name: region.name, path: region.path, polarity: region.polarity,
      rectCss: { left: box.left, top: box.top, width: box.width, height: box.height },
      rectImage: { x, y, width: w, height: h },
      reference: { row: before.row, column: before.column, rowBands: before.rowBands.map((band) => ({ start: band.start, end: band.end, extent: band.extent })), columnBands: before.columnBands.map((band) => ({ start: band.start, end: band.end, extent: band.extent })) },
      actual: { row: after.row, column: after.column, rowBands: after.rowBands.map((band) => ({ start: band.start, end: band.end, extent: band.extent })), columnBands: after.columnBands.map((band) => ({ start: band.start, end: band.end, extent: band.extent })) },
      deltaImagePx: { rowStart, rowEnd, columnStart, columnEnd },
      rowBands,
      deltaCssPx: {
        rowStart: toCss(rowStart), rowEnd: toCss(rowEnd), columnStart: toCss(columnStart), columnEnd: toCss(columnEnd),
        rowBandStart: rowBands.rows.map((band) => toCss(band.startDelta)),
        rowBandEnd: rowBands.rows.map((band) => toCss(band.endDelta)),
        scale: round(scale),
      },
    };
  });
  const summary = {
    schemaVersion: 1, kind: 'text-edges',
    caseDirectory: directory,
    manifest: { path: manifestFile, sha256: hash(manifestFile), threshold: manifest.threshold },
    images: { reference: { file: reference, sha256: hash(reference), width: referenceInfo.width, height: referenceInfo.height },
      actual: { file: actual, sha256: hash(actual), width: actualInfo.width, height: actualInfo.height },
      geometry: { file: geometryFile, sha256: hash(geometryFile) }, scale: round(scale) },
    deltaDirection: 'actual - reference; image px and CSS px',
    regions: results,
    toolSha256: hash(__filename),
    limitations: [
      'ink 阈值法测量片段首末像素，不是 OCR、字形轮廓或换行判定。',
      '两端必须使用同一 threshold/polarity；本工具不自动选择阈值。',
      '最大墨迹行/列在同票时取最上/最左，结果不证明垂直对齐。',
      '线段最多记录 200 段；截断在 truncated=true 时保留。',
    ],
  };
  const evidence = path.join(directory, 'evidence', `text-edges-${hash(manifestFile).slice(0, 8)}-${hash(__filename).slice(0, 8)}.json`);
  writeJson(evidence, summary);
  return { caseDirectory: directory, manifest: manifestFile, summary: evidence,
    regions: results.map((region) => ({ name: region.name, deltaCssPx: region.deltaCssPx })) };
};

if (require.main === module) {
  try {
    const [directory, manifestFile, ...extra] = process.argv.slice(2);
    if (!directory || !manifestFile || extra.length) throw new Error('用法：node validation-text-edges.js <案例目录> <清单.json>');
    console.log(JSON.stringify(run(directory, manifestFile), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { run, readManifest };