const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { freezeTriage, loadTriage, checkLoop, normalizeChangedFile } = require('../../scripts/validation/validation-loop');

const fixture = t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhu-loop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const loop = path.join(root, 'loop');
  const spec = path.join(root, 'triage-spec.json');
  const changed = path.join(root, 'changed-files.json');
  const issue = overrides => ({
    id: 'ISSUE-001', title: '底部阴影缺失', severity: 'P3', attribution: 'conversion',
    classification: 'fixable', evidence: ['case/issues.md#ISSUE-001'], ...overrides
  });
  const write = value => fs.writeFileSync(spec, JSON.stringify(value));
  const writeChanged = files => fs.writeFileSync(changed, JSON.stringify({ files }));
  return { root, loop, spec, changed, issue, write, writeChanged };
};

test('triage freeze validates classifications and refuses overwrite', t => {
  const f = fixture(t);
  f.write({ scope: 'targets: synthetic', issues: [
    f.issue(),
    f.issue({ id: 'ISSUE-002', severity: 'P3', attribution: 'resource', classification: 'excluded',
      exclusionCategory: 'unfixable', reason: 'remote resource 403', evidence: ['case/issues.md#ISSUE-002'] }),
    f.issue({ id: 'ISSUE-003', severity: 'P2', classification: 'needs-decision',
      decision: 'whether the public JSON contract may change' })
  ] });
  const frozen = freezeTriage(f.loop, f.spec);
  assert.equal(frozen.counts.total, 3);
  assert.equal(frozen.counts.fixable, 1);
  assert.equal(frozen.counts.excluded, 1);
  assert.equal(frozen.counts.needsDecision, 1);
  assert.equal(loadTriage(f.loop).triage.issues[1].exclusionCategory, 'unfixable');
  assert.throws(() => freezeTriage(f.loop, f.spec), /TRIAGE_ALREADY_FROZEN/);
});

test('triage freeze enforces exclusion gates and evidence requirements', t => {
  const f = fixture(t);
  const attempt = (name, issues) => {
    f.write({ issues });
    return () => freezeTriage(path.join(f.root, name), f.spec);
  };
  assert.throws(attempt('p1-not-worth', [f.issue({ id: 'ISSUE-010', severity: 'P1',
    classification: 'excluded', exclusionCategory: 'not-worth-fixing', reason: 'cosmetic only' })]),
  /P1_P2_EXCLUSION_REQUIRES_DECISION/);
  assert.throws(attempt('accepted-without-auth', [f.issue({ id: 'ISSUE-011', severity: 'P1',
    classification: 'excluded', exclusionCategory: 'accepted-risk', reason: 'user accepted' })]),
  /ACCEPTED_RISK_AUTHORIZATION_REQUIRED/);
  assert.throws(attempt('duplicate-without-link', [f.issue({ id: 'ISSUE-012', severity: 'P2',
    classification: 'excluded', exclusionCategory: 'duplicate', reason: 'same root cause' })]),
  /DUPLICATE_REFERENCE_REQUIRED/);
  assert.throws(attempt('fixable-renderer', [f.issue({ id: 'ISSUE-013', attribution: 'renderer' })]),
  /FIXABLE_REQUIRES_CONVERSION/);
  assert.throws(attempt('unfixable-conversion', [f.issue({ id: 'ISSUE-014', classification: 'excluded',
    exclusionCategory: 'unfixable', reason: 'unknown conversion cause' })]), /UNFIXABLE_CONVERSION_REQUIRES_DECISION/);
  assert.throws(attempt('missing-evidence', [f.issue({ id: 'ISSUE-015', evidence: [] })]),
  /ISSUE_EVIDENCE_REQUIRED/);
  assert.throws(attempt('stale-exclusion', [f.issue({ id: 'ISSUE-016', exclusionCategory: 'unfixable' })]),
  /EXCLUSION_FIELD_WITHOUT_EXCLUSION/);
  assert.throws(attempt('duplicate-link-on-unfixable', [f.issue({ id: 'ISSUE-017', attribution: 'resource',
    classification: 'excluded', exclusionCategory: 'unfixable', reason: 'remote resource unavailable',
    duplicateOf: 'ISSUE-001' })]), /DUPLICATE_REFERENCE_WITHOUT_DUPLICATE/);
  assert.throws(attempt('authorization-on-unfixable', [f.issue({ id: 'ISSUE-018', attribution: 'resource',
    classification: 'excluded', exclusionCategory: 'unfixable', reason: 'remote resource unavailable',
    userAuthorization: 'not applicable' })]), /AUTHORIZATION_WITHOUT_ACCEPTED_RISK/);
  assert.throws(attempt('decision-missing', [f.issue({ id: 'ISSUE-019', classification: 'needs-decision' })]),
  /DECISION_REQUIRED/);
  assert.throws(attempt('unknown-category', [f.issue({ id: 'ISSUE-022', classification: 'excluded',
    exclusionCategory: 'ignored', reason: 'invalid category' })]), /INVALID_EXCLUSION_CATEGORY/);
});

test('triage freeze accepts explicit accepted-risk and duplicate evidence', t => {
  const f = fixture(t);
  f.write({ issues: [
    f.issue({ id: 'ISSUE-020', severity: 'P1', classification: 'excluded',
      exclusionCategory: 'accepted-risk', reason: 'user accepted this residual risk',
      userAuthorization: '2026-01-01 approved by user' }),
    f.issue({ id: 'ISSUE-021', severity: 'P2', classification: 'excluded',
      exclusionCategory: 'duplicate', reason: 'same root cause as ISSUE-020', duplicateOf: 'ISSUE-020' })
  ] });
  const frozen = freezeTriage(f.loop, f.spec);
  assert.equal(frozen.counts.excluded, 2);
  assert.equal(loadTriage(f.loop).triage.issues[0].userAuthorization, '2026-01-01 approved by user');
});

