// Read-only structural/geometry comparison. Paths identify locations, not business identity.
const fs = require('node:fs');
const crypto = require('node:crypto');
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const pointer = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

const compareJson = (before, after) => {
  const changes = [];
  const visit = (a, b, location) => {
    if (a === b) return;
    const objectA = a !== null && typeof a === 'object';
    const objectB = b !== null && typeof b === 'object';
    if (!objectA || !objectB || Array.isArray(a) !== Array.isArray(b)) {
      changes.push({ path: location, kind: 'changed', before: a, after: b });
      return;
    }
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const key of keys) {
      const path = `${location}/${pointer(key)}`;
      if (!Object.hasOwn(a, key)) changes.push({ path, kind: 'added', after: b[key] });
      else if (!Object.hasOwn(b, key)) changes.push({ path, kind: 'removed', before: a[key] });
      else visit(a[key], b[key], path);
    }
  };
  visit(before, after, '');
  return { changeCount: changes.length, changes,
    warning: 'JSON Pointer compares structural positions, not node identity; insertion/reordering can cause cascading differences.' };
};

const compareGeometry = (before, after, tolerance = 0.5, mapping) => {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error('几何容差必须为非负 CSS px');
  const index = (snapshot) => {
    const nodes = Array.isArray(snapshot) ? snapshot : snapshot?.nodes;
    if (!Array.isArray(nodes)) throw new Error('几何输入必须是测量快照或节点数组');
    const result = new Map();
    for (const node of nodes) {
      if (typeof node.path !== 'string' || result.has(node.path)) throw new Error('几何 path 缺失或重复');
      if (!['left', 'top', 'width', 'height'].every((key) => Number.isFinite(node.rect?.[key]))) throw new Error('几何 rect 必须包含有限数值');
      result.set(node.path, node);
    }
    return result;
  };
  if (mapping === undefined && (before?.kind === 'official-dom' || after?.kind === 'official-dom')) {
    throw new Error('官方 DOM 几何必须提供显式对应表，不能按树路径自动配对');
  }
  const a = index(before), b = index(after);
  const pairs = mapping === undefined
    ? [...a.keys()].filter((key) => b.has(key)).map((key) => ({ before: key, after: key }))
    : mapping;
  if (!Array.isArray(pairs)) throw new Error('对应表必须是 [{before,after}] 数组');
  const usedA = new Set(), usedB = new Set();
  const rows = pairs.map((pair) => {
    const x = a.get(pair.before), y = b.get(pair.after);
    if (!x || !y || usedA.has(pair.before) || usedB.has(pair.after)) throw new Error('对应表包含未知或重复节点');
    usedA.add(pair.before); usedB.add(pair.after);
    const delta = Object.fromEntries(['left', 'top', 'width', 'height'].map((key) => [key, y.rect[key] - x.rect[key]]));
    const maxDelta = Math.max(...Object.values(delta).map(Math.abs));
    const changedFields = ['tag', 'text', 'fontFamily', 'fontSize', 'lineHeight', 'display', 'position']
      .filter((key) => x[key] !== y[key]).map((key) => ({ key, before: x[key], after: y[key] }));
    return { beforePath: pair.before, afterPath: pair.after, before: x.rect, after: y.rect,
      delta, maxDelta, overTolerance: maxDelta > tolerance, changedFields };
  });
  return { tolerance, coordinateUnit: 'CSS px (viewport-relative)', matching: mapping === undefined ? 'same-path' : 'explicit-map',
    environments: { before: before?.viewport ?? null, after: after?.viewport ?? null },
    warning: 'Confirm viewport, scroll, DPR and node correspondence; same path does not prove identity after reordering.',
    compared: rows.length, overTolerance: rows.filter((row) => row.overTolerance).length,
    maxDelta: Math.max(0, ...rows.map((row) => row.maxDelta)),
    unmatchedBefore: [...a.keys()].filter((key) => !usedA.has(key)),
    unmatchedAfter: [...b.keys()].filter((key) => !usedB.has(key)), rows };
};

if (require.main === module) {
  try {
    const [mode, beforePath, afterPath, output, tolerance, mapPath] = process.argv.slice(2);
    if (!['json', 'geometry'].includes(mode) || !beforePath || !afterPath || !output
      || (mode === 'json' && tolerance !== undefined)) throw new Error('用法：node scripts/validation/validation-compare.js json|geometry <before.json> <after.json> <output.json> [几何容差=0.5] [对应表.json]');
    const before = fs.readFileSync(beforePath, 'utf8'), after = fs.readFileSync(afterPath, 'utf8');
    const mapText = mapPath ? fs.readFileSync(mapPath, 'utf8') : null;
    const report = mode === 'json' ? compareJson(JSON.parse(before), JSON.parse(after))
      : compareGeometry(JSON.parse(before), JSON.parse(after), tolerance === undefined ? 0.5 : Number(tolerance), mapText ? JSON.parse(mapText) : undefined);
    const result = { schemaVersion: 1, mode,
      inputs: { before: { path: beforePath, sha256: hash(before) }, after: { path: afterPath, sha256: hash(after) },
        ...(mapText ? { mapping: { path: mapPath, sha256: hash(mapText) } } : {}) },
      toolSha256: hash(fs.readFileSync(__filename)), ...report };
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    console.log(output);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { compareJson, compareGeometry };
