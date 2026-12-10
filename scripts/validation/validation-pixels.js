// Fixed PNG inspection and white-composited RGB comparison. No color conversion or resizing.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { PNG } = require('pngjs');

const ALGORITHM_VERSION = 'rgba-white-v2';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readPng = (file) => {
  const bytes = fs.readFileSync(file);
  // v2: pngjs normalizes PNG samples to straight RGBA8 (16-bit: round(value * 255 / 65535)).
  // This is the comparison/crop/sampling contract, not System.Drawing compatibility.
  // Do not call adjustGamma or apply ICC conversion.
  return { bytes, ...PNG.sync.read(bytes, { skipRescale: false }) };
};
const savePng = (file, image) => fs.writeFileSync(file, PNG.sync.write(image), { flag: 'wx' });
const assertNew = (files) => {
  for (const file of files) if (fs.existsSync(file)) throw new Error(`输出已存在：${file}`);
};

function runPixels(options) {
  const { mode = 'diff', a, b, out, tolerance = 0, x = 0, y = 0, w = 0, h = 0, points = '',
    threshold = 160, polarity = 'dark' } = options;
  if (!['diff', 'info', 'crop', 'px', 'ink', 'energy', 'edges', 'bounds'].includes(mode)) throw new Error('Mode 必须为 diff/info/crop/px/ink/energy/edges/bounds');
  if (!a) throw new Error('需要 -A PNG 路径');
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 255) throw new Error('Tolerance 必须为 0–255');
  if (![x, y, w, h].every(Number.isSafeInteger)) throw new Error('X/Y/W/H 必须为整数');
  if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > 255) throw new Error('Threshold 必须为 0–255 的整数');
  if (!['dark', 'light'].includes(polarity)) throw new Error('Polarity 必须为 dark 或 light');
  if (mode === 'diff' && (typeof out !== 'string' || !out.trim())) throw new Error('diff 需要非空 -Out 前缀；禁止向默认工作目录写入证据');
  const inputA = path.resolve(a);
  const output = out ? path.resolve(out) : null;
  if (mode === 'diff') {
    if (!b) throw new Error('diff 需要 -B');
    assertNew(['.metrics.json', '.diff.png', '.overlay.png'].map((suffix) => output + suffix));
    const inputB = path.resolve(b);
    const left = readPng(inputA), right = readPng(inputB);
    const { width, height } = left;
    if (width !== right.width || height !== right.height) throw new Error('尺寸不一致；禁止缩放比较');
    const diff = { width, height, data: Buffer.alloc(left.data.length) };
    const overlay = { width, height, data: Buffer.alloc(left.data.length) };
    let count = 0, sum = 0, minX = width, minY = height, maxX = -1, maxY = -1;
    for (let i = 0; i < left.data.length; i += 4) {
      let max = 0;
      // Use a fixed BGR accumulation order for reproducible floating-point sums.
      for (let c = 2; c >= 0; c--) {
        const a = left.data[i + c] * left.data[i + 3] / 255 + 255 - left.data[i + 3];
        const b = right.data[i + c] * right.data[i + 3] / 255 + 255 - right.data[i + 3];
        const delta = Math.abs(a - b);
        sum += delta; max = Math.max(max, delta);
        overlay.data[i + c] = Math.round((a + b) / 2);
      }
      const bad = max > tolerance;
      if (bad) {
        count++;
        const px = (i / 4) % width, py = Math.floor(i / 4 / width);
        minX = Math.min(minX, px); minY = Math.min(minY, py);
        maxX = Math.max(maxX, px); maxY = Math.max(maxY, py);
      }
      diff.data.set(bad ? [255, 0, 80, 255] : [255, 255, 255, 255], i);
      overlay.data[i + 3] = 255;
    }
    const pixels = width * height;
    const result = {
      schemaVersion: 1, algorithmVersion: ALGORITHM_VERSION, mode: 'diff', width, height, tolerance,
      mismatchedPixels: count, mismatchRatio: count / pixels, meanAbsoluteError: sum / (pixels * 3),
      diffBounds: count ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
      referenceFile: inputA, actualFile: inputB,
      referenceSha256: hash(left.bytes), actualSha256: hash(right.bytes), toolSha256: hash(fs.readFileSync(__filename))
    };
    savePng(output + '.diff.png', diff);
    savePng(output + '.overlay.png', overlay);
    fs.writeFileSync(output + '.metrics.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    return result;
  }
  const image = readPng(inputA);
  if (mode === 'info') return { file: inputA, width: image.width, height: image.height };
  if (mode === 'crop') {
    if (!output) throw new Error('crop 需要不存在的 -Out PNG 路径');
    assertNew([output]);
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > image.width || y + h > image.height) throw new Error('裁切区域必须为图内的正尺寸矩形');
    const data = Buffer.alloc(w * h * 4);
    for (let row = 0; row < h; row++) {
      const start = ((y + row) * image.width + x) * 4;
      image.data.copy(data, row * w * 4, start, start + w * 4);
    }
    savePng(output, { width: w, height: h, data });
    return { source: inputA, output, x, y, width: w, height: h };
  }
  if (mode === 'edges' || mode === 'bounds') {
    // Edges and bounds reuse Threshold as the minimum luminance gradient.
    if (!Number.isSafeInteger(threshold) || threshold < 0 || threshold > 255) throw new Error('Threshold 必须为 0–255 的整数');
  }
  if (mode === 'px' && !points) throw new Error('px 需要 -Points "x,y;x,y"');
  if (mode === 'ink' || mode === 'energy' || mode === 'edges' || mode === 'bounds') {
    // Region modes are read-only facts: no output files, no thresholds beyond
    // the explicitly supplied ink cut-off. Premultiplied-free white compositing
    // matches the comparison contract, so alpha edges are not reinterpreted.
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > image.width || y + h > image.height) throw new Error('区域必须为图内的正尺寸矩形');
    const luminance = (index) => {
      const alpha = image.data[index + 3] / 255;
      const channel = (offset) => image.data[index + offset] * alpha + 255 * (1 - alpha);
      return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
    };
    if (mode === 'energy') {
      let sum = 0, max = 0, pixels = 0;
      for (let row = y + 1; row < y + h - 1; row++) {
        for (let column = x + 1; column < x + w - 1; column++) {
          const index = (row * image.width + column) * 4;
          const center = luminance(index);
          const laplacian = Math.abs(4 * center - luminance(index - 4) - luminance(index + 4)
            - luminance(index - image.width * 4) - luminance(index + image.width * 4));
          sum += laplacian; max = Math.max(max, laplacian); pixels++;
        }
      }
      if (!pixels) throw new Error('区域太小，无法计算高频能量');
      const round = (value) => Math.round(value * 1e6) / 1e6;
      return { file: inputA, mode: 'energy', x, y, width: w, height: h, pixels,
        meanAbsoluteLaplacian: round(sum / pixels), maxAbsoluteLaplacian: round(max), threshold, polarity,
        method: 'luminance-laplacian-v1; white-composited RGBA8; interior pixels only' };
    }
    const isInk = (index) => (polarity === 'dark' ? luminance(index) < threshold : luminance(index) > threshold);
    if (mode === 'bounds') {
      // Container bounds: scan a row/column expanded by `margin` outside the block and
      // take the first gradient from each end, so the block's own boundary is inside
      // the scan. Robust to interior content in the middle.
      const margin = Math.max(0, Math.min(32, Number.isSafeInteger(options.margin) ? options.margin : 4));
      const left0 = Math.max(0, x - margin), top0 = Math.max(0, y - margin);
      const right0 = Math.min(image.width - 1, x + w - 1 + margin);
      const bottom0 = Math.min(image.height - 1, y + h - 1 + margin);
      const findEdge = (positions, indexOf, reverse) => {
        const ordered = reverse ? positions.slice().reverse() : positions;
        for (let i = 1; i < ordered.length; i += 1) {
          const delta = Math.abs(luminance(indexOf(ordered[i])) - luminance(indexOf(ordered[i - 1])));
          if (delta > threshold) return { position: ordered[i], delta: Math.round(delta * 1000) / 1000 };
        }
        return null;
      };
      const inset = Math.max(2, Math.min(12, Math.floor(Math.min(w, h) / 2) - 1));
      const rowLine = Math.min(bottom0, y + inset), columnLine = Math.min(right0, x + inset);
      const columnsX = Array.from({ length: right0 - left0 + 1 }, (_, i) => left0 + i);
      const rowsY = Array.from({ length: bottom0 - top0 + 1 }, (_, i) => top0 + i);
      const rowIndex = (position) => (rowLine * image.width + position) * 4;
      const columnIndex = (position) => (position * image.width + columnLine) * 4;
      return { file: inputA, mode: 'bounds', x, y, width: w, height: h, threshold, margin,
        row: { y: rowLine, left: findEdge(columnsX, rowIndex, false), right: findEdge(columnsX, rowIndex, true) },
        column: { x: columnLine, top: findEdge(rowsY, columnIndex, false), bottom: findEdge(rowsY, columnIndex, true) },
        method: 'container-bounds-v1; white-composited RGBA8; expanded scan with margin; first gradient from each end' };
    }
    if (mode === 'edges') {
      // Fixed luminance-gradient edge detector for block boundaries along one
      // mid-row and one mid-column. Absolute positions in image pixels.
      const found = (positions, indexOf) => {
        const list = [];
        for (let i = 1; i < positions.length; i += 1) {
          const delta = Math.abs(luminance(indexOf(positions[i])) - luminance(indexOf(positions[i - 1])));
          if (delta > threshold) list.push({ position: positions[i], delta: Math.round(delta * 1000) / 1000 });
        }
        return { positions: list.map((edge) => edge.position), strongest: list.slice().sort((a, b) => b.delta - a.delta).slice(0, 10) };
      };
      const rowLine = y + Math.floor(h / 2), columnLine = x + Math.floor(w / 2);
      const columnsX = Array.from({ length: w }, (_, i) => x + i);
      const rowsY = Array.from({ length: h }, (_, i) => y + i);
      const horizontal = found(columnsX, (position) => (rowLine * image.width + position) * 4);
      const vertical = found(rowsY, (position) => (position * image.width + columnLine) * 4);
      return { file: inputA, mode: 'edges', x, y, width: w, height: h, threshold,
        row: { y: rowLine, count: horizontal.positions.length, first: horizontal.positions[0] ?? null,
          last: horizontal.positions.at(-1) ?? null, positions: horizontal.positions.slice(0, 400), strongest: horizontal.strongest },
        column: { x: columnLine, count: vertical.positions.length, first: vertical.positions[0] ?? null,
          last: vertical.positions.at(-1) ?? null, positions: vertical.positions.slice(0, 400), strongest: vertical.strongest },
        method: 'luminance-gradient-edges-v1; white-composited RGBA8; mid row/column; 400-position cap' };
    }
    const runs = (positions, indexOf) => {
      const segments = [];
      let previous = null;
      for (const position of positions) {
        if (!isInk(indexOf(position))) { previous = null; continue; }
        if (previous !== null && position === previous + 1) segments[segments.length - 1][1] = position;
        else segments.push([position, position]);
        previous = position;
      }
      const extent = segments.length ? [segments[0][0], segments[segments.length - 1][1]] : null;
      return { segments: segments.slice(0, 200), segmentCount: segments.length,
        truncated: segments.length > 200, extent };
    };
      const inkCount = (positions, indexOf) => positions.reduce((total, position) => total + (isInk(indexOf(position)) ? 1 : 0), 0);
      // Pick the row/column carrying the most ink so a text block's glyph band is not
      // missed when its box is taller than the drawn line. Ties keep the first line.
      const rows = Array.from({ length: h }, (_, i) => y + i);
      const columns = Array.from({ length: w }, (_, i) => x + i);
      const rowIndex = (line, position) => (line * image.width + position) * 4;
      const columnIndex = (line, position) => (position * image.width + line) * 4;
      let row = rows[0], rowCount = -1;
      for (const line of rows) {
        const count = inkCount(columns, (position) => rowIndex(line, position));
        if (count > rowCount) { row = line; rowCount = count; }
      }
      let column = columns[0], columnCount = -1;
      for (const line of columns) {
        const count = inkCount(rows, (position) => columnIndex(line, position));
        if (count > columnCount) { column = line; columnCount = count; }
      }
      // Ink bands make multi-line blocks comparable: a wrap difference changes the
      // band count, and aligned bands give per-line fragment boundaries.
      const bands = (lines, countOf, bestOf) => {
        const result = [];
        let open = null;
        for (const line of lines) {
          const count = countOf(line);
          if (count > 0) {
            if (!open) open = { start: line, end: line, best: line, bestCount: count };
            else { open.end = line; if (count > open.bestCount) { open.best = line; open.bestCount = count; } }
          } else if (open) { result.push(open); open = null; }
        }
        if (open) result.push(open);
        return result.map((band) => ({ start: band.start, end: band.end, best: band.best,
          ...bestOf(band) }));
      };
      const rowBands = bands(rows, (line) => inkCount(columns, (position) => rowIndex(line, position)),
        (band) => runs(columns, (position) => rowIndex(band.best, position)));
      const columnBands = bands(columns, (line) => inkCount(rows, (position) => columnIndex(line, position)),
        (band) => runs(rows, (position) => columnIndex(band.best, position)));
      return { file: inputA, mode: 'ink', x, y, width: w, height: h, threshold, polarity,
        row: { y: row, inkPixels: rowCount, ...runs(columns, (position) => rowIndex(row, position)) },
        column: { x: column, inkPixels: columnCount, ...runs(rows, (position) => columnIndex(column, position)) },
        rowBands, columnBands,
        method: 'ink-extent-v1; white-composited RGBA8; luminance threshold; max-ink line and ink bands; 200-segment cap' };
  }
  return points.split(';').map((point) => {
    const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(point);
    if (!match) throw new Error(`非法采样坐标：${point}`);
    const px = Number(match[1]), py = Number(match[2]);
    if (!Number.isSafeInteger(px) || !Number.isSafeInteger(py) || px >= image.width || py >= image.height) throw new Error(`采样点越界：${point}`);
    const i = (py * image.width + px) * 4;
    return { x: px, y: py, r: image.data[i], g: image.data[i + 1], b: image.data[i + 2], a: image.data[i + 3] };
  });
}

function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].replace(/^--?/, '').toLowerCase();
    if (!/^--?/.test(args[i]) || !['mode', 'a', 'b', 'out', 'tolerance', 'x', 'y', 'w', 'h', 'points', 'threshold', 'polarity'].includes(key)
      || Object.hasOwn(options, key) || args[i + 1] === undefined) throw new Error(`非法或重复参数：${args[i]}`);
    options[key] = ['tolerance', 'x', 'y', 'w', 'h', 'threshold'].includes(key) ? (args[i + 1].trim() ? Number(args[i + 1]) : NaN) : args[i + 1];
  }
  return options;
}
if (require.main === module) {
  try { console.log(JSON.stringify(runPixels(parseArgs(process.argv.slice(2))), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { ALGORITHM_VERSION, runPixels, parseArgs };
