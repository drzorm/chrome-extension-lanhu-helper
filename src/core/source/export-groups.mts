import { isFiniteNumber as finite } from '../style/css-values.mts';
import type { ExportLayer } from './export-evidence.mts';
import type { SourceFrame } from './shape-facts.mts';

interface GroupLayer extends ExportLayer {
  ddsType?: unknown;
  layers?: GroupLayer[];
  influenceLeft?: number;
  influenceTop?: number;
  influenceWidth?: number;
  influenceHeight?: number;
  font?: { styles?: { content?: unknown }[] };
}
interface TextLayer extends GroupLayer {
  font: { styles: { content?: unknown }[] };
}
const hasFrames = (
  layer: GroupLayer
): layer is GroupLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame } =>
  Boolean(layer.layerOriginFrame && layer.ddsOriginFrame);
interface ArtworkAnchor extends GroupLayer {
  ddsImage: NonNullable<GroupLayer['ddsImage']>;
  layerOriginFrame: SourceFrame;
  ddsOriginFrame: SourceFrame;
}
type Children = ReadonlyMap<unknown, GroupLayer[]>;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const anchorKeys = ['x', 'y', 'height'] as const;
const influenceKeys = ['influenceLeft', 'influenceTop', 'influenceWidth', 'influenceHeight'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const drawingTypes: readonly unknown[] = ['shape', 'bitmap', 'layer-group'];
const artworkTypes: readonly unknown[] = ['layer-group', 'shape', 'bitmap', 'text'];
const hasHttpsImage = (layer: GroupLayer): layer is GroupLayer & { image: NonNullable<GroupLayer['image']> } =>
  // RegExp coercion does not turn the retained image payload into a string.
  /^https:\/\//.test((layer.image?.imageUrl || '') as string);
const hasInfluence = (layer: GroupLayer): layer is GroupLayer & Record<(typeof influenceKeys)[number], number> =>
  influenceKeys.every((key) => finite(layer[key]));

// DDS may reparent a decorative drawing under its transparent mask and split
// strokes using logical (not painted) bounds. An explicit full-group export is
// authoritative only when it covers that same mask and contains no text/UI.
export const compileExportedMaskGroup = (group: GroupLayer, childrenByParent: Children) => {
  const frame = group.layerOriginFrame;
  const same = (a: SourceFrame | undefined, b: SourceFrame | undefined): a is SourceFrame =>
    Boolean(a && b && frameKeys.every((key) => finite(a[key]) && finite(b[key]) && Math.abs(a[key] - b[key]) <= 1e-6));
  const clean = (node: GroupLayer) =>
    !node.rotation &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.shouldBreakMaskChain &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.opacity === undefined || node.opacity === 100) &&
    node.isVisible !== false;
  const children = (node: GroupLayer) => [
    ...new Set([...(node.layers || []), ...(childrenByParent.get(node.id) || [])]),
  ];
  if (
    !group.id ||
    group.type !== 'layer-group' ||
    group.exportable !== true ||
    !clean(group) ||
    (group.layers !== undefined && !Array.isArray(group.layers)) ||
    group.hasClippingMask ||
    !same(frame, group.ddsOriginFrame) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    !hasHttpsImage(group) ||
    group.image.size?.width !== frame.width ||
    group.image.size?.height !== frame.height
  )
    return null;
  const entries = children(group);
  const mask = entries[0];
  if (
    entries.length < 2 ||
    !mask?.id ||
    !mask.hasClippingMask ||
    !clean(mask) ||
    mask.ddsType !== 'rectangle' ||
    !mask.ddsImage?.imageUrl ||
    !same(frame, mask.layerOriginFrame) ||
    !same(frame, mask.ddsOriginFrame) ||
    entries.slice(1).some((node) => node.hasClippingMask)
  )
    return null;
  const ids = new Set([group.id]);
  const visit = (node: GroupLayer | null | undefined): boolean => {
    if (
      !node?.id ||
      ids.has(node.id) ||
      !drawingTypes.includes(node.type) ||
      node.shouldBreakMaskChain ||
      (node.layers !== undefined && !Array.isArray(node.layers))
    )
      return false;
    ids.add(node.id);
    return children(node).every(visit);
  };
  if (!entries.every(visit)) return null;
  return {
    maskId: mask.id,
    exportLayerId: group.id,
    image: group.image.imageUrl,
    sourceImage: mask.ddsImage.imageUrl,
    frame,
    layerIds: [...ids],
  };
};

