const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { initBatch, appendEvent, refreshBatch, loadBatch, hash, measureCommand, performanceSummary } = require('../../scripts/validation/validation-batch');
const { runCase } = require('../../scripts/validation/validation-workflow');
const { ALGORITHM_VERSION } = require('../../scripts/validation/validation-pixels');

const fixture = t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '验证 batch-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const batch = path.join(root, 'batch');
  const spec = path.join(root, 'spec.json');
  const targets = ['a', 'b', 'c'].map(imageId => ({ name: imageId === 'a' ? '<script>& {{TARGET_COUNT}}' : imageId,
    url: `https://lanhuapp.com/web/#/item/project/detailDetach?pid=p&image_id=${imageId}` }));
  fs.writeFileSync(spec, JSON.stringify({ selection: { method: 'explicit' }, targets }));
  const makeCase = (imageId, suffix = '') => {
    const directory = path.join(root, imageId + suffix);
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'case.json'), JSON.stringify({ projectId: 'p', imageId, status: 'pending', sourceKind: 'raw-cache-regression',
      inputSource: { identity: { projectId: 'p', imageId, versionId: 'v1', teamId: 'team' } } }));
    fs.writeFileSync(path.join(directory, 'plugin.json'), '{"type":"page","style":{"width":"2px","height":"2px"}}');
    fs.writeFileSync(path.join(directory, 'report.md'), '# synthetic report');
    fs.writeFileSync(path.join(directory, 'issues.md'), 'No assessment yet');
    runCase(directory);
    return directory;
  };
  return { root, batch, spec, targets, makeCase };
};
// These files test orchestration integrity, not PNG decoding or visual acceptance.
const metrics = directory => {
  const dir = path.join(directory, 'actual');
  fs.mkdirSync(dir);
  for (const file of ['01-reference.png', '02-actual.png', '03-t0.diff.png', '05-t4.diff.png']) fs.writeFileSync(path.join(dir, file), file);
  for (const file of ['03-t0.overlay.png', '05-t4.overlay.png']) fs.writeFileSync(path.join(dir, file), 'same overlay');
  for (const [prefix, tolerance] of [['03-t0', 0], ['05-t4', 4]]) {
    fs.writeFileSync(path.join(dir, prefix + '.metrics.json'), JSON.stringify({ algorithmVersion: ALGORITHM_VERSION, tolerance,
      width: 2, height: 2, mismatchRatio: 0.01, meanAbsoluteError: 1,
      referenceSha256: hash(path.join(dir, '01-reference.png')), actualSha256: hash(path.join(dir, '02-actual.png')),
      toolSha256: hash('scripts/validation/validation-pixels.js') }));
  }
};

test('batch freezes exact selection, refuses duplicate/conflicting targets and never overwrites a plan', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const plan = hash(path.join(f.batch, 'plan.json'));
  assert.throws(() => initBatch(f.batch, f.spec), /EEXIST/);
  assert.equal(hash(path.join(f.batch, 'plan.json')), plan);
  fs.writeFileSync(f.spec, JSON.stringify({ selection: { method: 'explicit' }, targets: [f.targets[0], f.targets[0]] }));
  assert.throws(() => initBatch(path.join(f.root, 'duplicate'), f.spec), /DUPLICATE_TARGET/);
  assert.equal(fs.existsSync(path.join(f.root, 'duplicate')), false);
  fs.writeFileSync(f.spec, JSON.stringify({ selection: { method: 'explicit' }, targets: [{ ...f.targets[0], imageId: 'other' }] }));
  assert.throws(() => initBatch(path.join(f.root, 'conflict'), f.spec), /CONFLICT/);
});

