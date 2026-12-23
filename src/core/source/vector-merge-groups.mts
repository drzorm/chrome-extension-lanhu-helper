import { supportsVectorEffect as supported_effect } from '../conversion/rules/paint/vector-fill.mts';
import type { LayerPaintEvidence, LayerPaintRecord } from '../conversion/rules/paint/vector-paint.mts';
import { resolveRectangleSvg as resolve_rectangle_svg } from '../conversion/rules/paint/vector-svg-paint.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import { isStandardEllipse as is_standard_ellipse } from './curve-shapes.mts';
import { compileIconSvg } from './icon-svg.mts';
import type { RawLayerIndex } from './layer-index.mts';
import { isRectangle as is_rectangle } from './rectangle.mts';
import { enabledSourceEffects as enabled, type SourceFrame, validSourceFrame } from './shape-facts.mts';
import type { VectorGroupLayer } from './vector-groups.mts';
import type { VectorAliasIndex } from './vector-index.mts';

type Style = Record<string, unknown>;
type ResolveVectorStyles = (value: unknown, index: VectorAliasIndex, style?: Style) => Style | null;
type Children = Map<unknown, VectorGroupLayer[]>;
type Counts = RawLayerIndex['idCounts'];
type RawNodes = VectorGroupLayer[];
interface MergedBase {
  rectangles?: never;
  layerId: unknown;
  frame: SourceFrame;
  responsive?: unknown;
  requiredLayerIds?: unknown[];
  excludedLayerIds?: unknown[];
  textLayerIds?: unknown[];
}
export interface MergedRecord extends LayerPaintRecord {
  color?: string | null;
}
export interface MergedStyleEvidence extends MergedBase {
  styles: Style;
  layerPaint?: never;
  plate?: never;
  records?: never;
}
export interface MergedLayerPaintEvidence extends MergedBase {
  layerPaint: LayerPaintEvidence;
  styles?: never;
  plate?: never;
  records?: never;
}
export interface MergedPlateEvidence extends MergedBase {
  rectangleFallback?: MergedRectanglesEvidence;
  plate: {
    color?: unknown;
    owners: unknown[];
    radius: number;
    border: { width: number; color: string | null } | null;
  };
  records: MergedRecord[];
  styles?: never;
  layerPaint?: never;
}
// These are existing wire variants, not new tags or a normalized output object.
export type MergedEvidence =
  | MergedStyleEvidence
  | MergedLayerPaintEvidence
  | MergedPlateEvidence
  | MergedRectanglesEvidence;
