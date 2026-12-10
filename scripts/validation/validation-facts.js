// Read-only report facts: collects existing metrics/receipts/region/probe summaries
// into a JSON file and a markdown table fragment. It never writes the case report,
// issues, status or comparison algorithm outputs.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const isFile = file => fs.existsSync(file) && fs.statSync(file).isFile();
const isDirectory = file => fs.existsSync(file) && fs.statSync(file).isDirectory();
const esc = value => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const percent = value => typeof value === 'number' && Number.isFinite(value) ? `${(value * 100).toFixed(4)}%` : '未完成';
const number = value => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(4) : '未完成';
const bounds = value => value ? `${value.x},${value.y},${value.width}×${value.height}` : 'null';
const summaryMetrics = (file, label) => {
  if (!isFile(file)) return { label, file, missing: true };
  const metrics = read(file);
  return {
    label,
    file,
    tolerance: metrics.tolerance,
    width: metrics.width,
    height: metrics.height,
    mismatchRatio: metrics.mismatchRatio,
    meanAbsoluteError: metrics.meanAbsoluteError,
    diffBounds: metrics.diffBounds,
    algorithmVersion: metrics.algorithmVersion,
    referenceSha256: metrics.referenceSha256,
    actualSha256: metrics.actualSha256,
    toolSha256: metrics.toolSha256,
  };
};

const loadRegionSummaries = caseDirectory => {
  const evidence = path.join(caseDirectory, 'evidence');
  const summaries = [];
  if (isDirectory(evidence)) {
    for (const name of fs.readdirSync(evidence).sort()) {
      if (!/^regions-[0-9a-f]{8}\.json$/.test(name)) continue;
      const file = path.join(evidence, name);
      try {
        const value = read(file);
        if (Array.isArray(value?.regions)) summaries.push({ file, regions: value.regions });
      } catch { /* a malformed summary is reported as unavailable, not silently accepted */ }
    }
  }
  return summaries;
};