test('batch appends events with verified identity and explicit replacement links, preserving history', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const first = f.makeCase('a');
  const replacement = f.makeCase('a', '-2');
  assert.throws(() => appendEvent(f.batch, { projectId: 'p', imageId: 'b', stage: 'prepared', caseDirectory: first }), /IDENTITY_MISMATCH/);
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'prepared', caseDirectory: first });
  assert.throws(() => appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'prepared', caseDirectory: replacement }), /REPLACEMENT/);
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'prepared', caseDirectory: replacement, replacesCaseDirectory: first, reason: 'Explicit new attempt' });
  assert.equal(loadBatch(f.batch).events.length, 2);
  assert.equal(loadBatch(f.batch).events[1].replacesCaseDirectory, first);
  assert.throws(() => appendEvent(f.batch, { projectId: 'p', imageId: 'b', stage: 'prepare', blocked: true }), /REASON/);
});

test('batch renders fixed template, escapes data, keeps every target and separates numeric screening from status', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a'); metrics(directory);
  const before = ['case.json', 'plugin.json', 'report.md', 'issues.md'].map(file => hash(path.join(directory, file)));
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'compared', caseDirectory: directory });
  appendEvent(f.batch, { projectId: 'p', imageId: 'b', stage: 'prepare', blocked: true, reason: 'Resource missing' });
  const result = refreshBatch(f.batch);
  assert.deepEqual(result.counts, { passed: 0, reviewed: 0, failed: 0, pending: 1, blocked: 1, unrecorded: 1, targets: 3, compared: 1, numeric: 1, unattempted: 1, cached: 1 });
  assert.ok(result.linksChecked > 0);
  const html = fs.readFileSync(path.join(f.batch, 'index.html'), 'utf8');
  assert.match(html, /&lt;script&gt;&amp; \{\{TARGET_COUNT\}\}/); // Design text is not reinterpreted as a template.
  assert.doesNotMatch(html, /<script>|CASE_ROW_START|\{\{PAGE_TITLE\}\}/);
  assert.match(html, /%E5|\.\.\/a\/actual\/02-actual.png/);
  assert.equal((html.match(/<tr>/g) || []).length, 4);
  refreshBatch(f.batch);
  assert.deepEqual(['case.json', 'plugin.json', 'report.md', 'issues.md'].map(file => hash(path.join(directory, file))), before);
  fs.appendFileSync(path.join(directory, 'actual/02-actual.png'), 'changed');
  assert.equal(refreshBatch(f.batch).counts.numeric, 0);
});

test('batch refuses tampered progress/plan and protects user-edited generated reports', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  refreshBatch(f.batch);
  fs.appendFileSync(path.join(f.batch, 'report.md'), 'user notes');
  const indexHash = hash(path.join(f.batch, 'index.html'));
  assert.throws(() => refreshBatch(f.batch), /OUTPUT_CHANGED/);
  assert.equal(hash(path.join(f.batch, 'index.html')), indexHash);
  fs.appendFileSync(path.join(f.batch, 'outcomes.jsonl'), '{}\n');
  assert.throws(() => loadBatch(f.batch), /OUTCOMES_CHANGED/);
});

test('missing cases remain blocked in the denominator without searching or reconstructing evidence', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a');
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'prepared', caseDirectory: directory });
  fs.renameSync(directory, directory + '-moved');
  const result = refreshBatch(f.batch);
  assert.equal(result.counts.targets, 3);
  assert.equal(result.counts.blocked, 1);
  assert.equal(fs.existsSync(directory), false);
  assert.match(result.warnings.join('\n'), /ENOENT/);
});

