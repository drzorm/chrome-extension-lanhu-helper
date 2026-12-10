// Fixed source-paint facts for CSS-candidate review: read the cached original layer
// document and report the paint/effect fields of the requested layers. It never
// claims CSS equivalence; the `simpleFlatPaintCandidate` flag is a narrow fact gate.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx' });

const readManifest = (file) => {
  const value = readJson(file);
  if (typeof value?.imageData !== 'string' || !value.imageData) throw new Error('清单需要 imageData 路径');
  const layers = value?.layers;
  if (!Array.isArray(layers) || !layers.length) throw new Error('layers 需为非空数组');
  const seen = new Set();
  return { imageData: path.resolve(path.dirname(path.resolve(file)), value.imageData),
    layers: layers.map((layer) => {
      const id = layer?.id;
      if ((typeof id !== 'string' && typeof id !== 'number') || id === '' || seen.has(String(id))) {
        throw new Error(`图层 id 非法或重复：${id}`);
      }
      seen.add(String(id));
      return { id, role: typeof layer.role === 'string' ? layer.role : null };
    }) };
};

const enabled = (list) => (Array.isArray(list) ? list.filter((item) => item && item.isEnabled !== false) : []);
const colorAlpha = (color) => (Array.isArray(color) ? color[3] : undefined);

const factsFor = (layer) => {
  const fills = enabled(layer.fills);
  const borders = enabled(layer.borders);
  const shadows = enabled(layer.shadow);
  const fillsOpaque = fills.every((fill) => fill.type === 'color'
    && colorAlpha(fill.color) === 1 && (fill.opacity ?? 1) === 1);
  const simpleFlatPaintCandidate = layer.type === 'shape'
    && fills.length === 1 && fillsOpaque
    && borders.length === 0 && shadows.length === 0
    && !layer.hasClippingMask && !layer.shouldBreakMaskChain
    && !layer.blur?.isEnabled
    && (layer.layers === undefined || (Array.isArray(layer.layers) && layer.layers.length === 0))
    && !layer.rotation && !layer.isFlippedHorizontal && !layer.isFlippedVertical;
  return {
    type: layer.type ?? null,
    name: layer.name ?? null,
    isVisible: layer.isVisible ?? null,
    frame: layer.layerOriginFrame ?? null,
    fills: fills.map((fill) => ({ type: fill.type ?? null, color: fill.color ?? null,
      opacity: fill.opacity ?? 1, gradient: fill.gradient ? { type: fill.gradient.type ?? null,
        angle: fill.gradient.angle ?? null, stops: Array.isArray(fill.gradient.colorStops) ? fill.gradient.colorStops.length : null } : null })),
    borders: borders.map((border) => ({ type: border.type ?? null, color: border.color ?? null,
      thickness: border.thickness ?? null, position: border.position ?? null, opacity: border.opacity ?? 1 })),
    shadows: shadows.map((shadow) => ({ type: shadow.type ?? null, color: shadow.color ?? null,
      offsetX: shadow.offsetX ?? null, offsetY: shadow.offsetY ?? null, blurRadius: shadow.blurRadius ?? null,
      spread: shadow.spread ?? null, opacity: shadow.opacity ?? 1 })),
    radius: layer.radius ?? null,
    opacity: layer.opacity ?? null,
    hasClippingMask: layer.hasClippingMask ?? null,
    shouldBreakMaskChain: layer.shouldBreakMaskChain ?? null,
    rotation: layer.rotation ?? null,
    isFlippedHorizontal: layer.isFlippedHorizontal ?? null,
    isFlippedVertical: layer.isFlippedVertical ?? null,
    blurEnabled: layer.blur?.isEnabled ?? null,
    childCount: Array.isArray(layer.layers) ? layer.layers.length : null,
    ddsImage: layer.ddsImage ? { imageUrl: typeof layer.ddsImage.imageUrl === 'string' ? layer.ddsImage.imageUrl : null } : null,
    simpleFlatPaintCandidate,
    ps: layer.type === 'shapeLayer' || layer.fill !== undefined || layer.layerEffects !== undefined
      ? {
          frame: layer._orgBounds ?? null,
          realFrame: layer.realFrame ?? null,
          fill: layer.fill ?? null,
          layerEffects: layer.layerEffects ?? null,
          path: layer.path
            ? {
                bounds: layer.path.bounds ?? null,
                components: Array.isArray(layer.path.pathComponents) ? layer.path.pathComponents.length : null,
              }
            : null,
          ddsImages: layer.ddsImages ?? null,
        }
      : null,
  };
};

const run = (manifestFile) => {
  manifestFile = path.resolve(manifestFile);
  const manifest = readManifest(manifestFile);
  if (!fs.existsSync(manifest.imageData)) throw new Error(`缺少 imageData：${manifest.imageData}`);
  const data = readJson(manifest.imageData);
  const byId = new Map();
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if ((typeof node.id === 'string' || typeof node.id === 'number') && !byId.has(node.id)) byId.set(node.id, node);
    for (const child of Array.isArray(node.layers) ? node.layers : []) visit(child);
    for (const child of Array.isArray(node.children) ? node.children : []) visit(child);
  };
  for (const root of Array.isArray(data?.info) ? data.info : []) visit(root);
  const layers = manifest.layers.map((entry) => {
    const layer = byId.get(entry.id);
    if (!layer) return { id: entry.id, role: entry.role, status: 'not-found' };
    return { id: entry.id, role: entry.role, status: 'found', facts: factsFor(layer) };
  });
  const summary = {
    schemaVersion: 1, kind: 'source-paint',
    manifest: { path: manifestFile, sha256: hash(manifestFile) },
    inputs: { imageData: { file: manifest.imageData, sha256: hash(manifest.imageData) } },
    layers, toolSha256: hash(__filename),
    limitations: [
      '只读取指定图层的已声明绘制字段；不推断未声明子层、遮挡区域或缩放后的像素外观。',
      'simpleFlatPaintCandidate 仅表示单一不透明纯色、无描边/阴影/裁剪/旋转/子层，不等于该形状可等价编译为 CSS。',
      'PS shapeLayer 的 ps 字段只转述 fill/layerEffects/path 等已声明事实（数值 id 也支持），不把它们自动视为 CSS 等价。',
      '不对“现有规则应转换却未转换”下结论。',
    ],
  };
  const evidence = path.join(path.dirname(manifestFile), `source-paint-${hash(manifestFile).slice(0, 8)}.json`);
  writeJson(evidence, summary);
  return { manifest: manifestFile, summary: evidence,
    layers: layers.map((layer) => ({ id: layer.id, status: layer.status,
      simpleFlatPaintCandidate: layer.facts?.simpleFlatPaintCandidate ?? null })) };
};

if (require.main === module) {
  try {
    const [manifestFile, ...extra] = process.argv.slice(2);
    if (!manifestFile || extra.length) throw new Error('用法：node validation-source-paint.js <清单.json>');
    console.log(JSON.stringify(run(manifestFile), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { run, factsFor };