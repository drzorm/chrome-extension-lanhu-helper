const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { storeCache, inspectCache, listCaches, generateCase, migrateCache, safeAssetUrl, identity } = require('../../scripts/validation/validation-cache');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
const { runCase } = require('../../scripts/validation/validation-workflow');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const url = 'https://lanhuapp.com/web/#/item/project/detailDetach?tid=team&pid=project&image_id=design';
const schema = { type: 'lanhupage', layerId: 'artboard', props: { style: { width: 100, height: 80, fontSize: 0 } },
  children: [{ type: 'lanhutext', id: 'text-id', data: { value: '测试 offline' }, props: { style: { fontSize: 12 } } }] };
const imageData = { ArtboardID: 'artboard', info: [{ id: 'artboard', ddsType: 'artboard-group' }] };
function fixture(t, patch = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '蓝湖 cache-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  // Preserve unusual source whitespace as immutable input bytes.
  fs.writeFileSync(path.join(dir, 'raw-schema.json'), ' ' + JSON.stringify(schema) + '\r\n');
  write('raw-image.json', imageData);
  fs.writeFileSync(path.join(dir, 'original.png'), png);
  const manifest = { schemaVersion: 1, designUrl: url, versionId: 'version-1', observedAt: '2026-10-23T01:00:00Z',
    schema: { file: 'raw-schema.json' }, imageData: { file: 'raw-image.json' }, reference: { file: 'original.png' }, ...patch };
  write('sources.json', manifest);
  const createCase = (name = 'case') => {
    const destination = path.join(dir, name);
    fs.mkdirSync(destination);
    fs.writeFileSync(path.join(destination, 'case.json'), JSON.stringify({ url, status: 'pending' }));
    fs.writeFileSync(path.join(destination, 'report.md'), '# Report');
    fs.writeFileSync(path.join(destination, 'issues.md'), '待评估');
    return destination;
  };
  return { dir, manifest, write, createCase, file: path.join(dir, 'sources.json'), root: path.join(dir, '.cache') };
}