test('timed fixed commands preserve blocked stages and capture failures without shell fallback or automatic retry', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a');
  const request = { projectId: 'p', imageId: 'a', caseDirectory: directory, tool: 'workflow', action: 'summary' };
  const measured = measureCommand(f.batch, request);
  assert.equal(measured.exitCode, 0);
  assert.equal(measured.state.stage, 'reference');
  assert.equal(measured.event.timing.source, 'fixed-command');
  assert.ok(measured.event.timing.durationMs >= 0);
  assert.ok(fs.existsSync(measured.outputArtifact));
  assert.throws(() => measureCommand(f.batch, { ...request, tool: 'powershell' }), /FIXED_COMMAND_REQUIRED/);
  assert.throws(() => measureCommand(f.batch, { ...request, tool: 'screenshot', action: undefined }), /STAGE_NOT_ALLOWED/);
  const failed = measureCommand(f.batch, { ...request, action: 'render' });
  assert.notEqual(failed.exitCode, 0);
  assert.equal(failed.event.blocked, true);
  assert.equal(loadBatch(f.batch).events.length, 2);
  fs.appendFileSync(path.join(directory, 'plugin.json'), ' ');
  const blocked = measureCommand(f.batch, request);
  assert.equal(blocked.exitCode, 0);
  assert.equal(blocked.state.blocked, true);
  assert.equal(blocked.event.blocked, true);
  const perf = refreshBatch(f.batch).performance;
  assert.equal(perf.fixedCommandCount, 3);
  assert.equal(perf.reportRefreshCount, 1);
});

test('performance distinguishes observed intervals, overlapping totals and caller-reported counts', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  assert.throws(() => appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'review', timing: { startedAt: 'unknown', finishedAt: 'unknown' } }), /TIMING/);
  const timing = { startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:02.000Z', toolCalls: 4, retries: 1 };
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'review', timing });
  appendEvent(f.batch, { projectId: 'p', imageId: 'b', stage: 'review', timing });
  appendEvent(f.batch, { projectId: 'p', imageId: 'c', stage: 'prepare' });
  const perf = performanceSummary(loadBatch(f.batch).events);
  assert.equal(perf.observedSpanMs, 2000);
  assert.equal(perf.sumDurationMs, 4000);
  assert.equal(perf.unmeasuredEventCount, 1);
  assert.equal(perf.reportedToolCalls, 8);
  assert.equal(perf.reportedRetries, 2);
  assert.equal(perf.fixedCommandCount, 0);
  assert.equal(performanceSummary([]).observedSpanMs, null);
  assert.throws(() => appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'review', timing: { ...timing, retries: -1 } }), /TIMING_COUNT/);
});

test('plan version and source identity conflicts cannot be hidden by matching case metadata', t => {
  const f = fixture(t);
  const spec = JSON.parse(fs.readFileSync(f.spec));
  spec.targets[0].versionId = 'v2';
  fs.writeFileSync(f.spec, JSON.stringify(spec));
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a');
  assert.throws(() => appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'prepared', caseDirectory: directory }), /VERSIONID_MISMATCH/);
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'case.json')));
  metadata.inputSource.identity.imageId = 'b';
  fs.writeFileSync(path.join(directory, 'case.json'), JSON.stringify(metadata));
  assert.throws(() => appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'prepared', caseDirectory: directory }), /SOURCE_IDENTITY/);
});

const writeCacheManifest = (root, { imageId = 'a', teamId = 'no-team', versionId = 'v1' } = {}) => {
  const directory = path.join(root, 'snapshots', 'p', imageId, versionId, `snap-${teamId}`);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
    sourceKind: 'lanhu-raw-cache',
    identity: { teamId, projectId: 'p', imageId, versionId },
    observedAt: '2026-01-01T00:00:00.000Z', files: [],
  }));
  return directory;
};

