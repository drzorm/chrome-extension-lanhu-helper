#!/usr/bin/env node
// Fixed map-corner measurement: deterministic crops, per-row/col edge samples,
// tool/input hashes and a machine-generated timestamp. No network, no case writes.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const ALGORITHM_VERSION = 'map-corners-rgb-v1';
const [referencePath, actualPath, mergePath, outputPath, xArg, yArg, widthArg, heightArg, cornerArg] =
  process.argv.slice(2);
if (!referencePath || !actualPath || !outputPath) {
  console.error('用法：node validation-map-corners.js <reference.png> <actual.png> <merge.png|-> <output.json> <x> <y> <width> <height> [corner=240]');
  process.exit(2);
}
const read = (value) => PNG.sync.read(fs.readFileSync(value));
const reference = read(referencePath);
const actual = read(actualPath);
const merge = mergePath && mergePath !== '-' ? read(mergePath) : null;
const x = Number(xArg), y = Number(yArg), width = Number(widthArg), height = Number(heightArg);
const corner = Number(cornerArg || 240);
if (![x, y, width, height, corner].every(Number.isFinite) || width <= 0 || height <= 0 || corner <= 0 ||
    x < 0 || y < 0 || x + width > reference.width || y + height > reference.height ||
    x + width > actual.width || y + height > actual.height) {
  throw new Error('地图矩形或角尺寸无效/越界');
}
if (merge && (width > merge.width || height > merge.height)) throw new Error('merge 尺寸小于地图矩形');
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const rgb = (img, px, py) => {
  const i = (py * img.width + px) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
};
const crop = (img, px, py, w, h) => {
  const out = new PNG({ width: w, height: h });
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const si = ((py + yy) * img.width + (px + xx)) * 4;
    const di = (yy * w + xx) * 4;
    out.data[di] = img.data[si]; out.data[di + 1] = img.data[si + 1];
    out.data[di + 2] = img.data[si + 2]; out.data[di + 3] = img.data[si + 3];
  }
  return out;
};
const metrics = (a, b, tol = 4) => {
  let mismatch = 0, abs = 0, max = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let m = 0;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a.data[i + c] - b.data[i + c]);
      abs += d;
      if (d > max) max = d;
      if (d > m) m = d;
    }
    if (m > tol) mismatch++;
  }
  return { width: a.width, height: a.height, tolerance: tol, mismatch,
    mismatchRatio: mismatch / (a.width * a.height), meanAbsoluteError: abs / (a.width * a.height * 3), max };
};
const corners = [
  { name: 'tl', x, y },
  { name: 'tr', x: x + width - corner, y },
  { name: 'bl', x, y: y + height - corner },
  { name: 'br', x: x + width - corner, y: y + height - corner },
];
const result = { schemaVersion: 1, algorithmVersion: ALGORITHM_VERSION, generatedAt: new Date().toISOString(),
  tool: { path: __filename, sha256: hash(__filename) },
  inputs: { reference: { path: path.resolve(referencePath), sha256: hash(referencePath), width: reference.width, height: reference.height },
    actual: { path: path.resolve(actualPath), sha256: hash(actualPath), width: actual.width, height: actual.height },
    ...(merge ? { merge: { path: path.resolve(mergePath), sha256: hash(mergePath), width: merge.width, height: merge.height } } : {}) },
  map: { x, y, width, height, corner }, corners: {} };
const outputDir = path.dirname(path.resolve(outputPath));
if (fs.existsSync(outputPath)) throw new Error(`证据已存在；不覆盖：${path.resolve(outputPath)}`);
fs.mkdirSync(outputDir, { recursive: true });
for (const c of corners) {
  const refCrop = crop(reference, c.x, c.y, corner, corner);
  const actCrop = crop(actual, c.x, c.y, corner, corner);
  const mergeX = c.x - x, mergeY = c.y - y;
  const mergeCrop = merge ? crop(merge, mergeX, mergeY, corner, corner) : null;
  const base = path.join(outputDir, `map-${c.name}`);
  fs.writeFileSync(`${base}-reference.png`, PNG.sync.write(refCrop));
  fs.writeFileSync(`${base}-actual.png`, PNG.sync.write(actCrop));
  if (mergeCrop) fs.writeFileSync(`${base}-merge.png`, PNG.sync.write(mergeCrop));
  const edgeRows = [];
  for (let row = 0; row < corner; row++) edgeRows.push({ y: row,
    reference: { left: rgb(refCrop, 0, row), right: rgb(refCrop, corner - 1, row) },
    actual: { left: rgb(actCrop, 0, row), right: rgb(actCrop, corner - 1, row) },
    ...(mergeCrop ? { merge: { left: rgb(mergeCrop, 0, row), right: rgb(mergeCrop, corner - 1, row) } } : {}) });
  const edgeCols = [];
  for (let col = 0; col < corner; col++) edgeCols.push({ x: col,
    reference: { top: rgb(refCrop, col, 0), bottom: rgb(refCrop, col, corner - 1) },
    actual: { top: rgb(actCrop, col, 0), bottom: rgb(actCrop, col, corner - 1) },
    ...(mergeCrop ? { merge: { top: rgb(mergeCrop, col, 0), bottom: rgb(mergeCrop, col, corner - 1) } } : {}) });
  result.corners[c.name] = { page: { x: c.x, y: c.y, width: corner, height: corner },
    local: { x: mergeX, y: mergeY, width: corner, height: corner },
    referenceVsActual: metrics(refCrop, actCrop),
    ...(mergeCrop ? { referenceVsMerge: metrics(refCrop, mergeCrop), mergeVsActual: metrics(mergeCrop, actCrop) } : {}),
    edgeRows, edgeCols };
}
fs.writeFileSync(path.resolve(outputPath), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ output: path.resolve(outputPath), generatedAt: result.generatedAt,
  toolSha256: result.tool.sha256, corners: Object.fromEntries(Object.entries(result.corners).map(([k, v]) => [k, v.referenceVsActual])) }, null, 2));