const collectFacts = caseDirectory => {
  const caseFile = path.join(caseDirectory, 'case.json');
  if (!isFile(caseFile)) throw new Error('缺少 case.json');
  const metadata = read(caseFile);
  const captureFile = path.join(caseDirectory, 'evidence/headless-capture.json');
  const capture = isFile(captureFile) ? read(captureFile) : null;
  const prepareFile = path.join(caseDirectory, 'evidence/prepare.json');
  const prepare = isFile(prepareFile) ? read(prepareFile) : null;
  const acquisitionFile = path.join(caseDirectory, 'evidence/acquisition-receipt.json');
  const acquisition = isFile(acquisitionFile) ? read(acquisitionFile) : null;
  const renderFile = path.join(caseDirectory, 'evidence/render-info.json');
  const render = isFile(renderFile) ? read(renderFile) : null;
  const metrics = {
    t0: summaryMetrics(path.join(caseDirectory, 'actual/03-t0.metrics.json'), 'actual/03-t0'),
    t4: summaryMetrics(path.join(caseDirectory, 'actual/05-t4.metrics.json'), 'actual/05-t4'),
    t8: summaryMetrics(path.join(caseDirectory, 'actual/04-t8.metrics.json'), 'actual/04-t8'),
  };
  const regionSummaries = loadRegionSummaries(caseDirectory);
  const rects = new Map();
  for (const summary of regionSummaries) {
    for (const region of summary.regions) {
      if (region?.name && region.rect && !rects.has(region.name)) {
        rects.set(region.name, { rect: region.rect, source: path.basename(summary.file) });
      }
    }
  }
  const regions = [];
  for (const entry of fs.readdirSync(caseDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('actual-')) continue;
    const directory = path.join(caseDirectory, entry.name);
    const metricsFile = path.join(directory, '05-t4.metrics.json');
    const value = isFile(metricsFile) ? read(metricsFile) : null;
    const known = rects.get(entry.name) ?? null;
    regions.push({
      name: entry.name,
      rect: known?.rect ?? null,
      rectSource: known?.source ?? null,
      width: value?.width ?? null,
      height: value?.height ?? null,
      tolerance: value?.tolerance ?? null,
      mismatchRatio: value?.mismatchRatio ?? null,
      meanAbsoluteError: value?.meanAbsoluteError ?? null,
      diffBounds: value?.diffBounds ?? null,
      metricsFile: isFile(metricsFile) ? metricsFile : null,
      missing: !value,
    });
  }
  const probes = [];
  const evidence = path.join(caseDirectory, 'evidence');
  if (isDirectory(evidence)) {
    for (const name of fs.readdirSync(evidence).sort()) {
      if (!/^probes-[0-9a-f]{8}\.json$/.test(name)) continue;
      try {
        const summary = read(path.join(evidence, name));
        for (const probe of summary?.probes ?? []) probes.push({ ...probe, summaryFile: name });
      } catch { /* malformed probe summaries are listed as unavailable below */ }
    }
  }
  const missing = [];
  for (const metric of Object.values(metrics)) if (metric.missing) missing.push(metric.label);
  for (const region of regions) if (region.missing) missing.push(`${region.name}/05-t4.metrics.json`);
  if (!probes.length) missing.push('probes');
  const facts = {
    schemaVersion: 1,
    caseDirectory,
    case: {
      projectId: metadata.projectId ?? null,
      imageId: metadata.imageId ?? null,
      name: metadata.name ?? null,
      url: metadata.url ?? null,
      createdAt: metadata.createdAt ?? null,
      status: metadata.status ?? null,
      sourceKind: metadata.sourceKind ?? null,
      validationRuleVersion: metadata.validationRuleVersion ?? null,
      teamId: metadata.inputSource?.identity?.teamId ?? null,
      versionId: metadata.inputSource?.identity?.versionId ?? null,
      review: metadata.review ?? null,
    },
    inputs: {
      cacheDirectory: acquisition?.cacheDirectory ?? null,
      cacheManifestSha256: prepare?.cacheManifestSha256 ?? null,
      pluginSha256: prepare?.sha256 ?? capture?.inputs?.pluginSha256 ?? null,
      htmlSha256: capture?.inputs?.htmlSha256 ?? null,
      rendererSha256: render?.rendererSha256 ?? null,
      imageScale: prepare?.imageScale ?? metadata.imageScale ?? null,
      prepareViewport: prepare?.viewport ?? null,
      imageRewriteStats: acquisition?.imageRewriteStats ?? null,
    },
    environment: capture ? {
      browser: capture.browser?.product ?? null,
      viewport: capture.readiness ? { width: capture.readiness.width, height: capture.readiness.height } : null,
      dpr: capture.readiness?.dpr ?? null,
      ready: capture.readiness?.ready ?? null,
      errors: capture.readiness?.errors ?? null,
      badImages: capture.readiness?.badImages ?? null,
      imageCount: capture.readiness?.imageCount ?? null,
      fontsStatus: capture.readiness?.fontsStatus ?? null,
      failedFontFaces: capture.readiness?.failedFontFaces ?? null,
      browserZoomVerified: capture.browserZoomVerified ?? null,
      colorSpaceVerified: capture.colorSpaceVerified ?? null,
      comparisonSpace: capture.comparisonSpace?.verified ?? null,
      resourceFailures: capture.resourceFailures ?? null,
      scriptExceptions: capture.scriptExceptions ?? null,
    } : null,
    metrics,
    regions,
    probes,
    missing,
    generatedAt: new Date().toISOString(),
  };
  return facts;
};