test('cached centered strokes use the same PNG verdict for all shared boxes and aliases', async (t) => {
  const { cases, strokeFixture, assertStrokeOutput } = require('../helpers/centered-stroke');
  for (const kind of cases) {
    const { bytes, url, schema, imageData } = strokeFixture(kind);
    const f = fixture(t, { assets: bytes ? [{ url, file: 'stroke.png' }] : [] });
    if (bytes) fs.writeFileSync(path.join(f.dir, 'stroke.png'), bytes);
    f.write('raw-image.json', imageData);
    f.write('raw-schema.json', schema);
    const stored = await storeCache(f.file, f.root), dir = f.createCase();
    const receipt = await generateCase(stored.directory, dir);
    assert.deepEqual(receipt.verification.missingAssets, bytes ? [] : [url]);
    assertStrokeOutput(kind, JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'))));
  }
});

test('cache identity rejects conflicting image IDs while retaining identical duplicate IDs', () => {
  for (const suffix of ['&image_id=other', '&image_id=', '&image_id=%6fther']) {
    assert.throws(() => identity(url + suffix, 'lookup'), /冲突/);
  }
  assert.deepEqual(identity(url + '&image_id=design', 'lookup'), identity(url, 'lookup'));
});

test('ambiguous image identity is rejected before cache downloads or writes', async (t) => {
  const f = fixture(t, {
    designUrl: url + '&image_id=other',
    schema: { url: 'https://assets.lanhuapp.com/schema.json' }
  });
  let requests = 0;
  await assert.rejects(() => storeCache(f.file, f.root, async () => {
    requests++;
    return { ok: true, arrayBuffer: async () => Buffer.from(JSON.stringify(schema)) };
  }), /冲突/);
  assert.equal(requests, 0);
  assert.equal(fs.existsSync(f.root), false);
  assert.throws(() => listCaches(url + '&image_id=other', f.root), /冲突/);
});

test('immutable versioned cache keeps source bytes and can be reused without overwriting', async (t) => {
  const f = fixture(t), stored = await storeCache(f.file, f.root);
  assert.equal(stored.reused, false);
  assert.match(stored.directory, /snapshots[\\/]project[\\/]design[\\/]version-1/);
  assert.deepEqual(fs.readFileSync(path.join(stored.directory, 'schema.json')), fs.readFileSync(path.join(f.dir, 'raw-schema.json')));
  const inspected = inspectCache(stored.directory);
  assert.equal(inspected.manifest.files.length, 3);
  assert.equal((await storeCache(f.file, f.root)).reused, true);
  assert.equal(listCaches(url, f.root).length, 1);
  assert.equal(listCaches(url.replace('image_id=design', 'image_id=other'), f.root).length, 0);
  assert.equal(listCaches(undefined, path.join(f.root, 'missing')).length, 0);
  f.write('raw-schema.json', { ...schema, props: { style: { width: 200 } } });
  const second = await storeCache(f.file, f.root);
  assert.notEqual(second.directory, stored.directory);
  assert.equal(inspectCache(stored.directory).manifestSha256, inspected.manifestSha256);
  const manifest = inspected.manifest;
  manifest.observedAt = '2026-10-23T02:00:00Z';
  fs.writeFileSync(path.join(stored.directory, 'manifest.json'), JSON.stringify(manifest));
  assert.throws(() => inspectCache(stored.directory), /清单快照哈希/);
});

test('offline output reuses the current parser/formatter, preserves zeroes and renders through the fixed workflow', async (t) => {
  const f = fixture(t), stored = await storeCache(f.file, f.root), dir = f.createCase();
  const generated = await generateCase(stored.directory, dir);
  const expected = stringifyNodeForCopy(buildTreeData(schema, normalizeImageData(imageData), {
    imageScale: 1, imageFormat: 'png', layerDataIndex: buildLayerDataIndex(imageData)
  })[0]);
  assert.equal(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'), expected);
  assert.equal(JSON.parse(expected).style.fontSize, 0);
  assert.equal(JSON.parse(expected).layerId, undefined);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'actual/01-reference.png')), png);
  assert.equal(generated.sourceKind, 'raw-cache-regression');
  const receipt = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/acquisition-receipt.json')));
  assert.match(receipt.source, /not-real-plugin-copy/);
  assert.equal(receipt.verification.bitmap, 'unavailable-in-node');
  assert.ok(receipt.toolsSha256['src/extension/design-conversion.mts']);
  const state = runCase(dir);
  assert.equal(state.recordedStatus, 'pending');
  assert.equal(state.renderCurrent, true);
  assert.match(state.warnings.join(' '), /不是本轮真实插件复制/);
  assert.match(fs.readFileSync(path.join(dir, 'render.html'), 'utf8'), /"fontSize":0/);
  await assert.rejects(generateCase(stored.directory, dir), /拒绝覆盖/);
  const another = f.createCase('ids');
  await generateCase(stored.directory, another, { includeNodeIds: true, imageScale: 2, imageFormat: 'webp' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(another, 'plugin.json'))).layerId, 'artboard');
});

test('tampered/missing cache files, mismatched design identity and invalid options fail before writing case evidence', async (t) => {
  const f = fixture(t), stored = await storeCache(f.file, f.root), dir = f.createCase();
  for (const options of [{ imageScale: 4 }, { imageFormat: 'bad' }, { includeNodeIds: 'yes' }]) {
    await assert.rejects(generateCase(stored.directory, dir, options), /无效/);
  }
  fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify({ url: url.replace('image_id=design', 'image_id=other'), status: 'pending' }));
  await assert.rejects(generateCase(stored.directory, dir), /身份不一致/);
  assert.equal(fs.existsSync(path.join(dir, 'plugin.json')), false);
  fs.appendFileSync(path.join(stored.directory, 'schema.json'), ' ');
  assert.throws(() => inspectCache(stored.directory), /完整性/);
  await assert.rejects(generateCase(stored.directory, dir), /完整性/);
  assert.equal(fs.existsSync(path.join(dir, 'evidence')), false);
});

test('requires matched raw artboard layers, not copied JSON or image API response wrappers', async (t) => {
  const f = fixture(t);
  f.write('raw-image.json', { ...imageData, ArtboardID: 'wrong' });
  await assert.rejects(storeCache(f.file, f.root), /画板身份不一致/);
  f.write('raw-image.json', { result: { versions: [{ json_url: 'https://example.com' }] } });
  await assert.rejects(storeCache(f.file, f.root), /原始图层/);
  f.write('raw-image.json', imageData);
  f.write('raw-schema.json', { type: 'page', style: {} });
  await assert.rejects(storeCache(f.file, f.root), /原始 lanhupage/);
  assert.equal(fs.existsSync(f.root), false);
});

