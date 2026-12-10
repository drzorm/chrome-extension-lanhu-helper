// Fixed font mapping facts: declared design family per text node vs the platform
// fonts Chromium actually used (captured in the headless receipt). Facts only.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });

const declaredFamilies = (family) => {
  if (typeof family !== 'string') return [];
  return family.split(',').map((part) => part.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
};

const run = (directory) => {
  directory = path.resolve(directory);
  const pluginFile = path.join(directory, 'plugin.json');
  const geometryFile = path.join(directory, 'actual/geometry.json');
  const receiptFile = path.join(directory, 'evidence/headless-capture.json');
  for (const file of [pluginFile, geometryFile, receiptFile]) if (!fs.existsSync(file)) throw new Error(`缺少固定证据：${file}`);
  const receipt = readJson(receiptFile);
  if (receipt.status !== 'captured') throw new Error('截图回执不是 captured');
  if (!receipt.glyphEvidence || !Array.isArray(receipt.glyphEvidence.nodes)) throw new Error('截图回执缺少 glyphEvidence（需新工具采集的案例）');
  const geometry = readJson(geometryFile);
  const nodes = new Map((geometry.nodes || []).map((node) => [node.path, node]));
  const actual = new Map(receipt.glyphEvidence.nodes.map((node) => [node.path, node]));
  const declaredByPath = new Map();
  const visit = (node, treePath) => {
    const family = node?.style?.fontFamily;
    if (typeof family === 'string') declaredByPath.set(treePath, { family: declaredFamilies(family), raw: family,
      fontWeight: node?.style?.fontWeight ?? null });
    for (const [index, child] of (node?.children || []).entries()) visit(child, `${treePath}/${index}`);
  };
  const roots = Array.isArray(readJson(pluginFile)) ? readJson(pluginFile) : [readJson(pluginFile)];
  for (const [index, root] of roots.entries()) visit(root, String(index));
  const rows = [];
  const familySummary = new Map();
  for (const [treePath, declared] of declaredByPath) {
    const measured = nodes.get(treePath);
    if (!measured || measured.tag !== 'SPAN') continue; // only rendered text nodes
    const evidence = actual.get(treePath);
    const families = evidence?.status === 'ok' ? evidence.families : [];
    const actualNames = families.map((family) => family.familyName);
    const matched = declared.family.some((name) => actualNames.includes(name));
    const row = { path: treePath, text: typeof measured.text === 'string' ? measured.text.slice(0, 40) : null,
      declared: declared.family, declaredRaw: declared.raw, declaredWeight: declared.fontWeight,
      actual: families, status: evidence?.status ?? 'missing', matchedDeclaredFamily: matched };
    rows.push(row);
    for (const name of declared.family) {
      const entry = familySummary.get(name) || { declaredFamily: name, nodes: 0, matched: 0, fallback: 0, unknown: 0, actualFamilies: {} };
      entry.nodes += 1;
      if (matched) entry.matched += 1;
      else if (evidence?.status === 'ok') entry.fallback += 1;
      else entry.unknown += 1;
      for (const actualName of actualNames) entry.actualFamilies[actualName] = (entry.actualFamilies[actualName] || 0) + 1;
      familySummary.set(name, entry);
    }
  }
  const summary = {
    schemaVersion: 1, kind: 'font-audit',
    caseDirectory: directory,
    inputs: { plugin: { file: pluginFile, sha256: hash(pluginFile) },
      geometry: { file: geometryFile, sha256: hash(geometryFile) },
      receipt: { file: receiptFile, sha256: hash(receiptFile) } },
    glyphMethod: receipt.glyphEvidence.method,
    counts: { declaredTextNodes: declaredByPath.size, comparedTextNodes: rows.length,
      matchedNodes: rows.filter((row) => row.matchedDeclaredFamily).length,
      fallbackNodes: rows.filter((row) => !row.matchedDeclaredFamily && row.status === 'ok').length,
      unknownNodes: rows.filter((row) => row.status !== 'ok').length },
    families: [...familySummary.values()].sort((a, b) => b.nodes - a.nodes),
    nodes: rows,
    toolSha256: hash(__filename),
    limitations: [
      'actual 来自 CDP CSS.getPlatformFontsForNode：证明实际参与渲染的族，不证明字体文件版本或字形轮廓。',
      'matchedDeclaredFamily 仅做族名字符串相等；别名/本地化族名需人工解释。',
      'fallback 表示声明族未出现在实际族中，不等同排版缺陷或换行原因。',
    ],
  };
  const evidence = path.join(directory, 'evidence', `font-audit-${hash(receiptFile).slice(0, 8)}.json`);
  writeJson(evidence, summary);
  return { caseDirectory: directory, summary: evidence, counts: summary.counts };
};

if (require.main === module) {
  try {
    const [directory, ...extra] = process.argv.slice(2);
    if (!directory || extra.length) throw new Error('用法：node validation-font-audit.js <案例目录>');
    console.log(JSON.stringify(run(directory), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { run, declaredFamilies };