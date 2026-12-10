const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const script = path.join(root, 'scripts/validation/validation-review-handoff.js');
const write = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

test('standalone handoff freezes case, prior, source and fix files and verifies them', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-handoff-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const caseDirectory = path.join(directory, 'case');
  const prior = path.join(directory, 'prior');
  const source = path.join(directory, 'source.json');
  write(path.join(caseDirectory, 'case.json'), JSON.stringify({
    url: 'https://lanhuapp.com/web/#/item/project/detailDetach?tid=t&pid=p&project_id=p&image_id=i',
    projectId: 'p', imageId: 'i', sourceKind: 'raw-cache-regression',
    validationRuleVersion: '2026-10-21.1',
    inputSource: { identity: { teamId: 't', projectId: 'p', imageId: 'i', versionId: 'v' } },
  }));
  write(path.join(caseDirectory, 'plugin.json'), '{}');
  write(path.join(caseDirectory, 'render.html'), '<!doctype html>');
  write(path.join(caseDirectory, 'report.md'), '# report');
  write(path.join(caseDirectory, 'issues.md'), '# issues');
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  write(path.join(caseDirectory, 'actual/01-reference.png'), png);
  write(path.join(caseDirectory, 'actual/02-actual.png'), png);
  write(path.join(caseDirectory, 'actual-cards/01-reference.png'), png);
  write(path.join(caseDirectory, 'actual-cards/02-actual.png'), png);
  write(path.join(caseDirectory, 'actual-cards/05-t4.metrics.json'), '{"tolerance":4}');
  write(path.join(caseDirectory, 'evidence/headless-capture.json'), '{"captured":true}');
  write(path.join(caseDirectory, 'evidence/font-check.txt'), 'font check');
  write(path.join(caseDirectory, 'evidence/reviewer-raw-old.md'), 'reviewer output');
  write(path.join(caseDirectory, 'evidence/review-handoff-old.md'), 'old handoff');
  write(path.join(prior, 'report.md'), '# prior report');
  write(path.join(prior, 'issues.md'), '# prior issues');
  write(path.join(prior, 'case.json'), '{}');
  write(path.join(prior, 'actual/01-reference.png'), png);
  write(path.join(prior, 'actual/02-actual.png'), png);
  write(source, '{"source":true}');

  const created = run('handoff', caseDirectory, '--prior', prior,
    '--fix', 'tests/units/validation_handoff.test.js', '--source', source, '--note', 'contract test');
  assert.equal(created.status, 0, created.stderr);
  const receipt = JSON.parse(created.stdout);
  assert.ok(fs.existsSync(receipt.handoff));
  assert.equal(receipt.files.A > 0, true);
  assert.equal(receipt.files.B, 1);
  assert.equal(receipt.files.C, 5);
  assert.equal(receipt.files.D, 1);
  const text = fs.readFileSync(receipt.handoff, 'utf8');
  for (const section of ['## A.', '## B.', '## C.', '## D.']) assert.ok(text.includes(section), section);
  assert.match(text, /规则版本\/覆盖约定：2026-10-21\.1/);
  assert.match(text, /说明：contract test/);
  assert.ok(text.includes('case.json'));
  assert.ok(text.includes('actual-cards/05-t4.metrics.json'));
  assert.ok(text.includes(source.split(path.sep).join('/')));
  assert.ok(!text.includes('reviewer-raw-old.md'));
  assert.ok(!text.includes('review-handoff-old.md'));

  const verified = run('verify', caseDirectory, receipt.handoff);
  assert.equal(verified.status, 0, verified.stderr);
  const state = JSON.parse(verified.stdout);
  assert.equal(state.unchanged, true);
  assert.ok(state.files >= 12);

  fs.appendFileSync(path.join(caseDirectory, 'actual-cards/02-actual.png'), 'changed');
  const changed = run('verify', caseDirectory, receipt.handoff);
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /HANDOFF_FILES_CHANGED/);

  fs.rmSync(path.join(caseDirectory, 'evidence/font-check.txt'));
  const missing = run('verify', caseDirectory, receipt.handoff);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /缺失 1/);

  const wrongCase = run('verify', prior, receipt.handoff);
  assert.equal(wrongCase.status, 1);
  assert.match(wrongCase.stderr, /HANDOFF_CASE_MISMATCH/);
});