interface MergePorts {
  resolveVectorStyles: ResolveVectorStyles;
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
// One resolver alias entry for an already-evaluated value. Spreads stay inline
// so the computed key still coerces before the spread's getters run.
const aliasSlots = (url: unknown, value: unknown): VectorAliasIndex => ({
  [url as PropertyKey]: value,
});
const axes = ['x', 'y'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const centeredPositions: readonly unknown[] = ['center', '中心边框'];
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const neutralOpacity: readonly unknown[] = [undefined, 100];
const neutralBlendMode: readonly unknown[] = [undefined, 0];
const curveModes: readonly unknown[] = [1, 4];
const finiteBox = (box: SourceFrame | null | undefined): box is SourceFrame =>
  Boolean(box && frameKeys.every((key) => finite(box[key])) && box.width > 0 && box.height > 0);

// Compile only effect-free rectangular paint and small independent icon assets.
// Owner ids let the renderer omit paint already represented by schema children.
const compileLayerPaint = (
  frame: SourceFrame,
  nodes: RawNodes,
  childrenByParent: Children,
  ports: MergePorts
): LayerPaintEvidence | null => {
  if (!finiteBox(frame)) return null;
  const clean = (node: VectorGroupLayer) =>
    node &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.blur?.isEnabled &&
    !node.shouldBreakMaskChain &&
    (node.rotation === undefined ||
      node.rotation === 0 ||
      (finite(node.rotation) && (node.rotation as number) % 360 === 0)) &&
    (node.opacity === undefined || node.opacity === 100) &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.layers === undefined || Array.isArray(node.layers)) &&
    effectKeys.every((key) => node[key] === undefined || Array.isArray(node[key])) &&
    !enabled(node.shadow).length;
  const blank = (node: VectorGroupLayer) => is_rectangle(node) && effectKeys.every((key) => !enabled(node[key]).length);
  const children = (node: VectorGroupLayer) =>
    [...new Set([...((node.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(node.id) || [])])].filter(
      (child) => child.isVisible !== false
    );
  const contained = (box: SourceFrame | null | undefined, clip: SourceFrame) =>
    finiteBox(box) &&
    box.x >= clip.x - 1e-6 &&
    box.y >= clip.y - 1e-6 &&
    box.x + box.width <= clip.x + clip.width + 1e-6 &&
    box.y + box.height <= clip.y + clip.height + 1e-6;
  const records: LayerPaintEvidence['records'] = [];
  // Records store frame-relative boxes so reused exports compare equal.
  const rel = (b: SourceFrame) => ({ x: b.x - frame.x, y: b.y - frame.y, width: b.width, height: b.height });
  const seen = new Set<VectorGroupLayer>();
  const sourceUrls = new Set(
    nodes
      .filter((node) =>
        frameKeys.every(
          (key) => finite(node.layerOriginFrame?.[key]) && Math.abs(node.layerOriginFrame[key] - frame[key]) <= 1e-6
        )
      )
      .map((node) => node.ddsImage?.imageUrl)
      .filter((value) => Boolean(value))
  );
  const visit = (node: VectorGroupLayer, current: unknown[], clip: SourceFrame): boolean => {
    if (node?.opacity === 0 && !node.hasClippingMask && !node.shouldBreakMaskChain) return true;
    const leafAsset =
      node?.type === 'shape' &&
      !is_rectangle(node) &&
      !children(node).length &&
      (node.ddsImage?.imageUrl || node.image?.imageUrl);
    if (
      !node ||
      seen.has(node) ||
      !clean(leafAsset ? { ...node, rotation: 0, isFlippedHorizontal: false, isFlippedVertical: false } : node) ||
      !node.id
    )
      return false;
    seen.add(node);
    let owners = [...current, node.id];
    const box = node.layerOriginFrame;
    if (
      node.type === 'shape' &&
      node.isClosed === false &&
      box &&
      (box.width === 0 || box.height === 0) &&
      [box.x, box.y, box.width, box.height].every(finite) &&
      !node.hasClippingMask &&
      !enabled(node.fills).length &&
      enabled(node.borders).length === 1 &&
      node.points?.length === 2 &&
      node.points.every(
        (point) =>
          point.hasCurveFrom === false && point.hasCurveTo === false && finite(point.point?.x) && finite(point.point?.y)
      )
    ) {
      const border = enabled(node.borders)[0];
      const color = color_css(border.color, border.opacity);
      if (
        !supported_effect(border) ||
        border.type !== 'color' ||
        !color ||
        border.thickness !== 1 ||
        !centeredPositions.includes(border.position) ||
        node.borderOptions?.dashPattern?.length ||
        node.startMarkerType ||
        node.endMarkerType
      )
        return false;
      const line = box.width === 0 ? { ...box, x: box.x - 0.5, width: 1 } : { ...box, y: box.y - 0.5, height: 1 };
      if (!contained(line, clip)) return false;
      records.push({ owners, box: rel(line), paint: { background: color } });
      return true;
    }
    if (!contained(box, clip)) return false;
    if (node.type === 'text') {
      records.push({ owners, text: true, box: rel(box) });
      return true;
    }
    if (node.type === 'layer-group') {
      if (node.hasClippingMask || enabled(node.fills).length || enabled(node.borders).length) return false;
      const entries = children(node);
      if (!entries.length) return !node.ddsImage?.imageUrl && !node.image?.imageUrl;
      const mask = entries[0]?.hasClippingMask ? entries[0] : null;
      if (mask) {
        const radii = Array.isArray(mask.radius) ? mask.radius : [mask.radius || 0];
        if (
          !clean(mask) ||
          !is_rectangle(mask) ||
          (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
          !frameKeys.every(
            (key) => finite(mask.layerOriginFrame?.[key]) && Math.abs(mask.layerOriginFrame[key] - box[key]) <= 1e-6
          )
        )
          return false;
        owners = [...owners, mask.id];
        if (!blank(mask) || !radii.every((r) => r === 0)) {
          records.push({ owners, text: true });
          return true;
        }
      }
      const checkpoint = records.length;
      if (entries.filter((child) => child !== mask).every((child) => visit(child, owners, box))) return true;
      records.length = checkpoint;
      const asset = node.ddsImage || node.image;
      const exported = node.ddsOriginFrame;
      const scanned = new Set<VectorGroupLayer>();
      const hasText = (current: VectorGroupLayer): boolean => {
        if (scanned.has(current)) return true;
        scanned.add(current);
        return current.type === 'text' || children(current).some(hasText);
      };
      if (
        !asset?.imageUrl ||
        sourceUrls.has(asset.imageUrl) ||
        !finiteBox(exported) ||
        exported.width > 32 ||
        exported.height > 32 ||
        !contained(exported, clip) ||
        hasText(node)
      )
        return false;
      const icon = compileIconSvg(node, childrenByParent);
      records.push({
        owners,
        box: rel(exported),
        paint:
          icon && icon.image === asset.imageUrl
            ? { backgroundImage: icon.background, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' }
            : {
                backgroundImage: `url("${asset.imageUrl}")`,
                backgroundSize: '100% 100%',
                backgroundRepeat: 'no-repeat',
              },
      });
      return true;
    }
    if (node.hasClippingMask || children(node).length) return false;
    if (node.type === 'shape' && (is_rectangle(node) || is_standard_ellipse(node))) {
      if (is_rectangle(node) && blank(node)) return true;
      const url = 'https://lanhu.invalid/css-paint';
      const candidate = { ...node, ddsImage: { imageUrl: url }, ddsOriginFrame: box };
      const paint = ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate));
      if (
        !paint ||
        Object.keys(paint).some((key) => !['background', 'border', 'borderRadius', 'boxSizing'].includes(key))
      )
        return false;
      records.push({ owners, box: rel(box), paint });
      return true;
    }
    const asset = node.ddsImage || node.image;
    const exported = node.ddsOriginFrame;
    if (
      node.type === 'shape' &&
      asset?.imageUrl &&
      !sourceUrls.has(asset.imageUrl) &&
      finiteBox(exported) &&
      exported.width <= 32 &&
      exported.height <= 32 &&
      contained(exported, clip)
    ) {
      const icon = compileIconSvg(node, childrenByParent);
      records.push({
        owners,
        box: rel(exported),
        paint:
          icon && icon.image === asset.imageUrl
            ? { backgroundImage: icon.background, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' }
            : {
                backgroundImage: `url("${asset.imageUrl}")`,
                backgroundSize: '100% 100%',
                backgroundRepeat: 'no-repeat',
              },
      });
      return true;
    }
    // Axis-aligned zero-width/height divider frames are handled separately below.
    return false;
  };
  if (!nodes.every((node) => visit(node, [], frame)) || !records.some((record) => record.paint)) return null;
  return { frame, records };
};

// Separate fixed decorative paint from content-driven panels. Only two proven
// structures are supported: a gradient mask plus bitmap, or a white scroll panel.
export const resolveResponsivePanel = (
  group: VectorGroupLayer,
  childrenByParent: Children,
  ports: MergePorts
): MergedStyleEvidence | null => {
  const clean = (node: VectorGroupLayer | null | undefined) =>
    node &&
    !node.rotation &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.blur?.isEnabled &&
    !node.shouldBreakMaskChain &&
    (node.opacity === undefined || node.opacity === 100) &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.layers === undefined || Array.isArray(node.layers)) &&
    ['fills', 'borders', 'shadow'].every((key) => node[key] === undefined || Array.isArray(node[key])) &&
    !enabled(node.borders).length &&
    !enabled(node.shadow).length;
  const same = (a: SourceFrame | null | undefined, b: SourceFrame | null | undefined) =>
    Boolean(a && b && frameKeys.every((key) => finite(a[key]) && finite(b[key]) && Math.abs(a[key] - b[key]) <= 1e-6));
  if (group.type !== 'layer-group' || !clean(group) || group.hasClippingMask || enabled(group.fills).length)
    return null;
  const children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child.isVisible !== false);
  const mask = children[0];
  const frame = group.layerOriginFrame;
  if (
    !mask?.hasClippingMask ||
    !clean(mask) ||
    !is_rectangle(mask) ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    !same(frame, mask.layerOriginFrame) ||
    !same(frame, group.ddsOriginFrame) ||
    frame.width <= 0 ||
    frame.height <= 0
  )
    return null;
  const fill = enabled(mask.fills);
  if (fill.length !== 1 || !supported_effect(fill[0]) || (fill[0].opacity ?? 1) !== 1) return null;
  const url = mask.ddsImage?.imageUrl;
  const paint =
    Boolean(url) &&
    ports.resolveVectorStyles(`url("${url}")`, {
      [url as PropertyKey]: { ...mask, hasClippingMask: false, ddsOriginFrame: frame },
    });
  if (!paint || Object.keys(paint).some((key) => !['background', 'borderRadius'].includes(key))) return null;
  const number = (value: number) => Math.round(value * 1e6) / 1e6;
  const inside = (box: SourceFrame | undefined, tolerance = 0) =>
    box &&
    frameKeys.every((key) => finite(box[key])) &&
    box.width > 0 &&
    box.height > 0 &&
    box.x >= frame.x - tolerance &&
    box.y >= frame.y - tolerance &&
    box.x + box.width <= frame.x + frame.width + tolerance &&
    box.y + box.height <= frame.y + frame.height + tolerance;
  const gradient = fill[0].gradient;
  const bitmap = children[1];
  if (
    children.length === 2 &&
    fill[0].type === 'gradient' &&
    (paint.background as string).startsWith('linear-gradient(') &&
    gradient?.from?.x === gradient?.to?.x &&
    gradient.from.y === 0 &&
    gradient.to.y > 0 &&
    gradient.to.y <= 1 &&
    gradient.colorStops.every((stop) => stop.color?.a === 1) &&
    bitmap.type === 'bitmap' &&
    clean({
      ...bitmap,
      opacity: 100,
      rotation: 0,
      isFlippedHorizontal: false,
      isFlippedVertical: false,
    }) &&
    !bitmap.hasClippingMask &&
    (bitmap.opacity === undefined || (finite(bitmap.opacity) && bitmap.opacity >= 0 && bitmap.opacity <= 100)) &&
    !enabled(bitmap.fills).length &&
    !bitmap.layers?.length &&
    bitmap.ddsImage?.imageUrl &&
    inside(bitmap.ddsOriginFrame, 1)
  ) {
    // The preceding inside() gate proved the source export; retain this reread.
    const exported = bitmap.ddsOriginFrame as SourceFrame;
    const last = gradient.colorStops
      .slice()
      .sort((a, b) => a.position - b.position)
      .at(-1) as {
      color: Parameters<typeof color_css>[0];
    };
    const right = Math.max(0, frame.x + frame.width - exported.x - exported.width);
    const top = Math.max(0, exported.y - frame.y);
    return {
      layerId: mask.id,
      frame,
      responsive: true,
      styles: {
        backgroundColor: color_css(last.color),
        backgroundImage: `url("${bitmap.ddsImage.imageUrl}"), ${paint.background}`,
        backgroundPosition: `right ${number(right)}px top ${number(top)}px, 0 0`,
        backgroundSize: `${exported.width}px ${exported.height}px, 100% ${number(frame.height)}px`,
        backgroundRepeat: 'no-repeat',
        ...(paint.borderRadius ? { borderRadius: paint.borderRadius } : {}),
      },
    };
  }
  // A narrow grey rounded rectangle against the right edge represents a static
  // scrollbar thumb. Replace it only in the presence of a separate content group.
  const thumb = children[1];
  const content = children[2];
  const thumbFrame = thumb?.layerOriginFrame;
  const thumbFill = enabled(thumb?.fills);
  const thumbRadius = Array.isArray(thumb?.radius) ? thumb.radius : [thumb?.radius];
  if (
    children.length !== 3 ||
    fill[0].type !== 'color' ||
    color_css(fill[0].color) !== 'rgba(255,255,255,1)' ||
    !thumb ||
    !clean(thumb) ||
    thumb.hasClippingMask ||
    !is_rectangle(thumb) ||
    thumb.layers?.length ||
    !inside(thumbFrame) ||
    thumbFrame.width > 12 ||
    thumbFrame.height <= thumbFrame.width * 2 ||
    thumbFrame.height >= frame.height ||
    frame.x + frame.width - thumbFrame.x - thumbFrame.width > 8 ||
    !thumbRadius.length ||
    !thumbRadius.every((radius) => finite(radius) && radius >= thumbFrame.width / 2) ||
    thumbFill.length !== 1 ||
    thumbFill[0].type !== 'color' ||
    !supported_effect(thumbFill[0]) ||
    (thumbFill[0].opacity ?? 1) !== 1 ||
    thumbFill[0].color?.a !== 1 ||
    !content ||
    content.type !== 'layer-group' ||
    !clean(content) ||
    content.hasClippingMask ||
    enabled(content.fills).length
  )
    return null;
  const thumbColor = color_css(thumbFill[0].color);
  const channels = ['r', 'g', 'b'].map((key) => thumbFill[0].color?.[key as 'r' | 'g' | 'b']);
  if (
    !thumbColor ||
    Math.min(...(channels as number[])) < 180 ||
    Math.max(...(channels as number[])) - Math.min(...(channels as number[])) > 15
  )
    return null;
  return {
    layerId: mask.id,
    frame,
    responsive: true,
    requiredLayerIds: [],
    excludedLayerIds: [thumb.id],
    styles: {
      backgroundColor: paint.background,
      ...(paint.borderRadius ? { borderRadius: paint.borderRadius } : {}),
      overflowY: 'auto',
      scrollbarWidth: 'thin',
      scrollbarColor: `${thumbColor} transparent`,
    },
  };
};

export const resolveMergedGroup = (
  group: VectorGroupLayer,
  childrenByParent: Children,
  ports: MergePorts
): MergedStyleEvidence | null => {
  if (
    group.type !== 'layer-group' ||
    group.hasClippingMask ||
    group.rotation ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    (group.layers !== undefined && !Array.isArray(group.layers)) ||
    (group.opacity !== undefined && group.opacity !== 100) ||
    (group.blendMode !== undefined && group.blendMode !== 0) ||
    ['fills', 'borders', 'shadow'].some(
      (key) => group[key] !== undefined && (!Array.isArray(group[key]) || enabled(group[key]).length)
    ) ||
    group.blur?.isEnabled
  )
    return null;
  const children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child.isVisible !== false);
  if (children.length !== 2) return null;
  const mask = children.find((child) => child.hasClippingMask);
  const bitmap = children.find((child) => child.type === 'bitmap' && !child.hasClippingMask);
  if (
    !mask?.id ||
    !bitmap ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    bitmap.rotation ||
    bitmap.isFlippedHorizontal ||
    bitmap.isFlippedVertical ||
    (bitmap.layers !== undefined && (!Array.isArray(bitmap.layers) || bitmap.layers.length)) ||
    (bitmap.blendMode !== undefined && bitmap.blendMode !== 0) ||
    bitmap.shouldBreakMaskChain ||
    ['fills', 'borders', 'shadow'].some(
      (key) => bitmap[key] !== undefined && (!Array.isArray(bitmap[key]) || enabled(bitmap[key]).length)
    ) ||
    children[0] !== mask ||
    children[1] !== bitmap
  )
    return null;
  const frame = group.layerOriginFrame;
  // inside() below already proved the source export; retain this post-gate reread.
  const exported = bitmap.ddsOriginFrame as SourceFrame;
  const url = bitmap.ddsImage?.imageUrl;
  if (
    !frame ||
    !exported ||
    !url ||
    !mask.layerOriginFrame ||
    frameKeys.some(
      (key) => !finite(frame[key]) || !finite(exported[key]) || frame[key] !== mask.layerOriginFrame[key]
    ) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    exported.width <= 0 ||
    exported.height <= 0 ||
    exported.x < frame.x ||
    exported.y < frame.y ||
    exported.x + exported.width > frame.x + frame.width ||
    exported.y + exported.height > frame.y + frame.height
  )
    return null;
  const fill = enabled(mask.fills);
  if (fill.length !== 1 || fill[0]?.color?.a !== 1 || (fill[0].opacity !== undefined && fill[0].opacity !== 1))
    return null;
  const maskStyles = ports.resolveVectorStyles(`url("${url}")`, {
    [url as PropertyKey]: { ...mask, hasClippingMask: false },
  });
  // A gradient stroke around the mask stays in the background shorthand; the bitmap
  // becomes the top layer so its own position and size stay exact.
  const maskBackground = (maskStyles?.background as string) || '';
  const borderedMask =
    Boolean(maskStyles) &&
    !maskBackground.startsWith('rgba(') &&
    maskBackground.includes('border-box') &&
    Object.keys(maskStyles as Style).every((key) =>
      [
        'background',
        'border',
        'boxSizing',
        'borderRadius',
        'padding',
        'paddingTop',
        'paddingRight',
        'paddingBottom',
        'paddingLeft',
      ].includes(key)
    );
  // A solid mask cropped by the artboard still paints one color over the crop.
  const radii = Array.isArray(mask.radius) ? mask.radius : [mask.radius ?? 0];
  const cropPaint =
    !maskStyles &&
    exported.x === frame.x &&
    exported.y === frame.y &&
    exported.width <= frame.width &&
    exported.height <= frame.height &&
    radii.every((radius) => radius === 0) &&
    !mask.blur?.isEnabled &&
    !enabled(mask.borders).length &&
    !enabled(mask.shadow).length &&
    color_css(fill[0].color, fill[0].opacity);
  if (
    !borderedMask &&
    !cropPaint &&
    (!maskStyles ||
      !maskBackground.startsWith('rgba(') ||
      Object.keys(maskStyles).some((key) => !['background', 'borderRadius'].includes(key)))
  )
    return null;
  const position = `${exported.x - frame.x}px ${exported.y - frame.y}px`;
  const size = `${exported.width}px ${exported.height}px`;
  const styles: Style = borderedMask
    ? { ...maskStyles, background: `url("${url}") ${position} / ${size} no-repeat, ${maskBackground}` }
    : cropPaint
      ? {
          backgroundColor: cropPaint,
          backgroundImage: `url("${url}")`,
          backgroundPosition: '0px 0px',
          backgroundSize: size,
          backgroundRepeat: 'no-repeat',
        }
      : {
          backgroundColor: maskBackground,
          backgroundImage: `url("${url}")`,
          backgroundPosition: position,
          backgroundSize: size,
          backgroundRepeat: 'no-repeat',
        };
  if (!borderedMask && !cropPaint && maskStyles?.borderRadius) styles.borderRadius = maskStyles.borderRadius;
  // The exported bitmap already includes layer opacity and mask clipping.
  return { layerId: mask.id, frame, styles };
};