test('file gate accepts only conversion/style/source code and tests', t => {
  const f = fixture(t);
  f.write({ issues: [f.issue()] });
  freezeTriage(f.loop, f.spec);
  f.writeChanged(['src/core/conversion/a.mts', 'src/core/source/b.mts', 'src/core/style/c.mts',
    'tests/units/a.test.js', 'tests/rules/b.test.ts', 'tests/units/a.test.js',
    'src/extension/platform/verify-vector-assets.mts']);
  const allowed = checkLoop(f.loop, f.changed);
  assert.equal(allowed.ok, true);
  assert.equal(allowed.changedFiles.count, 6);
  assert.deepEqual(allowed.changedFiles.violations, []);

  f.writeChanged(['src/core/conversion/a.mts', 'scripts/validation/validation-loop.js']);
  const blocked = checkLoop(f.loop, f.changed);
  assert.equal(blocked.ok, false);
  assert.match(blocked.errors.join('\n'), /FORBIDDEN_PATH:scripts\/validation\/validation-loop.js/);

  f.writeChanged(['src/extension/background/entry.mts']);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /FORBIDDEN_PATH:src\/extension\/background\/entry\.mts/);
  f.writeChanged(['src/extension/platform/other.mts']);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /FORBIDDEN_PATH:src\/extension\/platform\/other\.mts/);

  f.writeChanged(['src/core/output/json.mts']);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /OUTSIDE_ALLOWLIST:src\/core\/output\/json.mts/);
  f.writeChanged(['package.json']);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /FORBIDDEN_PATH:package\.json/);
  f.writeChanged(['tests/fixtures/frozen.json']);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /FORBIDDEN_PATH:tests\/fixtures\/frozen\.json/);
  f.writeChanged(['tests/browser/async-ui.spec.js', 'docs/output-contract.md']);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /FORBIDDEN_PATH:tests\/browser\/async-ui\.spec\.js/);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /FORBIDDEN_PATH:docs\/output-contract\.md/);
  f.writeChanged(['tests/helpers/dom_fixture.js']);
  assert.match(checkLoop(f.loop, f.changed).errors.join('\n'), /OUTSIDE_ALLOWLIST:tests\/helpers\/dom_fixture\.js/);
});

test('file gate refuses unsafe paths, tampered triage and changes without a fixable issue', t => {
  const f = fixture(t);
  assert.throws(() => normalizeChangedFile('../outside', 0), /INVALID_CHANGED_PATH/);
  assert.throws(() => normalizeChangedFile('/absolute/file', 0), /INVALID_CHANGED_PATH/);
  assert.throws(() => normalizeChangedFile('src/core/conversion/../extension/x', 0), /INVALID_CHANGED_PATH/);
  assert.throws(() => normalizeChangedFile('src/core/conversion/a\nb', 0), /INVALID_CHANGED_PATH/);

  f.write({ issues: [f.issue()] });
  freezeTriage(f.loop, f.spec);
  f.writeChanged([]);
  const empty = checkLoop(f.loop, f.changed);
  assert.equal(empty.ok, true);
  assert.match(empty.warnings.join('\n'), /NO_CHANGED_FILES/);

  fs.appendFileSync(path.join(f.loop, 'triage.json'), ' ');
  f.writeChanged(['src/core/conversion/a.mts']);
  assert.throws(() => checkLoop(f.loop, f.changed), /TRIAGE_CHANGED/);

  const excluded = fixture(t);
  excluded.write({ issues: [excluded.issue({ classification: 'excluded', attribution: 'resource',
    exclusionCategory: 'unfixable', reason: 'remote resource unavailable' })] });
  freezeTriage(excluded.loop, excluded.spec);
  excluded.writeChanged(['tests/units/a.test.js']);
  const noFixable = checkLoop(excluded.loop, excluded.changed);
  assert.equal(noFixable.ok, false);
  assert.match(noFixable.errors.join('\n'), /NO_FIXABLE_ISSUE/);
});

test('loop CLI fails closed on missing arguments', () => {
  const cli = path.resolve(__dirname, '../../scripts/validation/validation-loop.js');
  const result = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /用法/);
});

test('loop CLI prints structured freeze/check results and fails the allowlist gate', t => {
  const f = fixture(t);
  const cli = path.resolve(__dirname, '../../scripts/validation/validation-loop.js');
  f.write({ issues: [f.issue()] });
  const freeze = spawnSync(process.execPath, [cli, 'freeze', f.loop, f.spec], { encoding: 'utf8' });
  assert.equal(freeze.status, 0);
  assert.equal(JSON.parse(freeze.stdout).counts.fixable, 1);
  f.writeChanged(['src/core/conversion/a.mts']);
  const allowed = spawnSync(process.execPath, [cli, 'check', f.loop, f.changed], { encoding: 'utf8' });
  assert.equal(allowed.status, 0);
  assert.equal(JSON.parse(allowed.stdout).ok, true);
  f.writeChanged(['scripts/validation/validation-loop.js']);
  const blocked = spawnSync(process.execPath, [cli, 'check', f.loop, f.changed], { encoding: 'utf8' });
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).ok, false);
  assert.match(blocked.stdout, /FORBIDDEN_PATH/);
});