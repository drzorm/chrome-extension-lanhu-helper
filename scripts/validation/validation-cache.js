// Immutable raw inputs for offline parser regression. Never claims a real extension copy.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { parseDesignUrl, assertNodes } = require('./validate-json');
const { buildTreeData, normalizeImageData, getImageRewriteStats } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { verifySolidShapeGroups } = require('../../src/extension/platform/verify-vector-assets.mts');
const { hasVerifiedRoundedCorners } = require('../../src/core/source/image-facts.mts');
const { PNG } = require('pngjs');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');

const cacheRoot = path.resolve(__dirname, '../../validation/.cache');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const id = (value) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]+$/.test(value)) throw new Error('缺少合法团队/版本 ID');
  return value;
};
const identity = (designUrl, versionId) => {
  const design = parseDesignUrl(designUrl);
  const url = new URL(designUrl);
  const params = new URLSearchParams(url.hash.split('?')[1] || url.search.slice(1));
  if (url.username || url.password || url.port || (url.hash.includes('?') && url.search) || [...params.keys()].some((key) => ![
    'tid', 'pid', 'project_id', 'image_id', 'team_id', 'teamId', 'from', 'type', 'page', 'version_id', 'fromEditor'
  ].includes(key))) throw new Error('设计 URL 含未知或敏感参数；请仅保留设计身份参数');
  for (const keys of [['pid', 'project_id'], ['tid', 'team_id', 'teamId'], ['image_id'], ['version_id']]) {
    const values = keys.flatMap((key) => params.getAll(key));
    if (new Set(values).size > 1) throw new Error('设计身份参数冲突');
  }
  const declaredVersion = params.get('version_id');
  if (declaredVersion && versionId !== 'lookup' && declaredVersion !== versionId) throw new Error('设计版本身份不一致');
  // Missing team is unknown metadata, never an inferred team assignment.
  const teamValue = params.get('tid') || params.get('team_id') || params.get('teamId');
  const teamId = teamValue ? id(teamValue) : 'no-team';
  return { teamId, projectId: design.projectId, imageId: design.imageId, versionId: id(versionId) };
};
function matchIdentity(target, cached) {
  if (['projectId', 'imageId', 'versionId'].some((key) => target[key] !== cached[key])) return 'mismatch';
  if (target.teamId === 'no-team' || cached.teamId === 'no-team') return 'team-unconfirmed';
  return target.teamId === cached.teamId ? 'exact' : 'team-conflict';
}
function assertIdentity(designUrl, cached, teamConfirmation) {
  const target = identity(designUrl, cached.versionId);
  const match = matchIdentity(target, cached);
  if (match === 'mismatch' || match === 'team-conflict') throw new Error('案例与缓存设计身份不一致');
  if (teamConfirmation !== undefined) {
    id(teamConfirmation);
    if (teamConfirmation === 'no-team' || [target.teamId, cached.teamId]
      .some((team) => team !== 'no-team' && team !== teamConfirmation)) throw new Error('团队确认与已知身份不一致');
  }
  if (match === 'team-unconfirmed' && !teamConfirmation) {
    throw new Error('团队身份待确认；核验来源后显式使用 --confirm-team <teamId>，不需因此重新采集');
  }
  return { match, requested: target, cached, confirmedTeamId: teamConfirmation ?? null };
}
const snapshotDirectory = (root, target, snapshotId) => path.join(root, 'snapshots',
  target.projectId, target.imageId, target.versionId, snapshotId);