// Flat Sketch mask chains can contain an exported icon followed by independent text.
export const resolveMaskSiblings = (
  mask: VectorGroupLayer,
  childrenByParent: Children,
  ports: MergePorts
): MergedStyleEvidence | null => {
  if (
    !mask.id ||
    !mask.parentID ||
    !mask.hasClippingMask ||
    !is_rectangle(mask) ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0)
  )
    return null;
  const siblings = childrenByParent.get(mask.parentID) || [];
  const start = siblings.indexOf(mask);
  const chain: VectorGroupLayer[] = [];
  for (const sibling of siblings.slice(start + 1)) {
    if (sibling.hasClippingMask || sibling.shouldBreakMaskChain) break;
    if (sibling.isVisible !== false) chain.push(sibling);
  }
  if (chain.length !== 2) return null;
  const [icon, text] = chain;
  if (
    icon.type !== 'layer-group' ||
    !icon.ddsImage?.imageUrl ||
    text.type !== 'text' ||
    !text.id ||
    icon.rotation ||
    icon.isFlippedHorizontal ||
    icon.isFlippedVertical ||
    (icon.opacity !== undefined && icon.opacity !== 100) ||
    (icon.blendMode !== undefined && icon.blendMode !== 0)
  )
    return null;
  const frame = mask.layerOriginFrame;
  const exported = mask.ddsOriginFrame;
  const imageFrame = icon.ddsOriginFrame;
  const iconFrame = icon.layerOriginFrame;
  if (
    !frame ||
    !exported ||
    !imageFrame ||
    !iconFrame ||
    frameKeys.some(
      (key) =>
        !finite(frame[key]) ||
        !finite(exported[key]) ||
        Math.abs(frame[key] - exported[key]) > 1e-6 ||
        !finite(imageFrame[key]) ||
        !finite(iconFrame[key]) ||
        Math.abs(imageFrame[key] - iconFrame[key]) > 1e-6
    ) ||
    imageFrame.width <= 0 ||
    imageFrame.height <= 0 ||
    imageFrame.x < frame.x ||
    imageFrame.y < frame.y ||
    imageFrame.x + imageFrame.width > frame.x + frame.width ||
    imageFrame.y + imageFrame.height > frame.y + frame.height
  )
    return null;
  const fills = enabled(mask.fills);
  if (
    fills.length !== 1 ||
    (fills[0].opacity ?? 1) !== 1 ||
    (fills[0].type === 'color' || fills[0].fillType === 0
      ? fills[0].color?.a !== 1
      : !fills[0].gradient?.colorStops?.every((stop) => stop.color?.a === 1))
  )
    return null;
  const url = mask.ddsImage?.imageUrl;
  if (!url) return null;
  const candidate = { ...mask, hasClippingMask: false };
  const bordered = enabled(mask.borders).length === 1 && enabled(mask.borders)[0]?.type === 'gradient';
  const base = bordered
    ? resolve_rectangle_svg([candidate], exported)
    : ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate));
  if (
    !base ||
    !(bordered || (base.background as string)?.startsWith('linear-gradient(')) ||
    Object.keys(base).some((key) => !['background', 'borderRadius'].includes(key))
  )
    return null;
  return {
    layerId: mask.id,
    frame,
    textLayerIds: [text.id],
    styles: {
      backgroundImage: `url("${icon.ddsImage.imageUrl}"), ${bordered ? ((base.background as string).match(/^url\("[^"]*"\)/) as RegExpMatchArray)[0] : base.background}`,
      backgroundPosition: `${Math.round((imageFrame.x - frame.x) * 1e6) / 1e6}px ${Math.round((imageFrame.y - frame.y) * 1e6) / 1e6}px, 0 0`,
      backgroundSize: `${imageFrame.width}px ${imageFrame.height}px, 100% 100%`,
      backgroundRepeat: 'no-repeat',
      ...(base.borderRadius ? { borderRadius: base.borderRadius } : {}),
    },
  };
};

