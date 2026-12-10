// Icon/image probes: geometry facts plus white-run and edge samples. Every pixel
// read goes through the fixed validation-pixels.js CLI; this file only classifies
// sampled values and records facts (no comparison algorithm, no acceptance verdict).
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const pixels = path.join(__dirname, 'validation-pixels.js');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const isFile = file => fs.existsSync(file) && fs.statSync(file).isFile();
const finite = value => typeof value === 'number' && Number.isFinite(value);

const runPixels = args => {
  const result = spawnSync(process.execPath, [pixels, ...args], {
    encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error((result.stderr || '').trim() || `validation-pixels 失败：${args.join(' ')}`);
  return result.stdout ? JSON.parse(result.stdout) : null;
};

const readRect = value => {
  if (!value || typeof value !== 'object') return null;
  const rect = {
    x: value.x ?? value.left,
    y: value.y ?? value.top,
    width: value.width ?? value.w,
    height: value.height ?? value.h,
  };
  return [rect.x, rect.y, rect.width, rect.height].every(finite) && rect.width > 0 && rect.height > 0 ? rect : null;
};
const readSize = value => {
  if (!value || typeof value !== 'object') return null;
  const size = { width: value.width ?? value.w, height: value.height ?? value.h };
  return finite(size.width) && finite(size.height) && size.width > 0 && size.height > 0 ? size : null;
};
const rectDelta = (a, b) => ({
  x: a.x - b.x,
  y: a.y - b.y,
  width: a.width - b.width,
  height: a.height - b.height,
});
const sameRect = (a, b, tolerance = 0.5) =>
  Boolean(a && b) && Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance &&
  Math.abs(a.width - b.width) <= tolerance && Math.abs(a.height - b.height) <= tolerance;
const rectSize = rect => rect ? { width: rect.width, height: rect.height } : null;
const scaleRect = (rect, scale) => rect
  ? { x: rect.x * scale, y: rect.y * scale, width: rect.width * scale, height: rect.height * scale }
  : null;
const clampRect = (rect, width, height) => {
  const left = Math.max(0, Math.floor(rect.x));
  const top = Math.max(0, Math.floor(rect.y));
  const right = Math.min(width, Math.ceil(rect.x + rect.width));
  const bottom = Math.min(height, Math.ceil(rect.y + rect.height));
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
};
const clampPoint = (value, maximum) => Math.min(Math.max(0, Math.round(value)), maximum - 1);

const loadManifest = file => {
  const value = read(file);
  const probes = Array.isArray(value) ? value : value?.probes;
  if (!Array.isArray(probes) || !probes.length) throw new Error('探针清单需为非空数组或 { probes: [...] }');
  const threshold = value?.whiteThreshold ?? 250;
  if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > 255) throw new Error('whiteThreshold 必须为 0–255 的整数');
  const names = new Set();
  return {
    whiteThreshold: threshold,
    probes: probes.map(probe => {
      const name = probe?.name;
      const node = probe?.path;
      if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) throw new Error(`非法探针名：${name}`);
      if (names.has(name)) throw new Error(`重复探针名：${name}`);
      names.add(name);
      if (typeof node !== 'string' || !node) throw new Error(`探针 ${name} 缺少节点 path`);
      if (probe.samples && (!Number.isSafeInteger(probe.samples.row) || !Number.isSafeInteger(probe.samples.column))) {
        throw new Error(`探针 ${name} 的 samples.row/column 必须为整数`);
      }
      const source = probe.source ? {
        frame: readRect(probe.source.frame),
        paint: readRect(probe.source.paint),
        export: probe.source.export == null ? null : readSize(probe.source.export),
      } : null;
      if (probe.source?.export != null && !source.export) throw new Error(`探针 ${name} 的 source.export 无效`);
      return {
        name,
        path: node,
        source,
        decorationPath: typeof probe.decorationPath === 'string' ? probe.decorationPath : null,
        samples: probe.samples ? { row: probe.samples.row, column: probe.samples.column } : null,
      };
    }),
  };
};

