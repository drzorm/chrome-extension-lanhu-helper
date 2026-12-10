// Cache preparation only: inspect dimensions before init, then reuse the fixed generator.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const validation = require('./validate-json');
const cache = require('./validation-cache');

function inspectDimensions(directory) {
  // Inspect a byte-for-byte temporary copy; never transform the cached PNG.
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-info-'));
  try {
    const reference = path.join(temporary, 'reference.png');
    fs.copyFileSync(path.join(directory, 'reference.png'), reference);
    const result = childProcess.spawnSync(process.execPath, [ path.join(__dirname, 'validation-pixels.js'),
      '-Mode', 'info', '-A', reference], { encoding: 'utf8', windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(`原图尺寸检查 blocked：${result.error?.message || result.stderr || result.stdout}`);
    return JSON.parse(result.stdout.replace(/^\uFEFF/, ''));
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
}

async function prepareCase(directory, url, caseDirectory, options = {}) {
  const inspected = cache.inspectCache(directory);
  cache.assertIdentity(url, inspected.manifest.identity, options.confirmTeam);
  const schema = JSON.parse(fs.readFileSync(path.join(inspected.directory, 'schema.json'), 'utf8'));
  const { width, height } = schema.props?.style || {};
  if (![width, height].every((value) => Number.isFinite(value) && value > 0)) throw new Error('设计逻辑尺寸无效；未创建案例');
  const reference = inspectDimensions(inspected.directory);
  const scale = reference.width / width;
  if (![1, 2, 3].includes(scale) || reference.height !== height * scale) {
    throw new Error('原图与逻辑尺寸倍率不一致或不支持；未创建案例');
  }
  // Explicit resume only. Never search old cases or silently init a second case on failure.
  const dir = caseDirectory ? path.resolve(caseDirectory) : validation.initCase(url);
  try {
    const generated = await cache.generateCase(inspected.directory, dir, { imageScale: scale, confirmTeam: options.confirmTeam });
    const result = { ...generated, viewport: { width, height, dpr: scale }, imageScale: scale,
      cacheManifestSha256: inspected.manifestSha256 };
    fs.writeFileSync(path.join(dir, 'evidence/prepare.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    return result;
  } catch (error) {
    throw new Error(`${error.message}\n案例保留：${dir}\n先运行 pnpm validate status 检查该案例；仅全新 pending 案例可用 --case 续试，不自动重新 init。`);
  }
}

if (require.main === module) (async () => {
  const [directory, url, ...flags] = process.argv.slice(2);
  let caseDirectory;
  const options = {};
  const usage = '用法：pnpm validate:prepare <已确认缓存目录> <设计URL> [--case <已有全新pending案例>] [--confirm-team <teamId>]';
  if (!directory || !url) throw new Error(usage);
  const seen = new Set();
  for (let i = 0; i < flags.length; i++) {
    const flag = flags[i], value = flags[++i];
    if (!['--case', '--confirm-team'].includes(flag) || !value || value.startsWith('--') || seen.has(flag)) throw new Error(usage);
    seen.add(flag);
    if (flag === '--case') caseDirectory = value;
    else options.confirmTeam = value;
  }
  console.log(JSON.stringify(await prepareCase(directory, url, caseDirectory, options), null, 2));
})().catch((error) => { console.error(error.message); process.exitCode = 1; });

module.exports = { prepareCase, inspectDimensions };
