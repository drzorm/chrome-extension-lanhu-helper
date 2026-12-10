// Batch orchestration only; measured commands delegate to fixed tools. No new renderer/comparator or acceptance verdict.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { parseDesignUrl, VALIDATION_RULE_VERSION } = require('./validate-json');
const { summarizeCase } = require('./validation-workflow');
const { listCaches } = require('./validation-cache');

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const key = target => `${target.projectId}/${target.imageId}`;
const statuses = ['passed', 'reviewed', 'failed', 'pending', 'blocked', 'unrecorded'];
const exists = file => fs.existsSync(file) && fs.statSync(file).isFile();
const identityOf = directory => {
  const metadata = read(path.join(directory, 'case.json'));
  const acquisition = path.join(directory, 'evidence/acquisition-receipt.json');
  const receipt = exists(acquisition) ? read(acquisition) : null;
  const cached = metadata.inputSource?.identity;
  let urlTeam = null;
  if (metadata.url) {
    if (key(parseDesignUrl(metadata.url)) !== key(metadata)) throw new Error('CASE_URL_IDENTITY_MISMATCH');
    const params = new URLSearchParams(new URL(metadata.url).hash.split('?')[1]);
    urlTeam = params.get('tid') || params.get('teamId');
  }
  if (urlTeam && [cached?.teamId, metadata.teamId].some(team => team != null && team !== urlTeam)) throw new Error('SOURCE_TEAM_CONFLICT');
  for (const source of [cached, receipt?.identity]) {
    for (const field of ['projectId', 'imageId']) {
      if (source?.[field] != null && source[field] !== metadata[field]) throw new Error('SOURCE_IDENTITY_MISMATCH');
    }
  }
  if (metadata.inputSource?.identityMatch?.match === false) throw new Error('SOURCE_IDENTITY_UNCONFIRMED');
  if (cached?.versionId != null && receipt?.identity?.versionId != null && cached.versionId !== receipt.identity.versionId) throw new Error('SOURCE_VERSION_CONFLICT');
  return { projectId: metadata.projectId, imageId: metadata.imageId,
    teamId: cached?.teamId ?? metadata.teamId ?? urlTeam ?? null,
    versionId: cached?.versionId ?? receipt?.identity?.versionId ?? null };
};
const assertIdentity = (target, directory) => {
  const actual = identityOf(directory);
  if (key(actual) !== key(target)) throw new Error('CASE_IDENTITY_MISMATCH');
  for (const field of ['teamId', 'versionId']) {
    if (target[field] != null && actual[field] !== target[field]) throw new Error(`CASE_${field.toUpperCase()}_MISMATCH_OR_UNKNOWN`);
  }
  return actual;
};
const loadBatch = directory => {
  const dir = path.resolve(directory);
  const state = read(path.join(dir, 'batch-state.json'));
  const plan = read(path.join(dir, 'plan.json'));
  if (state.schemaVersion !== 1 || plan.schemaVersion !== 1 || plan.kind !== 'lanhu-validation-batch') throw new Error('UNSUPPORTED_BATCH_SCHEMA');
  if (state.planSha256 !== hash(path.join(dir, 'plan.json'))) throw new Error('PLAN_CHANGED');
  if (state.outcomesSha256 !== hash(path.join(dir, 'outcomes.jsonl'))) throw new Error('OUTCOMES_CHANGED');
  for (const [name, expected] of Object.entries(state.outputs)) {
    if (['report.md', 'index.html'].includes(name)) continue;
    if (!exists(path.join(dir, name)) || hash(path.join(dir, name)) !== expected) throw new Error(`IMMUTABLE_ARTIFACT_CHANGED: ${name}`);
  }
  const source = fs.readFileSync(path.join(dir, 'outcomes.jsonl'), 'utf8');
  if (source && !source.endsWith('\n')) throw new Error('OUTCOMES_INCOMPLETE');
  const events = source.trim() ? source.trimEnd().split('\n').map(line => JSON.parse(line)) : [];
  return { dir, plan, state, events };
};
const locked = (directory, work) => {
  const file = path.join(path.resolve(directory), '.batch.lock');
  const fd = fs.openSync(file, 'wx');
  try { return work(loadBatch(directory)); }
  finally { fs.closeSync(fd); fs.unlinkSync(file); }
};
const saveState = batch => fs.writeFileSync(path.join(batch.dir, 'batch-state.json'), json(batch.state));
const writeArtifact = (batch, name, content) => {
  const file = path.join(batch.dir, name);
  if (fs.existsSync(file) && (!batch.state.outputs[name] || batch.state.outputs[name] !== hash(file))) throw new Error(`OUTPUT_CHANGED_OR_UNOWNED: ${name}`);
  fs.writeFileSync(file, content, { flag: fs.existsSync(file) ? 'w' : 'wx' });
  batch.state.outputs[name] = hash(file);
};
const assertCacheTeamPreflight = (targets, cacheRoot) => {
  // A team-unconfirmed cache (no-team) cannot satisfy an explicit plan teamId: the
  // batch identity gate compares the cached team, not the later --confirm-team value.
  // Reject before creating the batch so the spec can omit teamId and confirm at prepare.
  for (const target of targets) {
    let candidates;
    try { candidates = listCaches(target.url, cacheRoot); }
    catch (error) { throw new Error(`CACHE_PREFLIGHT_FAILED: ${key(target)}: ${error.message}`); }
    const versioned = target.versionId ? candidates.filter(candidate => candidate.identity?.versionId === target.versionId) : candidates;
    if (!versioned.length || target.teamId == null) continue;
    if (versioned.some(candidate => candidate.identity?.teamId === target.teamId)) continue;
    const unconfirmed = versioned.every(candidate => candidate.identity?.teamId == null
      || candidate.identity.teamId === 'no-team');
    if (unconfirmed) throw new Error(`SPEC_TEAM_UNCONFIRMED_CACHE: ${key(target)} 的缓存清单为 no-team/team-unconfirmed；请省略计划 teamId，并在 prepare 中使用 --confirm-team <已核验teamId>`);
    throw new Error(`SPEC_TEAM_CONFLICT_CACHE: ${key(target)} 的缓存团队与计划 teamId 不一致`);
  }
};
const initBatch = (directory, specification, options = {}) => {
  const specFile = path.resolve(specification);
  const specBytes = fs.readFileSync(specFile);
  const spec = JSON.parse(specBytes.toString('utf8'));
  const specSha256 = createHash('sha256').update(specBytes).digest('hex');
  if (!Array.isArray(spec.targets) || !spec.targets.length || !['explicit', 'default', 'manifest-all', 'random'].includes(spec.selection?.method)) throw new Error('INVALID_SELECTION');
  if (spec.selection.method === 'random' && (!Number.isSafeInteger(spec.selection.seed) || !spec.selection.powershellVersion)) throw new Error('RANDOM_EVIDENCE_MISSING');
  const seen = new Set();
  const targets = spec.targets.map(target => {
    if (typeof target.name !== 'string' || !target.name.trim()) throw new Error('TARGET_NAME_MISSING');
    for (const field of ['versionId', 'teamId']) {
      if (target[field] != null && (typeof target[field] !== 'string' || !/^[a-zA-Z0-9-]+$/.test(target[field]))) throw new Error('INVALID_TARGET_ID');
    }
    const design = parseDesignUrl(target.url);
    if (!/^#\/item\/project\/detail(?:Detach)?\?/.test(new URL(target.url).hash)) throw new Error('DETAIL_URL_REQUIRED');
    const params = new URLSearchParams(new URL(target.url).hash.split('?')[1]);
    if (params.get('pid') && params.get('project_id') && params.get('pid') !== params.get('project_id')) throw new Error('PROJECT_ID_CONFLICT');
    const team = params.get('tid') || params.get('teamId');
    if (team && target.teamId && team !== target.teamId) throw new Error('TEAM_ID_CONFLICT');
    for (const field of ['projectId', 'imageId']) if (target[field] != null && target[field] !== design[field]) throw new Error('TARGET_IDENTITY_CONFLICT');
    if (seen.has(key(design))) throw new Error('DUPLICATE_TARGET');
    seen.add(key(design));
    return { name: target.name, ...design, teamId: target.teamId ?? team ?? null, versionId: target.versionId ?? null };
  });
  assertCacheTeamPreflight(targets, options.cacheRoot);
  const dir = path.resolve(directory);
  // Reject even an empty existing directory. Partial initialization is preserved for diagnosis.
  fs.mkdirSync(dir);
  const plan = { schemaVersion: 1, kind: 'lanhu-validation-batch', createdAt: new Date().toISOString(),
    validationRuleVersion: VALIDATION_RULE_VERSION, selection: spec.selection,
    source: { path: specFile, sha256: specSha256 }, targets };
  fs.writeFileSync(path.join(dir, 'plan.json'), json(plan), { flag: 'wx' });
  fs.writeFileSync(path.join(dir, 'outcomes.jsonl'), '', { flag: 'wx' });
  fs.writeFileSync(path.join(dir, 'batch-state.json'), json({ schemaVersion: 1,
    planSha256: hash(path.join(dir, 'plan.json')), outcomesSha256: hash(path.join(dir, 'outcomes.jsonl')), outputs: {} }), { flag: 'wx' });
  return { directory: dir, targetCount: targets.length };
};
const normalizeTiming = timing => {
  if (timing == null) return null;
  const start = Date.parse(timing.startedAt), finish = Date.parse(timing.finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start
    || !/Z$/.test(timing.startedAt) || !/Z$/.test(timing.finishedAt)) throw new Error('INVALID_TIMING_INTERVAL');
  for (const field of ['toolCalls', 'retries']) {
    if (timing[field] != null && (!Number.isSafeInteger(timing[field]) || timing[field] < 0)) throw new Error('INVALID_TIMING_COUNT');
  }
  return { source: 'caller-recorded', startedAt: timing.startedAt, finishedAt: timing.finishedAt,
    durationMs: finish - start, toolCalls: timing.toolCalls ?? null, retries: timing.retries ?? null };
};
const performanceSummary = (events, refreshCount = 0) => {
  const timed = events.filter(event => event.timing);
  const starts = timed.map(event => Date.parse(event.timing.startedAt));
  const finishes = timed.map(event => Date.parse(event.timing.finishedAt));
  return { timedEventCount: timed.length, unmeasuredEventCount: events.length - timed.length,
    observedSpanMs: timed.length ? Math.max(...finishes) - Math.min(...starts) : null,
    sumDurationMs: timed.length ? timed.reduce((sum, event) => sum + event.timing.durationMs, 0) : null,
    fixedCommandCount: timed.filter(event => event.timing.source === 'fixed-command').length,
    reportedToolCalls: timed.filter(event => event.timing.toolCalls != null).reduce((sum, event) => sum + event.timing.toolCalls, 0),
    reportedRetries: timed.filter(event => event.timing.retries != null).reduce((sum, event) => sum + event.timing.retries, 0),
    reportRefreshCount: refreshCount,
    stages: timed.map(event => ({ sequence: event.sequence, stage: event.stage, ...event.timing })),
    limitation: 'observedSpanMs 仅覆盖已记录区间，sumDurationMs 可重叠，均不是完整会话墙钟耗时。调用方计数是报告值；未记录不代表0，截图/子进程内部调用未逐项计数。' };
};
const recordEvent = (batch, input, measuredTiming = null) => {
  const timing = measuredTiming ?? normalizeTiming(input.timing);
  const target = batch.plan.targets.find(item => key(item) === key(input));
  if (!target || typeof input.stage !== 'string' || !/^[a-z][a-z0-9-]*$/.test(input.stage)) throw new Error('INVALID_EVENT_TARGET_OR_STAGE');
  if (input.blocked != null && typeof input.blocked !== 'boolean') throw new Error('INVALID_BLOCKED_FLAG');
  if (input.blocked && (typeof input.reason !== 'string' || !input.reason.trim())) throw new Error('BLOCK_REASON_REQUIRED');
  const previous = batch.events.filter(item => key(item) === key(target) && item.caseDirectory).at(-1);
  const caseDirectory = input.caseDirectory ? path.resolve(input.caseDirectory) : previous?.caseDirectory ?? null;
  if (caseDirectory) assertIdentity(target, caseDirectory);
  if (previous && caseDirectory !== previous.caseDirectory
    && (path.resolve(input.replacesCaseDirectory || '.') !== previous.caseDirectory || !input.reason?.trim())) throw new Error('CASE_REPLACEMENT_REQUIRES_EXPLICIT_LINK');
  const event = { schemaVersion: 1, sequence: batch.events.length + 1, recordedAt: new Date().toISOString(),
    projectId: target.projectId, imageId: target.imageId, stage: input.stage, caseDirectory,
    replacesCaseDirectory: previous && caseDirectory !== previous.caseDirectory ? previous.caseDirectory : null,
    blocked: input.blocked ?? false, reason: input.reason ?? null, timing };
  fs.appendFileSync(path.join(batch.dir, 'outcomes.jsonl'), JSON.stringify(event) + '\n');
  batch.state.outcomesSha256 = hash(path.join(batch.dir, 'outcomes.jsonl'));
  saveState(batch);
  return event;
};
const appendEvent = (directory, input) => locked(directory, batch => recordEvent(batch, input));
const measureCommand = (directory, request) => locked(directory, batch => {
  const target = batch.plan.targets.find(target => key(target) === key(request));
  if (!target || !request.caseDirectory) throw new Error('INVALID_MEASURE_TARGET');
  const caseDirectory = path.resolve(request.caseDirectory);
  assertIdentity(target, caseDirectory);
  const previous = batch.events.filter(event => key(event) === key(target) && event.caseDirectory).at(-1);
  if (previous && previous.caseDirectory !== caseDirectory) throw new Error('MEASURE_CASE_NOT_CURRENT');
  const args = request.args ?? [];
  if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string')) throw new Error('INVALID_COMMAND_ARGS');
  let tool, argv;
  if (request.tool === 'workflow' && ['run', 'summary', 'status', 'render', 'compare', 'results'].includes(request.action)) {
    if (args.some(arg => arg !== '--summary' && !(request.action === 'compare' && /^(actual(?:-[a-zA-Z0-9-]+)?|dds-vs-design)$/.test(arg)))) throw new Error('INVALID_COMMAND_ARGS');
    tool = 'validation-workflow.js'; argv = [request.action, caseDirectory, ...args];
  } else if (request.tool === 'screenshot' && request.action == null) {
    if (!summarizeCase(caseDirectory).allowedActions.includes('screenshot')) throw new Error('SCREENSHOT_STAGE_NOT_ALLOWED');
    tool = 'validation-screenshot.js'; argv = [caseDirectory, ...args];
  } else throw new Error('FIXED_COMMAND_REQUIRED');
  const startedAt = new Date().toISOString(), started = performance.now();
  const result = spawnSync(process.execPath, [path.join(__dirname, tool), ...argv], {
    encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024,
  });
  const timing = { source: 'fixed-command', startedAt, finishedAt: new Date().toISOString(),
    durationMs: performance.now() - started, toolCalls: null, retries: null };
  let state = null;
  if (request.tool === 'workflow' && result.status === 0 && request.action !== 'results') {
    try {
      const parsed = JSON.parse(result.stdout);
      if (typeof parsed.stage !== 'string' || typeof parsed.blocked !== 'boolean'
        || !Array.isArray(parsed.reasonCodes) || !Array.isArray(parsed.allowedActions)) throw new Error('COMMAND_STATE_UNAVAILABLE');
      state = { stage: parsed.stage, blocked: parsed.blocked, reasonCodes: parsed.reasonCodes, allowedActions: parsed.allowedActions };
    } catch { /* Keep raw output; absent structured state blocks further orchestration. */ }
  }
  const outputName = `evidence/tool-output-${randomUUID()}.json`;
  fs.mkdirSync(path.join(batch.dir, 'evidence'), { recursive: true });
  writeArtifact(batch, outputName, json({ tool, argv, exitCode: result.status,
    error: result.error?.message ?? null, stdout: result.stdout ?? '', stderr: result.stderr ?? '', timing }));
  const missingState = request.tool === 'workflow' && request.action !== 'results' && !state;
  const blocked = result.status !== 0 || Boolean(result.error) || missingState || state?.blocked === true;
  const event = recordEvent(batch, { projectId: target.projectId, imageId: target.imageId, caseDirectory,
    stage: request.tool === 'workflow' ? `workflow-${request.action}` : 'screenshot', blocked,
    reason: blocked ? result.error?.message || (result.stderr || '').trim() || state?.reasonCodes?.join(',') || (missingState ? 'COMMAND_STATE_UNAVAILABLE' : 'COMMAND_FAILED') : null }, timing);
  return { event, blocked, exitCode: result.status, state, outputArtifact: path.join(batch.dir, outputName),
    stdoutTail: (result.stdout || '').slice(-4000), stderrTail: (result.stderr || '').slice(-4000) };
});
const rowsFor = (batch, selectedKeys = null) => batch.plan.targets.filter(target => !selectedKeys || selectedKeys.has(key(target))).map(target => {
  const events = batch.events.filter(item => key(item) === key(target));
  const latest = events.at(-1);
  const dir = events.filter(item => item.caseDirectory).at(-1)?.caseDirectory;
  let summary = null, error = null;
  if (dir) {
    try { assertIdentity(target, dir); summary = summarizeCase(dir); }
    catch (failure) { error = failure.message; }
  }
  const group = summary?.groups.find(item => item.name === 'actual');
  const compared = !summary?.blocked && group?.t0.current === true && group?.t4.current === true;
  const status = error ? 'blocked' : summary ? (statuses.includes(summary.recordedStatus) ? summary.recordedStatus : 'unrecorded') : latest?.blocked ? 'blocked' : 'unrecorded';
  return { target, directory: dir ?? null, attempted: events.length > 0, status, summary,
    compared, numeric: compared && group.pixelConditionsMet, metrics: compared ? group.t4.metrics : null,
    warnings: [error, latest?.blocked ? latest.reason : null, ...(summary?.warnings ?? []), summary?.blocked ? summary.next : null].filter(Boolean) };
});
const relativeUrl = (dir, file) => path.relative(dir, file).split(path.sep).map(encodeURIComponent).join('/');
const refreshBatch = directory => locked(directory, batch => {
  const rows = rowsFor(batch);
  const counts = Object.fromEntries(statuses.map(status => [status, rows.filter(row => row.status === status).length]));
  Object.assign(counts, { targets: rows.length, compared: rows.filter(row => row.compared).length,
    numeric: rows.filter(row => row.numeric).length, unattempted: rows.filter(row => !row.attempted).length,
    cached: rows.filter(row => row.summary?.sourceKind === 'raw-cache-regression').length });
  const links = [];
  const link = (file, label) => {
    if (!exists(file)) return `${escape(label)}：未生成`;
    links.push(file);
    return `<a href="${escape(relativeUrl(batch.dir, file))}" target="_blank" rel="noopener">${escape(label)}</a>`;
  };
  const rowValues = rows.map((row, i) => {
    const file = name => row.directory ? path.join(row.directory, name) : '';
    const image = file('actual/02-actual.png');
    const previewTarget = exists(file('render.html')) ? file('render.html') : image;
    let preview = '暂无渲染截图';
    if (exists(image)) {
      links.push(image, previewTarget);
      preview = `<a href="${escape(relativeUrl(batch.dir, previewTarget))}" target="_blank" rel="noopener"><img src="${escape(relativeUrl(batch.dir, image))}" alt="${escape(row.target.name)} 实际渲染截图" loading="lazy" decoding="async"></a>`;
    }
    return { SEQ: i + 1, PREVIEW_HTML: preview, CASE_NAME: row.target.name,
      CASE_DATE: row.summary ? read(file('case.json')).createdAt ?? '未知' : '未尝试/未知', IMAGE_ID: key(row.target),
      STATUS_CLASS: row.status, STATUS_TEXT: row.status,
      T4_TEXT: row.metrics ? `${(row.metrics.mismatchRatio * 100).toFixed(4)}%` : '未完成/未知',
      MAE_TEXT: row.metrics ? row.metrics.meanAbsoluteError : '未完成/未知',
      NUMERIC_CLASS: row.compared ? row.numeric ? 'ok' : 'bad' : '', NUMERIC_TEXT: row.compared ? row.numeric ? '数值达标' : '未达标' : '未完成',
      CASE_LINKS_HTML: row.directory ? ['results.html', 'render.html', 'report.md', 'issues.md'].map(name => link(file(name), name)).join(' ') : '未建立案例' };
  });
  const rule = '当前固定像素筛选 T4 <10% 且 RGB MAE ≤4；仅统计完整且当前的 T0/T4，适用规则及人工覆盖仍须核验';
  const performanceReport = performanceSummary(batch.events, (batch.state.refreshCount ?? 0) + 1);
  const report = '# 验证批次事实汇总\n\n自动生成的导航快照；不自动判级，不代替逐稿报告和独立复核。\n\n'
    + `规则版本：${batch.plan.validationRuleVersion}；当前工具规则：${VALIDATION_RULE_VERSION}。\n\n`
    + '```json\n' + JSON.stringify(counts, null, 2) + '\n```\n\n'
    + '## 执行性能记录（不代表验收）\n\n```json\n' + JSON.stringify(performanceReport, null, 2) + '\n```\n\n'
    + rows.map((row, i) => `## ${i + 1}. ${row.target.name.replace(/[\r\n]/g, ' ')}\n\n身份：${key(row.target)}；记录状态：${row.status}；来源：${row.summary?.sourceKind ?? '未知'}。\n\n案例：${row.directory ?? '未建立'}\n\n${row.metrics ? `T4：${row.metrics.mismatchRatio}；MAE：${row.metrics.meanAbsoluteError}` : '主比较：未完成/证据不可用'}\n\n警告：${row.warnings.join('；') || '无工具警告，不代表人工验收完成'}\n`).join('\n');
  const template = fs.readFileSync(path.join(__dirname, '../../validation/batch-index.template.html'), 'utf8');
  const block = /<!-- CASE_ROW_START -->([\s\S]*?)<!-- CASE_ROW_END -->/;
  if (!block.test(template)) throw new Error('INVALID_BATCH_TEMPLATE');
  const fill = (source, values) => source.replace(/\{\{([A-Z_0-9]+)\}\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`UNKNOWN_TEMPLATE_FIELD: ${name}`);
    return name.endsWith('_HTML') ? values[name] : escape(values[name]);
  });
  const globals = { PAGE_TITLE: '蓝湖验证批次', BATCH_NAME: path.basename(batch.dir), CASE_DATES: '见逐稿记录',
    SCOPE_TEXT: `选择方式：${batch.plan.selection.method}；按冻结计划顺序保留全部目标；状态为案例原记录，不代表工具背书`,
    REPORT_ENTRY_HTML: '<a href="report.md" target="_blank" rel="noopener">批次报告</a>'
      + (exists(path.join(batch.dir, 'notes.md')) ? link(path.join(batch.dir, 'notes.md'), '批次补充') : ''),
    PLAN_ENTRY_HTML: link(path.join(batch.dir, 'plan.json'), '冻结计划'),
    TARGET_COUNT: counts.targets, NUMERIC_PASS_COUNT: counts.numeric, PASSED_COUNT: counts.passed,
    REVIEWED_COUNT: counts.reviewed, FAILED_COUNT: counts.failed, COMPARED_COUNT: counts.compared,
    PENDING_COUNT: counts.pending, BLOCKED_COUNT: counts.blocked, UNRECORDED_COUNT: counts.unrecorded,
    UNATTEMPTED_COUNT: counts.unattempted, RULE_TEXT: rule, SOURCE_TEXT: '本批 plan.json、outcomes.jsonl 与明确关联的当前案例；未扫描其它批次' };
  const rowHtml = rowValues.map(values => fill(template.match(block)[1], values)).join('');
  // Render trusted template sections separately; design text is never reinterpreted as template syntax.
  const parts = template.split(block);
  if (parts.length !== 3) throw new Error('INVALID_BATCH_TEMPLATE');
  const output = fill(parts[0], globals) + rowHtml + fill(parts[2], globals);
  for (const name of ['report.md', 'index.html']) {
    const file = path.join(batch.dir, name);
    if (fs.existsSync(file) && batch.state.outputs[name] !== hash(file)) throw new Error(`OUTPUT_CHANGED_OR_UNOWNED: ${name}`);
  }
  if (links.some(file => !exists(file))) throw new Error('LINK_DISAPPEARED');
  writeArtifact(batch, 'report.md', report);
  writeArtifact(batch, 'index.html', output);
  links.push(path.join(batch.dir, 'report.md'));
  if (links.some(file => !exists(file))) throw new Error('LINK_DISAPPEARED');
  batch.state.refreshCount = performanceReport.reportRefreshCount;
  saveState(batch);
  return { directory: batch.dir, counts, performance: performanceReport, linksChecked: links.length, uniqueLinksChecked: new Set(links).size,
    warnings: rows.flatMap(row => row.warnings.map(warning => `${key(row.target)}: ${warning}`)) };
});

if (require.main === module) {
  try {
    const [command, directory, file, ...extra] = process.argv.slice(2);
    if (!directory || extra.length || !['init', 'event', 'refresh', 'measure'].includes(command) || (command === 'refresh' ? file : !file)) throw new Error('用法：node scripts/validation/validation-batch.js <init|event|refresh|measure> <批次目录> [输入JSON文件]');
    const result = command === 'init' ? initBatch(directory, file) : command === 'event' ? appendEvent(directory, read(file)) : command === 'measure' ? measureCommand(directory, read(file)) : refreshBatch(directory);
    console.log(json(result));
    if (command === 'measure' && result.exitCode !== 0) process.exitCode = result.exitCode > 0 && result.exitCode <= 255 ? result.exitCode : 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { hash, read, json, exists, key, identityOf, assertIdentity, assertCacheTeamPreflight, loadBatch, locked, saveState, writeArtifact, rowsFor, initBatch, appendEvent, refreshBatch, measureCommand, performanceSummary };