// Transparent menu masks may merge only the trailing arrow; the leading icon and
// label remain schema children. Never duplicate those independent children.
export const resolveTransparentMenu = (
  mask: VectorGroupLayer,
  childrenByParent: Children
): MergedStyleEvidence | null => {
  const clean = (node: VectorGroupLayer | null | undefined) =>
    node &&
    !node.rotation &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.hasClippingMask &&
    !node.shouldBreakMaskChain &&
    !node.blur?.isEnabled &&
    (node.opacity === undefined || node.opacity === 100) &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.layers === undefined || Array.isArray(node.layers)) &&
    ['fills', 'borders', 'shadow'].every(
      (key) => node[key] === undefined || (Array.isArray(node[key]) && enabled(node[key]).length === 0)
    );
  if (
    !mask.id ||
    !mask.parentID ||
    !mask.hasClippingMask ||
    !is_rectangle(mask) ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    !clean({ ...mask, hasClippingMask: false })
  )
    return null;
  const children = (node: VectorGroupLayer) =>
    [...new Set([...((node.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(node.id) || [])])].filter(
      (child) => child.isVisible !== false
    );
  const siblings = childrenByParent.get(mask.parentID) || [];
  const visible = siblings.filter((node) => node.isVisible !== false);
  if (visible.length !== 3 || visible[0] !== mask) return null;
  let content = visible[1];
  const arrow = visible[2];
  const frame = mask.layerOriginFrame;
  const contained = (box: SourceFrame | undefined) =>
    frame &&
    box &&
    frameKeys.every((key) => finite(frame[key]) && finite(box[key])) &&
    box.width > 0 &&
    box.height > 0 &&
    box.x >= frame.x &&
    box.y >= frame.y &&
    box.x + box.width <= frame.x + frame.width + 1e-6 &&
    box.y + box.height <= frame.y + frame.height + 1e-6;
  const roundedExport = (node: VectorGroupLayer) => {
    const f = node.layerOriginFrame;
    const e = node.ddsOriginFrame;
    return (
      f &&
      e &&
      frameKeys.every((key) => finite(f[key]) && finite(e[key])) &&
      axes.every((key) => Math.abs(e[key] - Math.floor(f[key])) <= 1e-6) &&
      Math.abs(e.width - (Math.ceil(f.x + f.width) - e.x)) <= 1e-6 &&
      Math.abs(e.height - (Math.ceil(f.y + f.height) - e.y)) <= 1e-6
    );
  };
  if (
    !contained(frame) ||
    !roundedExport(mask) ||
    !clean(arrow) ||
    arrow.type !== 'layer-group' ||
    !arrow.ddsImage?.imageUrl ||
    !contained(arrow.layerOriginFrame) ||
    !roundedExport(arrow) ||
    arrow.layerOriginFrame.width >= frame.width / 2 ||
    arrow.layerOriginFrame.height >= frame.height
  )
    return null;
  const seen = new Set<VectorGroupLayer>();
  let entries: VectorGroupLayer[] | undefined;
  while (content.type === 'layer-group' && clean(content) && contained(content.layerOriginFrame)) {
    if (seen.has(content)) return null;
    seen.add(content);
    entries = children(content);
    if (entries.length !== 1) break;
    content = entries[0];
  }
  if (!entries || entries.length !== 2 || !clean(content)) return null;
  const icon = entries.find((node) => node.type === 'layer-group' && node.ddsImage?.imageUrl);
  const text = entries.find((node) => node.type === 'text');
  if (!icon || !text || !clean(icon) || !contained(icon.layerOriginFrame) || !contained(text.layerOriginFrame))
    return null;
  const f = arrow.layerOriginFrame;
  const number = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    layerId: mask.id,
    frame,
    requiredLayerIds: [icon.id, text.id],
    excludedLayerIds: [arrow.id],
    styles: {
      backgroundImage: `url("${arrow.ddsImage.imageUrl}")`,
      backgroundRepeat: 'no-repeat',
      backgroundPosition: `${number(f.x - frame.x)}px ${number(f.y - frame.y)}px`,
      backgroundSize: `${f.width}px ${f.height}px`,
    },
  };
};