const directChildren = (nodes, parentPath) => nodes.filter(node => {
  if (!node?.path?.startsWith(`${parentPath}/`)) return false;
  return !node.path.slice(parentPath.length + 1).includes('/');
});
const valueOf = (points, x, y) => points.get(`${x},${y}`) ?? null;
const channelDelta = (a, b) => a && b
  ? Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))
  : null;
const isWhite = (value, threshold) => Boolean(value) && value[0] > threshold && value[1] > threshold && value[2] > threshold;

const runsAlong = (coordinates, points, coordinate, threshold) => {
  const segments = [];
  let previous = null;
  for (const key of coordinates) {
    const value = points.get(key);
    if (!isWhite(value, threshold)) { previous = null; continue; }
    const position = Number(key.split(',')[coordinate === 'x' ? 0 : 1]);
    if (previous !== null && position === previous + 1) segments[segments.length - 1][1] = position;
    else segments.push([position, position]);
    previous = position;
  }
  const extent = segments.length ? [segments[0][0], segments[segments.length - 1][1]] : null;
  return { segments, extent };
};

const createProbes = (directory, manifestFile) => {
  const caseDirectory = path.resolve(directory);
  const geometryFile = path.join(caseDirectory, 'actual/geometry.json');
  const reference = path.join(caseDirectory, 'actual/01-reference.png');
  const actual = path.join(caseDirectory, 'actual/02-actual.png');
  for (const file of [geometryFile, reference, actual]) if (!isFile(file)) throw new Error(`缺少 ${path.relative(caseDirectory, file)}`);
  const manifestPath = path.resolve(manifestFile);
  if (!isFile(manifestPath)) throw new Error(`探针清单不存在：${manifestPath}`);
  const manifest = loadManifest(manifestPath);
  const summaryFile = path.join(caseDirectory, 'evidence', `probes-${hash(manifestPath).slice(0, 8)}.json`);
  if (fs.existsSync(summaryFile)) throw new Error(`探针摘要已存在，拒绝覆盖：${path.basename(summaryFile)}`);

  const geometry = read(geometryFile);
  const nodes = Array.isArray(geometry.nodes) ? geometry.nodes : [];
  const referenceInfo = runPixels(['-Mode', 'info', '-A', reference]);
  const actualInfo = runPixels(['-Mode', 'info', '-A', actual]);
  if (referenceInfo.width !== actualInfo.width || referenceInfo.height !== actualInfo.height) {
    throw new Error('参考图与实际图尺寸不一致；禁止缩放比较');
  }
  // Geometry rects are CSS px; screenshots are device px. A DPR2 case previously
  // either sampled the wrong region or failed on full-width edges, so require the
  // scroll-free viewport and scale every geometry rect here, once.
  const viewport = geometry.viewport ?? null;
  let scale = 1;
  if (viewport?.width != null || viewport?.height != null) {
    if (!finite(viewport.width) || viewport.width <= 0 || !finite(viewport.height) || viewport.height <= 0) {
      throw new Error('几何视口尺寸无效；无法换算截图坐标');
    }
    const ratioX = actualInfo.width / viewport.width;
    const ratioY = actualInfo.height / viewport.height;
    if (![1, 2, 3].some(value => Math.abs(value - ratioX) <= 1e-6) || Math.abs(ratioX - ratioY) > 1e-6) {
      throw new Error('截图尺寸与几何视口/DPR 不一致；禁止缩放比较');
    }
    if (viewport.deviceScaleFactor != null && Math.abs(viewport.deviceScaleFactor - ratioX) > 1e-6) {
      throw new Error('几何 deviceScaleFactor 与截图尺寸不一致');
    }
    scale = ratioX;
  }

  const results = [];
  for (const probe of manifest.probes) {
    const node = nodes.find(entry => entry?.path === probe.path);
    if (!node || !node.rect) throw new Error(`几何快照没有节点 ${probe.path}`);
    const logical = { x: node.rect.left, y: node.rect.top, width: node.rect.width, height: node.rect.height };
    const pixelLogical = scaleRect(logical, scale);
    const children = directChildren(nodes, probe.path);
    const decorationNode = probe.decorationPath
      ? nodes.find(entry => entry?.path === probe.decorationPath)
      : children.length === 1 ? children[0] : null;
    const decoration = decorationNode?.rect
      ? { x: decorationNode.rect.left, y: decorationNode.rect.top, width: decorationNode.rect.width, height: decorationNode.rect.height }
      : null;
    const pixelDecoration = scaleRect(decoration, scale);
    const sourceFrame = probe.source?.frame ?? null;
    const sourcePaint = probe.source?.paint ?? null;
    const sourceExport = probe.source?.export ?? null;
    const pixelPaint = scaleRect(sourcePaint, scale);
    const painted = pixelPaint ?? pixelDecoration ?? pixelLogical;
    const scan = clampRect(painted, actualInfo.width, actualInfo.height);
    if (!scan) throw new Error(`探针 ${probe.name} 采样区域越界`);
    const row = probe.samples?.row ?? clampPoint(pixelLogical.y + pixelLogical.height / 2, actualInfo.height);
    const column = probe.samples?.column ?? clampPoint(pixelLogical.x + pixelLogical.width / 2, actualInfo.width);
    const rowPoints = [];
    const columnPoints = [];
    for (let x = Math.round(scan.x); x < Math.round(scan.x + scan.width); x += 1) rowPoints.push(`${x},${row}`);
    for (let y = Math.round(scan.y); y < Math.round(scan.y + scan.height); y += 1) columnPoints.push(`${column},${y}`);
    const edgePoints = [
      [clampPoint(pixelLogical.x + pixelLogical.width / 2, actualInfo.width), clampPoint(pixelLogical.y, actualInfo.height)],
      [clampPoint(pixelLogical.x + pixelLogical.width / 2, actualInfo.width), clampPoint(pixelLogical.y + 1, actualInfo.height)],
      [clampPoint(pixelLogical.x + pixelLogical.width / 2, actualInfo.width), clampPoint(pixelLogical.y + pixelLogical.height - 1, actualInfo.height)],
      [clampPoint(pixelLogical.x + pixelLogical.width / 2, actualInfo.width), clampPoint(pixelLogical.y + pixelLogical.height, actualInfo.height)],
      [clampPoint(pixelLogical.x, actualInfo.width), clampPoint(pixelLogical.y + pixelLogical.height / 2, actualInfo.height)],
      [clampPoint(pixelLogical.x + 1, actualInfo.width), clampPoint(pixelLogical.y + pixelLogical.height / 2, actualInfo.height)],
      [clampPoint(pixelLogical.x + pixelLogical.width - 1, actualInfo.width), clampPoint(pixelLogical.y + pixelLogical.height / 2, actualInfo.height)],
      [clampPoint(pixelLogical.x + pixelLogical.width, actualInfo.width), clampPoint(pixelLogical.y + pixelLogical.height / 2, actualInfo.height)],
    ];
    const all = [...new Set([...rowPoints, ...columnPoints, ...edgePoints.map(([x, y]) => `${x},${y}`)])];
    for (const point of all) {
      const [x, y] = point.split(',').map(Number);
      if (x < 0 || y < 0 || x >= referenceInfo.width || y >= referenceInfo.height) throw new Error(`探针 ${probe.name} 采样点越界：${point}`);
    }
    const referenceValues = new Map(runPixels(['-Mode', 'px', '-A', reference, '-Points', all.join(';')])
      .map(point => [`${point.x},${point.y}`, [point.r, point.g, point.b]]));
    const actualValues = new Map(runPixels(['-Mode', 'px', '-A', actual, '-Points', all.join(';')])
      .map(point => [`${point.x},${point.y}`, [point.r, point.g, point.b]]));
    const horizontal = runsAlong(rowPoints, referenceValues, 'x', manifest.whiteThreshold);
    const horizontalActual = runsAlong(rowPoints, actualValues, 'x', manifest.whiteThreshold);
    const vertical = runsAlong(columnPoints, referenceValues, 'y', manifest.whiteThreshold);
    const verticalActual = runsAlong(columnPoints, actualValues, 'y', manifest.whiteThreshold);
    const edges = edgePoints.map(([x, y]) => {
      const key = `${x},${y}`;
      const referenceValue = valueOf(referenceValues, x, y);
      const actualValue = valueOf(actualValues, x, y);
      return { x, y, reference: referenceValue, actual: actualValue, delta: channelDelta(referenceValue, actualValue) };
    });
    const edgeDeltas = edges.map(edge => edge.delta).filter(value => value !== null);
    const extentDelta = (a, b) => a && b ? { start: a[0] - b[0], end: a[1] - b[1], width: (a[1] - a[0]) - (b[1] - b[0]) } : null;
    results.push({
      name: probe.name,
      node: probe.path,
      scale,
      logical,
      pixelLogical,
      source: { frame: sourceFrame, paint: sourcePaint, export: sourceExport },
      decoration,
      pixelDecoration,
      geometry: {
        frameDelta: sourceFrame ? rectDelta(logical, sourceFrame) : null,
        frameMatches: sourceFrame ? sameRect(logical, sourceFrame) : null,
        paintMatchesDecoration: sourcePaint && decoration ? sameRect(sourcePaint, decoration) : null,
        decorationDelta: sourcePaint && decoration ? rectDelta(decoration, sourcePaint) : null,
        logicalSize: rectSize(logical),
        paintedSize: rectSize(painted),
        sourceExport: sourceExport,
        pixelPaintSize: sourcePaint ? { width: sourcePaint.width * scale, height: sourcePaint.height * scale } : null,
      },
      white: {
        threshold: manifest.whiteThreshold,
        unit: 'image-px',
        row: { y: row, reference: horizontal, actual: horizontalActual, delta: extentDelta(horizontalActual.extent, horizontal.extent) },
        column: { x: column, reference: vertical, actual: verticalActual, delta: extentDelta(verticalActual.extent, vertical.extent) },
      },
      edges,
      maxEdgeDelta: edgeDeltas.length ? Math.max(...edgeDeltas) : null,
    });
  }
  const summary = {
    schemaVersion: 1,
    caseDirectory,
    manifest: { path: manifestPath, sha256: hash(manifestPath), whiteThreshold: manifest.whiteThreshold, probes: manifest.probes },
    toolSha256: hash(pixels),
    deltaDirection: 'actual - reference',
    scale,
    createdAt: new Date().toISOString(),
    probes: results,
  };
  fs.mkdirSync(path.join(caseDirectory, 'evidence'), { recursive: true });
  fs.writeFileSync(summaryFile, json(summary), { flag: 'wx' });
  return { caseDirectory, manifest: manifestPath, summary: summaryFile, probes: results };
};

