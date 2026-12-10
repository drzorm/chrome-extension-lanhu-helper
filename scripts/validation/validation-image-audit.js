// Fixed image-source facts for every rendered image/background URL: decoded source
// pixel size from the capture receipt, the device pixels it must cover, and the
// high-frequency (Laplacian) energy of the reference/actual crops.
// No automatic pass/fail: only `sourceResolutionSufficient` is an objective
// natural-size comparison, recorded as a fact for human judgement.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { runPixels } = require('./validation-pixels');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });
const round = (value) => Math.round(value * 1e6) / 1e6;

const run = (directory) => {
  directory = path.resolve(directory);
  const reference = path.join(directory, 'actual/01-reference.png');
  const actual = path.join(directory, 'actual/02-actual.png');
  const geometryFile = path.join(directory, 'actual/geometry.json');
  const receiptFile = path.join(directory, 'evidence/headless-capture.json');
  for (const file of [reference, actual, geometryFile, receiptFile]) if (!fs.existsSync(file)) throw new Error(`缺少固定证据：${file}`);
  const receipt = readJson(receiptFile);
  if (receipt.status !== 'captured') throw new Error('截图回执不是 captured；不得据此开展图像源审计');
  const sources = receipt.imageSources;
  if (!sources || !Array.isArray(sources.nodes) || !Array.isArray(sources.decoded)) throw new Error('截图回执缺少 imageSources（需新工具采集的新案例）');
  const geometry = readJson(geometryFile);
  const viewport = geometry.viewport;
  if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) throw new Error('geometry.viewport 无效');
  const { width, height } = runPixels({ mode: 'info', a: reference });
  if (width / viewport.width !== height / viewport.height) throw new Error('图像与 CSS 视口的 X/Y 缩放不一致');
  const scale = width / viewport.width;
  const rects = new Map((geometry.nodes || []).map((node) => [node.path, node.rect]));
  const decoded = new Map(sources.decoded.map((entry) => [entry.url, entry]));
  const rows = [];
  const missingGeometry = [], missingDecode = [], skippedEnergy = [];
  for (const node of sources.nodes) {
    const box = rects.get(node.path);
    if (!box) { missingGeometry.push(node.path); continue; }
    const x = Math.round(box.left * scale), y = Math.round(box.top * scale);
    const w = Math.round(box.width * scale), h = Math.round(box.height * scale);
    if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > width || y + h > height) {
      skippedEnergy.push({ path: node.path, reason: 'rect outside canvas' });
      continue;
    }
    const urls = node.kind === 'img' ? [node.url] : node.urls || [];
    for (const url of urls) {
      const decode = decoded.get(url);
      const natural = decode?.status === 'ok' && decode.naturalWidth > 0 && decode.naturalHeight > 0
        ? { width: decode.naturalWidth, height: decode.naturalHeight } : null;
      if (!natural) missingDecode.push({ path: node.path, url, status: decode?.status ?? 'not-listed' });
      const upscale = natural ? Math.max(w / natural.width, h / natural.height) : null;
      let energy = null;
      let white = null;
      if (w >= 3 && h >= 3) {
        try {
          const before = runPixels({ mode: 'energy', a: reference, x, y, w, h });
          const after = runPixels({ mode: 'energy', a: actual, x, y, w, h });
          energy = {
            reference: before.meanAbsoluteLaplacian, actual: after.meanAbsoluteLaplacian,
            ratio: before.meanAbsoluteLaplacian > 0 ? round(after.meanAbsoluteLaplacian / before.meanAbsoluteLaplacian) : null,
            maxReference: before.maxAbsoluteLaplacian, maxActual: after.maxAbsoluteLaplacian,
          };
          // White-run extents inside the same box: light-region bounds only, not an
          // icon-quality verdict. Uses the fixed ink mode with a light polarity.
          const whiteOf = (file) => runPixels({ mode: 'ink', a: file, x, y, w, h, threshold: 250, polarity: 'light' });
          const refWhite = whiteOf(reference), actualWhite = whiteOf(actual);
          const extentDelta = (left, right) => (left === null || right === null
            ? null : { start: right[0] - left[0], end: right[1] - left[1] });
          white = {
            threshold: 250, polarity: 'light',
            row: { reference: refWhite.row.extent, actual: actualWhite.row.extent,
              delta: extentDelta(refWhite.row.extent, actualWhite.row.extent) },
            column: { reference: refWhite.column.extent, actual: actualWhite.column.extent,
              delta: extentDelta(refWhite.column.extent, actualWhite.column.extent) },
          };
        } catch (error) {
          skippedEnergy.push({ path: node.path, reason: error.message });
        }
      }
      rows.push({
        path: node.path, kind: node.kind, url,
        rectImage: { x, y, width: w, height: h },
        natural, upscaleFactor: upscale === null ? null : round(upscale),
        sourceResolutionSufficient: upscale === null ? null : upscale <= 1 + 1e-9,
        energy, white,
      });
    }
  }
  const summary = {
    schemaVersion: 1, kind: 'image-audit',
    caseDirectory: directory,
    inputs: { reference: { file: reference, sha256: hash(reference) }, actual: { file: actual, sha256: hash(actual) },
      geometry: { file: geometryFile, sha256: hash(geometryFile) },
      receipt: { file: receiptFile, sha256: hash(receiptFile) } },
    images: { width, height }, scale: round(scale),
    capture: { method: receipt.imageSources.method, truncatedNodes: receipt.imageSources.truncatedNodes,
      truncatedUrls: receipt.imageSources.truncatedUrls, glyphMethod: receipt.glyphEvidence?.method ?? null },
    counts: {
      sources: rows.length,
      withNaturalSize: rows.filter((row) => row.natural).length,
      unknownNaturalSize: rows.filter((row) => !row.natural).length,
      sourceResolutionInsufficient: rows.filter((row) => row.sourceResolutionSufficient === false).length,
      energyCompared: rows.filter((row) => row.energy).length,
      missingGeometry: missingGeometry.length,
    },
    sources: rows, missingGeometry, missingDecode, skippedEnergy,
    toolSha256: hash(__filename), pixelToolSha256: hash(path.join(__dirname, 'validation-pixels.js')),
    limitations: [
      'naturalWidth/Height 是浏览器解码到的源尺寸，不是位图仲裁、颜色或透明验证。',
      'sourceResolutionInsufficient 只表示 natural < 设备像素，未包含视觉可接受性判断。',
      '高频能量差与白区 extent 差是事实记录，不是阈值、不是图标/清晰度验收结论。',
      '只覆盖截图回执 imageSources 中记录的 URL（每稿有上限并标注 truncated）；不是全资源清单。',
    ],
  };
  const evidence = path.join(directory, 'evidence', `image-audit-${hash(receiptFile).slice(0, 8)}-${hash(__filename).slice(0, 8)}.json`);
  writeJson(evidence, summary);
  return { caseDirectory: directory, summary: evidence, counts: summary.counts };
};

if (require.main === module) {
  try {
    const [directory, ...extra] = process.argv.slice(2);
    if (!directory || extra.length) throw new Error('用法：node validation-image-audit.js <案例目录>');
    console.log(JSON.stringify(run(directory), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { run };