export const resolveLayerPaintGroup = (
  group: VectorGroupLayer,
  childrenByParent: Children,
  ports: MergePorts
): (VectorGroupLayer & { cssLayerPaint: LayerPaintEvidence }) | null => {
  if (group.type !== 'layer-group' || !group.ddsImage?.imageUrl) return null;
  const children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((node) => node.isVisible !== false);
  if (children.length < 2) return null;
  const paint = compileLayerPaint(group.layerOriginFrame, [group], childrenByParent, ports);
  if (!paint || paint.records.some((record) => record.text)) return null;
  const exported = group.ddsOriginFrame;
  const frame = group.layerOriginFrame;
  // Called only after the original !exported gate below, without recapturing it.
  const roundedOrigin = (key: 'x' | 'y') =>
    Math.abs((exported as SourceFrame)[key] - Math.floor(frame[key] + 1e-6)) <= 1e-6 ||
    Math.abs((exported as SourceFrame)[key] - Math.round(frame[key])) <= 1e-6;
  if (
    !exported ||
    !axes.every(roundedOrigin) ||
    Math.abs(exported.width - (Math.ceil(frame.x + frame.width) - exported.x)) > 1e-6 ||
    Math.abs(exported.height - (Math.ceil(frame.y + frame.height) - exported.y)) > 1e-6
  )
    return null;
  return { ...group, cssLayerPaint: paint };
};

// A DDS merge can flatten the clipped plate of a node while the source mask keeps only the
// stroke and radius the schema already writes as CSS: the card exports as one flat bitmap.
// Prove every paint inside that clip is one opaque flat colour. Paint owned by schema
// children is rendered separately, so only the plate is missing and it becomes the node
// background instead of a solid-colour bitmap.
export const resolveMergedPlate = (
  mask: VectorGroupLayer,
  nodes: RawNodes,
  childrenByParent: Children,
  idCounts: Counts
): MergedPlateEvidence | null => {
  const covers = (inner: SourceFrame, outer: SourceFrame) =>
    validSourceFrame(inner) &&
    validSourceFrame(outer) &&
    inner.x <= outer.x + 1e-6 &&
    inner.y <= outer.y + 1e-6 &&
    inner.x + inner.width >= outer.x + outer.width - 1e-6 &&
    inner.y + inner.height >= outer.y + outer.height - 1e-6;
  const clean = (layer: VectorGroupLayer | null | undefined) =>
    Boolean(layer) &&
    idCounts.get(layer?.id) === 1 &&
    layer?.isVisible !== false &&
    !layer?.rotation &&
    !layer?.isFlippedHorizontal &&
    !layer?.isFlippedVertical &&
    !layer?.shouldBreakMaskChain &&
    !layer?.blur?.isEnabled &&
    neutralOpacity.includes(layer?.opacity) &&
    neutralBlendMode.includes(layer?.blendMode) &&
    (layer?.layers === undefined || Array.isArray(layer.layers));
  const frame = mask?.layerOriginFrame;
  if (
    !mask?.id ||
    mask.type !== 'shape' ||
    mask.hasClippingMask !== true ||
    !is_rectangle(mask) ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    mask.exportable === true ||
    mask.image?.imageUrl ||
    enabled(mask.fills).length ||
    enabled(mask.shadow).length ||
    !clean(mask) ||
    !validSourceFrame(frame)
  )
    return null;
  const borders = enabled(mask.borders);
  if (borders.length > 1) return null;
  const radii = Array.isArray(mask.radius) ? mask.radius : [mask.radius ?? 0];
  if (!radii.length || !radii.every((radius) => finite(radius) && radius >= 0 && Math.abs(radius - radii[0]) <= 1e-6))
    return null;
  // Sketch stores a plain or rounded rectangle as a four-vertex unit square whose Bezier
  // handles may coincide with their anchors (curveMode 4).
  const straightPath = (layer: VectorGroupLayer) => {
    if (
      layer?.type !== 'shape' ||
      layer.isClosed !== true ||
      (layer.booleanOperation !== undefined && layer.booleanOperation !== -1) ||
      !Array.isArray(layer.points) ||
      layer.points.length !== 4
    )
      return null;
    const corners = new Set<string>();
    const cornerRadii: number[] = [];
    for (const vertex of layer.points) {
      const point = vertex?.point;
      const x = point?.x;
      const y = point?.y;
      if (!finite(x) || !finite(y) || ![0, 1].includes(x) || ![0, 1].includes(y)) return null;
      const radius = vertex?.cornerRadius ?? 0;
      if (!finite(radius) || radius < 0) return null;
      if (
        (['curveFrom', 'curveTo'] as const).some(
          (key) =>
            vertex[key] &&
            ((vertex[key] as NonNullable<typeof vertex.curveFrom>).x !== x ||
              (vertex[key] as NonNullable<typeof vertex.curveTo>).y !== y)
        )
      )
        return null;
      if (vertex?.curveMode !== undefined && !curveModes.includes(vertex.curveMode)) return null;
      cornerRadii.push(radius);
      corners.add(`${x},${y}`);
    }
    return corners.size === 4 ? cornerRadii : null;
  };
  const parents = mask.parentID === undefined ? [] : nodes.filter((candidate) => candidate.id === mask.parentID);
  if (
    parents.length !== 1 ||
    parents[0].type !== 'layer-group' ||
    !clean(parents[0]) ||
    ['fills', 'borders', 'shadow'].some((key) => enabled(parents[0][key]).length)
  )
    return null;
  const parent = parents[0];
  const mergedExport = parent.ddsOriginFrame;
  // The merged bitmap is this group's export, and the coverage proof below reads an
  // unset/auto/contain size as one box-sized tile. That reading is only provable while
  // the export frame (and any declared raster size) is the same box the plate covers.
  if (!validSourceFrame(mergedExport)) return null;
  // The value guard above is not a type predicate; keep the post-gate narrowing local.
  const mergedBox = mergedExport as SourceFrame;
  if (
    frameKeys.some((key) => mergedBox[key] !== frame[key]) ||
    (parent.ddsImage?.size !== undefined &&
      (!finite(parent.ddsImage.size.width) ||
        !finite(parent.ddsImage.size.height) ||
        parent.ddsImage.size.width !== mergedBox.width ||
        parent.ddsImage.size.height !== mergedBox.height))
  )
    return null;
  const children = (layer: VectorGroupLayer) =>
    [
      ...new Set([...(Array.isArray(layer.layers) ? layer.layers : []), ...(childrenByParent.get(layer.id) || [])]),
    ].filter((child) => child.isVisible !== false);
  const members = children(parent).filter((member) => member !== mask);
  // The merge covers the whole group, so every sibling is checked, not just the clipped
  // chain after the mask; a layer outside any clip still paints into the same bitmap.
  if (!members.length) return null;
  const records: { owners: unknown[]; text?: unknown; color?: string | null; box?: SourceFrame }[] = [];
  const seen = new Set<unknown>();
  const visit = (layer: VectorGroupLayer, owners: unknown[]): boolean => {
    if (!layer?.id || seen.has(layer.id) || !clean(layer)) return false;
    seen.add(layer.id);
    const owned = [...owners, layer.id];
    const entries = children(layer);
    const fills = enabled(layer.fills);
    if (['text', 'textLayer'].includes(layer.type as string)) {
      records.push({ owners: owned, text: true });
      return true;
    }
    const path = straightPath(layer);
    // Only an opaque rectangle that cannot paint outside the proven clip reduces to one flat
    // colour; a rounder corner than the mask would leave transparent pixels in the bitmap.
    const flat =
      path &&
      !layer.hasClippingMask &&
      !entries.length &&
      !enabled(layer.borders).length &&
      !enabled(layer.shadow).length &&
      fills.length === 1 &&
      (fills[0].type === 'color' || fills[0].fillType === 0) &&
      supported_effect(fills[0]) &&
      fills[0].color?.a === 1 &&
      (fills[0].opacity ?? 1) === 1 &&
      path.every((radius) => radius <= radii[0]) &&
      validSourceFrame(layer.layerOriginFrame)
        ? color_css(fills[0].color)
        : null;
    // Anything that is not a proven flat rectangle paints pixels no fill or frame can
    // prove: a childless layer can only paint through a DDS export, and container paint
    // stays with its own children below.
    const paints =
      fills.length ||
      enabled(layer.borders).length ||
      enabled(layer.shadow).length ||
      (!entries.length && Boolean(layer.ddsImage?.imageUrl || layer.image?.imageUrl));
    if (flat) records.push({ owners: owned, color: flat, box: layer.layerOriginFrame });
    else if (paints) records.push({ owners: owned, color: null, box: layer.layerOriginFrame });
    return entries.every((child) => visit(child, owned));
  };
  if (!members.every((member) => visit(member, []))) return null;
  const plate = records.find((record) => record.color && record.box && covers(record.box, frame));
  if (!plate) return null;
  const border = borders[0] || null;
  if (
    border &&
    (!supported_effect(border) ||
      border.type !== 'color' ||
      !finite(border.thickness) ||
      border.thickness <= 0 ||
      !color_css(border.color, border.opacity) ||
      // The declared CSS border is a solid edge drawn inside the box. A dashed stroke or
      // an outside stroke would be replaced instead of reproduced, so both keep the slice.
      mask.borderOptions?.dashPattern?.length ||
      (!centeredPositions.includes(border.position) && !insidePositions.includes(border.position)))
  )
    return null;
  return {
    layerId: mask.id,
    frame,
    plate: {
      color: plate.color,
      owners: plate.owners,
      radius: radii[0],
      border: border ? { width: border.thickness, color: color_css(border.color, border.opacity) } : null,
    },
    records,
  };
};