test('raw data without any artboard identity is accepted with weaker recorded proof, conflicts still fail', async (t) => {
  const f = fixture(t);
  f.write('raw-image.json', { info: [{ id: 'layer-a', ddsType: 'rectangle' }] });
  const stored = await storeCache(f.file, f.root);
  assert.match(inspectCache(stored.directory).manifest.identityProof, /no artboard ID/);
  f.write('raw-image.json', { ArtboardID: 'other', info: [{ id: 'other', ddsType: 'artboard-group' }] });
  await assert.rejects(storeCache(f.file, f.root), /画板身份不一致/);
});

test('cached DDS remains secondary, preserves acquisition environment and never becomes a current screenshot', async (t) => {
  const environment = { browser: 'recorded-browser', dpr: 1, zoom: 1, colorProfile: 'srgb', capturedAt: '2026-10-23T01:00:00Z' };
  const f = fixture(t, { ddsReference: { file: 'original.png', environment } });
  const stored = await storeCache(f.file, f.root), dir = f.createCase();
  await generateCase(stored.directory, dir);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'evidence/cached-dds-reference.png')), png);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'evidence/cached-dds-source.json'))).environment, environment);
  assert.equal(fs.existsSync(path.join(dir, 'actual/02-actual.png')), false);
  f.write('sources.json', { ...f.manifest, ddsReference: { file: 'original.png' } });
  await assert.rejects(storeCache(f.file, f.root), /environment/);
});

test('downloads go directly to cache without credentials or redirects; generation never fetches', async (t) => {
  const sourceUrl = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/observed/schema.json';
  const f = fixture(t, { schema: { url: sourceUrl } });
  const requests = [];
  const fetchImpl = async (address, options) => {
    requests.push({ address, options });
    return { ok: true, arrayBuffer: async () => Buffer.from(JSON.stringify(schema)) };
  };
  const stored = await storeCache(f.file, f.root, fetchImpl);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.credentials, 'omit');
  assert.equal(requests[0].options.redirect, 'error');
  assert.equal(inspectCache(stored.directory).manifest.files[0].source.url, sourceUrl);
  t.mock.method(globalThis, 'fetch', () => { throw new Error('network not allowed'); });
  await generateCase(stored.directory, f.createCase());
  for (const value of ['http://image.lanhuapp.com/a', 'https://image.lanhuapp.com.evil.test/a',
    'https://image.lanhuapp.com/a?token=secret', 'https://user:pw@image.lanhuapp.com/a',
    'https://localhost/a', 'https://image.lanhuapp.com:444/a']) assert.throws(() => safeAssetUrl(value));
});

test('rejects bad reference bytes, unsafe identity parameters and malicious cache file paths', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.dir, 'original.png'), 'not png');
  await assert.rejects(storeCache(f.file, f.root), /PNG/);
  fs.writeFileSync(path.join(f.dir, 'original.png'), png);
  f.write('sources.json', { ...f.manifest, versionId: '../escape' });
  await assert.rejects(storeCache(f.file, f.root), /ID/);
  f.write('sources.json', { ...f.manifest, designUrl: url + '&token=secret' });
  await assert.rejects(storeCache(f.file, f.root), /敏感参数/);
  f.write('sources.json', { ...f.manifest, designUrl: url.replace('/web/', '/web/?token=secret') });
  await assert.rejects(storeCache(f.file, f.root), /敏感参数/);
  f.write('sources.json', f.manifest);
  const stored = await storeCache(f.file, f.root), manifest = inspectCache(stored.directory).manifest;
  manifest.files[0].file = '../schema.json';
  fs.writeFileSync(path.join(stored.directory, 'manifest.json'), JSON.stringify(manifest));
  assert.throws(() => inspectCache(stored.directory), /路径无效/);
});

