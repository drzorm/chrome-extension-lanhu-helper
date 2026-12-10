const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const validation = require('../../scripts/validation/validate-json');
const { storeCache } = require('../../scripts/validation/validation-cache');
const { prepareCase, inspectDimensions } = require('../../scripts/validation/validation-prepare');
const url = 'https://lanhuapp.com/web/#/item/project/detailDetach?tid=team&pid=project&image_id=design';
const png = require('pngjs').PNG.sync.write({ width: 1, height: 1, data: Buffer.from([255, 255, 255, 255]) });

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-prepare-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (file, data) => fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  write('schema.json', { type: 'lanhupage', layerId: 'artboard', props: { style: { width: 1, height: 1 } }, children: [] });
  write('image-data.json', { ArtboardID: 'artboard', info: [{ id: 'artboard', ddsType: 'artboard-group' }] });
  fs.writeFileSync(path.join(dir, 'reference.png'), png);
  write('sources.json', { schemaVersion: 1, designUrl: url, versionId: 'version', observedAt: '2026-10-27T00:00:00Z',
    schema: { file: 'schema.json' }, imageData: { file: 'image-data.json' }, reference: { file: 'reference.png' } });
  const stored = await storeCache(path.join(dir, 'sources.json'), path.join(dir, '.cache'));
  const caseDirectory = path.join(dir, 'case');
  let initCount = 0;
  t.mock.method(validation, 'initCase', () => {
    initCount++;
    fs.mkdirSync(caseDirectory);
    fs.writeFileSync(path.join(caseDirectory, 'case.json'), JSON.stringify({ url, status: 'pending' }));
    fs.writeFileSync(path.join(caseDirectory, 'report.md'), '# Report');
    fs.writeFileSync(path.join(caseDirectory, 'issues.md'), '待评估');
    return caseDirectory;
  });
  return { dir, stored, caseDirectory, initCount: () => initCount };
}

function mockInfo(t, width, height) {
  let temporary;
  t.mock.method(childProcess, 'spawnSync', (command, args) => {
    assert.equal(command, process.execPath);
    assert.ok(args.includes('-Mode') && args.includes('info'));
    temporary = args.at(-1);
    assert.deepEqual(fs.readFileSync(temporary), png);
    return { status: 0, stdout: JSON.stringify({ width, height }) };
  });
  return () => assert.equal(fs.existsSync(path.dirname(temporary)), false);
}

test('prepare verifies dimensions before a single init and explicitly generates at 2x without precreating evidence', async (t) => {
  const f = await fixture(t), checkCleanup = mockInfo(t, 2, 2);
  const result = await prepareCase(f.stored.directory, url);
  assert.equal(f.initCount(), 1);
  assert.equal(result.imageScale, 2);
  assert.deepEqual(result.viewport, { width: 1, height: 1, dpr: 2 });
  const receipt = JSON.parse(fs.readFileSync(path.join(f.caseDirectory, 'evidence/acquisition-receipt.json')));
  assert.equal(receipt.options.imageScale, 2);
  assert.ok(fs.existsSync(path.join(f.caseDirectory, 'evidence/prepare.json')));
  checkCleanup();
  await assert.rejects(prepareCase(f.stored.directory, url, f.caseDirectory), /拒绝覆盖[\s\S]*案例保留/);
  assert.equal(f.initCount(), 1);
});

test('invalid ratios, identity, integrity and pixel tool failures never init a case', async (t) => {
  const f = await fixture(t);
  mockInfo(t, 2, 3);
  await assert.rejects(prepareCase(f.stored.directory, url), /倍率不一致/);
  await assert.rejects(prepareCase(f.stored.directory, url.replace('image_id=design', 'image_id=other')), /身份不一致/);
  await assert.rejects(prepareCase(f.stored.directory, url + '&token=secret'), /敏感参数/);
  t.mock.restoreAll();
  t.mock.method(childProcess, 'spawnSync', () => ({ status: 1, stderr: 'decode failed' }));
  await assert.rejects(prepareCase(f.stored.directory, url), /blocked/);
  fs.appendFileSync(path.join(f.stored.directory, 'schema.json'), ' ');
  await assert.rejects(prepareCase(f.stored.directory, url), /完整性/);
  assert.equal(f.initCount(), 0);
  assert.equal(fs.existsSync(f.caseDirectory), false);
});

test('explicit fresh-case resume does not init; existing evidence is preserved and never retried with init', async (t) => {
  const f = await fixture(t);
  validation.initCase(url);
  mockInfo(t, 1, 1);
  fs.mkdirSync(path.join(f.caseDirectory, 'evidence'));
  await assert.rejects(prepareCase(f.stored.directory, url, f.caseDirectory), /拒绝覆盖[\s\S]*--case/);
  assert.equal(f.initCount(), 1);
  assert.equal(fs.existsSync(path.join(f.caseDirectory, 'plugin.json')), false);
  assert.equal(fs.existsSync(path.join(f.caseDirectory, 'evidence')), true);
});

test('explicit pristine pending case can resume without creating a second directory', async (t) => {
  const f = await fixture(t);
  validation.initCase(url);
  mockInfo(t, 1, 1);
  const result = await prepareCase(f.stored.directory, url, f.caseDirectory);
  assert.equal(result.caseDirectory, f.caseDirectory);
  assert.equal(f.initCount(), 1);
});

test('prepare checks team confirmation before dimensions/init and forwards it to generation', async (t) => {
  const f = await fixture(t), missingTeamUrl = url.replace('tid=team&', '');
  await assert.rejects(prepareCase(f.stored.directory, missingTeamUrl), /团队身份待确认/);
  await assert.rejects(prepareCase(f.stored.directory, missingTeamUrl, undefined, { confirmTeam: 'wrong' }), /团队确认/);
  assert.equal(f.initCount(), 0);
  mockInfo(t, 1, 1);
  // The init mock must retain the requested URL, just as the real init does.
  const originalInit = validation.initCase;
  t.mock.method(validation, 'initCase', (requestedUrl) => {
    const dir = originalInit(requestedUrl);
    fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify({ url: requestedUrl, status: 'pending' }));
    return dir;
  });
  const result = await prepareCase(f.stored.directory, missingTeamUrl, undefined, { confirmTeam: 'team' });
  assert.equal(result.caseDirectory, f.caseDirectory);
  const receipt = JSON.parse(fs.readFileSync(path.join(f.caseDirectory, 'evidence/acquisition-receipt.json')));
  assert.equal(receipt.identityMatch.match, 'team-unconfirmed');
  assert.equal(receipt.identityMatch.confirmedTeamId, 'team');
  assert.equal(receipt.identity.teamId, 'team');
});

test('dimension inspection uses the real fixed Node pixel tool', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-png-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'reference.png'), png);
  const result = inspectDimensions(dir);
  assert.equal(result.width, 1);
  assert.equal(result.height, 1);
});

test('prepare CLI rejects missing and unknown arguments', () => {
  for (const args of [[], ['cache'], ['cache', url, '--bad'], ['cache', url, '--case'],
    ['cache', url, '--confirm-team'], ['cache', url, '--confirm-team', '--case'],
    ['cache', url, '--confirm-team', 'team', '--confirm-team', 'other']]) {
    const result = childProcess.spawnSync(process.execPath, ['scripts/validation/validation-prepare.js', ...args], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /用法/);
  }
});