const IMAGE_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/;
const backgroundPaint = (style, logical) => {
  const source = typeof style.background === 'string' && style.background.includes('url(') ? style.background : style.backgroundImage;
  if (typeof source !== 'string') return null;
  const url = IMAGE_URL.exec(source)?.[2];
  if (!url) return null;
  const offset = /url\(\s*(['"]?).*?\1\s*\)\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px/.exec(source);
  const declared = /^(\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px$/.exec(String(style.backgroundSize ?? '').trim());
  const paint = {
    x: logical.x + (offset ? Number(offset[2]) : 0),
    y: logical.y + (offset ? Number(offset[3]) : 0),
    width: declared ? Number(declared[1]) : logical.width,
    height: declared ? Number(declared[2]) : logical.height,
  };
  return { url, paint };
};
const imageSource = node => {
  if (node?.type === 'image' && typeof node.src === 'string') return node.src;
  const style = node?.style ?? {};
  const source = typeof style.background === 'string' && style.background.includes('url(') ? style.background : style.backgroundImage;
  return typeof source === 'string' ? IMAGE_URL.exec(source)?.[2] ?? null : null;
};
const normalizeUrl = value => String(value ?? '').replace(/[?#].*$/, '');
const cacheImageIndex = cacheDirectory => {
  const file = path.join(cacheDirectory, 'image-data.json');
  if (!isFile(file)) return { index: new Map(), error: 'image-data.json 不存在' };
  const data = read(file);
  const index = new Map();
  const visit = layers => {
    for (const layer of Array.isArray(layers) ? layers : []) {
      const url = layer?.ddsImage?.imageUrl;
      const frame = readRect(layer?.layerOriginFrame);
      if (typeof url === 'string' && frame) {
        const key = normalizeUrl(url);
        if (!index.has(key)) index.set(key, []);
        index.get(key).push({ frame, export: readSize(layer.ddsImage.size) });
      }
      visit(layer?.layers);
    }
  };
  visit(data?.info);
  return { index, error: null };
};
const nearestSource = (entries, bounds) => {
  if (!entries?.length) return null;
  const distance = entry => Math.abs(entry.frame.x - bounds.x) + Math.abs(entry.frame.y - bounds.y)
    + Math.abs(entry.frame.width - bounds.width) + Math.abs(entry.frame.height - bounds.height);
  return entries.reduce((best, entry) => distance(entry) < distance(best) ? entry : best);
};
// A shared/cropped export can reuse one URL at another position or size; its source
// frame then proves nothing about this instance. Keep the frame only when it can
// describe the logical box itself (equal box, or a padded export inside it).
const frameComparable = (frame, bounds) => {
  if (!frame) return false;
  if (sameRect(frame, bounds, 2)) return true;
  const centerX = frame.x + frame.width / 2;
  const centerY = frame.y + frame.height / 2;
  const inside = (value, minimum, maximum) => value >= minimum - 1 && value <= maximum + 1;
  return inside(centerX, bounds.x, bounds.x + bounds.width) && inside(centerY, bounds.y, bounds.y + bounds.height)
    && frame.width <= bounds.width + 2 && frame.height <= bounds.height + 2;
};
const probeName = (prefix, index, url) => {
  const digest = createHash('sha256').update(String(url)).digest('hex').slice(0, 8);
  return `${prefix}-${index}-${digest}`;
};
const suggestProbes = (directory, options = {}) => {
  const caseDirectory = path.resolve(directory);
  const plugin = path.join(caseDirectory, 'plugin.json');
  const geometryFile = path.join(caseDirectory, 'actual/geometry.json');
  for (const file of [plugin, geometryFile]) if (!isFile(file)) throw new Error(`缺少 ${path.relative(caseDirectory, file)}`);
  const geometry = read(geometryFile);
  if (!Array.isArray(geometry.nodes)) throw new Error('几何快照缺少 nodes');
  if (geometry.viewport && ((geometry.viewport.scrollX ?? 0) !== 0 || (geometry.viewport.scrollY ?? 0) !== 0)) {
    throw new Error('几何快照存在滚动偏移；建议先用固定 headless 入口重新测量');
  }
  const out = path.resolve(options.out ?? path.join(caseDirectory, 'evidence/probes-suggested.json'));
  if (fs.existsSync(out)) throw new Error(`探针清单已存在，拒绝覆盖：${out}`);
  let cacheDirectory = options.cache ?? null;
  const receiptFile = path.join(caseDirectory, 'evidence/acquisition-receipt.json');
  if (!cacheDirectory && isFile(receiptFile)) {
    const receipt = read(receiptFile);
    if (typeof receipt.cacheDirectory === 'string') cacheDirectory = receipt.cacheDirectory;
  }
  if (cacheDirectory && !fs.existsSync(cacheDirectory)) cacheDirectory = null;
  let index = new Map();
  let cacheError = null;
  if (cacheDirectory) {
    const manifestFile = path.join(cacheDirectory, 'manifest.json');
    if (isFile(manifestFile)) {
      const metadata = read(path.join(caseDirectory, 'case.json'));
      const cached = read(manifestFile).identity;
      const expected = metadata.inputSource?.identity;
      if (cached && expected && ['projectId', 'imageId', 'versionId'].some(field => cached[field] != null && expected[field] != null && cached[field] !== expected[field])) {
        throw new Error('CACHE_IDENTITY_MISMATCH: 缓存身份与案例不一致');
      }
    }
    ({ index, error: cacheError } = cacheImageIndex(cacheDirectory));
  }
  const probes = [];
  const skipped = [];
  const omittedFrames = [];
  const used = new Set();
  let sequence = 0;
  // Plugin bounds are absolute CSS rects; geometry paths are DOM paths that may
  // add wrapper levels, so match by rect instead of guessing path structure.
  const geometryPathFor = bounds => {
    const hits = geometry.nodes.filter(entry => sameRect(readRect(entry?.rect), bounds));
    if (!hits.length) return null;
    return hits.reduce((best, entry) => entry.path.length > best.path.length ? entry : best).path;
  };
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    sequence += 1;
    const source = imageSource(node);
    if (source) {
      const bounds = readRect(node.bounds);
      const nodePath = bounds ? geometryPathFor(bounds) : null;
      if (!bounds) skipped.push({ reason: '缺少插件 bounds', url: normalizeUrl(source) });
      else if (!nodePath) skipped.push({ reason: '几何快照无同框节点', bounds, url: normalizeUrl(source) });
      else {
        const background = backgroundPaint(node.style ?? {}, bounds);
        const paint = background?.paint ?? bounds;
        const cached = nearestSource(index.get(normalizeUrl(source)), bounds);
        const frame = cached && frameComparable(cached.frame, bounds) ? cached.frame : null;
        if (cached && !frame) omittedFrames.push({ path: nodePath, url: normalizeUrl(source), frame: cached.frame });
        const isImage = node.type === 'image';
        let name = probeName(isImage ? 'img' : 'bg', sequence, source);
        for (let suffix = 2; used.has(name); suffix += 1) name = `${probeName(isImage ? 'img' : 'bg', sequence, source)}-${suffix}`;
        used.add(name);
        probes.push({
          name,
          path: nodePath,
          source: {
            frame,
            paint,
            export: cached?.export ?? null,
          },
        });
      }
    }
    for (const child of Array.isArray(node.children) ? node.children : []) visit(child);
  };
  visit(read(plugin));
  if (!probes.length) throw new Error('未找到可探测的图片/背景节点（需要 bounds）');
  const manifest = { probes, whiteThreshold: 250 };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, json(manifest), { flag: 'wx' });
  return { caseDirectory, manifest: out, probeCount: probes.length, cacheDirectory,
    deviceScaleFactor: geometry.viewport?.deviceScaleFactor ?? null, cacheError, skipped, omittedFrames };
};

if (require.main === module) {
  try {
    const [command, ...args] = process.argv.slice(2);
    if (command === 'suggest') {
      const flags = args.slice(1);
      let cache = null, out = null;
      const seen = new Set();
      for (let i = 0; i < flags.length; i += 2) {
        const name = flags[i], value = flags[i + 1];
        if (!['--cache', '--out'].includes(name) || !value || value.startsWith('--') || seen.has(name)) throw new Error('用法：node scripts/validation/validation-probes.js suggest <案例目录> [--cache <缓存目录>] [--out <清单JSON>]');
        seen.add(name);
        if (name === '--cache') cache = value;
        else out = value;
      }
      if (!args[0] || args[0].startsWith('--')) throw new Error('用法：node scripts/validation/validation-probes.js suggest <案例目录> [--cache <缓存目录>] [--out <清单JSON>]');
      console.log(json(suggestProbes(args[0], { cache, out })));
    } else {
      if (!command || !args[0] || args.length !== 1) throw new Error('用法：node scripts/validation/validation-probes.js <案例目录> <探针清单JSON> | suggest <案例目录> [--cache <缓存目录>] [--out <清单JSON>]');
      console.log(json(createProbes(command, args[0])));
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createProbes, loadManifest, suggestProbes };