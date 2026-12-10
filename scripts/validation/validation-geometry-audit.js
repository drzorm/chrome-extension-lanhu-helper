// Fixed key-block geometry facts: absolute luminance edges on one mid row/column of
// each block, compared between reference and actual at the same image coordinates.
// Facts only: no tolerance, no automatic pass/fail.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const pixelsTool = path.join(__dirname, 'validation-pixels.js');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });
const round = (value) => Math.round(value * 1000) / 1000;
const runPixels = (args) => {
  const result = spawnSync(process.execPath, [pixelsTool, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (result.error || result.status !== 0) throw new Error(`固定像素工具失败：${result.error?.message || result.stderr || result.status}`);
  return JSON.parse(result.stdout);
};

const readManifest = (file) => {
  const value = readJson(file);
  const threshold = value?.threshold ?? 24;
  if (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > 255) throw new Error('threshold 必须为 1–255 的整数');
  const blocks = value?.blocks;
  if (!Array.isArray(blocks) || !blocks.length) throw new Error('blocks 需为非空数组');
  const names = new Set();
  return { threshold, blocks: blocks.map((block) => {
    const name = block?.name;
    if (typeof name !== 'string' || !name.trim() || names.has(name)) throw new Error(`block 名称非法或重复：${name}`);
    names.add(name);
    if (typeof block.path !== 'string' || !block.path) throw new Error(`${name}: 需要几何 path`);
    return { name, path: block.path };
  }) };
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
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) throw new Error('geometry.viewport 无效');
  const referenceInfo = runPixels(['-Mode', 'info', '-A', reference]);
  const actualInfo = runPixels(['-Mode', 'info', '-A', actual]);
  if (referenceInfo.width !== actualInfo.width || referenceInfo.height !== actualInfo.height) throw new Error('参考图与实际图尺寸不一致；禁止缩放');
  if (referenceInfo.width / viewport.width !== referenceInfo.height / viewport.height) throw new Error('图像与 CSS 视口的 X/Y 缩放不一致');
  const scale = referenceInfo.width / viewport.width;
  const nodes = new Map((geometry.nodes || []).map((node) => [node.path, node]));
  const blocks = manifest.blocks.map((block) => {
    const node = nodes.get(block.path);
    if (!node || !node.rect) throw new Error(`${block.name}: 几何中没有节点 ${block.path}`);
    const box = node.rect;
    const rawX = Math.round(box.left * scale), rawY = Math.round(box.top * scale);
    const rawW = Math.round(box.width * scale), rawH = Math.round(box.height * scale);
    const x = Math.max(0, rawX), y = Math.max(0, rawY);
    const w = Math.min(rawX + rawW, referenceInfo.width) - x;
    const h = Math.min(rawY + rawH, referenceInfo.height) - y;
    if (![x, y, w, h].every(Number.isSafeInteger) || w <= 1 || h <= 1) {
      throw new Error(`${block.name}: 节点区域无效`);
    }
    const clamped = x !== rawX || y !== rawY || w !== rawW || h !== rawH;
    const scan = (file) => runPixels(['-Mode', 'bounds', '-A', file, '-X', String(x), '-Y', String(y),
      '-W', String(w), '-H', String(h), '-Threshold', String(manifest.threshold)]);
    const before = scan(reference), after = scan(actual);
    const delta = (left, right) => (left === null || right === null ? null : right - left);
    const toCss = (value) => (value === null ? null : round(value / scale));
    const left = delta(before.row.left?.position ?? null, after.row.left?.position ?? null);
    const right = delta(before.row.right?.position ?? null, after.row.right?.position ?? null);
    const top = delta(before.column.top?.position ?? null, after.column.top?.position ?? null);
    const bottom = delta(before.column.bottom?.position ?? null, after.column.bottom?.position ?? null);
    return {
      name: block.name, path: block.path,
      rectCss: { left: box.left, top: box.top, width: box.width, height: box.height },
      rectImage: { x, y, width: w, height: h, clamped, raw: { x: rawX, y: rawY, width: rawW, height: rawH } },
      reference: { row: { left: before.row.left, right: before.row.right },
        column: { top: before.column.top, bottom: before.column.bottom } },
      actual: { row: { left: after.row.left, right: after.row.right },
        column: { top: after.column.top, bottom: after.column.bottom } },
      deltaImagePx: { left, right, top, bottom },
      deltaCssPx: { left: toCss(left), right: toCss(right), top: toCss(top), bottom: toCss(bottom), scale: round(scale) },
    };
  });
  const summary = {
    schemaVersion: 1, kind: 'geometry-audit',
    caseDirectory: directory,
    manifest: { path: manifestFile, sha256: hash(manifestFile), threshold: manifest.threshold },
    inputs: { reference: { file: reference, sha256: hash(reference) }, actual: { file: actual, sha256: hash(actual) },
      geometry: { file: geometryFile, sha256: hash(geometryFile) } },
    scale: round(scale), deltaDirection: 'actual - reference; image px and CSS px', blocks,
    toolSha256: hash(__filename), pixelToolSha256: hash(pixelsTool),
    limitations: [
      '边缘检测基于亮度梯度，不能区分边框、阴影、背景变化与图像内部内容。',
      '扫描行/列在块外扩展 margin（默认 4）后从两端取首个强梯度，不是整块轮廓或逐像素几何测量。',
      '超出画布的部分被裁到画布内（rectImage.clamped=true），不自动解释为溢出缺陷。',
      'first/last 是本次采样行/列的边缘位置，计数差不能单独证明尺寸差。',
      '不设“≤1 CSS px”判定；阈值由调用方显式提供。',
    ],
  };
  const evidence = path.join(directory, 'evidence', `geometry-audit-${hash(manifestFile).slice(0, 8)}-${hash(__filename).slice(0, 8)}.json`);
  writeJson(evidence, summary);
  return { caseDirectory: directory, manifest: manifestFile, summary: evidence,
    blocks: blocks.map((block) => ({ name: block.name, deltaCssPx: block.deltaCssPx })) };
};

if (require.main === module) {
  try {
    const [directory, manifestFile, ...extra] = process.argv.slice(2);
    if (!directory || !manifestFile || extra.length) throw new Error('用法：node validation-geometry-audit.js <案例目录> <清单.json>');
    console.log(JSON.stringify(run(directory, manifestFile), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { run, readManifest };