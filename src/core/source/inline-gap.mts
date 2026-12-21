import type { Frame, VectorLayer } from './adapters/vector-document.mts';
import { compileInlineBox } from './box-evidence.mts';

export interface InlineGapEvidence {
  gap: number;
  parentId: unknown;
  title: { id: string; frame: Frame; text: string };
  unit: { frame: Frame; text: string };
}
export interface InlineGapSource {
  layerId: string;
  evidence: InlineGapEvidence;
}

const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;
const copyFrame = (frame: Frame): Frame => ({ x: frame.x, y: frame.y, width: frame.width, height: frame.height });
const plainTextLayer = (layer: VectorLayer): boolean =>
  layer.type === 'text' &&
  layer.isVisible !== false &&
  (layer.rotation === undefined || layer.rotation === 0) &&
  layer.hasClippingMask !== true &&
  (layer.opacity === undefined || layer.opacity === 100) &&
  (layer.blendMode === undefined || layer.blendMode === 0);
const fontSizeOf = (layer: VectorLayer): number | null => {
  const size = (layer as { font?: { size?: unknown } }).font?.size;
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : null;
};

// A small unit text (such as a suffix) may sit right after a sibling title on
// the same source row. Publish the horizontal gap between the title frame and
// the unit frame only when both layers pass the existing inline-box proof,
// share a unique parent, have matching same-row vertical overlap, and the unit
// is strictly to the right of the title. Loop templates can then restore that
// source gap even when their declared title width differs from the template frame.
export const compileInlineTextGaps = (
  nodes: readonly VectorLayer[],
  childrenByParent: ReadonlyMap<unknown, readonly VectorLayer[]>,
  idCounts: ReadonlyMap<unknown, number>
): InlineGapSource[] => {
  const sources: InlineGapSource[] = [];
  for (const unitLayer of nodes) {
    if (
      !plainTextLayer(unitLayer) ||
      typeof unitLayer.id !== 'string' ||
      !unitLayer.id ||
      idCounts.get(unitLayer.id) !== 1
    )
      continue;
    const unit = compileInlineBox(unitLayer, nodes, idCounts, () => false);
    if (!unit || unit.kind !== 'text') continue;
    const unitSize = fontSizeOf(unitLayer);
    if (unitSize === null) continue;
    const siblings = childrenByParent.get(unitLayer.parentID);
    if (!siblings || siblings.length < 2) continue;
    const candidates: { gap: number; title: { id: string; frame: Frame; text: string } }[] = [];
    for (const titleLayer of siblings) {
      if (titleLayer === unitLayer || !plainTextLayer(titleLayer)) continue;
      if (typeof titleLayer.id !== 'string' || !titleLayer.id || idCounts.get(titleLayer.id) !== 1) continue;
      const title = compileInlineBox(titleLayer, nodes, idCounts, () => false);
      if (!title || title.kind !== 'text') continue;
      const titleSize = fontSizeOf(titleLayer);
      if (titleSize === null || !(titleSize > unitSize)) continue;
      const overlap =
        Math.min(title.frame.y + title.frame.height, unit.frame.y + unit.frame.height) -
        Math.max(title.frame.y, unit.frame.y);
      if (overlap < 0.5 * Math.min(title.frame.height, unit.frame.height)) continue;
      if (title.frame.x + title.frame.width > unit.frame.x + 0.01) continue;
      candidates.push({
        gap: round6(unit.frame.x - (title.frame.x + title.frame.width)),
        title: { id: titleLayer.id, frame: copyFrame(title.frame), text: title.text },
      });
    }
    if (!candidates.length) continue;
    candidates.sort((left, right) => left.gap - right.gap);
    if (candidates.length > 1 && candidates[1].gap - candidates[0].gap <= 0.01) continue;
    const chosen = candidates[0];
    if (!(chosen.gap >= 0)) continue;
    sources.push({
      layerId: unitLayer.id,
      evidence: {
        gap: chosen.gap,
        parentId: unit.parentId,
        title: chosen.title,
        unit: { frame: copyFrame(unit.frame), text: unit.text },
      },
    });
  }
  return sources;
};
