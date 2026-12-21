import { isFiniteNumber as finite } from '../style/css-values.mts';
import { enabledSourceEffects as enabled, type SourceFrame } from './shape-facts.mts';

interface Image {
  imageUrl?: unknown;
  svgUrl?: unknown;
  isNew?: unknown;
  size?: { width?: unknown; height?: unknown };
}
export interface ExportLayer {
  id?: unknown;
  parentID?: unknown;
  type?: unknown;
  exportable?: unknown;
  image?: Image;
  ddsImage?: Image;
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  clippingMaskMode?: unknown;
  shouldBreakMaskChain?: unknown;
  isVisible?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  fills?: unknown;
  borders?: unknown;
  shadow?: unknown;
  layers?: ExportLayer[];
}
type Children = ReadonlyMap<unknown, ExportLayer[]>;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const textTypes: readonly unknown[] = ['text', 'textLayer'];
const emptyTypes: readonly unknown[] = ['layer-group', 'layerSection', 'shape'];
const exportTypes: readonly unknown[] = ['layer-group', 'shape', 'bitmap'];
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const hasExportFrame = (layer: ExportLayer): layer is ExportLayer & { ddsOriginFrame: SourceFrame } =>
  Boolean(layer.ddsOriginFrame);
// Preserve RegExp's coercion without claiming the original URL value is a string.
const hasHttpsImage = (image: Image | undefined): image is Image =>
  /^https:\/\//.test((image?.imageUrl || '') as string);
const matchesExportSize = (actual: unknown, expected: number): boolean =>
  finite(actual) && Math.abs(actual - expected) <= 1e-6;

// A clipping mask paints nothing itself, but DDS merges the clipped group into the node
// background. Prove the whole group paints nothing instead of trusting that bitmap:
// text is emitted as real nodes, and bitmaps/symbols cannot be proven empty.
const paints_nothing = (
  layer: ExportLayer | null | undefined,
  childrenByParent: Children,
  seen: Set<unknown>
): boolean => {
  if (!layer) return true;
  if (seen.has(layer.id)) return false;
  seen.add(layer.id);
  if (layer.isVisible === false) return true;
  if (textTypes.includes(layer.type)) return true;
  if (!emptyTypes.includes(layer.type)) return false;
  if (effectKeys.some((key) => enabled(layer[key]).length) || layer.blur?.isEnabled) return false;
  if (
    layer.type === 'shape' &&
    layer.hasClippingMask &&
    layer.clippingMaskMode !== undefined &&
    layer.clippingMaskMode !== 0
  )
    return false;
  const children = [
    ...new Set([...(Array.isArray(layer.layers) ? layer.layers : []), ...(childrenByParent.get(layer.id) || [])]),
  ];
  return children.every((child) => paints_nothing(child, childrenByParent, seen));
};

// A paint-free clipping mask inside a group that paints nothing exports only a
// transparent placeholder. Publish that proof by layer id: an unverifiable DDS merged
// background can then reuse it instead of trusting a bitmap no source layer declares.
export const compileUnpaintedSource = (
  layer: ExportLayer,
  childrenByParent: Children,
  nodes: readonly ExportLayer[]
) => {
  if (
    !layer ||
    layer.type !== 'shape' ||
    layer.hasClippingMask !== true ||
    (layer.clippingMaskMode !== undefined && layer.clippingMaskMode !== 0) ||
    layer.exportable === true ||
    layer.image?.imageUrl ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.shouldBreakMaskChain ||
    layer.isVisible === false ||
    layer.blur?.isEnabled ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    effectKeys.some((key) => enabled(layer[key]).length) ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) ||
    childrenByParent.get(layer.id)?.length
  )
    return null;
  // The merge covers the clipped siblings, so every one of them has to paint nothing
  // and the owning group itself must stay effect-free.
  const siblings = childrenByParent.get(layer.parentID) || [];
  const parents = layer.parentID === undefined ? [] : nodes.filter((candidate) => candidate.id === layer.parentID);
  if (!siblings.length || parents.length !== 1) return null;
  const parent = parents[0];
  if (
    parent.rotation ||
    parent.isFlippedHorizontal ||
    parent.isFlippedVertical ||
    parent.blur?.isEnabled ||
    parent.isVisible === false ||
    !opacityValues.includes(parent.opacity) ||
    !blendValues.includes(parent.blendMode) ||
    effectKeys.some((key) => enabled(parent[key]).length)
  )
    return null;
  const seen = new Set([layer.id]);
  if (!siblings.every((sibling) => sibling === layer || paints_nothing(sibling, childrenByParent, seen))) return null;
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  if (
    !frame ||
    !exported ||
    !(frame.width > 0) ||
    !(frame.height > 0) ||
    frameKeys.some(
      (key) => !finite(frame[key]) || !finite(exported[key]) || Math.abs(frame[key] - exported[key]) > 1e-6
    )
  )
    return null;
  return { layer, frame };
};

// An explicit full export of the schema's own layer takes precedence over all
// CSS reconstruction. A DDS preview URL alone does not establish completeness.
export const compileExportedSlice = (
  layer: ExportLayer,
  childrenByParent: Children,
  idCounts: ReadonlyMap<unknown, number>
) => {
  const frame = layer.layerOriginFrame;
  if (
    layer.exportable !== true ||
    !layer.id ||
    !exportTypes.includes(layer.type) ||
    !hasHttpsImage(layer.image) ||
    !frame ||
    !hasExportFrame(layer) ||
    !frameKeys.every(
      (key) =>
        finite(frame[key]) &&
        finite(layer.ddsOriginFrame[key]) &&
        Math.abs(frame[key] - layer.ddsOriginFrame[key]) < 1e-6
    ) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    !matchesExportSize(layer.image.size?.width, frame.width) ||
    !matchesExportSize(layer.image.size?.height, frame.height) ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.isVisible === false ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode)
  )
    return null;
  const ids = new Set<unknown>();
  const visit = (current: ExportLayer | null | undefined): boolean => {
    if (
      !current?.id ||
      ids.has(current.id) ||
      idCounts.get(current.id) !== 1 ||
      !exportTypes.includes(current.type) ||
      (current.layers !== undefined && !Array.isArray(current.layers))
    )
      return false;
    ids.add(current.id);
    return [...new Set([...(current.layers || []), ...(childrenByParent.get(current.id) || [])])].every(visit);
  };
  const svgPreview =
    layer.image.isNew === true &&
    typeof layer.image.svgUrl === 'string' &&
    layer.image.svgUrl.length > 0 &&
    typeof layer.ddsImage?.imageUrl === 'string' &&
    layer.ddsImage.imageUrl !== layer.image.imageUrl;
  return visit(layer)
    ? {
        direct: true,
        exportLayerId: layer.id,
        image: layer.image.imageUrl,
        sourceImage: layer.ddsImage?.imageUrl || layer.image.imageUrl,
        frame,
        layerIds: [...ids],
        ...(svgPreview ? { svgPreview: true as const } : {}),
      }
    : null;
};