const safeAssetUrl = (value) => {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash
    || !(url.hostname.endsWith('.lanhuapp.com')
      || url.hostname === 'lanhu-dds-backend.oss-cn-beijing.aliyuncs.com')) {
    throw new Error('只下载无鉴权参数的 HTTPS 蓝湖资源；其他来源请提供已授权的本地文件');
  }
  return url.href;
};
const checkRaw = (schema, imageData) => {
  if (schema?.type !== 'lanhupage' || !schema.layerId || !Array.isArray(imageData?.info)) {
    throw new Error('需要原始 lanhupage schema 和包含 info 的原始图层 JSON，不接受 plugin.json 或 API 外壳');
  }
  const rootId = imageData.ArtboardID || imageData.info.find((layer) => layer.ddsType === 'artboard-group')?.id;
  // Some tool exports carry no artboard identity at all: accept only missing proof, never conflicting proof.
  if (!rootId) return 'artboard-id-absent';
  if (rootId !== schema.layerId) throw new Error('schema 与图层数据的画板身份不一致');
  return 'artboard-id';
};
const checkPng = (bytes) => {
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error('基准必须是原始 PNG，不改后缀、不自动转换');
  }
};
async function loadSource(source, base, fetchImpl) {
  if (!source || Boolean(source.file) === Boolean(source.url)) throw new Error('每项来源必须且只能指定 file 或 url');
  if (source.file) {
    // Local import keeps provenance when the server blocks non-browser downloads.
    const originUrl = source.originUrl ? safeAssetUrl(source.originUrl) : null;
    return { bytes: fs.readFileSync(path.resolve(base, source.file)),
      source: { kind: 'local-file', ...(originUrl ? { originUrl } : {}) } };
  }
  const url = safeAssetUrl(source.url);
  const response = await fetchImpl(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`资源下载 HTTP ${response.status}`);
  return { bytes: Buffer.from(await response.arrayBuffer()), source: { kind: 'download', url } };
}
async function storeCache(manifestFile, root = cacheRoot, fetchImpl = fetch) {
  const input = readJson(manifestFile), base = path.dirname(path.resolve(manifestFile));
  if (input.schemaVersion !== 1) throw new Error('不支持的缓存输入版本');
  const target = identity(input.designUrl, input.versionId);
  if (!input.observedAt || !Number.isFinite(Date.parse(input.observedAt))) throw new Error('必须记录实际身份核验时间 observedAt');
  if (input.ddsReference && (!input.ddsReference.environment || typeof input.ddsReference.environment !== 'object'
    || Array.isArray(input.ddsReference.environment))) throw new Error('DDS 截图必须附原采集 environment，不推断当前环境');
  const sources = [
    ['schema.json', input.schema], ['image-data.json', input.imageData], ['reference.png', input.reference],
    ...(input.ddsReference ? [['dds-reference.png', input.ddsReference]] : [])
  ];
  const assets = [];
  for (const asset of input.assets || []) {
    const url = safeAssetUrl(asset.url);
    if (assets.some((entry) => entry.url === url)) throw new Error('重复的核验资源 URL');
    const file = `assets/${hash(url)}.bin`;
    assets.push({ url, file });
    sources.push([file, asset.file ? { file: asset.file } : { url }]);
  }
  // Validate every source URL before doing any network work.
  for (const [, source] of sources) {
    if (source?.url) safeAssetUrl(source.url);
    if (source?.originUrl) safeAssetUrl(source.originUrl);
  }
  const loaded = [];
  for (const [file, source] of sources) loaded.push({ file, ...await loadSource(source, base, fetchImpl) });
  const rawProof = checkRaw(JSON.parse(loaded[0].bytes.toString('utf8')), JSON.parse(loaded[1].bytes.toString('utf8')));
  loaded.filter((entry) => entry.file.endsWith('.png')).forEach((entry) => checkPng(entry.bytes));
  const files = loaded.map(({ file, bytes, source }) => ({ file, sha256: hash(bytes), bytes: bytes.length, source }));
  const manifest = {
    schemaVersion: 1, sourceKind: 'lanhu-raw-cache', identity: target,
    designUrl: input.designUrl, observedAt: input.observedAt,
    identityProof: rawProof === 'artboard-id'
      ? 'caller-observed; raw artboard IDs cross-checked, project/image/version binding requires acquisition evidence'
      : 'caller-observed; raw data carries no artboard ID, only schema/layer-shape checks apply',
    files, assets, ddsEnvironment: input.ddsReference?.environment ?? null
  };
  const snapshotId = hash(JSON.stringify(manifest));
  const directory = snapshotDirectory(root, target, snapshotId);
  const parent = path.dirname(directory);
  if (fs.existsSync(directory)) {
    const cached = inspectCache(directory);
    if (cached.manifestSha256 !== hash(JSON.stringify(manifest, null, 2) + '\n')) throw new Error('已有缓存清单不匹配');
    return { directory, snapshotId, reused: true };
  }
  fs.mkdirSync(parent, { recursive: true });
  const staging = path.join(parent, `.pending-${randomUUID()}`);
  fs.mkdirSync(staging);
  try {
    for (const { file, bytes } of loaded) {
      fs.mkdirSync(path.dirname(path.join(staging, file)), { recursive: true });
      fs.writeFileSync(path.join(staging, file), bytes, { flag: 'wx' });
    }
    writeJson(path.join(staging, 'manifest.json'), manifest);
    fs.renameSync(staging, directory);
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
  return { directory, snapshotId, reused: false };
}
function inspectCache(directory) {
  const dir = fs.realpathSync(directory), manifestFile = path.join(dir, 'manifest.json');
  const manifest = readJson(manifestFile);
  if (manifest.schemaVersion !== 1 || manifest.sourceKind !== 'lanhu-raw-cache'
    || JSON.stringify(identity(manifest.designUrl, manifest.identity?.versionId)) !== JSON.stringify(manifest.identity)
    || !Array.isArray(manifest.files) || !Array.isArray(manifest.assets)) throw new Error('缓存清单无效');
  const expected = ['schema.json', 'image-data.json', 'reference.png',
    ...(manifest.ddsEnvironment !== null ? ['dds-reference.png'] : []),
    ...manifest.assets.map(({ url, file }) => {
      if (file !== `assets/${hash(safeAssetUrl(url))}.bin`) throw new Error('核验资源路径无效');
      return file;
    })];
  if (new Set(expected).size !== expected.length || manifest.files.length !== expected.length
    || new Set(manifest.files.map((entry) => entry.file)).size !== expected.length) throw new Error('缓存文件清单不完整或重复');
  for (const entry of manifest.files) {
    if (!expected.includes(entry.file)) throw new Error('缓存路径无效');
    const file = fs.realpathSync(path.join(dir, entry.file));
    if (!file.startsWith(dir + path.sep)) throw new Error('缓存文件不能指向目录外');
    const bytes = fs.readFileSync(file);
    if (bytes.length !== entry.bytes || hash(bytes) !== entry.sha256) throw new Error(`缓存完整性校验失败：${entry.file}`);
    if (entry.file.endsWith('.png')) checkPng(bytes);
  }
  if (hash(JSON.stringify(manifest)) !== path.basename(dir)) throw new Error('缓存清单快照哈希不匹配；拒绝使用被修改的清单');
  checkRaw(readJson(path.join(dir, 'schema.json')), readJson(path.join(dir, 'image-data.json')));
  return { directory: dir, manifest, manifestSha256: hash(fs.readFileSync(manifestFile)) };
}
function listCaches(designUrl, root = cacheRoot) {
  const target = designUrl ? identity(designUrl, 'lookup') : null;
  const version = designUrl ? new URLSearchParams(new URL(designUrl).hash.split('?')[1]
    || new URL(designUrl).search.slice(1)).get('version_id') : null;
  if (version) id(version);
  const results = [];
  const visit = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || (dir === root && entry.name === 'sources')) continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.name === 'manifest.json') {
        const manifest = readJson(file);
        if (manifest.sourceKind !== 'lanhu-raw-cache') continue;
        const cached = manifest.identity;
        if (target && (['projectId', 'imageId'].some((key) => cached?.[key] !== target[key])
          || (version && cached.versionId !== version))) continue;
        const match = target ? matchIdentity({ ...target, versionId: cached.versionId }, cached) : null;
        results.push({ directory: dir, identity: cached, observedAt: manifest.observedAt,
          snapshotId: path.basename(dir), match, requiresTeamConfirmation: match === 'team-unconfirmed',
          ddsCached: manifest.ddsEnvironment !== null, integrityChecked: false });
      }
    }
  };
  visit(root);
  // Prefer the canonical copy, while preserving old paths as aliases for existing evidence.
  const unique = new Map();
  for (const result of results) {
    const key = JSON.stringify([result.identity, result.snapshotId]);
    const previous = unique.get(key);
    if (!previous) unique.set(key, { ...result, aliases: [] });
    else if (result.directory === snapshotDirectory(root, result.identity, result.snapshotId)) {
      unique.set(key, { ...result, aliases: [...previous.aliases, previous.directory] });
    } else previous.aliases.push(result.directory);
  }
  return [...unique.values()].sort((a, b) => {
    const rank = { exact: 0, 'team-unconfirmed': 1, 'team-conflict': 2 };
    return (rank[a.match] ?? 0) - (rank[b.match] ?? 0) || a.directory.localeCompare(b.directory);
  });
}
function migrateCache(directory, apply = false, root = cacheRoot) {
  const cached = inspectCache(directory);
  const destination = snapshotDirectory(root, cached.manifest.identity, path.basename(cached.directory));
  const mapping = { source: cached.directory, destination, manifestSha256: cached.manifestSha256,
    mode: apply ? 'apply' : 'preview', preservedSource: true };
  const verifyDestination = () => {
    if (inspectCache(destination).manifestSha256 !== cached.manifestSha256) throw new Error('迁移目标冲突；拒绝覆盖');
  };
  if (fs.existsSync(destination)) verifyDestination();
  if (!apply) return mapping;
  let reused = true;
  if (!fs.existsSync(destination)) {
    const parent = path.dirname(destination);
    fs.mkdirSync(parent, { recursive: true });
    const staging = path.join(parent, `.pending-${randomUUID()}`);
    fs.mkdirSync(staging);
    try {
      for (const file of ['manifest.json', ...cached.manifest.files.map((entry) => entry.file)]) {
        fs.mkdirSync(path.dirname(path.join(staging, file)), { recursive: true });
        fs.copyFileSync(path.join(cached.directory, file), path.join(staging, file), fs.constants.COPYFILE_EXCL);
      }
      // inspectCache requires the final hash basename. Verify bytes before the atomic rename.
      for (const file of ['manifest.json', ...cached.manifest.files.map((entry) => entry.file)]) {
        if (hash(fs.readFileSync(path.join(staging, file))) !== hash(fs.readFileSync(path.join(cached.directory, file)))) {
          throw new Error('迁移副本校验失败');
        }
      }
      if (fs.existsSync(destination)) verifyDestination();
      else { fs.renameSync(staging, destination); reused = false; }
    } finally { fs.rmSync(staging, { recursive: true, force: true }); }
  }
  verifyDestination();
  const logDirectory = path.join(root, 'sources', 'migrations');
  fs.mkdirSync(logDirectory, { recursive: true });
  const receipt = path.join(logDirectory, `${randomUUID()}.json`);
  writeJson(receipt, { ...mapping, reused, completedAt: new Date().toISOString() });
  return { ...mapping, reused, receipt };
}