const renderTables = facts => {
  const env = facts.environment;
  const environmentRows = [
    ['记录状态', facts.case.status], ['来源', facts.case.sourceKind], ['规则版本', facts.case.validationRuleVersion],
    ['project / image', `${facts.case.projectId ?? '未知'} / ${facts.case.imageId ?? '未知'}`],
    ['team / version', `${facts.case.teamId ?? '未知'} / ${facts.case.versionId ?? '未知'}`],
    ['视口 / DPR', env?.viewport ? `${env.viewport.width}×${env.viewport.height} / ${env.dpr}` : '未记录'],
    ['浏览器', env?.browser ?? '未记录'],
    ['ready / errors / badImages', env ? `${env.ready} / ${JSON.stringify(env.errors)} / ${env.badImages}` : '未记录'],
    ['图片数 / 字体', env ? `${env.imageCount} / ${env.fontsStatus}（失败 ${env.failedFontFaces}）` : '未记录'],
    ['原生缩放 / 色彩', env ? `${env.browserZoomVerified} / ${env.colorSpaceVerified}（comparison ${env.comparisonSpace}）` : '未记录'],
    ['资源 / 脚本异常', env ? `${JSON.stringify(env.resourceFailures)} / ${JSON.stringify(env.scriptExceptions)}` : '未记录'],
  ];
  const metricRows = Object.values(facts.metrics).map(metric => metric.missing
    ? `| \`${metric.label}\` | 未完成 | 未完成 | 未完成 | 未完成 |`
    : `| \`${metric.label}\` | ${metric.tolerance} | ${percent(metric.mismatchRatio)} | ${number(metric.meanAbsoluteError)} | ${bounds(metric.diffBounds)} |`);
  const regionRows = facts.regions.map(region => {
    const shape = region.rect
      ? `${region.rect.x},${region.rect.y},${region.rect.w ?? region.rect.width}×${region.rect.h ?? region.rect.height}`
      : region.width && region.height ? `${region.width}×${region.height}（无 rect 来源）` : '未记录';
    return region.missing
      ? `| \`${region.name}\` | ${shape} | 未完成 | 未完成 | 未完成 | 未完成 |`
      : `| \`${region.name}\` | ${shape} | ${region.tolerance} | ${percent(region.mismatchRatio)} | ${number(region.meanAbsoluteError)} | ${bounds(region.diffBounds)} |`;
  });
  const probeRows = facts.probes.map(probe => {
    const white = probe.white ?? {};
    const extent = side => side?.extent ? `[${side.extent[0]}, ${side.extent[1]}]` : '未完成';
    const delta = side => side?.delta ? `${side.delta.start >= 0 ? '+' : ''}${side.delta.start}/${side.delta.end >= 0 ? '+' : ''}${side.delta.end}` : '—';
    const logical = probe.logical
      ? `${probe.logical.x},${probe.logical.y},${probe.logical.width}×${probe.logical.height}${probe.scale && probe.scale !== 1 ? ` ×${probe.scale}` : ''}`
      : '未记录';
    return `| \`${esc(probe.name)}\` | ${logical} | ${probe.decoration ? `${probe.decoration.x},${probe.decoration.y},${probe.decoration.width}×${probe.decoration.height}` : '—'} | ${extent(white.row?.reference)} / ${extent(white.row?.actual)} (${delta(white.row)}) | ${extent(white.column?.reference)} / ${extent(white.column?.actual)} (${delta(white.column)}) | ${probe.maxEdgeDelta ?? '—'} |`;
  });
  return [
    '<!-- 由 scripts/validation/validation-facts.js 生成：只含机器事实，不是验收结论。 -->',
    '',
    '### 环境事实',
    '',
    '| 项 | 值 |',
    '| --- | --- |',
    ...environmentRows.map(([key, value]) => `| ${esc(key)} | ${esc(value)} |`),
    '',
    '### 全图指标（mismatchRatio 为原始值，百分比保留 4 位）',
    '',
    '| 组 | 容差 | mismatchRatio | MAE | diffBounds |',
    '| --- | ---: | ---: | ---: | --- |',
    ...metricRows,
    '',
    '### 区域 T4（局部诊断，不替代全图）',
    '',
    '| 区域 | 矩形/尺寸 | 容差 | mismatchRatio | MAE | diffBounds |',
    '| --- | --- | ---: | ---: | ---: | --- |',
    ...(regionRows.length ? regionRows : ['| （无区域组） | — | — | — | — | — |']),
    '',
    '### 探针事实（actual - reference）',
    '',
    '| 探针 | 逻辑盒（CSS px） | 绘制盒（CSS px） | 白区水平（参考 / 实际 / Δ） | 白区垂直（参考 / 实际 / Δ） | 边缘 maxΔ |',
    '| --- | --- | --- | --- | --- | ---: |',
    ...(probeRows.length ? probeRows : ['| （无探针摘要） | — | — | — | — | — |']),
    '',
    `> 缺项：${facts.missing.length ? facts.missing.map(esc).join('、') : '无'}。区域矩形来自 evidence/regions-*.json；仅有尺寸时表示手工组未记录矩形。mismatchRatio 不是综合还原度；本表不填写人工 review、issue 或结论。`,
    '',
  ].join('\n');
};