export interface MergedRectangleRecord {
  owners: unknown[];
  box?: SourceFrame;
  color?: string;
}
export interface MergedRectanglesEvidence {
  layerId: unknown;
  frame: SourceFrame;
  rectangles: MergedRectangleRecord[];
  maskPaint?: { radius: number; borderColor: string; shadowColor: string; offsetX: number; offsetY: number };
  plate?: never;
  layerPaint?: never;
  styles?: never;
  responsive?: never;
  requiredLayerIds?: never;
  excludedLayerIds?: never;
  textLayerIds?: never;
}

const effects = ['fills', 'borders', 'shadow'] as const;

// Fallback after the existing plate proof. Unknown paint is a required owner, never
// guessed empty: the consumer must find an independent schema node for its subtree.
export const resolveMergedRectangles = (
  mask: VectorGroupLayer,
  nodes: RawNodes,
  childrenByParent: Children,
  counts: Counts
): MergedRectanglesEvidence | null => {
  const neutral = (layer: VectorGroupLayer) =>
    !layer.rotation &&
    !layer.isFlippedHorizontal &&
    !layer.isFlippedVertical &&
    !layer.shouldBreakMaskChain &&
    !layer.blur?.isEnabled &&
    (layer.opacity === undefined || layer.opacity === 100) &&
    (layer.blendMode === undefined || layer.blendMode === 0) &&
    (layer.layers === undefined || Array.isArray(layer.layers)) &&
    effects.every((key) => layer[key] === undefined || Array.isArray(layer[key]));
  const unpainted = (layer: VectorGroupLayer) => effects.every((key) => !enabled(layer[key]).length);
  const square = (layer: VectorGroupLayer, maxRadius = 0) => {
    if (
      layer.type !== 'shape' ||
      layer.isClosed !== true ||
      (layer.booleanOperation !== undefined && layer.booleanOperation !== -1) ||
      !Array.isArray(layer.points) ||
      layer.points.length !== 4
    )
      return false;
    const corners = new Set<string>();
    for (const vertex of layer.points) {
      if (!vertex) return false;
      const x = vertex.point?.x;
      const y = vertex.point?.y;
      if (
        !finite(x) ||
        !finite(y) ||
        ![0, 1].includes(x) ||
        ![0, 1].includes(y) ||
        !finite(vertex.cornerRadius ?? 0) ||
        (vertex.cornerRadius ?? 0) < 0 ||
        (vertex.cornerRadius ?? 0) > maxRadius ||
        (vertex.curveMode !== undefined && vertex.curveMode !== 1 && vertex.curveMode !== 4) ||
        (vertex.curveFrom && (vertex.curveFrom.x !== x || vertex.curveFrom.y !== y)) ||
        (vertex.curveTo && (vertex.curveTo.x !== x || vertex.curveTo.y !== y))
      )
        return false;
      corners.add(`${x},${y}`);
    }
    const radii = Array.isArray(layer.radius) ? layer.radius : [layer.radius ?? 0];
    return (
      corners.size === 4 &&
      radii.length > 0 &&
      radii.every((radius) => finite(radius) && radius >= 0 && radius <= maxRadius)
    );
  };
  const frame = mask.layerOriginFrame;
  const borders = enabled(mask.borders);
  const shadows = enabled(mask.shadow);
  const radius = Array.isArray(mask.radius) ? mask.radius[0] : (mask.radius ?? 0);
  const border = borders[0];
  const shadow = shadows[0];
  const borderColor = border && color_css(border.color);
  const shadowColor = shadow && color_css(shadow.color);
  // A separate, restricted mode removes raster duplication only when the schema
  // already carries this exact simple stroke/shadow. It does not authorize any
  // arbitrary effect, or pretend the raster's edge pixels are empty.
  const paintedMask =
    mask.type === 'shape' &&
    mask.hasClippingMask === true &&
    borders.length === 1 &&
    shadows.length === 1 &&
    validSourceFrame(frame) &&
    finite(radius) &&
    radius >= 0 &&
    radius * 2 < Math.min(frame.width, frame.height) &&
    square(mask, radius) &&
    (!Array.isArray(mask.radius) || mask.radius.every((value) => value === radius)) &&
    mask.points?.every((point) => (point.cornerRadius ?? 0) === radius) &&
    !enabled(mask.fills).length &&
    borders.length === 1 &&
    shadows.length === 1 &&
    border.type === 'color' &&
    centeredPositions.includes(border.position) &&
    border.thickness === 1 &&
    supported_effect(border) &&
    (border.opacity ?? 1) === 1 &&
    border.color?.a === 1 &&
    shadow.type === '外阴影';
  const readOffset = () => {
    const offsetX = shadow.offsetX;
    if (offsetX !== -1 && offsetX !== 0 && offsetX !== 1) return null;
    const offsetY = shadow.offsetY;
    return ((offsetX === -1 || offsetX === 1) && offsetY === 0) || (offsetX === 0 && (offsetY === -1 || offsetY === 1))
      ? { offsetX, offsetY }
      : null;
  };
  // Read the effect offsets only at their original gate, once each. Re-reading a
  // changing accessor while populating the fact could publish a different direction.
  const offset = paintedMask ? readOffset() : null;
  const maskPaint =
    offset &&
    finite(radius) &&
    shadow.blurRadius === 0 &&
    shadow.spread === 0 &&
    supported_effect(shadow) &&
    (shadow.opacity ?? 1) === 1 &&
    shadow.color?.a === 1 &&
    borderColor &&
    shadowColor
      ? { radius, borderColor, shadowColor, ...offset }
      : undefined;
  const exportedMatches = () => {
    const exported = mask.ddsOriginFrame;
    if (!exported || !validSourceFrame(exported)) return false;
    if (!maskPaint) return frameKeys.every((key) => exported[key] === frame[key]);
    // Use the actual cardinal offset, not a right-shadow special case. The
    // same-frame group may crop either end; arbitrary intermediate bounds cannot
    // establish the source stroke/shadow extent.
    const { offsetX: dx, offsetY: dy } = maskPaint;
    return (
      [frame.x, Math.floor(frame.x - 0.5 + Math.min(0, dx))].includes(exported.x) &&
      [frame.y, Math.floor(frame.y - 0.5 + Math.min(0, dy))].includes(exported.y) &&
      (exported.x + exported.width === Math.ceil(frame.x + frame.width + 0.5 + Math.max(0, dx)) ||
        exported.x + exported.width === frame.x + frame.width) &&
      (exported.y + exported.height === Math.ceil(frame.y + frame.height + 0.5 + Math.max(0, dy)) ||
        exported.y + exported.height === frame.y + frame.height)
    );
  };
  if (
    !mask.id ||
    counts.get(mask.id) !== 1 ||
    mask.isVisible === false ||
    !neutral(mask) ||
    (!maskPaint && (!square(mask) || !unpainted(mask))) ||
    mask.borderOptions?.dashPattern?.length ||
    mask.hasClippingMask !== true ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    mask.exportable === true ||
    mask.image?.imageUrl ||
    (Array.isArray(mask.layers) && mask.layers.length > 0) ||
    (childrenByParent.get(mask.id) || []).length > 0 ||
    !validSourceFrame(frame) ||
    !exportedMatches() ||
    mask.ddsImage?.size?.width !== mask.ddsOriginFrame?.width ||
    mask.ddsImage?.size?.height !== mask.ddsOriginFrame?.height
  )
    return null;
  const parents = nodes.filter((node) => node.id === mask.parentID);
  const parent = parents[0];
  if (
    parents.length !== 1 ||
    !parent ||
    counts.get(parent.id) !== 1 ||
    parent.type !== 'layer-group' ||
    !neutral(parent) ||
    !unpainted(parent) ||
    parent.hasClippingMask ||
    parent.exportable === true ||
    parent.image?.imageUrl ||
    !validSourceFrame(parent.layerOriginFrame) ||
    frameKeys.some((key) => parent.layerOriginFrame[key] !== frame[key])
  )
    return null;
  const children = (layer: VectorGroupLayer) => [
    ...new Set([...(Array.isArray(layer.layers) ? layer.layers : []), ...(childrenByParent.get(layer.id) || [])]),
  ];
  const records: MergedRectangleRecord[] = [];
  const seen = new Set<unknown>();
  const contained = (box: SourceFrame | undefined, clip: SourceFrame): box is SourceFrame =>
    Boolean(
      box &&
        validSourceFrame(box) &&
        box.x >= clip.x &&
        box.y >= clip.y &&
        box.x + box.width <= clip.x + clip.width &&
        box.y + box.height <= clip.y + clip.height
    );
  const visit = (layer: VectorGroupLayer, owners: unknown[], clip: SourceFrame): boolean => {
    if (!layer.id || counts.get(layer.id) !== 1 || seen.has(layer.id)) return false;
    seen.add(layer.id);
    if (layer.isVisible === false) return true;
    const owned = [...owners, layer.id];
    // Independent images may contain rotated paths or nested masks. Keep those as
    // atomic blockers; only an owning schema subtree can remove them from the proof.
    if (!neutral(layer) || layer.exportable === true || layer.image?.imageUrl || layer.hasClippingMask) {
      records.push({ owners: owned });
      return true;
    }
    const entries = children(layer);
    if (
      maskPaint &&
      layer.type === 'symbol' &&
      unpainted(layer) &&
      !entries.length &&
      layer.ddsOriginSymbolInstanceID === layer.id &&
      layer.ddsOriginSymbolMasterID &&
      layer.fillColor &&
      typeof layer.fillColor === 'object' &&
      'a' in layer.fillColor &&
      layer.fillColor.a === 0
    ) {
      // Sketch also lists the original symbol beside its expanded copy. Only the
      // explicit instance/master relationship can transfer ownership, never a name,
      // URL basename or merely nearby geometry.
      const copies = nodes.filter(
        (copy) =>
          copy.parentID === layer.parentID &&
          copy.type === 'layer-group' &&
          copy.isCopy === true &&
          copy.symbolInstanceID === layer.id &&
          copy.symbolMasterID === layer.ddsOriginSymbolMasterID &&
          copy.symbolID === layer.ddsOriginSymbolMasterID
      );
      const copy = copies[0];
      if (
        copies.length === 1 &&
        copy &&
        neutral(copy) &&
        unpainted(copy) &&
        !copy.hasClippingMask &&
        contained(copy.layerOriginFrame, layer.layerOriginFrame)
      ) {
        const expanded = new Set<VectorGroupLayer>();
        const collect = (node: VectorGroupLayer): boolean => {
          if (
            expanded.has(node) ||
            counts.get(node.id) !== 1 ||
            !contained(node.layerOriginFrame, layer.layerOriginFrame)
          )
            return false;
          expanded.add(node);
          return children(node).every(collect);
        };
        if (
          collect(copy) &&
          nodes.filter((node) => node.symbolInstanceID === layer.id).every((node) => expanded.has(node))
        ) {
          records.push({ owners: [...owned, copy.id] });
          return true;
        }
      }
    }
    if (layer.type === 'layer-group' && unpainted(layer) && entries.length) {
      const box = layer.layerOriginFrame;
      const masks = entries.filter((child) => child.hasClippingMask && child.isVisible !== false);
      // A nested clip is traversable only when it cannot alter the group's rectangles.
      // Anything else must be represented by the whole independent group asset.
      if (
        !contained(box, clip) ||
        masks.some(
          (child) =>
            !neutral(child) ||
            !square(child) ||
            !unpainted(child) ||
            (child.clippingMaskMode !== undefined && child.clippingMaskMode !== 0) ||
            !validSourceFrame(child.layerOriginFrame) ||
            frameKeys.some((key) => child.layerOriginFrame[key] !== box[key])
        )
      ) {
        records.push({ owners: owned });
        return true;
      }
      return entries.every((child) => visit(child, owned, box));
    }
    const fills = enabled(layer.fills);
    const box = layer.layerOriginFrame;
    const fill = fills[0];
    const color =
      square(layer, maskPaint?.radius ?? 0) &&
      layer.points?.every(
        (point) =>
          !(point.cornerRadius ?? 0) ||
          (box &&
            (point.point?.x === 0 ? box.x === frame.x : box.x + box.width === frame.x + frame.width) &&
            (point.point?.y === 0 ? box.y === frame.y : box.y + box.height === frame.y + frame.height))
      ) &&
      !entries.length &&
      !enabled(layer.borders).length &&
      !enabled(layer.shadow).length &&
      fills.length === 1 &&
      fill.type === 'color' &&
      (fill.fillType === undefined || fill.fillType === 0) &&
      supported_effect(fill) &&
      (fill.opacity ?? 1) === 1 &&
      fill.color?.a === 1 &&
      contained(box, clip)
        ? color_css(fill.color)
        : null;
    if (color) records.push({ owners: owned, box, color });
    else records.push({ owners: owned });
    return true;
  };
  const members = children(parent).filter((node) => node !== mask);
  // This supplement is for multiple independent plate fragments, not a second
  // general single-shape converter or a new interpretation of row/icon exports.
  if (
    members.filter(
      (node) =>
        node.isVisible !== false &&
        neutral(node) &&
        square(node, maskPaint?.radius ?? 0) &&
        !node.hasClippingMask &&
        enabled(node.fills).length === 1
    ).length < 2
  )
    return null;
  if (
    !members.length ||
    !members.every((member) => visit(member, [], frame)) ||
    !records.some((record) => record.color)
  )
    return null;
  return { layerId: mask.id, frame, rectangles: records, ...(maskPaint ? { maskPaint } : {}) };
};