test('batch init rejects a planned team id when the cache can only be team-unconfirmed', t => {
  const f = fixture(t);
  const cacheRoot = path.join(f.root, 'cache');
  const specFile = path.join(f.root, 'team-spec.json');
  const base = { ...f.targets[0], versionId: 'v1' };
  const writeSpec = target => fs.writeFileSync(specFile, JSON.stringify({ selection: { method: 'explicit' }, targets: [target] }));
  writeSpec({ ...base, teamId: 'team' });
  // Missing cache cannot prove the team yet; acquisition/prepare performs the real check.
  initBatch(path.join(f.root, 'b0'), specFile, { cacheRoot });
  assert.ok(fs.existsSync(path.join(f.root, 'b0', 'plan.json')));
  // no-team snapshot cannot satisfy an explicit plan team; reject before creating the batch.
  writeCacheManifest(cacheRoot, { imageId: 'a', teamId: 'no-team', versionId: 'v1' });
  assert.throws(() => initBatch(path.join(f.root, 'b1'), specFile, { cacheRoot }), /SPEC_TEAM_UNCONFIRMED_CACHE/);
  assert.equal(fs.existsSync(path.join(f.root, 'b1')), false);
  // Any exact-team snapshot for the same design/version makes the plan team verifiable.
  writeCacheManifest(cacheRoot, { imageId: 'a', teamId: 'team', versionId: 'v1' });
  initBatch(path.join(f.root, 'b2'), specFile, { cacheRoot });
  // A concrete conflicting team is rejected even though it is not "unconfirmed".
  const conflictRoot = path.join(f.root, 'conflict-cache');
  writeCacheManifest(conflictRoot, { imageId: 'a', teamId: 'other', versionId: 'v1' });
  assert.throws(() => initBatch(path.join(f.root, 'b3'), specFile, { cacheRoot: conflictRoot }), /SPEC_TEAM_CONFLICT_CACHE/);
  // Omitting teamId is the supported path for team-unconfirmed caches.
  writeSpec({ ...base, teamId: undefined });
  initBatch(path.join(f.root, 'b4'), specFile, { cacheRoot });
  // A version filter with no matching snapshot is not treated as a conflict.
  const versionRoot = path.join(f.root, 'version-cache');
  writeCacheManifest(versionRoot, { imageId: 'a', teamId: 'no-team', versionId: 'v1' });
  writeSpec({ ...base, teamId: 'team', versionId: 'v2' });
  initBatch(path.join(f.root, 'b5'), specFile, { cacheRoot: versionRoot });
});

test('handoff freezes probe/region summaries and writes a bounded digest', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a'); metrics(directory);
  const evidence = path.join(directory, 'evidence');
  fs.mkdirSync(evidence, { recursive: true });
  const probes = path.join(evidence, 'probes-abcd1234.json');
  const regions = path.join(evidence, 'regions-abcd1234.json');
  fs.writeFileSync(probes, JSON.stringify({ probes: [{ name: 'box', logical: { x: 1, y: 2, width: 3, height: 4 },
    white: { row: { reference: { extent: [1, 3] }, actual: { extent: [2, 3] }, delta: { start: 1, end: 0, width: -1 } },
      column: { reference: { extent: [2, 4] }, actual: { extent: [2, 4] }, delta: { start: 0, end: 0, width: 0 } } }, maxEdgeDelta: 7 }] }));
  fs.writeFileSync(regions, JSON.stringify({ regions: [{ name: 'actual-region', rect: { x: 1, y: 2, w: 3, h: 4 } }] }));
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'compared', caseDirectory: directory });
  const handoff = createHandoff(f.batch, { targets: [{ projectId: 'p', imageId: 'a' }] });
  const manifest = JSON.parse(fs.readFileSync(handoff.manifest, 'utf8'));
  const names = manifest.cases[0].files.map(file => path.basename(file.path));
  assert.ok(names.includes('probes-abcd1234.json'));
  assert.ok(names.includes('regions-abcd1234.json'));
  assert.ok(manifest.digest && fs.existsSync(manifest.digest.path));
  const digest = fs.readFileSync(manifest.digest.path, 'utf8');
  for (const token of ['独立复核摘要', '探针事实', '区域 T4', 'probes-abcd1234.json', 'box', 'maxΔ']) {
    assert.ok(digest.includes(token), token);
  }
  assert.equal(verifyHandoff(f.batch, handoff.handoffId).unchanged, true);
  fs.appendFileSync(manifest.digest.path, 'tampered');
  assert.throws(() => verifyHandoff(f.batch, handoff.handoffId), /IMMUTABLE_ARTIFACT_CHANGED|REVIEW_DIGEST_CHANGED/);
});

