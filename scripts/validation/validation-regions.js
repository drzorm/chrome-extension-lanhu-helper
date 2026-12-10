// Region evidence orchestration only: every crop and comparison is delegated to
// the fixed validation-pixels.js CLI. No new pixel algorithm, no acceptance verdict.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const pixels = path.join(__dirname, 'validation-pixels.js');
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const exists = file => fs.existsSync(file) && fs.statSync(file).isFile();

const runPixels = args => {
  const result = spawnSync(process.execPath, [pixels, ...args], {
    encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error((result.stderr || '').trim() || `validation-pixels 失败：${args.join(' ')}`);
  return result.stdout ? JSON.parse(result.stdout) : null;
};

const tolerancePrefix = tolerance => tolerance === 0 ? '03-t0' : tolerance === 4 ? '05-t4' : tolerance === 8 ? '04-t8' : `05-t${tolerance}`;

const loadManifest = file => {
  const value = read(file);
  const list = Array.isArray(value) ? value : value?.regions;
  if (!Array.isArray(list) || !list.length) throw new Error('区域清单需为非空数组或 { regions: [...] }');
  const names = new Set();
  return list.map(region => {
    const name = region?.name;
    if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(name)) throw new Error(`非法区域名：${name}`);
    if (names.has(name)) throw new Error(`重复区域名：${name}`);
    names.add(name);
    for (const key of ['x', 'y', 'w', 'h']) {
      if (!Number.isSafeInteger(region[key])) throw new Error(`区域 ${name} 的 ${key} 必须为整数`);
    }
    if (region.x < 0 || region.y < 0 || region.w <= 0 || region.h <= 0) throw new Error(`区域 ${name} 的 X/Y 需 ≥0，W/H 需 >0`);
    return { name, x: region.x, y: region.y, w: region.w, h: region.h };
  });
};

const createRegions = (directory, manifestFile, options = {}) => {
  const caseDirectory = path.resolve(directory);
  const reference = path.join(caseDirectory, 'actual/01-reference.png');
  const actual = path.join(caseDirectory, 'actual/02-actual.png');
  for (const file of [reference, actual]) if (!exists(file)) throw new Error(`缺少 ${path.relative(caseDirectory, file)}`);
  const manifestPath = path.resolve(manifestFile);
  if (!exists(manifestPath)) throw new Error(`区域清单不存在：${manifestPath}`);
  const regions = loadManifest(manifestPath);
  const tolerance = options.tolerance ?? 4;
  if (!Number.isSafeInteger(tolerance) || tolerance < 0 || tolerance > 255) throw new Error('tolerance 必须为 0–255 的整数');

  const referenceInfo = runPixels(['-Mode', 'info', '-A', reference]);
  const actualInfo = runPixels(['-Mode', 'info', '-A', actual]);
  if (referenceInfo.width !== actualInfo.width || referenceInfo.height !== actualInfo.height) {
    throw new Error('参考图与实际图尺寸不一致；禁止缩放比较');
  }
  for (const region of regions) {
    if (region.x + region.w > referenceInfo.width || region.y + region.h > referenceInfo.height) {
      throw new Error(`区域 ${region.name} 超出画布（${referenceInfo.width}×${referenceInfo.height}）`);
    }
    if (fs.existsSync(path.join(caseDirectory, region.name))) throw new Error(`区域目录已存在，拒绝覆盖：${region.name}`);
  }
  const summaryName = `regions-${hash(manifestPath).slice(0, 8)}.json`;
  const summaryFile = path.join(caseDirectory, 'evidence', summaryName);
  if (fs.existsSync(summaryFile)) throw new Error(`区域摘要已存在，拒绝覆盖：${summaryName}`);
  fs.mkdirSync(path.join(caseDirectory, 'evidence'), { recursive: true });

  const prefix = tolerancePrefix(tolerance);
  const results = [];
  let toolSha256 = null;
  for (const region of regions) {
    const groupDirectory = path.join(caseDirectory, region.name);
    fs.mkdirSync(groupDirectory);
    const groupReference = path.join(groupDirectory, '01-reference.png');
    const groupActual = path.join(groupDirectory, '02-actual.png');
    for (const [input, output] of [[reference, groupReference], [actual, groupActual]]) {
      runPixels(['-Mode', 'crop', '-A', input, '-Out', output,
        '-X', String(region.x), '-Y', String(region.y), '-W', String(region.w), '-H', String(region.h)]);
    }
    const output = path.join(groupDirectory, prefix);
    runPixels(['-A', groupReference, '-B', groupActual, '-Out', output, '-Tolerance', String(tolerance)]);
    const metrics = read(`${output}.metrics.json`);
    toolSha256 ??= metrics.toolSha256;
    results.push({
      name: region.name,
      rect: { x: region.x, y: region.y, w: region.w, h: region.h },
      directory: groupDirectory,
      files: [`01-reference.png`, `02-actual.png`, `${prefix}.diff.png`, `${prefix}.overlay.png`, `${prefix}.metrics.json`]
        .map(name => path.join(groupDirectory, name)),
      metrics: {
        width: metrics.width,
        height: metrics.height,
        tolerance: metrics.tolerance,
        mismatchRatio: metrics.mismatchRatio,
        meanAbsoluteError: metrics.meanAbsoluteError,
        diffBounds: metrics.diffBounds,
      },
    });
  }
  const summary = {
    schemaVersion: 1,
    caseDirectory,
    manifest: { path: manifestPath, sha256: hash(manifestPath), regions },
    tolerance,
    toolSha256,
    createdAt: new Date().toISOString(),
    regions: results,
  };
  fs.writeFileSync(summaryFile, json(summary), { flag: 'wx' });
  return { caseDirectory, manifest: manifestPath, tolerance, summary: summaryFile, regions: results };
};

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const [directory, manifest, ...rest] = args;
    if (!directory || !manifest || directory.startsWith('--') || manifest.startsWith('--')) {
      throw new Error('用法：node scripts/validation/validation-regions.js <案例目录> <区域清单JSON> [--tolerance 4]');
    }
    let tolerance = 4;
    for (let i = 0; i < rest.length; i += 2) {
      if (rest[i] !== '--tolerance' || rest[i + 1] === undefined) throw new Error(`非法参数：${rest[i]}`);
      tolerance = Number(rest[i + 1]);
      if (!Number.isSafeInteger(tolerance)) throw new Error('tolerance 必须为整数');
    }
    console.log(json(createRegions(directory, manifest, { tolerance })));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createRegions, loadManifest, tolerancePrefix };