test('SVG verification replays cached original assets with current helper logic, and reports missing resources', async (t) => {
  const card = require('../fixtures/checklist-gradient-card.json');
  const group = card.info.find((node) => node.type === 'layer-group' && node.image?.svgUrl);
  const f = fixture(t, { assets: [{ url: group.image.svgUrl, file: 'original.svg' }] });
  fs.copyFileSync('tests/fixtures/checklist-gradient-card.svg', path.join(f.dir, 'original.svg'));
  f.write('raw-image.json', { ...card, ArtboardID: 'artboard' });
  f.write('raw-schema.json', { ...schema, children: [{ type: 'lanhublock', style: {
    width: group.layerOriginFrame.width, height: group.layerOriginFrame.height,
    backgroundImage: `url(${group.ddsImage.imageUrl})`
  } }] });
  const stored = await storeCache(f.file, f.root), dir = f.createCase();
  t.mock.method(globalThis, 'fetch', () => { throw new Error('network not allowed'); });
  const generated = await generateCase(stored.directory, dir);
  assert.deepEqual(generated.verification.missingAssets, []);
  const node = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'))).children[0];
  assert.match(node.style.backgroundImage, /data:image\/svg\+xml/);
  f.write('sources.json', { ...f.manifest, assets: [] });
  const missingCache = await storeCache(f.file, f.root);
  const missing = await generateCase(missingCache.directory, f.createCase('missing-svg'));
  assert.deepEqual(missing.verification.missingAssets, [group.image.svgUrl]);
  const assetPath = path.join(stored.directory, inspectCache(stored.directory).manifest.assets[0].file);
  fs.appendFileSync(assetPath, 'tampered');
  assert.throws(() => inspectCache(stored.directory), /完整性/);
});

test('local import records the original asset URL as provenance without fetching it', async (t) => {
  const f = fixture(t);
  const originUrl = 'https://assets.lanhuapp.com/original-export';
  f.write('sources.json', { ...f.manifest, reference: { file: 'original.png', originUrl } });
  const stored = await storeCache(f.file, f.root);
  const reference = inspectCache(stored.directory).manifest.files.find((entry) => entry.file === 'reference.png');
  assert.deepEqual(reference.source, { kind: 'local-file', originUrl });
  f.write('sources.json', { ...f.manifest, reference: { file: 'original.png', originUrl: 'https://evil.test/x' } });
  await assert.rejects(storeCache(f.file, f.root), /lanhuapp|蓝湖/);
});

test('missing team parameter is recorded as no-team instead of fabricating identity', async (t) => {
  const f = fixture(t);
  f.write('sources.json', { ...f.manifest,
    designUrl: 'https://lanhuapp.com/web/#/item/project/detailDetach?pid=project&image_id=design' });
  const stored = await storeCache(f.file, f.root);
  assert.match(stored.directory, /snapshots[\\/]project[\\/]design[\\/]version-1/);
  assert.equal(inspectCache(stored.directory).manifest.identity.teamId, 'no-team');
});

test('unified lookup finds unknown teams and reports explicit team conflicts without choosing versions', async (t) => {
  const f = fixture(t, { designUrl: url.replace('tid=team&', '') });
  const unknown = await storeCache(f.file, f.root);
  let results = listCaches(url, f.root);
  assert.equal(results.length, 1);
  assert.equal(results[0].requiresTeamConfirmation, true);
  assert.equal(results[0].match, 'team-unconfirmed');
  f.write('sources.json', { ...f.manifest, designUrl: url });
  await storeCache(f.file, f.root);
  f.write('sources.json', { ...f.manifest, designUrl: url.replace('tid=team', 'tid=other') });
  await storeCache(f.file, f.root);
  results = listCaches(url, f.root);
  assert.deepEqual(results.map((entry) => entry.match), ['exact', 'team-unconfirmed', 'team-conflict']);
  assert.equal(results.every((entry) => entry.integrityChecked === false), true);
  assert.equal(listCaches(url + '&version_id=other-version', f.root).length, 0);
  assert.equal(listCaches(url + '&version_id=version-1', f.root).length, 3);
  f.write('sources.json', { ...f.manifest, versionId: 'version-2' });
  await storeCache(f.file, f.root);
  assert.equal(listCaches(url, f.root).length, 4);
  assert.equal(inspectCache(unknown.directory).manifest.identity.teamId, 'no-team');
});

