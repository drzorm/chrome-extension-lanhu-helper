// Read-only parallel-work plan for the reviewer wait window. It verifies the frozen
// handoff and lists allowed/forbidden work; it never launches a reviewer or edits evidence.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { verifyHandoff } = require('./validation-review-handoff');

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const isFile = file => fs.existsSync(file) && fs.statSync(file).isFile();
const isDirectory = file => fs.existsSync(file) && fs.statSync(file).isDirectory();
const names = (directory, pattern) => fs.readdirSync(directory)
  .filter(name => pattern.test(name))
  .map(name => path.join(directory, name))
  .filter(isFile)
  .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs || a.localeCompare(b));

const allowedFor = status => {
  switch (status) {
    case 'prepare-review':
      return {
        allowed: ['生成无批次单稿冻结清单（validate:handoff handoff）', '完成主检报告/issues 后启动 reviewer',
          '只读源码/规则分析、其它案例、文档与测试更新'],
        forbidden: ['未冻结就启动 reviewer', '在交接前修改将进入清单的案例证据（会造成清单与实际不一致）'],
      };
    case 'blocked':
      return {
        allowed: ['只读排查缺失/变更的文件', '修复后另建新清单（不覆盖旧清单）'],
        forbidden: ['编辑冻结案例/证据后继续使用旧清单', '启动或继续 reviewer', '删除/覆盖旧清单'],
      };
    case 'review-in-flight':
      return {
        allowed: ['只读源码/规则分析（冻结证据之外）', '其它案例的采集/验证', '本轮文档与测试更新',
          '为下一轮生成临时 JSON/影响面 diff（不写入本案 evidence）', '在案例之外预生成下一轮区域/探针清单'],
        forbidden: ['修改冻结案例的 case/plugin/render/actual*/evidence/report/issues',
          '对同一案例重新 prepare/screenshot/compare', '删除/覆盖交接清单或其引用证据', '归档前更新报告结论'],
      };
    case 'awaiting-archive':
      return {
        allowed: ['将 reviewer 原始输出逐字节归档到 evidence/independent-review-<run>.md',
          '写 review-archive-<run>.json 回执', '归档后更新报告/issues'],
        forbidden: ['归档前修改冻结案例/报告/issues', '用复制粘贴/Markdown 重排重建原始输出', '对同一案例重新 prepare'],
      };
    case 'review-complete':
      return {
        allowed: ['归档后更新 case/report/issues 及采纳/否定依据', '刷新 results', '下一轮复测（新案例）'],
        forbidden: ['覆盖/删除归档原始输出或回执', '把复核建议直接写成 passed（主 agent 判级）'],
      };
    default:
      return { allowed: [], forbidden: [] };
  }
};

const createPlan = directory => {
  const caseDirectory = path.resolve(directory);
  if (!isDirectory(caseDirectory)) throw new Error(`案例目录不存在：${caseDirectory}`);
  if (!isFile(path.join(caseDirectory, 'case.json'))) throw new Error('缺少 case.json');
  read(path.join(caseDirectory, 'case.json'));
  const evidence = path.join(caseDirectory, 'evidence');
  const handoffs = isDirectory(evidence) ? names(evidence, /^review-handoff-.*\.md$/) : [];
  const raw = isDirectory(evidence) ? names(evidence, /^reviewer-raw-.*\.md$/) : [];
  const independent = isDirectory(evidence) ? names(evidence, /^independent-review-.*\.md$/) : [];
  const archives = isDirectory(evidence) ? names(evidence, /^review-archive-.*\.json$/) : [];
  const handoffFile = handoffs[0] ?? null;
  const rawPending = raw.length > 0 || independent.length > 0;
  let handoff = null;
  let matchedArchive = null;
  let archiveOutput = null;
  let archiveError = null;
  let status;
  if (!handoffFile) {
    status = 'prepare-review';
  } else {
    try {
      const verified = verifyHandoff(caseDirectory, handoffFile);
      handoff = { path: handoffFile, sha256: hash(handoffFile), files: verified.files, valid: true, error: null };
    } catch (error) {
      handoff = { path: handoffFile, sha256: hash(handoffFile), files: null, valid: false, error: error.message };
    }
    for (const file of archives) {
      let receipt;
      try { receipt = read(file); } catch { continue; }
      if (receipt?.handoff?.sha256 !== handoff.sha256) continue;
      matchedArchive = file;
      const output = receipt?.archive?.path ?? receipt?.output;
      if (typeof output !== 'string') { archiveError = 'ARCHIVE_RECEIPT_WITHOUT_OUTPUT'; break; }
      const target = path.isAbsolute(output) ? output : path.join(caseDirectory, output);
      if (!isFile(target)) { archiveError = `ARCHIVE_OUTPUT_MISSING: ${output}`; break; }
      archiveOutput = target;
      break;
    }
    const archived = Boolean(matchedArchive && archiveOutput);
    // Identity mismatches are never normal post-archive edits; keep them blocked.
    if (!handoff.valid && /HANDOFF_(CASE|REPO)_MISMATCH/.test(handoff.error)) status = 'blocked';
    else if (archiveError) status = 'blocked';
    else if (archived) status = 'review-complete';
    else if (!handoff.valid) status = 'blocked';
    else if (rawPending) status = 'awaiting-archive';
    else status = 'review-in-flight';
  }
  const scope = allowedFor(status);
  return {
    caseDirectory,
    status,
    handoff: handoff ? { ...handoff, postArchiveChanged: Boolean(matchedArchive && archiveOutput) && !handoff.valid } : null,
    reviewFiles: {
      raw: raw.map(name => path.basename(name)),
      independent: independent.map(name => path.basename(name)),
      archives: archives.map(name => path.basename(name)),
      matchingArchive: matchedArchive ? path.basename(matchedArchive) : null,
      archiveOutput: archiveOutput ? path.basename(archiveOutput) : null,
      archiveError,
    },
    warning: !handoffFile && (raw.length || independent.length || archives.length)
      ? '存在旧复核文件但没有交接清单；请先冻结本轮清单，旧文件不作为本轮完成证据。'
      : null,
    allowed: scope.allowed,
    forbidden: scope.forbidden,
    note: '只读计划：不启动 reviewer、不修改案例/证据/状态；blocked 时先暂停并只做只读排查。归档后才编辑冻结案例。',
  };
};

if (require.main === module) {
  try {
    const [command, directory, ...extra] = process.argv.slice(2);
    if (command !== 'plan' || !directory || extra.length || directory.startsWith('--')) {
      throw new Error('用法：node scripts/validation/validation-parallel.js plan <案例目录>');
    }
    const plan = createPlan(directory);
    console.log(JSON.stringify(plan, null, 2) + '\n');
    if (plan.status === 'blocked') process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { createPlan, allowedFor };