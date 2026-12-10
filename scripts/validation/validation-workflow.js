// Workflow only: reuse the fixed renderer and pixel comparator; never repair inputs.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { VALIDATION_RULE_VERSION, assertNodes, renderCase } = require('./validate-json');
const { assertZoomEvidence } = require('./validation-zoom');
const { ALGORITHM_VERSION } = require('./validation-pixels');
const { createRenderHtml } = require('./validation_page');

const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Numeric screening only; never a case verdict.
const meetsPixelConditions = (metrics) => metrics?.tolerance === 4
  && Number.isFinite(metrics.mismatchRatio) && metrics.mismatchRatio >= 0 && metrics.mismatchRatio < 0.1
  && Number.isFinite(metrics.meanAbsoluteError) && metrics.meanAbsoluteError >= 0 && metrics.meanAbsoluteError <= 4;
const inspectCase = (directory) => {
  const dir = path.resolve(directory);
  const exists = (file) => fs.existsSync(path.join(dir, file));
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const metadata = read('case.json');
  const warnings = [];
  if (metadata.sourceKind === 'raw-cache-regression') {
    warnings.push('离线原始缓存回归：不是本轮真实插件复制验收；Canvas 位图核验不可用，DDS 仅代表缓存采集环境。');
  }
  if (metadata.validationRuleVersion !== VALIDATION_RULE_VERSION) {
    warnings.push(`规则版本未记录或与当前 ${VALIDATION_RULE_VERSION} 不同；仅展示原记录，不自动升级历史结论。`);
  }
  if (metadata.status === 'passed') {
    const review = metadata.review;
    const missing = ['referenceViewed', 'actualViewed', 'environmentVerified', 'hardGatesVerified', 'issuesReviewed']
      .filter((key) => review?.[key] !== true);
    if (!Array.isArray(review?.regions) || !review.regions.length
      || review.regions.some((region) => typeof region !== 'string' || !region.trim())) missing.push('regions');
    if (missing.length) warnings.push(`人工复核清单未完成：${missing.join(', ')}；记录的 passed 未被工具重新背书，不自动改写状态。`);
  }
  let inputValid = false;
  if (exists('plugin.json')) {
    try { assertNodes(read('plugin.json')); inputValid = true; }
    catch (error) { warnings.push(`plugin.json 无效：${error.message}`); }
    if (!exists('evidence/acquisition-receipt.json')) warnings.push('缺少采集回执，插件真实复制来源须人工核验。');
  }
  let renderCurrent = false;
  if (exists('render.html') && exists('evidence/render-info.json') && inputValid) {
    const info = read('evidence/render-info.json');
    renderCurrent = info.inputSha256 === hash(path.join(dir, 'plugin.json'))
      && info.rendererSha256 === hash(path.join(__dirname, 'validation_page.js'))
      && fs.readFileSync(path.join(dir, 'render.html'), 'utf8') === createRenderHtml(read('plugin.json'));
    if (!renderCurrent) warnings.push('HTML 内容或对应的输入/渲染器已变化；新建案例复测，勿覆盖基线。');
  }
  const groups = fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^(actual(?:-.+)?|dds-vs-design)$/.test(entry.name))
    .map((entry) => {
      const name = entry.name;
      const files = ['01-reference.png', '02-actual.png',
        ...['03-t0', '05-t4'].flatMap((prefix) => ['diff.png', 'overlay.png', 'metrics.json'].map((suffix) => `${prefix}.${suffix}`))]
        .filter((file) => exists(`${name}/${file}`));
      const check = (prefix, tolerance) => {
        if (!files.includes(`${prefix}.metrics.json`)) return { metrics: null, current: false };
        const metrics = read(`${name}/${prefix}.metrics.json`);
        const current = ['01-reference.png', '02-actual.png', `${prefix}.diff.png`].every((file) => files.includes(file))
          && (files.includes(`${prefix}.overlay.png`) || (tolerance === 4 && files.includes('03-t0.overlay.png')))
          && Number.isFinite(metrics.mismatchRatio) && metrics.mismatchRatio >= 0 && metrics.mismatchRatio <= 1
          && Number.isFinite(metrics.meanAbsoluteError) && metrics.meanAbsoluteError >= 0 && metrics.meanAbsoluteError <= 255
          && metrics.algorithmVersion === ALGORITHM_VERSION && metrics.tolerance === tolerance
          && metrics.referenceSha256 === hash(path.join(dir, name, '01-reference.png'))
          && metrics.actualSha256 === hash(path.join(dir, name, '02-actual.png'))
          && metrics.toolSha256 === hash(path.join(__dirname, 'validation-pixels.js'));
        if (!current) warnings.push(`${name}/${prefix}：指标、输入或工具不匹配，或对比证据不全；不可作为当前结果。`);
        return { metrics, current };
      };
      const t0 = check('03-t0', 0);
      const t4 = check('05-t4', 4);
      if (t0.current && t4.current && files.includes('05-t4.overlay.png')
        && hash(path.join(dir, name, '03-t0.overlay.png')) !== hash(path.join(dir, name, '05-t4.overlay.png'))) {
        t4.current = false;
        warnings.push(`${name}：T0/T4 overlay 哈希不一致。`);
      }
      return { name, files, ...t0, t4, pixelConditionsMet: t4.current && meetsPixelConditions(t4.metrics) };
    });
  const primary = groups.find((group) => group.name === 'actual');
  // results.html is a derived snapshot; make stale documentation visible without blocking.
  const resultsFile = path.join(dir, 'results.html');
  if (fs.existsSync(resultsFile)) {
    const sources = ['report.md', 'issues.md', 'case.json']
      .filter(exists)
      .map((file) => ({ file, mtime: fs.statSync(path.join(dir, file)).mtimeMs }));
    const newest = sources.reduce((latest, current) => current.mtime > latest.mtime ? current : latest, { file: null, mtime: 0 });
    if (newest.file && newest.mtime > fs.statSync(resultsFile).mtimeMs + 1) {
      warnings.push(`results.html 早于 ${newest.file}；运行 pnpm validate results 刷新衍生展示（不改变判级）。`);
    }
  }
  let headlessBlocked = exists('evidence/headless-capture-start.json') && !exists('evidence/headless-capture.json');
  if (exists('evidence/headless-capture.json')) {
    try {
      const receipt = read('evidence/headless-capture.json');
      assertZoomEvidence(receipt);
      headlessBlocked = receipt.status !== 'captured' || !renderCurrent
        || receipt.toolSha256 !== hash(path.join(__dirname, 'validation-screenshot.js'))
        || receipt.measureSha256 !== hash(path.join(__dirname, 'validation-measure.js'))
        || receipt.zoomToolSha256 !== hash(path.join(__dirname, 'validation-zoom.js'))
        || !exists('actual/02-actual.png') || !exists('actual/geometry.json')
        || receipt.actualSha256 !== hash(path.join(dir, 'actual/02-actual.png'))
        || receipt.geometrySha256 !== hash(path.join(dir, 'actual/geometry.json'))
        || receipt.inputs?.pluginSha256 !== hash(path.join(dir, 'plugin.json'))
        || receipt.inputs?.htmlSha256 !== hash(path.join(dir, 'render.html'))
        || !exists('actual/01-reference.png')
        || receipt.inputs?.referenceSha256 !== hash(path.join(dir, 'actual/01-reference.png'));
      warnings.push('Headless 本地截图：原生缩放已由截图前后 CDP 核验；不等于真实扩展验收，色彩、字体与双方目视仍须独立核验。');
    } catch { headlessBlocked = true; }
  }
  if (headlessBlocked) warnings.push('Headless 截图回执失败、残缺或输入已变化；不得使用残留截图继续比较，请新建案例。');
  let stage, reason;
  const step = (value, code, message) => { stage = value; reason = code; return message; };
  let next;
  if (headlessBlocked) next = step('blocked', 'HEADLESS_EVIDENCE_INVALID', '阻塞：headless 截图证据失败或过期，请检查并新建案例。');
  else if (!exists('plugin.json')) next = step('acquire', 'INPUT_MISSING', '采集：按 validation/acquisition.md prepare → MCP 真实点击根复制 → 立即 capture。');
  else if (!inputValid) next = step('blocked', 'INPUT_INVALID', '阻塞：记录输入契约问题，不改写 JSON 绕过。');
  else if (!exists('render.html')) next = step('render', null, 'render');
  else if (!renderCurrent) next = step('blocked', 'RENDER_STALE', '阻塞：渲染证据缺失或过期，请检查并建立新案例。');
  else if (!primary?.files.includes('01-reference.png')) next = step('reference', 'REFERENCE_MISSING', '取得设计原图：运行固定采集工具 reference，并用像素工具 info 核验。');
  else if (!primary.files.includes('02-actual.png')) next = step('screenshot', 'SCREENSHOT_MISSING', '截图：运行 pnpm validate:screenshot，使用已确认的 Chrome/视口/DPR；核验 ready/errors、资源、缩放与色彩证据。');
  else if (!primary.current) next = primary.metrics ? step('blocked', 'T0_STALE', '阻塞：检查过期/不完整证据，新建案例复测。') : step('compare', 'T0_MISSING', 'compare');
  else if (!primary.t4.current) next = primary.t4.metrics ? step('blocked', 'T4_STALE', '阻塞：检查 T4 过期/不完整证据。') : step('compare', 'T4_MISSING', 'compare');
  else next = step('review', null, '目视参考图和实际图的全图及关键区域，复核内容、布局、颜色、边框、阴影和裁剪；同步 report/issues/case，数值达标不自动 passed，未解决 P2 最高 reviewed。');
  return { directory: dir, recordedStatus: metadata.status,
    recordedRuleVersion: metadata.validationRuleVersion ?? null, currentRuleVersion: VALIDATION_RULE_VERSION,
    stage, blocked: stage === 'blocked', reasonCodes: reason ? [reason] : [],
    allowedActions: stage === 'blocked' ? ['summary', 'new-case'] : [stage],
    headlessEvidenceCurrent: headlessBlocked ? false : exists('evidence/headless-capture.json') ? true : null,
    next, inputValid, renderCurrent,
    renderUrl: exists('render.html') ? pathToFileURL(path.join(dir, 'render.html')).href : null,
    warnings, groups };
};