function markRoundedCorners(index, directory, manifest) {
  if (!index || typeof index !== 'object' || !Array.isArray(manifest?.assets)) return;
  for (const [key, fact] of Object.entries(index)) {
    if (!key.startsWith('shape:')) continue;
    const layer = fact?.layer;
    const image = layer?.ddsImage?.imageUrl;
    if (typeof image !== 'string' || layer.roundedCornersVerified === true) continue;
    let radii;
    if (fact?.circle === true) radii = [1, 1, 1, 1];
    else if (Array.isArray(fact?.radii) && fact.radii.length === 4 && fact.radii.every((value) => Number.isFinite(value)))
      radii = fact.radii;
    else if (Number.isFinite(fact?.radius)) {
      const radius = fact.radius;
      radii = radius > 0 ? [radius, radius, radius, radius] : null;
    }
    if (!radii || !radii.some((radius) => radius > 0)) continue;
    const asset = manifest.assets.find((entry) => entry.url === image);
    if (!asset) continue;
    try {
      const png = PNG.sync.read(fs.readFileSync(path.join(directory, asset.file)));
      if (hasVerifiedRoundedCorners(png.data, png.width, png.height, radii)) layer.roundedCornersVerified = true;
    } catch { /* leave unverified */ }
  }
}

async function generateCase(directory, caseDirectory, options = {}) {
  const cached = inspectCache(directory), { manifest } = cached;
  const imageScale = options.imageScale ?? 1, imageFormat = options.imageFormat ?? 'png';
  if (![1, 2, 3].includes(imageScale) || !['png', 'jpg', 'webp', 'svg'].includes(imageFormat)
    || (options.includeNodeIds !== undefined && typeof options.includeNodeIds !== 'boolean')) throw new Error('无效的图片/复制参数');
  const dir = path.resolve(caseDirectory), metadata = readJson(path.join(dir, 'case.json'));
  const identityMatch = assertIdentity(metadata.url, manifest.identity, options.confirmTeam);
  if (metadata.status !== 'pending' || ['plugin.json', 'render.html', 'results.html', 'evidence', 'actual']
    .some((file) => fs.existsSync(path.join(dir, file)))) throw new Error('仅允许全新 pending 案例；拒绝覆盖证据，请 init 新案例');
  const missingAssets = new Set();
  const index = await verifySolidShapeGroups(buildLayerDataIndex(readJson(path.join(cached.directory, 'image-data.json'))), async (url) => {
    const asset = manifest.assets.find((entry) => entry.url === url);
    if (!asset) { missingAssets.add(url); return { ok: false }; }
    const bytes = fs.readFileSync(path.join(cached.directory, asset.file));
    return { ok: true, text: async () => bytes.toString('utf8'), blob: async () => new Blob([bytes]) };
  }, { decodeStroke: async (blob) => PNG.sync.read(Buffer.from(await blob.arrayBuffer())) });
  const imageData = normalizeImageData(readJson(path.join(cached.directory, 'image-data.json')));
  markRoundedCorners(index, cached.directory, manifest);
  const roots = buildTreeData(readJson(path.join(cached.directory, 'schema.json')), imageData, {
    imageScale, imageFormat, layerDataIndex: index
  });
  if (roots.length !== 1) throw new Error('离线回归要求单一设计根节点');
  // Frozen copy snapshots include source bounds; pin them instead of inheriting
  // the release-build default. The renderer never applies bounds either way.
  const json = stringifyNodeForCopy(roots[0], { includeNodeIds: options.includeNodeIds ?? false, includeBounds: true });
  assertNodes(JSON.parse(json));
  const tools = ['scripts/validation/validation-cache.js', 'src/extension/design-conversion.mts', 'src/core/conversion/ir.mts', 'src/extension/vector-composition.mts', 'src/extension/vector-analyzers.mts', 'src/core/source/adapters/dds-conversion.mts', 'src/core/source/adapters/vector-document.mts', 'src/core/output/json.mts', 'src/core/style/css-values.mts', 'src/core/conversion/rules/typography/gradient-text.mts', 'src/core/conversion/passes/flex-sizing.mts', 'src/core/conversion/passes/text-line-boxes.mts', 'src/core/source/layer-index.mts', 'src/core/assets/image-url.mts', 'src/core/source/asset-index.mts', 'src/core/source/dds/image-assets.mts', 'src/core/assets/image-references.mts', 'src/core/conversion/passes/font-families.mts', 'src/core/conversion/bindings.mts', 'src/core/style/declarations.mts', 'src/core/conversion/rules/paint/frame-effects.mts', 'src/core/style/box-lengths.mts', 'src/core/conversion/rules/layout/border-spacing.mts', 'src/core/conversion/rules/layout/loop-gutters.mts', 'src/core/source/dds/node-fields.mts', 'src/core/conversion/finalize-output.mts', 'src/core/source/vector-url-keys.mts', 'src/core/assets/bitmap-pixels.mts', 'src/extension/platform/vector-asset-loader.mts', 'src/extension/platform/verify-vector-assets.mts', 'src/core/conversion/rules/paint/vector-fill.mts', 'src/core/conversion/rules/paint/vector-svg-paint.mts', 'src/core/conversion/rules/paint/vector-paint.mts', 'src/core/source/vector-groups.mts', 'src/core/source/vector-merge-groups.mts', 'src/core/conversion/merged-styles.mts', 'src/core/source/vector-aliases.mts', 'src/core/source/image-facts.mts', 'src/core/assets/image-usage.mts', 'src/core/conversion/prepare-source-tree.mts', 'src/core/conversion/rules/layout/inline-row-widths.mts', 'src/core/conversion/assemble-style.mts', 'src/core/conversion/rules/typography/split-text.mts', 'src/core/conversion/rules/paint/empty-paint-order.mts', 'src/core/assets/card-svg.mts', 'src/core/conversion/loop-tree.mts', 'src/core/conversion/rules/layout/flex-image-minimum.mts', 'src/core/conversion/rules/paint/gradient-card-asset.mts', 'src/core/conversion/rules/typography/source-nowrap.mts', 'src/core/conversion/rules/paint/reparented-bitmap.mts', 'src/core/conversion/rules/paint/source-decoration.mts', 'src/core/conversion/rules/layout/source-box-patch.mts', 'src/core/conversion/resolve-node-style.mts', 'src/core/conversion/converted-node.mts', 'src/core/conversion/convert-node-image.mts', 'src/core/conversion/finish-node-children.mts', 'src/core/conversion/parse-node.mts', 'src/core/conversion/pipeline.mts', 'src/core/source/build-vector-index.mts', 'src/core/source/ps/canonical-board.mts', 'src/core/source/ps/placed-image.mts', 'src/core/source/dds/overflow-offset.mts', 'src/core/source/shape-facts.mts', 'src/core/source/box-evidence.mts', 'src/core/source/flipped-radius.mts', 'src/core/conversion/rules/paint/flipped-radius.mts', 'src/core/source/rectangle.mts', 'src/core/source/ps/layer-effects.mts', 'src/core/source/ps/effect-match.mts', 'src/core/source/ps/text-and-stroke.mts', 'src/core/source/dds/padded-image.mts', 'src/core/source/ps/notch-card.mts', 'src/core/source/export-evidence.mts', 'src/core/source/export-groups.mts', 'src/core/source/curve-shapes.mts', 'src/core/source/paint-normalization.mts', 'src/core/source/rounded-shape.mts', 'src/core/source/progress-bar.mts', 'src/core/conversion/rules/paint/slice-coverage.mts', 'src/core/conversion/rules/paint/border-equivalence.mts', 'src/core/conversion/rules/paint/text-frame-effects.mts', 'src/core/conversion/rules/layout/match-source-box.mts', 'src/core/source/cropped-axis-paint.mts', 'src/core/conversion/rules/layout/page-band.mts', 'src/core/source/source-background.mts', 'src/core/conversion/rules/paint/export-consumption.mts', 'src/core/conversion/rules/paint/source-background.mts', 'src/core/conversion/rules/paint/slice-proof-resolvers.mts', 'src/core/source/page-band.mts', 'src/core/source/clipped-card-row.mts', 'src/core/source/omitted-dividers.mts', 'src/core/conversion/rules/layout/clipped-card-row.mts', 'src/core/conversion/rules/layout/omitted-dividers.mts', 'src/core/conversion/rules/layout/image-consumption.mts', 'src/core/conversion/rules/layout/plain-shape-image.mts', 'src/core/conversion/rules/layout/progress-image.mts', 'src/core/conversion/rules/paint/plain-mask-background.mts', 'src/core/assets/vector-equivalence.mts'];
  const receipt = {
    source: 'raw-cache-regression/not-real-plugin-copy', generatedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    cacheDirectory: cached.directory, cacheManifestSha256: cached.manifestSha256,
    identity: manifest.identity, identityMatch, sha256: hash(json), bytes: Buffer.byteLength(json),
    options: { imageScale, imageFormat, includeNodeIds: options.includeNodeIds ?? false, includeBounds: true },
    toolsSha256: Object.fromEntries(tools.map((file) => [file, hash(fs.readFileSync(path.resolve(__dirname, '../..', file)))])),
    imageRewriteStats: getImageRewriteStats(roots, imageData, { imageScale, imageFormat }),
    verification: { bitmap: 'unavailable-in-node', missingAssets: [...missingAssets] },
    limitations: ['离线转换器回归，不验证扩展加载、请求监听、面板状态或剪贴板链路',
      'Node 仅通过 pngjs 核验居中描边；其它 Canvas 位图核验不可用，与真实扩展可能不同',
      '未缓存的 SVG 核验资源保留原图；生成不联网，输出中的远程图片仍须在渲染时检查',
      '缓存身份/版本来自首次采集，不证明蓝湖当前版本未变化；DDS 只代表原采集环境']
  };
  fs.mkdirSync(path.join(dir, 'evidence'));
  fs.mkdirSync(path.join(dir, 'actual'));
  fs.writeFileSync(path.join(dir, 'plugin.json'), json, { flag: 'wx' });
  fs.copyFileSync(path.join(cached.directory, 'reference.png'), path.join(dir, 'actual/01-reference.png'), fs.constants.COPYFILE_EXCL);
  writeJson(path.join(dir, 'evidence/acquisition-receipt.json'), receipt);
  writeJson(path.join(dir, 'evidence/reference-source.json'), {
    source: 'immutable-raw-cache', referenceKind: 'design-export', cacheManifestSha256: cached.manifestSha256,
    original: manifest.files.find((entry) => entry.file === 'reference.png'),
    note: '尺寸/色彩/区域仍须用固定像素工具及人工预检核验，不推断当前页面环境'
  });
  if (manifest.ddsEnvironment !== null) {
    fs.copyFileSync(path.join(cached.directory, 'dds-reference.png'), path.join(dir, 'evidence/cached-dds-reference.png'), fs.constants.COPYFILE_EXCL);
    writeJson(path.join(dir, 'evidence/cached-dds-source.json'), {
      source: 'cached-dds-screenshot/not-current-capture', cacheManifestSha256: cached.manifestSha256,
      environment: manifest.ddsEnvironment, original: manifest.files.find((entry) => entry.file === 'dds-reference.png')
    });
  }
  fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify({ ...metadata,
    sourceKind: 'raw-cache-regression', referenceKind: 'design-export', imageScale, imageFormat,
    inputSource: { cacheManifestSha256: cached.manifestSha256, identity: manifest.identity, identityMatch }
  }, null, 2) + '\n');
  fs.appendFileSync(path.join(dir, 'report.md'), '\n## 离线缓存回归输入\n\n'
    + '- 来源：raw-cache-regression，**不是本轮真实插件复制验收**。\n'
    + `- 版本：${manifest.identity.versionId}；缓存清单 SHA256：${cached.manifestSha256}。\n`
    + '- 每轮用当前转换器重新生成 JSON，未重用旧 plugin.json / 实际截图；详见 evidence/acquisition-receipt.json。\n'
    + receipt.limitations.map((value) => `- ${value}。\n`).join(''));
  return { caseDirectory: dir, sourceKind: 'raw-cache-regression', sha256: receipt.sha256,
    verification: receipt.verification, next: `pnpm validate run "${dir}"` };
}

