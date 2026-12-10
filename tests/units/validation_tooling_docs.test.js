const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('tooling docs and package expose probes, facts and parallel contracts', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.equal(scripts['validate:regions'], 'node scripts/validation/validation-regions.js');
  assert.equal(scripts['validate:probes'], 'node scripts/validation/validation-probes.js');
  assert.equal(scripts['validate:text-edges'], 'node scripts/validation/validation-text-edges.js');
  assert.equal(scripts['validate:image-audit'], 'node scripts/validation/validation-image-audit.js');
  assert.equal(scripts['validate:facts'], 'node scripts/validation/validation-facts.js');
  assert.equal(scripts['validate:parallel'], 'node scripts/validation/validation-parallel.js');
  assert.equal(scripts['validate:loop'], 'node scripts/validation/validation-loop.js');
  assert.equal(scripts['validate:handoff'], 'node scripts/validation/validation-review-handoff.js');
  assert.equal(scripts['validate:screenshot-retry'], 'node scripts/validation/validation-screenshot-retry.js');

  const skill = read('.agents/skills/validate-lanhu-json/SKILL.md');
  for (const token of ['validate:probes', 'validate:facts', 'validate:parallel', 'validate:regions', 'validate:handoff',
    'validate:screenshot-retry', '--scaffold', '不触碰冻结案例', '禁止', '规则变更影响面 diff']) assert.ok(skill.includes(token), token);
  const loopSkill = read('.agents/skills/loop-validate-lanhu-json/SKILL.md');
  for (const token of ['validate:loop freeze', 'validate:loop check', 'triage-spec.json', 'changed-files.json']) {
    assert.ok(loopSkill.includes(token), token);
  }

  const execution = read('validation/execution.md');
  for (const token of ['### 等待期并行编排', '只并行处理**不触碰冻结案例**的工作', '修改冻结案例的',
    'postArchiveChanged', 'validate:parallel plan', 'validate:handoff handoff']) assert.ok(execution.includes(token), token);

  const readme = read('validation/README.md');
  for (const name of ['validation-regions.js', 'validation-probes.js', 'validation-facts.js', 'validation-parallel.js',
    'validation-review-handoff.js', 'validation-screenshot-retry.js', 'validation-text-edges.js',
    'validation-image-audit.js', 'validation-geometry-audit.js', 'validation-font-audit.js',
    'validation-source-paint.js', 'validation-loop.js']) assert.ok(readme.includes(name), name);

  const scriptsReadme = read('scripts/README.md');
  for (const name of ['validation-probes.js', 'validation-facts.js', 'validation-parallel.js', 'validation-screenshot-retry.js',
    'validation-text-edges.js', 'validation-image-audit.js', 'validation-geometry-audit.js',
    'validation-font-audit.js', 'validation-source-paint.js', 'validation-loop.js']) {
    assert.ok(scriptsReadme.includes(name), name);
  }
  assert.ok(scriptsReadme.includes('validation-probes.js') && scriptsReadme.includes('suggest'), 'probe suggest usage');
  const batch = read('validation/batch.md');
  assert.ok(batch.includes('SPEC_TEAM_UNCONFIRMED_CACHE'), 'batch team preflight');
  assert.ok(batch.includes('SPEC_TEAM_CONFLICT_CACHE'), 'batch team conflict preflight');
  assert.ok(batch.includes('review-digest'), 'review digest');
  assert.ok(batch.includes('probes-*.json'), 'probe summary freeze');
});

test('loop skill owns the fix loop while validate skill stays read-only', () => {
  const loop = read('validation/loop.md');
  const base = read('.agents/skills/validate-lanhu-json/SKILL.md');
  const loopSkill = read('.agents/skills/loop-validate-lanhu-json/SKILL.md');
  const issue = read('validation/issue-template.md');
  const readme = read('validation/README.md');
  for (const token of ['本流程只由', 'validate-lanhu-json', '保持只读', '明确不允许循环', '只验证 / 只读',
    'loop-<UUID>', 'pnpm check', 'validation-compare.js json', '新建案例', '独立只读复核',
    '最多 **3 轮**', '提交、推送、发布', 'closed / completed', 'excluded', 'not-worth-fixing',
    'not-recommended', 'accepted-risk', '排除不是修复', 'validate:loop freeze', 'validate:loop check']) {
    assert.ok(loop.includes(token), token);
  }
  assert.match(base, /修复循环使用 loop-validate-lanhu-json/);
  assert.doesNotMatch(base, /默认启用修复循环|## 6\. 修复循环/);
  assert.match(loopSkill, /^name: loop-validate-lanhu-json$/m);
  assert.match(loopSkill, /默认进入循环/);
  assert.match(loopSkill, /## 排除/);
  assert.match(loopSkill, /not-worth-fixing/);
  assert.match(loopSkill, /excluded/);
  assert.match(loopSkill, /validate-lanhu-json/);
  assert.match(loopSkill, /loop\.md/);
  assert.match(issue, /排除记录/);
  assert.match(readme, /修复循环（loop-validate-lanhu-json）/);
  assert.match(readme, /validate-lanhu-json.*保持只读/);
});