// Read-only projection of the existing inspector. Recorded flags never replace its integrity gates.
const summarizeCase = (directory, state = inspectCase(directory)) => {
  const dir = state.directory;
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const metadata = read('case.json');
  const evidence = Object.fromEntries(['case.json', 'plugin.json', 'report.md', 'issues.md',
    'evidence/acquisition-receipt.json', 'evidence/render-info.json',
    'evidence/headless-capture-start.json', 'evidence/headless-capture.json', 'actual/geometry.json']
    .map(file => [file, fs.existsSync(path.join(dir, file)) ? path.join(dir, file) : null]));
  let receipt = null;
  if (evidence['evidence/headless-capture.json']) {
    try { receipt = read('evidence/headless-capture.json'); }
    catch { receipt = { status: 'unreadable' }; }
  }
  const metrics = (value) => value ? Object.fromEntries(['algorithmVersion', 'tolerance', 'width', 'height',
    'mismatchRatio', 'meanAbsoluteError', 'diffBounds'].map(key => [key, value[key] ?? null])) : null;
  const elapsed = receipt ? Date.parse(receipt.finishedAt) - Date.parse(receipt.startedAt) : NaN;
  return {
    schemaVersion: 1, directory: dir, sourceKind: metadata.sourceKind ?? null,
    identity: { projectId: metadata.projectId ?? null, imageId: metadata.imageId ?? null,
      cached: metadata.inputSource?.identity ?? null, match: metadata.inputSource?.identityMatch?.match ?? null },
    recordedStatus: state.recordedStatus, recordedRuleVersion: state.recordedRuleVersion,
    currentRuleVersion: state.currentRuleVersion, review: metadata.review ?? null,
    stage: state.stage, blocked: state.blocked, reasonCodes: state.reasonCodes, allowedActions: state.allowedActions,
    next: state.next, inputValid: state.inputValid, renderCurrent: state.renderCurrent,
    renderUrl: state.renderUrl,
    resultsUrl: fs.existsSync(path.join(dir, 'results.html')) ? pathToFileURL(path.join(dir, 'results.html')).href : null,
    warnings: state.warnings, evidence,
    capture: receipt ? {
      status: receipt.status ?? null, evidenceCurrent: state.headlessEvidenceCurrent,
      browser: receipt.browser?.product ?? null, viewport: receipt.viewport ?? null,
      browserZoomVerified: receipt.browserZoomVerified ?? null,
      zoomVerification: { method: receipt.zoomVerification?.method ?? null,
        before: receipt.zoomVerification?.before?.cssVisualViewport ?? null,
        after: receipt.zoomVerification?.after?.cssVisualViewport ?? null },
      colorSpaceVerified: receipt.colorSpaceVerified ?? null, comparisonSpace: receipt.comparisonSpace ?? null,
      readiness: receipt.readiness ? Object.fromEntries(['ready', 'errors', 'fontsStatus', 'failedFontFaces',
        'badImages', 'imageCount', 'width', 'height', 'dpr'].map(key => [key, receipt.readiness[key] ?? null])) : null,
      resourceFailures: receipt.resourceFailures ?? null, scriptExceptions: receipt.scriptExceptions ?? null,
      startedAt: receipt.startedAt ?? null, finishedAt: receipt.finishedAt ?? null,
      durationMs: Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null,
      error: receipt.error ?? null, limitations: receipt.limitations ?? [],
    } : null,
    groups: state.groups.map(group => ({ name: group.name, directory: path.join(dir, group.name), files: group.files,
      t0: { current: group.current, metrics: metrics(group.metrics) },
      t4: { current: group.t4.current, metrics: metrics(group.t4.metrics) },
      pixelConditionsMet: group.pixelConditionsMet })),
  };
};