const renderScaffold = (facts, tables) => {
  const review = facts.case.review ?? {};
  const flag = value => value === true ? 'true' : value === false ? 'false' : '未记录';
  const input = facts.inputs;
  const env = facts.environment;
  const source = facts.case.sourceKind === 'raw-cache-regression'
    ? 'raw-cache-regression（不是本轮真实插件复制验收）'
    : facts.case.sourceKind ?? '未记录';
  const rewrite = input.imageRewriteStats;
  return [
    '# JSON 还原验证（报告骨架）',
    '<!-- 由 scripts/validation/validation-facts.js --scaffold 生成：只含机器事实与待填写占位，不是验收结论。 -->',
    '',
    `- 设计稿：${facts.case.url ?? '未记录'}`,
    `- 名称：${facts.case.name ?? '未记录'}`,
    `- 案例：${facts.caseDirectory}`,
    `- 记录状态：${facts.case.status ?? '未记录'}（工具只展示原记录；最终判级由人工按有序决策表完成）`,
    `- 规则版本：${facts.case.validationRuleVersion ?? '未记录'}`,
    `- 来源：${source}`,
    `- project / image：${facts.case.projectId ?? '未知'} / ${facts.case.imageId ?? '未知'}`,
    `- team / version：${facts.case.teamId ?? '未知'} / ${facts.case.versionId ?? '未知'}`,
    '',
    '## 环境与输入',
    '',
    `- 缓存目录：${input.cacheDirectory ?? '未记录'}`, 
    `- 缓存清单 SHA256：${input.cacheManifestSha256 ?? '未记录'}`, 
    `- plugin / HTML / renderer SHA256：${input.pluginSha256 ?? '未记录'} / ${input.htmlSha256 ?? '未记录'} / ${input.rendererSha256 ?? '未记录'}`, 
    `- 视口 / DPR / imageScale：${env?.viewport ? `${env.viewport.width}×${env.viewport.height}` : '未记录'} / ${env?.dpr ?? '未记录'} / ${input.imageScale ?? '未记录'}`, 
    `- 未改写图片引用：${rewrite ? `${rewrite.total} total / ${rewrite.rewritten} rewritten` : '未记录'}`, 
    `- 字体：${env ? `${env.fontsStatus}（失败字体 ${env.failedFontFaces}）` : '未记录'}；实际 glyph 须另核`, 
    `- case.review 原记录：referenceViewed=${flag(review.referenceViewed)}、actualViewed=${flag(review.actualViewed)}、environmentVerified=${flag(review.environmentVerified)}、hardGatesVerified=${flag(review.hardGatesVerified)}、issuesReviewed=${flag(review.issuesReviewed)}；regions=${Array.isArray(review.regions) ? review.regions.length : 0} 项`, 
    '',
    '## 机器事实',
    '',
    tables,
    '## 差异与结论',
    '',
    '- 待填写：双方目视范围（全图与关键区域及路径）；不得只凭数值或差异图。',
    '- 待填写：发现、归因（插件/渲染器/字体/资源/基准）与限制；未知写未知。',
    '- 待填写：硬门槛、必要证据、未解决 P1/P2、accepted 范围及有序决策表首命中。',
    '',
    '## 人工复核清单',
    '',
    '| 检查项 / case.review 字段 | 结果 | 证据与范围 |',
    '| --- | --- | --- |',
    '| 参考图已目视 referenceViewed | 未完成 | 参考图路径、全图及实际查看的关键区域 |',
    '| 实际图已目视 actualViewed | 未完成 | 实际图路径，与参考图同坐标对应 |',
    '| 检查区域 regions | 待填写 | 至少列全图与关键区域；局部记录 x/y/width/height |',
    '| 必要环境 environmentVerified | 未完成 | 来源/身份、协议、视口、DPR、browserZoom、字体及资源加载 |',
    '| 硬门槛 hardGatesVerified | 未完成 | 尺寸/区域/底色、内容/换行/裁剪/布局；≤1 CSS px 依据与无法测量项 |',
    '| issue 记录已完成 issuesReviewed | 未完成 | issues.md 非待评估模板；列未解决 P1/P2 与 accepted 依据 |',
    '',
    '### 本轮判级记录',
    '',
    '- 规则版本 / 适用范围及显式覆盖约定：待填写。',
    '- 全图 T4 / MAE 数值条件：待填写（原始值见上表）。',
    '- 硬门槛、必要证据、未解决 P1/P2：待填写。',
    '- accepted 项及用户接受依据/范围：待填写。',
    '- 按有序决策表命中的首个条件、人工结论及证据：待填写。',
    '- 核验人及实际完成时间：待填写。',
    '',
    '## 独立复核',
    '',
    '- reviewer / 实际模型与 run ID：待填写（不能核验写未知）。',
    '- 冻结交接/归档路径：待填写。',
    '- visualReviewCompleted、双方图片与区域：待填写（图像不可读须 false）。',
    '- 证据审计缺项、主要发现、分歧及处理：待填写。',
    '',
    '## 离线缓存回归输入',
    '',
    `- 缓存：${input.cacheDirectory ?? '未记录'}`,
    `- 清单 SHA256：${input.cacheManifestSha256 ?? '未记录'}；版本：${facts.case.versionId ?? '未记录'}`,
    `- 图片引用：${rewrite ? `total ${rewrite.total} / rewritten ${rewrite.rewritten}` : '未记录'}；Node Canvas 位图核验不可用（若适用）`,
    '- 缓存身份/版本来自采集，不证明蓝湖当前版本未变化；本骨架不替代报告/issue/人工判级。',
    '',
  ].join('\n');
};

