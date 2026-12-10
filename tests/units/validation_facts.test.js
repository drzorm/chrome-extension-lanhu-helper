const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const script = path.join(root, 'scripts/validation/validation-facts.js');
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
};
const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

const metrics = (tolerance, mismatchRatio, meanAbsoluteError) => ({
  schemaVersion: 1, algorithmVersion: 'rgba-white-v2', mode: 'diff', width: 1920, height: 1454,
  tolerance, mismatchRatio, meanAbsoluteError,
  diffBounds: { x: 8, y: 14, width: 1912, height: 1400 },
  referenceFile: '/tmp/ref.png', actualFile: '/tmp/act.png',
  referenceSha256: 'a'.repeat(64), actualSha256: 'b'.repeat(64), toolSha256: 'c'.repeat(64),
});

test('facts collect existing metrics, region rects and probe summaries into tables', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-facts-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const caseDirectory = path.join(directory, 'case');
  write(path.join(caseDirectory, 'case.json'), {
    projectId: 'p', imageId: 'i', name: '合成案例', url: 'https://lanhuapp.com/web/#/item/project/detailDetach?pid=p&image_id=i',
    status: 'reviewed', sourceKind: 'raw-cache-regression',
    validationRuleVersion: '2026-10-21.1', inputSource: { identity: { teamId: 't', versionId: 'v' } },
    review: { referenceViewed: true, actualViewed: true, regions: ['全图', '区域'], environmentVerified: true, hardGatesVerified: false, issuesReviewed: true },
  });
  write(path.join(caseDirectory, 'evidence/acquisition-receipt.json'), {
    cacheDirectory: 'C:/cache/snapshots/p/i/v/snap', imageRewriteStats: { total: 45, rewritten: 17 },
  });
  write(path.join(caseDirectory, 'evidence/prepare.json'), {
    sha256: 'a'.repeat(64), cacheManifestSha256: 'd'.repeat(64), viewport: { width: 1920, height: 1454, dpr: 1 }, imageScale: 1,
  });
  write(path.join(caseDirectory, 'evidence/render-info.json'), { inputSha256: 'b'.repeat(64), rendererSha256: 'e'.repeat(64) });
  write(path.join(caseDirectory, 'evidence/headless-capture.json'), {
    browser: { product: 'Chrome/158.0.0.0' },
    readiness: { width: 1920, height: 1454, dpr: 1, ready: true, errors: [], badImages: 0, imageCount: 38, fontsStatus: 'loaded', failedFontFaces: 0 },
    browserZoomVerified: true, colorSpaceVerified: true, comparisonSpace: { verified: true },
    resourceFailures: [], scriptExceptions: [],
  });
  write(path.join(caseDirectory, 'actual/03-t0.metrics.json'), metrics(0, 0.073909, 1.9747));
  write(path.join(caseDirectory, 'actual/05-t4.metrics.json'), metrics(4, 0.0498, 1.9747));
  write(path.join(caseDirectory, 'actual-box/05-t4.metrics.json'), metrics(4, 0.0124, 0.1342));
  write(path.join(caseDirectory, 'evidence/regions-1234abcd.json'), {
    schemaVersion: 1, regions: [{ name: 'actual-box', rect: { x: 1115, y: 1142, w: 115, h: 14 } }],
  });
  write(path.join(caseDirectory, 'evidence/probes-abcd1234.json'), {
    schemaVersion: 1, deltaDirection: 'actual - reference',
    probes: [{
      name: 'box', logical: { x: 5, y: 5, width: 10, height: 10 }, decoration: { x: 3, y: 3, width: 14, height: 14 },
      white: {
        row: { reference: { segments: [[5, 14]], extent: [5, 14] }, actual: { segments: [[6, 15]], extent: [6, 15] }, delta: { start: 1, end: 1, width: 0 } },
        column: { reference: { segments: [[5, 14]], extent: [5, 14] }, actual: { segments: [[5, 14]], extent: [5, 14] }, delta: { start: 0, end: 0, width: 0 } },
      },
      maxEdgeDelta: 55,
    }],
  });

  const result = run(caseDirectory);
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.regions, 1);
  assert.equal(receipt.probes, 1);
  assert.ok(fs.existsSync(receipt.facts));
  assert.ok(fs.existsSync(receipt.tables));
  const facts = JSON.parse(fs.readFileSync(receipt.facts, 'utf8'));
  assert.equal(facts.case.status, 'reviewed');
  assert.equal(facts.metrics.t4.mismatchRatio, 0.0498);
  assert.deepEqual(facts.regions[0].rect, { x: 1115, y: 1142, w: 115, h: 14 });
  assert.equal(facts.regions[0].rectSource, 'regions-1234abcd.json');
  assert.equal(facts.probes[0].summaryFile, 'probes-abcd1234.json');
  assert.ok(facts.missing.includes('actual/04-t8'));
  const tables = fs.readFileSync(receipt.tables, 'utf8');
  assert.match(tables, /不是验收结论/);
  assert.match(tables, /4\.9800%/);
  assert.match(tables, /0\.0124|1\.2400%/);
  assert.match(tables, /actual-box/);
  assert.match(tables, /1115,1142,115×14/);
  assert.match(tables, /actual - reference/);
  assert.match(tables, /\[5, 14\] \/ \[6, 15\] \(\+1\/\+1\)/);
  assert.match(tables, /55/);

  const again = run(caseDirectory);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /拒绝覆盖/);

  const tagged = run(caseDirectory, '--tag', 'second');
  assert.equal(tagged.status, 0, tagged.stderr);
  const taggedReceipt = JSON.parse(tagged.stdout);
  assert.match(taggedReceipt.facts, /report-facts-second\.json$/);
  assert.match(taggedReceipt.tables, /report-tables-second\.md$/);

  const scaffold = run(caseDirectory, '--tag', 'third', '--scaffold');
  assert.equal(scaffold.status, 0, scaffold.stderr);
  const scaffoldReceipt = JSON.parse(scaffold.stdout);
  assert.match(scaffoldReceipt.scaffold, /report-scaffold-third\.md$/);
  const text = fs.readFileSync(scaffoldReceipt.scaffold, 'utf8');
  for (const token of ['报告骨架', '未完成', '待填写', '4.9800%', 'actual-box', '[5, 14]', 'total 45 / rewritten 17', 'C:/cache/snapshots/p/i/v/snap', 'hardGatesVerified=false']) {
    assert.ok(text.includes(token), token);
  }
  assert.equal(text.includes('passed'), false);
  const overwrite = run(caseDirectory, '--tag', 'third', '--scaffold');
  assert.equal(overwrite.status, 1);
  assert.match(overwrite.stderr, /拒绝覆盖/);
  assert.equal(run(caseDirectory, '--tag').status, 1);
  assert.equal(run(caseDirectory, '--unknown').status, 1);
});