export const resolveMaskPaint = (
  mask: VectorGroupLayer,
  childrenByParent: Children,
  ports: MergePorts
): MergedLayerPaintEvidence | null => {
  if (
    !mask.id ||
    !mask.parentID ||
    !mask.hasClippingMask ||
    !is_rectangle(mask) ||
    mask.rotation ||
    mask.isFlippedHorizontal ||
    mask.isFlippedVertical ||
    mask.blur?.isEnabled ||
    (mask.opacity !== undefined && mask.opacity !== 100) ||
    (mask.blendMode !== undefined && mask.blendMode !== 0) ||
    mask.shouldBreakMaskChain ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    ['fills', 'borders', 'shadow'].some((key) => mask[key] !== undefined && !Array.isArray(mask[key])) ||
    enabled(mask.shadow).length
  )
    return null;
  const siblings = childrenByParent.get(mask.parentID) || [];
  const start = siblings.indexOf(mask);
  const chain: VectorGroupLayer[] = [];
  for (const sibling of siblings.slice(start + 1)) {
    if (sibling.hasClippingMask || sibling.shouldBreakMaskChain) break;
    if (sibling.isVisible !== false) chain.push(sibling);
  }
  if (!chain.length) return null;
  let paint = compileLayerPaint(mask.layerOriginFrame, chain, childrenByParent, ports);
  if (
    !paint &&
    enabled(mask.fills).length === 1 &&
    enabled(mask.fills)[0]?.type === 'gradient' &&
    chain.length > 0 &&
    chain.length <= 4
  ) {
    const frame = mask.layerOriginFrame;
    const records: LayerPaintEvidence['records'] = [];
    for (const bitmap of chain) {
      const box = bitmap.ddsOriginFrame;
      if (
        bitmap.type !== 'bitmap' ||
        bitmap.hasClippingMask ||
        bitmap.shouldBreakMaskChain ||
        bitmap.blur?.isEnabled ||
        (bitmap.opacity !== undefined && (!finite(bitmap.opacity) || bitmap.opacity < 0 || bitmap.opacity > 100)) ||
        (bitmap.blendMode !== undefined && bitmap.blendMode !== 0) ||
        ['fills', 'borders', 'shadow'].some(
          (key) => bitmap[key] !== undefined && (!Array.isArray(bitmap[key]) || enabled(bitmap[key]).length)
        ) ||
        (bitmap.layers !== undefined && (!Array.isArray(bitmap.layers) || bitmap.layers.length)) ||
        !bitmap.ddsImage?.imageUrl ||
        !box ||
        !frame ||
        frameKeys.some((key) => !finite(frame[key]) || !finite(box[key])) ||
        box.width <= 0 ||
        box.height <= 0 ||
        box.x < frame.x ||
        box.y < frame.y ||
        box.x + box.width > frame.x + frame.width ||
        box.y + box.height > frame.y + frame.height
      )
        return null;
      records.push({
        owners: [bitmap.id],
        maskClipped: true,
        box: { x: box.x - frame.x, y: box.y - frame.y, width: box.width, height: box.height },
        paint: {
          backgroundImage: `url("${bitmap.ddsImage.imageUrl}")`,
          backgroundSize: '100% 100%',
          backgroundRepeat: 'no-repeat',
        },
      });
    }
    paint = { frame, records };
  }
  if (!paint) return null;
  const radii = Array.isArray(mask.radius) ? mask.radius : [mask.radius || 0];
  if (!radii.length || radii.length > 4 || !radii.every((r) => finite(r) && r >= 0)) return null;
  const corner = Math.max(...radii);
  if (
    corner > 0 &&
    paint.records.some((record) => {
      if (record.maskClipped) return false;
      const b = record.box;
      const size = mask.layerOriginFrame;
      // Full-bleed child paint also needs the mask's rounded clipping. Keep the
      // bitmap rather than emitting an unclipped square decoration.
      return (
        !b ||
        !(
          (b.x >= corner && b.x + b.width <= size.width - corner) ||
          (b.y >= corner && b.y + b.height <= size.height - corner)
        )
      );
    })
  )
    return null;
  if (enabled(mask.fills).length || enabled(mask.borders).length) {
    const url = 'https://lanhu.invalid/mask-paint';
    const base = {
      ...mask,
      hasClippingMask: false,
      ddsImage: { imageUrl: url },
      ddsOriginFrame: mask.layerOriginFrame,
    };
    const styles = ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, base));
    if (
      !styles ||
      Object.keys(styles).some((key) => !['background', 'border', 'borderRadius', 'boxSizing'].includes(key))
    )
      return null;
    paint.records.unshift({
      owners: [mask.id],
      paint: styles,
      box: { x: 0, y: 0, width: mask.layerOriginFrame.width, height: mask.layerOriginFrame.height },
    });
  }
  return { layerId: mask.id, frame: mask.layerOriginFrame, layerPaint: paint };
};

// Bind the shared paint resolver once per composition.
export const createMergeGroupAnalyzers = (ports: MergePorts) => ({
  resolveResponsivePanel: (group: VectorGroupLayer, children: Children) =>
    resolveResponsivePanel(group, children, ports),
  resolveMergedGroup: (group: VectorGroupLayer, children: Children) => resolveMergedGroup(group, children, ports),
  resolveMaskSiblings: (mask: VectorGroupLayer, children: Children) => resolveMaskSiblings(mask, children, ports),
  resolveTransparentMenu,
  resolveMaskPaint: (mask: VectorGroupLayer, children: Children) => resolveMaskPaint(mask, children, ports),
  resolveMergedPlate,
  resolveLayerPaintGroup: (group: VectorGroupLayer, children: Children) =>
    resolveLayerPaintGroup(group, children, ports),
});