if (require.main === module) (async () => {
  const [command, file, caseDirectory, ...flags] = process.argv.slice(2);
  let result;
  if (command === 'list' && !caseDirectory) result = listCaches(file);
  else if (command === 'store' && file && !caseDirectory) result = await storeCache(path.resolve(file));
  else if (command === 'migrate' && file && !flags.length && (!caseDirectory || caseDirectory === '--apply')) {
    result = migrateCache(file, caseDirectory === '--apply');
  }
  else if (command === 'inspect' && file && !caseDirectory) {
    const cached = inspectCache(file);
    result = { directory: cached.directory, identity: cached.manifest.identity, manifestSha256: cached.manifestSha256,
      files: cached.manifest.files.length, ddsCached: cached.manifest.ddsEnvironment !== null };
  } else if (command === 'generate' && file && caseDirectory) {
    const options = {};
    for (let i = 0; i < flags.length; i++) {
      if (flags[i] === '--scale' && flags[i + 1]) options.imageScale = Number(flags[++i]);
      else if (flags[i] === '--format' && flags[i + 1]) options.imageFormat = flags[++i];
      else if (flags[i] === '--include-node-ids') options.includeNodeIds = true;
      else if (flags[i] === '--confirm-team' && flags[i + 1]) options.confirmTeam = flags[++i];
      else throw new Error('未知参数');
    }
    result = await generateCase(file, caseDirectory, options);
  } else throw new Error('用法：list [设计URL] | store <sources.json> | inspect <缓存目录> | migrate <缓存目录> [--apply] | generate <缓存目录> <全新案例目录> [--scale 1|2|3] [--format png|jpg|webp|svg] [--include-node-ids] [--confirm-team <teamId>]');
  console.log(JSON.stringify(result, null, 2));
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
module.exports = { storeCache, inspectCache, listCaches, generateCase, migrateCache, safeAssetUrl, identity, matchIdentity, assertIdentity };