test('team confirmation permits missing metadata only and is recorded without rewriting cache identity', async (t) => {
  const f = fixture(t, { designUrl: url.replace('tid=team&', '') });
  const stored = await storeCache(f.file, f.root), dir = f.createCase();
  const before = inspectCache(stored.directory).manifestSha256;
  await assert.rejects(generateCase(stored.directory, dir), /团队身份待确认/);
  await assert.rejects(generateCase(stored.directory, dir, { confirmTeam: 'wrong' }), /团队确认/);
  assert.equal(fs.existsSync(path.join(dir, 'evidence')), false);
  await generateCase(stored.directory, dir, { confirmTeam: 'team' });
  const receipt = JSON.parse(fs.readFileSync(path.join(dir, 'evidence/acquisition-receipt.json')));
  assert.equal(receipt.identityMatch.confirmedTeamId, 'team');
  assert.equal(receipt.identity.teamId, 'no-team');
  assert.equal(inspectCache(stored.directory).manifestSha256, before);
  f.write('sources.json', { ...f.manifest, designUrl: url.replace('tid=team', 'tid=other') });
  const conflict = await storeCache(f.file, f.root);
  await assert.rejects(generateCase(conflict.directory, f.createCase('conflict'), { confirmTeam: 'team' }), /身份不一致/);
});

test('missing team in the query also needs confirmation and cannot silently assume a known team', async (t) => {
  const f = fixture(t), stored = await storeCache(f.file, f.root), dir = f.createCase();
  const missingTeamUrl = url.replace('tid=team&', '');
  fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify({ url: missingTeamUrl, status: 'pending' }));
  assert.equal(listCaches(missingTeamUrl, f.root)[0].match, 'team-unconfirmed');
  await assert.rejects(generateCase(stored.directory, dir), /团队身份待确认/);
  await generateCase(stored.directory, dir, { confirmTeam: 'team' });
});

test('old cache migration previews without writes, copies exact bytes, preserves old paths and deduplicates lookup', async (t) => {
  const f = fixture(t), stored = await storeCache(f.file, f.root);
  const oldPath = path.join(f.root, 'team', 'project', 'design', 'version-1', stored.snapshotId);
  fs.mkdirSync(path.dirname(oldPath), { recursive: true });
  fs.renameSync(stored.directory, oldPath);
  const preview = migrateCache(oldPath, false, f.root);
  assert.equal(preview.destination, stored.directory);
  assert.equal(fs.existsSync(preview.destination), false);
  assert.equal(listCaches(url, f.root)[0].directory, oldPath);
  // Unrelated source manifests and hidden temp folders must not be scanned as snapshots.
  fs.mkdirSync(path.join(f.root, 'sources', 'example'), { recursive: true });
  fs.writeFileSync(path.join(f.root, 'sources', 'example', 'manifest.json'), 'not json');
  const applied = migrateCache(oldPath, true, f.root);
  assert.equal(applied.preservedSource, true);
  assert.equal(applied.reused, false);
  assert.ok(fs.existsSync(applied.receipt));
  for (const file of ['manifest.json', 'schema.json', 'image-data.json', 'reference.png']) {
    assert.deepEqual(fs.readFileSync(path.join(oldPath, file)), fs.readFileSync(path.join(applied.destination, file)));
  }
  assert.equal(inspectCache(oldPath).manifestSha256, inspectCache(applied.destination).manifestSha256);
  const results = listCaches(url, f.root);
  assert.equal(results.length, 1);
  assert.equal(results[0].directory, applied.destination);
  assert.deepEqual(results[0].aliases, [oldPath]);
  assert.equal(migrateCache(oldPath, true, f.root).reused, true);
  assert.equal((await storeCache(f.file, f.root)).reused, true);
  fs.appendFileSync(path.join(applied.destination, 'schema.json'), 'tampered');
  assert.throws(() => migrateCache(oldPath, true, f.root), /完整性/);
  assert.doesNotThrow(() => inspectCache(oldPath));
});

test('identity rejects contradictory aliases, duplicate IDs and explicit version mismatches', async (t) => {
  for (const suffix of ['&pid=other', '&project_id=other', '&teamId=other', '&version_id=a&version_id=b']) {
    assert.throws(() => identity(url + suffix, 'lookup'), /冲突/);
  }
  const f = fixture(t, { designUrl: url + '&version_id=other' });
  await assert.rejects(storeCache(f.file, f.root), /版本身份不一致/);
  assert.equal(fs.existsSync(f.root), false);
});

test('CLI rejects unknown/missing arguments without printing raw inputs', () => {
  for (const args of [[], ['bad'], ['generate', 'missing'], ['inspect', 'missing', 'extra']]) {
    const result = spawnSync(process.execPath, ['scripts/validation/validation-cache.js', ...args], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /用法/);
    assert.equal(result.stdout, '');
  }
});