test('handoff reports changed probe summaries instead of silently accepting them', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a'); metrics(directory);
  const evidence = path.join(directory, 'evidence');
  fs.mkdirSync(evidence, { recursive: true });
  const probes = path.join(evidence, 'probes-abcd1234.json');
  fs.writeFileSync(probes, JSON.stringify({ probes: [{ name: 'box', logical: { x: 1, y: 2, width: 3, height: 4 }, maxEdgeDelta: 7 }] }));
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'compared', caseDirectory: directory });
  const handoff = createHandoff(f.batch, { targets: [{ projectId: 'p', imageId: 'a' }] });
  assert.equal(verifyHandoff(f.batch, handoff.handoffId).unchanged, true);
  fs.writeFileSync(path.join(evidence, 'probes-11111111.json'), '{}');
  assert.throws(() => verifyHandoff(f.batch, handoff.handoffId), /REVIEW_EVIDENCE_SET_CHANGED/);
  fs.unlinkSync(path.join(evidence, 'probes-11111111.json'));
  fs.appendFileSync(probes, ' ');
  assert.throws(() => verifyHandoff(f.batch, handoff.handoffId), /REVIEW_EVIDENCE_CHANGED/);
});

const { createHandoff, verifyHandoff, archiveReview } = require('../../scripts/validation/validation-review');

test('handoff freezes exact case identity and files; optional gaps remain explicit without claiming visual completion', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a'); metrics(directory);
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'compared', caseDirectory: directory });
  const handoff = createHandoff(f.batch, { targets: [{ projectId: 'p', imageId: 'a', regions: ['whole image', 'header'] }] });
  assert.equal(handoff.caseCount, 1);
  const manifest = JSON.parse(fs.readFileSync(handoff.manifest));
  assert.equal(manifest.cases[0].identity.versionId, 'v1');
  assert.equal(manifest.cases[0].actualImage, path.join(directory, 'actual/02-actual.png'));
  assert.ok(manifest.cases[0].gaps.includes('CSS_SOURCE_EVIDENCE_NOT_PROVIDED'));
  assert.equal(verifyHandoff(f.batch, handoff.handoffId).unchanged, true);
  // Progress on a different target is permitted while this case is frozen.
  appendEvent(f.batch, { projectId: 'p', imageId: 'b', stage: 'prepare', blocked: true, reason: 'No cache' });
  assert.equal(verifyHandoff(f.batch, handoff.handoffId).unchanged, true);
  fs.appendFileSync(path.join(directory, 'report.md'), '\nchanged after handoff');
  assert.throws(() => verifyHandoff(f.batch, handoff.handoffId), /REVIEW_EVIDENCE_CHANGED/);
});

test('handoff rejects missing images, unknown targets, version conflict and newly added evidence', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a');
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'prepared', caseDirectory: directory });
  const request = { targets: [{ projectId: 'p', imageId: 'a' }] };
  assert.throws(() => createHandoff(f.batch, request), /REQUIRED_FILE_MISSING/);
  assert.throws(() => createHandoff(f.batch, { targets: [{ projectId: 'p', imageId: 'unknown' }] }), /UNKNOWN/);
  metrics(directory);
  const handoff = createHandoff(f.batch, request);
  fs.writeFileSync(path.join(directory, 'actual/geometry.json'), '{}');
  assert.throws(() => verifyHandoff(f.batch, handoff.handoffId), /REVIEW_EVIDENCE_ADDED/);
  const plan = JSON.parse(fs.readFileSync(path.join(f.batch, 'plan.json')));
  plan.targets[0].versionId = 'v2';
  fs.writeFileSync(path.join(f.batch, 'plan.json'), JSON.stringify(plan));
  assert.throws(() => createHandoff(f.batch, request), /PLAN_CHANGED/);
});

