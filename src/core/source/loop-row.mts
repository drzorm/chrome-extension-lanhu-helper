import { isFiniteNumber as finite } from '../style/css-values.mts';
import type { VectorChildren, VectorLayer } from './adapters/vector-document.mts';
import { isStandardEllipseContour } from './curve-shapes.mts';
import type { RawLayerIndex } from './layer-index.mts';
import { type EffectRecord, enabledSourceEffects } from './shape-facts.mts';

export interface LoopRowCell {
  layerId: string;
  frame: { x: number; y: number; width: number; height: number };
  fill: [number, number, number, number];
  border: { thickness: number; color: [number, number, number, number] } | null;
}
export interface LoopRowEvidence {
  cells: LoopRowCell[];
}

type Counts = RawLayerIndex['idCounts'];
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const hasEnabledEffects = (effects: unknown): boolean =>
  Boolean(
    effects &&
      typeof effects === 'object' &&
      Object.values(effects).some((item) => (item as { enabled?: unknown } | null)?.enabled === true)
  );
const neutralShape = (layer: VectorLayer): boolean =>
  layer.isVisible !== false &&
  layer.hasClippingMask !== true &&
  layer.shouldBreakMaskChain !== true &&
  !layer.isFlippedHorizontal &&
  !layer.isFlippedVertical &&
  (layer.rotation === undefined || (finite(layer.rotation) && Math.abs(layer.rotation) <= 0.001)) &&
  (layer.blendMode === undefined || layer.blendMode === 0) &&
  (layer.opacity === undefined || layer.opacity === 100) &&
  !(layer.blur as { isEnabled?: unknown } | undefined)?.isEnabled &&
  !enabledSourceEffects(layer.shadow).length &&
  !hasEnabledEffects(layer.layerEffects);
const frameOf = (layer: VectorLayer) =>
  [layer.left, layer.top, layer.width, layer.height].every(finite)
    ? { x: layer.left, y: layer.top, width: layer.width, height: layer.height }
    : null;
const sameFrame = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  Math.abs(a.x - b.x) <= 1e-6 &&
  Math.abs(a.y - b.y) <= 1e-6 &&
  Math.abs(a.width - b.width) <= 1e-6 &&
  Math.abs(a.height - b.height) <= 1e-6;
const colorAt = (value: unknown): [number, number, number, number] | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const channels = [record.r, record.g, record.b, record.a];
  if (!channels.every(finite)) return null;
  const [r, g, b, a] = channels as [number, number, number, number];
  if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255 || a !== 1) return null;
  return [r, g, b, a];
};
const cellPaint = (layer: VectorLayer): Pick<LoopRowCell, 'fill' | 'border'> | null => {
  if (!neutralShape(layer) || !isStandardEllipseContour(layer as never)) return null;
  const fills = enabledSourceEffects(layer.fills);
  if (fills.length !== 1) return null;
  const fill = fills[0] as EffectRecord & { type?: unknown; fillType?: unknown; color?: unknown };
  if (fill?.type !== 'color' || (fill.fillType !== undefined && fill.fillType !== 0) || (fill.opacity ?? 1) !== 1)
    return null;
  const fillColor = colorAt(fill.color);
  if (!fillColor) return null;
  const borders = enabledSourceEffects(layer.borders);
  let border: LoopRowCell['border'] = null;
  if (borders.length > 1) return null;
  if (borders.length === 1) {
    const item = borders[0] as EffectRecord & {
      type?: unknown;
      fillType?: unknown;
      color?: unknown;
      blendMode?: unknown;
    };
    if (
      item.type !== 'color' ||
      (item.fillType !== undefined && item.fillType !== 0) ||
      (item.opacity ?? 1) !== 1 ||
      (item.blendMode !== undefined && item.blendMode !== 0) ||
      !insidePositions.includes(item.position) ||
      !finite(item.thickness) ||
      item.thickness <= 0
    )
      return null;
    const borderColor = colorAt(item.color);
    if (!borderColor) return null;
    border = { thickness: item.thickness, color: borderColor };
  }
  return { fill: fillColor, border };
};

// Sketch loop rows often export each repeated item as a sibling layer-group
// containing one ellipse shape. The schema loop template retains only the first
// item's paint, so per-item borders (for example a selected page dot) would be
// lost. Publish the ordered row cells only when the source geometry, identity,
// ellipse contour and paint are all provable; otherwise leave the row alone.
export const compileLoopRow = (
  layer: VectorLayer,
  nodes: readonly VectorLayer[],
  childrenByParent: VectorChildren,
  counts: Counts
): LoopRowEvidence | null => {
  if (!layer?.id || counts.get(layer.id) !== 1 || !layer.parentID || counts.get(layer.parentID) !== 1) return null;
  const group = nodes.find((node) => node.id === layer.parentID);
  const frame = frameOf(layer);
  const groupFrame = group && frameOf(group);
  if (
    !group ||
    !frame ||
    !groupFrame ||
    group.type !== 'layer-group' ||
    !sameFrame(frame, groupFrame) ||
    (group.parentID !== undefined && counts.get(group.parentID) !== 1) ||
    !group.parentID
  )
    return null;
  const parent = nodes.find((node) => node.id === group.parentID);
  if (!parent || parent.type !== 'layer-group') return null;
  const rowGroups = (childrenByParent.get(parent.id) || []).filter((candidate) => {
    const candidateFrame = frameOf(candidate);
    return (
      candidate?.type === 'layer-group' &&
      candidateFrame &&
      sameFrame({ ...candidateFrame, x: 0 }, { ...groupFrame, x: 0 })
    );
  });
  if (rowGroups.length < 2 || !rowGroups.includes(group)) return null;
  const ordered: { candidate: VectorLayer; frame: { x: number; y: number; width: number; height: number } }[] = [];
  for (const candidate of rowGroups) {
    const candidateFrame = frameOf(candidate);
    if (!candidateFrame) return null;
    ordered.push({ candidate, frame: candidateFrame });
  }
  ordered.sort((a, b) => a.frame.x - b.frame.x);
  if (ordered[0].candidate !== group) return null;
  const cells: LoopRowCell[] = [];
  for (let index = 0; index < ordered.length; index += 1) {
    const { candidate, frame: rowFrame } = ordered[index];
    if (index > 0 && !(rowFrame.x > ordered[index - 1].frame.x)) return null;
    const members = childrenByParent.get(candidate.id) || [];
    const shapes = members.filter((member) => member?.type === 'shape');
    if (shapes.length !== 1) return null;
    const shape = shapes[0];
    if (!shape?.id || counts.get(shape.id) !== 1 || shape.type !== 'shape') return null;
    const shapeFrame = frameOf(shape);
    if (!shapeFrame || !sameFrame(shapeFrame, rowFrame)) return null;
    const paint = cellPaint(shape);
    if (!paint) return null;
    cells.push({ layerId: shape.id as string, frame: shapeFrame, ...paint });
  }
  return { cells };
};
