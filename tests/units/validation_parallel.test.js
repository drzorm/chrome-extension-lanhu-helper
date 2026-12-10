const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const handoffScript = path.join(root, 'scripts/validation/validation-review-handoff.js');
const parallelScript = path.join(root, 'scripts/validation/validation-parallel.js');
const write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};
const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });

test('parallel plan verifies the freeze and changes guidance around review states', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-parallel-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const caseDirectory = path.join(directory, 'case');
  write(path.join(caseDirectory, 'case.json'), {
    projectId: 'p', imageId: 'i', sourceKind: 'raw-cache-regression', validationRuleVersion: '2026-10-21.1',
    inputSource: { identity: { teamId: 't', versionId: 'v' } },
  });
  write(path.join(caseDirectory, 'plugin.json'), '{}');
  write(path.join(caseDirectory, 'render.html'), '<!doctype html>');
  write(path.join(caseDirectory, 'report.md'), '# report');
  write(path.join(caseDirectory, 'issues.md'), '# issues');
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  write(path.join(caseDirectory, 'actual/01-reference.png'), png);
  write(path.join(caseDirectory, 'actual/02-actual.png'), png);
  write(path.join(caseDirectory, 'actual-cards/01-reference.png'), png);
  write(path.join(caseDirectory, 'actual-cards/02-actual.png'), png);
  write(path.join(caseDirectory, 'actual-cards/05-t4.metrics.json'), '{}');

  const fresh = run(parallelScript, 'plan', caseDirectory);
  assert.equal(fresh.status, 0, fresh.stderr);
  const freshPlan = JSON.parse(fresh.stdout);
  assert.equal(freshPlan.status, 'prepare-review');
  assert.ok(freshPlan.allowed.some(item => item.includes('冻结清单')));

  const created = run(handoffScript, 'handoff', caseDirectory);
  assert.equal(created.status, 0, created.stderr);
  const receipt = JSON.parse(created.stdout);
  const inFlight = run(parallelScript, 'plan', caseDirectory);
  assert.equal(inFlight.status, 0, inFlight.stderr);
  const inFlightPlan = JSON.parse(inFlight.stdout);
  assert.equal(inFlightPlan.status, 'review-in-flight');
  assert.equal(inFlightPlan.handoff.valid, true);
  assert.ok(inFlightPlan.allowed.some(item => item.includes('其它案例')));
  assert.ok(inFlightPlan.forbidden.some(item => item.includes('冻结案例')));

  const frozen = path.join(caseDirectory, 'actual-cards/02-actual.png');
  const original = fs.readFileSync(frozen);
  fs.appendFileSync(frozen, 'changed');
  const blocked = run(parallelScript, 'plan', caseDirectory);
  assert.equal(blocked.status, 1);
  const blockedPlan = JSON.parse(blocked.stdout);
  assert.equal(blockedPlan.status, 'blocked');
  assert.match(blockedPlan.handoff.error, /HANDOFF_FILES_CHANGED/);
  fs.writeFileSync(frozen, original);

  write(path.join(caseDirectory, 'evidence/reviewer-raw-run.md'), 'raw review');
  const awaiting = run(parallelScript, 'plan', caseDirectory);
  assert.equal(awaiting.status, 0, awaiting.stderr);
  const awaitingPlan = JSON.parse(awaiting.stdout);
  assert.equal(awaitingPlan.status, 'awaiting-archive');
  assert.ok(awaitingPlan.allowed.some(item => item.includes('归档')));

  write(path.join(caseDirectory, 'evidence/independent-review-run.md'), 'archived review');
  const handoffSha = require('node:crypto').createHash('sha256').update(fs.readFileSync(receipt.handoff)).digest('hex');
  write(path.join(caseDirectory, 'evidence/review-archive-run.json'), {
    handoff: { sha256: handoffSha },
    archive: { path: 'evidence/independent-review-run.md' },
  });
  const complete = run(parallelScript, 'plan', caseDirectory);
  assert.equal(complete.status, 0, complete.stderr);
  const completePlan = JSON.parse(complete.stdout);
  assert.equal(completePlan.status, 'review-complete');
  assert.ok(completePlan.allowed.some(item => item.includes('更新 case/report/issues')));

  fs.appendFileSync(path.join(caseDirectory, 'report.md'), '\npost-archive update');
  const afterEdit = run(parallelScript, 'plan', caseDirectory);
  assert.equal(afterEdit.status, 0, afterEdit.stderr);
  const afterPlan = JSON.parse(afterEdit.stdout);
  assert.equal(afterPlan.status, 'review-complete');
  assert.equal(afterPlan.handoff.valid, false);
  assert.equal(afterPlan.handoff.postArchiveChanged, true);
});