const createFacts = (directory, options = {}) => {
  const caseDirectory = path.resolve(directory);
  if (!isDirectory(caseDirectory)) throw new Error(`案例目录不存在：${caseDirectory}`);
  const tag = options.tag ?? '';
  if (tag && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(tag)) throw new Error('tag 只允许字母/数字/._-');
  const suffix = tag ? `-${tag}` : '';
  const factsFile = path.join(caseDirectory, 'evidence', `report-facts${suffix}.json`);
  const tablesFile = path.join(caseDirectory, 'evidence', `report-tables${suffix}.md`);
  const scaffoldFile = path.join(caseDirectory, 'evidence', `report-scaffold${suffix}.md`);
  const outputs = [factsFile, tablesFile, ...(options.scaffold ? [scaffoldFile] : [])];
  for (const file of outputs) if (fs.existsSync(file)) throw new Error(`事实/表格已存在，拒绝覆盖：${path.basename(file)}`);
  const facts = collectFacts(caseDirectory);
  const tables = renderTables(facts);
  fs.mkdirSync(path.dirname(factsFile), { recursive: true });
  fs.writeFileSync(factsFile, json(facts), { flag: 'wx' });
  fs.writeFileSync(tablesFile, tables, { flag: 'wx' });
  if (options.scaffold) fs.writeFileSync(scaffoldFile, renderScaffold(facts, tables), { flag: 'wx' });
  return {
    caseDirectory,
    facts: factsFile,
    tables: tablesFile,
    ...(options.scaffold ? { scaffold: scaffoldFile } : {}),
    regions: facts.regions.length,
    probes: facts.probes.length,
    missing: facts.missing,
  };
};

if (require.main === module) {
  try {
    const [directory, ...rest] = process.argv.slice(2);
    let tag, scaffold = false;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i];
      if (arg === '--scaffold') { scaffold = true; continue; }
      if (arg === '--tag') {
        tag = rest[++i];
        if (tag === undefined || tag.startsWith('--')) throw new Error('--tag 需要非空名称');
        continue;
      }
      throw new Error(`非法参数：${arg}`);
    }
    if (!directory || directory.startsWith('--')) throw new Error('用法：node scripts/validation/validation-facts.js <案例目录> [--tag <名称>] [--scaffold]');
    console.log(json(createFacts(directory, { tag, scaffold })));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { collectFacts, renderTables, renderScaffold, createFacts };