test('batch locks and immutable archives fail closed without removing another owner lock', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const lock = path.join(f.batch, '.batch.lock');
  fs.writeFileSync(lock, 'another owner');
  assert.throws(() => refreshBatch(f.batch), /EEXIST/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'another owner');
  fs.unlinkSync(lock); // Fixture-owned lock, never production recovery.
  const directory = f.makeCase('a'); metrics(directory);
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'compared', caseDirectory: directory });
  const handoff = createHandoff(f.batch, { targets: [{ projectId: 'p', imageId: 'a' }] });
  fs.appendFileSync(handoff.manifest, ' ');
  assert.throws(() => loadBatch(f.batch), /IMMUTABLE_ARTIFACT_CHANGED/);
});

test('batch and review CLIs execute only the requested synthetic orchestration steps', t => {
  const f = fixture(t);
  const call = (script, ...args) => {
    const result = spawnSync(process.execPath, [`scripts/validation/${script}.js`, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const file = (name, value) => {
    const filename = path.join(f.root, name + '.json');
    fs.writeFileSync(filename, JSON.stringify(value));
    return filename;
  };
  call('validation-batch', 'init', f.batch, f.spec);
  const directory = f.makeCase('a'); metrics(directory);
  call('validation-batch', 'event', f.batch, file('event', { projectId: 'p', imageId: 'a', stage: 'compared', caseDirectory: directory }));
  const request = file('handoff', { targets: [{ projectId: 'p', imageId: 'a' }] });
  const handoff = call('validation-review', 'handoff', f.batch, request);
  assert.equal(call('validation-review', 'verify', f.batch, handoff.handoffId).unchanged, true);
  const outputFile = path.join(f.root, 'original-review.md');
  fs.writeFileSync(outputFile, 'Synthetic orchestration only; visualReviewCompleted=false');
  call('validation-review', 'archive', f.batch, file('archive', { handoffId: handoff.handoffId, runId: 'synthetic-run', outputFile }));
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'case.json')));
  metadata.status = 'failed'; // Simulate human adjudication after archive, not a tool verdict.
  fs.writeFileSync(path.join(directory, 'case.json'), JSON.stringify(metadata));
  const result = call('validation-batch', 'refresh', f.batch);
  assert.equal(result.counts.failed, 1);
  assert.equal(result.counts.numeric, 1);
  const wrong = spawnSync(process.execPath, ['scripts/validation/validation-review.js', 'verify', f.batch, '../escape'], { encoding: 'utf8' });
  assert.equal(wrong.status, 1);
});

test('review output is durably archived once per batch, with no edits or duplicated output in cases', t => {
  const f = fixture(t);
  initBatch(f.batch, f.spec);
  const directory = f.makeCase('a'); metrics(directory);
  appendEvent(f.batch, { projectId: 'p', imageId: 'a', stage: 'compared', caseDirectory: directory });
  const handoff = createHandoff(f.batch, { targets: [{ projectId: 'p', imageId: 'a' }] });
  const outputFile = path.join(f.root, 'host-output.md');
  fs.writeFileSync(outputFile, '# Independent review\r\nvisualReviewCompleted=false; no image capability\r\n');
  const before = hash(path.join(directory, 'case.json'));
  const receipt = archiveReview(f.batch, { handoffId: handoff.handoffId, runId: 'host-run-1', outputFile });
  assert.equal(hash(receipt.output), hash(outputFile));
  assert.equal(receipt.model, null);
  assert.equal(hash(path.join(directory, 'case.json')), before);
  assert.equal(fs.existsSync(path.join(directory, 'evidence/independent-review-host-run-1.md')), false);
  assert.throws(() => archiveReview(f.batch, { handoffId: handoff.handoffId, runId: 'host-run-2', outputFile }), /ALREADY_ARCHIVED/);
  assert.throws(() => verifyHandoff(f.batch, '../escape'), /INVALID_REVIEW_ID/);
});