const compareCase = (directory, group = 'actual') => {
  if (!/^(actual(?:-[a-zA-Z0-9-]+)?|dds-vs-design)$/.test(group)) throw new Error('非法对比组名称');
  const state = inspectCase(directory);
  if (!state.renderCurrent) throw new Error('须先取得有效输入与当前渲染证据');
  if (state.reasonCodes.includes('HEADLESS_EVIDENCE_INVALID')) throw new Error('须先取得有效 headless 截图证据');
  const dir = path.join(state.directory, group);
  for (const file of ['01-reference.png', '02-actual.png']) {
    if (!fs.existsSync(path.join(dir, file))) throw new Error(`缺少 ${group}/${file}`);
  }
  const existing = state.groups.find((item) => item.name === group);
  let generated = false;
  for (const [prefix, tolerance, current] of [['03-t0', 0, existing?.current], ['05-t4', 4, existing?.t4.current]]) {
    if (current) continue;
    for (const suffix of ['metrics.json', 'diff.png', 'overlay.png']) {
      if (fs.existsSync(path.join(dir, `${prefix}.${suffix}`))) throw new Error('对比证据已存在；不覆盖，请检查结果或新建案例');
    }
    const result = spawnSync(process.execPath, [ path.join(__dirname, 'validation-pixels.js'),
      '-A', path.join(dir, '01-reference.png'), '-B', path.join(dir, '02-actual.png'),
      '-Out', path.join(dir, prefix), '-Tolerance', String(tolerance)], { encoding: 'utf8', windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(`像素比较 blocked：${result.error?.message || result.stderr || result.stdout}`);
    // The overlay is tolerance-independent; keep one copy after verifying it is identical.
    if (tolerance === 4) {
      const t0Overlay = path.join(dir, '03-t0.overlay.png'), t4Overlay = path.join(dir, '05-t4.overlay.png');
      if (fs.existsSync(t0Overlay) && fs.existsSync(t4Overlay) && hash(t0Overlay) === hash(t4Overlay)) fs.unlinkSync(t4Overlay);
    }
    generated = true;
  }
  if (!generated) throw new Error('对比证据已存在；不覆盖');

  return inspectCase(directory);
};

const writeResults = (directory) => {
  const state = inspectCase(directory);
  const dir = state.directory;
  const sections = state.groups.map((group) => {
    const metrics = group.t4.metrics;
    const summary = metrics ? (group.t4.current ? 'T4 证据哈希已核验（不代表验收通过）' : '证据过期或不完整，以下仅为历史指标')
      + `；超差像素 ${(metrics.mismatchRatio * 100).toFixed(4)}%；RGB MAE ${metrics.meanAbsoluteError}；容差 ${metrics.tolerance}；${metrics.width} × ${metrics.height}` : (group.metrics && !group.current ? 'T0 证据过期或不完整，以下仅为历史指标；T4 尚未比较' : 'T4 尚未比较');
    return `<section><h2>${escape(group.name)}</h2><p>${group.name === 'actual' ? '全图主对比' : '局部/辅助诊断，不能替代全图'}；低比例不证明内容完整或不存在局部缺陷。</p><p>${escape(summary)}</p><div class="images">${group.files.filter((file) => file.endsWith('.png')).map((file) => {
      const url = `${encodeURIComponent(group.name)}/${encodeURIComponent(file)}`;
      return `<figure><figcaption>${escape(file)}</figcaption><a href="${url}"><img loading="lazy" src="${url}" alt="${escape(file)}"></a></figure>`;
    }).join('')}</div>${`<pre>T0 留档：${escape(JSON.stringify(group.metrics, null, 2))}\nT4 主判：${escape(JSON.stringify(metrics, null, 2))}</pre><p>全图 T4 &lt;10% 且 MAE ≤4 仅为数值条件，4 是通道强度差、不是位移容差。必须目视参考图和实际图，复核内容、布局、颜色、边框、阴影与裁剪，不能只看实际图或 diffBounds；局部达标不能豁免缺陷。未解决 P2 最高 reviewed，确认硬门槛失败为 failed，必要证据或检查不足为 pending/blocked；不自动通过或修改记录状态。</p>`}</section>`;
  }).join('');
  const documents = ['report.md', 'issues.md'].map((file) => `<section><h2><a href="${file}">${file}</a></h2><pre>${escape(fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file), 'utf8') : '未记录')}</pre></section>`).join('');
  // Disposable, explicitly refreshed presentation only; never edit case/report/issues or evidence.
  const output = path.join(dir, 'results.html');
  fs.writeFileSync(output, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'"><title>验证结果</title><style>body{font:14px system-ui;margin:24px;color:#222}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f5f5f5;padding:12px}.images{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0;max-width:46%}img{max-width:100%;height:auto}section{margin:24px 0}</style><h1>JSON → HTML 验证结果</h1><p>只读结果快照，不执行比较、不修复布局；图片显示可缩放，原始指标不缩放。</p><p>记录状态：${escape(state.recordedStatus)}；下一步：${escape(state.next)}</p><pre>${escape(state.warnings.join('\n') || '无工具警告；环境、基准和目视检查仍须人工确认。')}</pre>${state.renderUrl ? `<a href="${escape(state.renderUrl)}">打开机械渲染 HTML</a>` : ''}${sections}${documents}</html>`);
  return pathToFileURL(output).href;
};

// Persist each successful measurement before any separate screenshot call can time out.
const readMeasurement = (source) => {
  const data = JSON.parse(source);
  if (data?.isError) throw new Error('MCP 测量失败，禁止保存为快照');
  if (data?.schemaVersion === 1 && ['json-render', 'official-dom'].includes(data.kind)) return data;
  const outputs = data?.content?.filter((item) => item.type === 'text' && /```json\s/.test(item.text || '')) || [];
  if (outputs.length !== 1) throw new Error('未取得唯一有效测量结果');
  const match = /```json\s*([\s\S]*?)```/.exec(outputs[0].text);
  if (!match) throw new Error('测量输出格式无效');
  return JSON.parse(match[1]);
};

const saveMeasurement = (directory, snapshot) => {
  const positive = (value) => Number.isFinite(value) && value > 0;
  if (snapshot?.schemaVersion !== 1 || !['json-render', 'official-dom'].includes(snapshot.kind)
    || typeof snapshot.url !== 'string' || !Array.isArray(snapshot.errors)
    || !positive(snapshot.viewport?.width) || !positive(snapshot.viewport?.height)
    || !positive(snapshot.viewport?.deviceScaleFactor) || !Array.isArray(snapshot.nodes) || !snapshot.nodes.length
    || snapshot.nodes.some((node) => typeof node?.path !== 'string'
      || ['left', 'top', 'width', 'height'].some((key) => !Number.isFinite(node.rect?.[key])))) {
    throw new Error('测量快照缺失或无效；不写入 undefined/包装层/不完整数据');
  }
  if (new Set(snapshot.nodes.map((node) => node.path)).size !== snapshot.nodes.length) {
    throw new Error('测量快照 path 重复；不写入无法唯一对应的节点');
  }
  const dir = path.resolve(directory);
  JSON.parse(fs.readFileSync(path.join(dir, 'case.json'), 'utf8'));
  const output = path.join(dir, 'actual', snapshot.kind === 'json-render' ? 'geometry.json' : 'official-geometry.json');
  if (fs.existsSync(output)) throw new Error('测量证据已存在；不覆盖');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' });
  return output;
};

const runCase = (directory) => {
  let state = inspectCase(directory);
  if (state.stage === 'render') {
    if (fs.existsSync(path.join(state.directory, 'evidence/render-info.json'))) throw new Error('已有渲染摘要但 HTML 缺失；不覆盖，请检查证据');
    renderCase(directory);
    state = inspectCase(directory);
  }
  if (state.stage === 'compare') state = compareCase(directory);
  return { ...state, resultsUrl: writeResults(directory) };
};

if (require.main === module) {
  try {
    const [command, directory, ...args] = process.argv.slice(2);
    const compact = args.includes('--summary');
    const positional = args.filter(arg => arg !== '--summary');
    const [group] = positional;
    if (!directory || !['run', 'status', 'summary', 'render', 'compare', 'results', 'record-measure'].includes(command)
      || positional.length > 1 || args.filter(arg => arg === '--summary').length > 1
      || (compact && !['run', 'status', 'render', 'compare'].includes(command))
      || (command === 'summary' && args.length)) {
      throw new Error('用法：pnpm validate <run|status|summary|render|compare|results|record-measure> <案例目录> [对比组 / 测量输出文件] [--summary]');
    }
    if (command === 'record-measure') {
      if (!group) throw new Error('record-measure 需要固定测量工具的输出文件');
      console.log(saveMeasurement(directory, readMeasurement(fs.readFileSync(group, 'utf8'))));
    }
    else if (command === 'summary') console.log(JSON.stringify(summarizeCase(directory), null, 2));
    else if (command === 'run') {
      const state = runCase(directory);
      console.log(JSON.stringify(compact ? summarizeCase(directory, state) : state, null, 2));
    }
    else if (command === 'results') console.log(writeResults(directory));
    else {
      if (command === 'render') {
        inspectCase(directory);
        if (fs.existsSync(path.join(path.resolve(directory), 'render.html')) || fs.existsSync(path.join(path.resolve(directory), 'evidence/render-info.json'))) throw new Error('渲染证据已存在；不覆盖，请新建案例');
        renderCase(directory);
      }
      const state = command === 'compare' ? compareCase(directory, group) : inspectCase(directory);
      console.log(JSON.stringify(compact ? summarizeCase(directory, state) : state, null, 2));
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { meetsPixelConditions, inspectCase, summarizeCase, compareCase, writeResults, runCase, readMeasurement, saveMeasurement };
