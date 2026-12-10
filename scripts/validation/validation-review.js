// Immutable review handoffs and one durable batch-level copy of reviewer output. No acceptance decisions.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { summarizeCase } = require('./validation-workflow');
const { collectFacts, renderTables } = require('./validation-facts');
const { hash, read, json, exists, key, assertIdentity, locked, saveState, writeArtifact, rowsFor } = require('./validation-batch');
const isDirectory = file => fs.existsSync(file) && fs.statSync(file).isDirectory();

const manifestName = id => {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/.test(id)) throw new Error('INVALID_REVIEW_ID');
  return `review-manifest-${id}.json`;
};
const writeNew = (batch, name, content) => {
  if (fs.existsSync(path.join(batch.dir, name))) throw new Error(`REVIEW_ARTIFACT_EXISTS: ${name}`);
  writeArtifact(batch, name, content);
};
const facts = summary => JSON.stringify([summary.stage, summary.reasonCodes, summary.inputValid,
  summary.renderCurrent, summary.capture, summary.groups, summary.evidence]);
const verifyInBatch = (batch, handoffId) => {
  const name = manifestName(handoffId);
  const file = path.join(batch.dir, name);
  if (!exists(file) || batch.state.outputs[name] !== hash(file)) throw new Error('REVIEW_MANIFEST_CHANGED');
  const manifest = read(file);
  if (manifest.planSha256 !== batch.state.planSha256) throw new Error('REVIEW_PLAN_CHANGED');
  if (!manifest.digest || !exists(manifest.digest.path) || hash(manifest.digest.path) !== manifest.digest.sha256) {
    if (manifest.schemaVersion >= 2 || manifest.digest) throw new Error('REVIEW_DIGEST_CHANGED');
  }
  for (const item of manifest.cases) {
    const target = batch.plan.targets.find(target => key(target) === key(item.identity));
    const current = batch.events.filter(event => key(event) === key(item.identity) && event.caseDirectory).at(-1);
    if (!target || current?.caseDirectory !== item.directory) throw new Error('REVIEW_CASE_REPLACED');
    assertIdentity(target, item.directory);
    for (const absent of item.absentFiles) if (fs.existsSync(absent)) throw new Error(`REVIEW_EVIDENCE_ADDED: ${absent}`);
    for (const snapshot of item.files) {
      if (!exists(snapshot.path) || hash(snapshot.path) !== snapshot.sha256) throw new Error(`REVIEW_EVIDENCE_CHANGED: ${snapshot.path}`);
    }
    if (Array.isArray(item.summaries)) {
      const evidenceDirectory = path.join(item.directory, 'evidence');
      const currentSummaries = fs.existsSync(evidenceDirectory)
        ? fs.readdirSync(evidenceDirectory).filter(name => /^(?:probes|regions)-[0-9a-f]{8}\.json$/.test(name)).sort()
        : [];
      if (currentSummaries.join('\n') !== item.summaries.slice().sort().join('\n')) throw new Error('REVIEW_EVIDENCE_SET_CHANGED');
    }
    if (facts(summarizeCase(item.directory)) !== facts(item.summary)) throw new Error('REVIEW_EVIDENCE_SET_CHANGED');
  }
  return manifest;
};
const createHandoff = (directory, request) => locked(directory, batch => {
  if (!Array.isArray(request.targets) || !request.targets.length) throw new Error('REVIEW_TARGETS_REQUIRED');
  const rows = rowsFor(batch, new Set(request.targets.map(key)));
  const seen = new Set();
  const cases = request.targets.map(selected => {
    const row = rows.find(row => key(row.target) === key(selected));
    if (!row || seen.has(key(selected))) throw new Error('REVIEW_TARGET_UNKNOWN_OR_DUPLICATE');
    seen.add(key(selected));
    if (!row.summary || !row.directory) throw new Error('REVIEW_CASE_UNAVAILABLE');
    const summary = row.summary;
    if (summary.blocked) throw new Error(`REVIEW_EVIDENCE_BLOCKED: ${summary.reasonCodes.join(',')}`);
    const required = ['case.json', 'plugin.json', 'report.md', 'issues.md', 'actual/01-reference.png', 'actual/02-actual.png'];
    for (const name of required) if (!exists(path.join(row.directory, name))) throw new Error(`REVIEW_REQUIRED_FILE_MISSING: ${name}`);
    const sourceFiles = selected.sourceFiles ?? [];
    const regions = selected.regions ?? [];
    const acceptedLimits = selected.acceptedLimits ?? [];
    for (const value of [sourceFiles, regions, acceptedLimits]) {
      if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !item.trim())) throw new Error('INVALID_REVIEW_SCOPE');
    }
    if (sourceFiles.some(file => !path.isAbsolute(file) || !exists(file))) throw new Error('REVIEW_SOURCE_FILE_UNAVAILABLE');
    const evidence = path.join(row.directory, 'evidence');
    const summaries = isDirectory(evidence)
      ? fs.readdirSync(evidence).filter(name => /^(?:probes|regions)-[0-9a-f]{8}\.json$/.test(name)).map(name => path.join(evidence, name))
      : [];
    const files = [...new Set([...required.map(name => path.join(row.directory, name)),
      ...Object.values(summary.evidence).filter(Boolean),
      ...summary.groups.flatMap(group => group.files.map(file => path.join(group.directory, file))), ...sourceFiles, ...summaries])];
    const actual = assertIdentity(row.target, row.directory);
    return { identity: actual, name: row.target.name, directory: row.directory,
      referenceImage: path.join(row.directory, 'actual/01-reference.png'), actualImage: path.join(row.directory, 'actual/02-actual.png'),
      regions, acceptedLimits, sourceFiles, summary, summaries: summaries.map(file => path.basename(file)),
      gaps: [!row.target.versionId ? 'PLAN_VERSION_UNSPECIFIED' : null,
        !actual.versionId ? 'VERSION_UNKNOWN' : null, !summary.capture ? 'HEADLESS_RECEIPT_MISSING' : null,
        !summary.capture?.colorSpaceVerified ? 'COLOR_SPACE_REQUIRES_REVIEW' : null,
        !sourceFiles.length ? 'CSS_SOURCE_EVIDENCE_NOT_PROVIDED' : null,
        !row.compared ? 'MAIN_COMPARISON_INCOMPLETE' : null].filter(Boolean),
      absentFiles: Object.entries(summary.evidence).filter(([, file]) => !file).map(([name]) => path.join(row.directory, name)),
      files: files.map(file => ({ path: file, sha256: hash(file) })) };
  });
  const handoffId = randomUUID();
  const digestName = `evidence/review-digest-${handoffId}.md`;
  const digestLines = [
    '# 独立复核摘要（review digest）',
    '<!-- 由 scripts/validation/validation-review.js 生成：机器事实摘要；不内嵌 schema/image-data 等原始大文件。 -->',
    '',
    `- handoffId：${handoffId}`,
    `- 规则版本：${batch.plan.validationRuleVersion}`,
    `- 计划：${path.join(batch.dir, 'plan.json')}`,
    '- 本摘要不代替双方目视、证据审计或人工判级；每稿 images 与文件哈希以 manifest 为准。',
    '',
  ];
  for (const item of cases) {
    const facts = collectFacts(item.directory);
    const frozenSummaries = item.files.filter(file => /(?:probes|regions)-[0-9a-f]{8}\.json$/.test(file.path));
    digestLines.push(`## ${item.name}（${key(item.identity)}）`, '',
      `- 案例：${item.directory}`,
      `- 来源：${facts.case.sourceKind ?? '未知'}；版本：${item.identity.versionId ?? '未知'}；团队：${item.identity.teamId ?? '未知'}`,
      `- 交付图像：${item.referenceImage}；${item.actualImage}`,
      `- 已冻结的证据摘要：${frozenSummaries.length ? frozenSummaries.map(file => `${path.basename(file.path)} (${file.sha256.slice(0, 12)})`).join('、') : '无 probes/regions 摘要'}`,
      `- 源证据：${item.sourceFiles.length ? item.sourceFiles.map(file => `${file} (${hash(file).slice(0, 12)})`).join('；') : '未提供'}`,
      `- gaps：${item.gaps.length ? item.gaps.join('、') : '无'}`,
      `- acceptedLimits：${item.acceptedLimits.length ? item.acceptedLimits.join('；') : '无'}`,
      '', renderTables(facts), '');
  }
  const digestContent = digestLines.join('\n');
  fs.mkdirSync(path.join(batch.dir, 'evidence'), { recursive: true });
  writeNew(batch, digestName, digestContent);
  const digestFile = path.join(batch.dir, digestName);
  const manifest = { schemaVersion: 2, handoffId, createdAt: new Date().toISOString(), planSha256: batch.state.planSha256,
    validationRuleVersion: batch.plan.validationRuleVersion, digest: { path: digestFile, sha256: hash(digestFile) }, cases,
    instructions: { readOnly: true, visualReviewRequired: true, missingImagesMeanVisualReviewCompleted: false,
      resultSections: ['coverage', 'confirmedIssueIds', 'disputedIssues', 'newFindings', 'cssCandidates', 'gaps', 'suggestedStatus'],
      note: '实读双方图像。已确认问题引用原 issue ID；无新增发现不等于未检查。摘要/哈希由主 agent 校验，不代表人工验收完成。' } };
  const name = manifestName(handoffId);
  writeNew(batch, name, json(manifest));
  saveState(batch);
  return { handoffId, manifest: path.join(batch.dir, name), caseCount: cases.length, gaps: cases.map(item => ({ identity: item.identity, gaps: item.gaps })) };
});
const verifyHandoff = (directory, handoffId) => locked(directory, batch => {
  const manifest = verifyInBatch(batch, handoffId);
  return { handoffId, unchanged: true, caseCount: manifest.cases.length };
});
const archiveReview = (directory, request) => locked(directory, batch => {
  const manifest = verifyInBatch(batch, request.handoffId);
  manifestName(request.runId);
  if (typeof request.outputFile !== 'string' || !path.isAbsolute(request.outputFile) || !exists(request.outputFile)) throw new Error('REVIEW_OUTPUT_UNAVAILABLE');
  const outputName = `evidence/independent-review-${request.runId}.md`;
  const receiptName = `review-archive-${request.handoffId}.json`;
  for (const name of [outputName, receiptName]) if (fs.existsSync(path.join(batch.dir, name))) throw new Error('REVIEW_ALREADY_ARCHIVED');
  const content = fs.readFileSync(request.outputFile);
  if (!content.length) throw new Error('REVIEW_OUTPUT_EMPTY');
  fs.mkdirSync(path.join(batch.dir, 'evidence'), { recursive: true });
  writeNew(batch, outputName, content);
  const receipt = { schemaVersion: 1, handoffId: request.handoffId, runId: request.runId,
    model: request.model ?? null, archivedAt: new Date().toISOString(), output: outputName,
    outputSha256: hash(path.join(batch.dir, outputName)), caseDirectories: manifest.cases.map(item => item.directory),
    limitation: '仅持久化宿主输出，未自动确认目视完成、模型真实性或人工验收状态；主 agent 必须处理发现与分歧。' };
  writeNew(batch, receiptName, json(receipt));
  saveState(batch);
  return { ...receipt, archiveReceipt: path.join(batch.dir, receiptName), output: path.join(batch.dir, outputName) };
});

if (require.main === module) {
  try {
    const [command, directory, argument, ...extra] = process.argv.slice(2);
    if (!directory || !argument || extra.length || !['handoff', 'verify', 'archive'].includes(command)) throw new Error('用法：node scripts/validation/validation-review.js <handoff|verify|archive> <批次目录> <输入JSON文件 / handoffId>');
    console.log(json(command === 'handoff' ? createHandoff(directory, read(argument)) : command === 'verify' ? verifyHandoff(directory, argument) : archiveReview(directory, read(argument))));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createHandoff, verifyHandoff, archiveReview };