// Explicit illustration exports may contain a wider badge/shadow while DDS keeps
// only a front plate as the schema container. Restore paint, never its layout box.
export const compileExportedArtwork = (
  group: GroupLayer,
  childrenByParent: Children,
  idCounts: ReadonlyMap<unknown, number>
) => {
  const frame = group.layerOriginFrame;
  const same = (a: SourceFrame | undefined, b: SourceFrame | undefined): a is SourceFrame =>
    Boolean(a && b && frameKeys.every((key) => finite(a[key]) && finite(b[key]) && Math.abs(a[key] - b[key]) < 1e-6));
  if (
    group.type !== 'layer-group' ||
    !group.id ||
    group.exportable !== true ||
    !hasHttpsImage(group) ||
    !same(frame, group.ddsOriginFrame) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    group.rotation ||
    group.hasClippingMask ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    group.shouldBreakMaskChain ||
    group.isVisible === false ||
    !opacityValues.includes(group.opacity) ||
    !blendValues.includes(group.blendMode) ||
    !hasInfluence(group) ||
    group.influenceWidth <= 0 ||
    group.influenceHeight <= 0
  )
    return [];
  // Built incrementally to keep the original getter read order (left, top, left,
  // width, top, height). Width/height are assigned before the record is used, so
  // the assertion below is definite assignment, not a validation shortcut.
  const paintFrame = {
    x: Math.floor(group.influenceLeft + 1e-6),
    y: Math.floor(group.influenceTop + 1e-6),
  } as { x: number; y: number; width: number; height: number };
  paintFrame.width = Math.ceil(group.influenceLeft + group.influenceWidth - 1e-6) - paintFrame.x;
  paintFrame.height = Math.ceil(group.influenceTop + group.influenceHeight - 1e-6) - paintFrame.y;
  if (
    group.image.size?.width !== paintFrame.width ||
    group.image.size?.height !== paintFrame.height ||
    paintFrame.x > frame.x ||
    paintFrame.y > frame.y ||
    paintFrame.x + paintFrame.width < frame.x + frame.width - 1e-6 ||
    paintFrame.y + paintFrame.height < frame.y + frame.height - 1e-6
  )
    return [];
  const nodes: GroupLayer[] = [];
  const ids = new Set<unknown>();
  const visit = (current: GroupLayer | null | undefined): boolean => {
    if (
      !current?.id ||
      ids.has(current.id) ||
      idCounts.get(current.id) !== 1 ||
      !artworkTypes.includes(current.type) ||
      (current.layers !== undefined && !Array.isArray(current.layers))
    )
      return false;
    ids.add(current.id);
    nodes.push(current);
    const children = [...new Set([...(current.layers || []), ...(childrenByParent.get(current.id) || [])])];
    return children.every(visit);
  };
  if (!visit(group)) return [];
  return nodes
    .filter((anchor): anchor is ArtworkAnchor =>
      Boolean(
        anchor.type === 'shape' &&
          !anchor.hasClippingMask &&
          !anchor.rotation &&
          !anchor.isFlippedHorizontal &&
          !anchor.isFlippedVertical &&
          !anchor.shouldBreakMaskChain &&
          anchor.isVisible !== false &&
          opacityValues.includes(anchor.opacity) &&
          blendValues.includes(anchor.blendMode) &&
          anchor.ddsType === 'rectangle' &&
          anchor.ddsImage?.imageUrl &&
          hasFrames(anchor) &&
          frameKeys.every((key) => finite(anchor.layerOriginFrame[key]) && finite(anchor.ddsOriginFrame[key])) &&
          anchorKeys.every((key) => Math.abs(anchor.layerOriginFrame[key] - frame[key]) < 1e-6) &&
          anchor.layerOriginFrame.width > 0 &&
          anchor.layerOriginFrame.width < frame.width &&
          anchor.ddsOriginFrame.width > 0 &&
          anchor.ddsOriginFrame.height > 0
      )
    )
    .map((anchor) => ({
      anchorId: anchor.id,
      exportLayerId: group.id,
      image: group.image.imageUrl,
      sourceImage: anchor.ddsImage.imageUrl,
      frame: anchor.layerOriginFrame,
      sourceFrame: anchor.ddsOriginFrame,
      paintFrame,
      layerIds: [...ids],
      textById: Object.fromEntries(
        nodes
          .filter((n): n is TextLayer =>
            Boolean(
              n.type === 'text' &&
                n.font?.styles?.length &&
                n.font.styles.every((run) => typeof run.content === 'string')
            )
          )
          .map((n) => [n.id, n.font.styles.map((run) => run.content).join('')])
      ),
    }));
};
