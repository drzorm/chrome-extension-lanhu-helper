import { isFiniteNumber as finite } from '../style/css-values.mts';
import type { RawLayer } from './layer-index.mts';
import { isRectangle as is_rectangle, type RectangleSource } from './rectangle.mts';
import type { SourceFrame } from './shape-facts.mts';

export interface ClippedCardLayer extends RectangleSource, RawLayer {
  type?: unknown;
  rotation?: unknown;
  hasClippingMask?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  shouldBreakMaskChain?: unknown;
  isVisible?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  left?: number;
  width?: number;
  height?: number;
  layers?: ClippedCardLayer[];
}
export interface ClippedCardCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ClippedCardEvidence {
  firstId: unknown;
  secondId: unknown;
  firstFrame: SourceFrame;
  crop: ClippedCardCrop;
  gap: number;
  titleFrame: SourceFrame;
  barId: unknown;
  textId: unknown;
  paints: { id: unknown; frame: SourceFrame; crop: ClippedCardCrop }[];
}
type Children = ReadonlyMap<unknown, ClippedCardLayer[]>;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const clipKeys = ['x', 'y', 'height'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];

// A source card can extend beyond the artboard while DDS emits only its right-
// clipped background. Keep that visible fragment, not an auto min-content box.
export const compileClippedCardRow = (
  layer: ClippedCardLayer,
  nodes: readonly ClippedCardLayer[],
  childrenByParent: Children,
  counts: ReadonlyMap<unknown, number>
): ClippedCardEvidence | null => {
  const same = (a: Partial<SourceFrame> | undefined, b: Partial<SourceFrame> | undefined): a is SourceFrame =>
    Boolean(a && b && frameKeys.every((key) => finite(a[key]) && finite(b[key]) && Math.abs(a[key] - b[key]) < 1e-6));
  const clean = (candidate: ClippedCardLayer | null | undefined): candidate is ClippedCardLayer =>
    Boolean(
      candidate &&
        counts.get(candidate.id) === 1 &&
        !candidate.rotation &&
        !candidate.hasClippingMask &&
        !candidate.isFlippedHorizontal &&
        !candidate.isFlippedVertical &&
        (!candidate.shouldBreakMaskChain || candidate.type === 'layer-group') &&
        candidate.isVisible !== false &&
        opacityValues.includes(candidate.opacity) &&
        blendValues.includes(candidate.blendMode)
    );
  // Each helper re-reads the source property so accessor inputs keep their
  // original observation order; do not cache these values above the gates.
  const frameOf = (candidate: ClippedCardLayer): SourceFrame => candidate.layerOriginFrame as SourceFrame;
  const artboardRight = (candidate: ClippedCardLayer) => (candidate.left as number) + (candidate.width as number);
  const byId = (id: unknown) => (counts.get(id) === 1 ? nodes.find((candidate) => candidate.id === id) : undefined);
  const frame = layer.layerOriginFrame;
  const crop = layer.ddsOriginFrame;
  if (
    layer.type !== 'shape' ||
    !is_rectangle(layer) ||
    !clean(layer) ||
    !frame ||
    !crop ||
    !clipKeys.every((key) => frame[key] === crop[key]) ||
    !(crop.width > 0) ||
    !(crop.width < frame.width)
  )
    return null;
  const card = byId(layer.parentID);
  const strip = card ? byId(card.parentID) : undefined;
  let ancestor = strip;
  const ancestors = new Set<unknown>();
  while (ancestor && ancestor.ddsType !== 'artboard-group') {
    if (!clean(ancestor) || ancestors.has(ancestor.id)) return null;
    ancestors.add(ancestor.id);
    ancestor = byId(ancestor.parentID);
  }
  if (
    !ancestor ||
    !clean(ancestor) ||
    !clean(card) ||
    !same(card.layerOriginFrame, frame) ||
    !same(card.ddsOriginFrame, frame) ||
    crop.x + crop.width !== (ancestor.left as number) + (ancestor.width as number)
  )
    return null;
  const peers = (childrenByParent.get(strip?.id) || [])
    .filter(
      (candidate) =>
        candidate.type === 'layer-group' &&
        (candidate.layerOriginFrame?.x as number) < frame.x &&
        candidate.layerOriginFrame?.y === frame.y
    )
    .sort((a, b) => (b.layerOriginFrame?.x as number) - (a.layerOriginFrame?.x as number));
  const previous = peers[0];
  if (!clean(previous) || !same(previous.layerOriginFrame, previous.ddsOriginFrame)) return null;
  const first = (childrenByParent.get(previous.id) || []).filter(
    (candidate) =>
      candidate.type === 'shape' &&
      clean(candidate) &&
      is_rectangle(candidate) &&
      same(candidate.layerOriginFrame, previous.layerOriginFrame) &&
      same(candidate.ddsOriginFrame, candidate.layerOriginFrame)
  );
  if (first.length !== 1 || frameOf(first[0]).width !== frame.width || frameOf(first[0]).height !== frame.height)
    return null;
  const gap = frame.x - frameOf(first[0]).x - frame.width;
  if (!(gap > 0)) return null;
  const titles = (childrenByParent.get(card?.id) || [])
    .filter(
      (candidate) =>
        clean(candidate) &&
        candidate.type === 'layer-group' &&
        same(candidate.layerOriginFrame, candidate.ddsOriginFrame) &&
        (candidate.layerOriginFrame?.x as number) < artboardRight(ancestor) &&
        (candidate.layerOriginFrame?.x as number) + (candidate.layerOriginFrame?.width as number) >
          artboardRight(ancestor)
    )
    .map((candidate) => {
      const children = childrenByParent.get(candidate.id) || [];
      const bar = children.find((child) => child.type === 'shape' && is_rectangle(child) && clean(child));
      const text = children.find((child) => child.type === 'text' && clean(child));
      return { frame: candidate.layerOriginFrame, children, bar, text };
    })
    .filter((candidate) => candidate.children.length === 2 && candidate.bar && candidate.text);
  if (titles.length !== 1) return null;
  const title = titles[0];
  const { bar, text } = title;
  if (!bar || !text) return null;
  const paints: ClippedCardEvidence['paints'] = [];
  const collectPaints = (candidate: ClippedCardLayer): void => {
    const original = candidate.layerOriginFrame;
    const visible = candidate.ddsOriginFrame;
    if (
      candidate.id !== layer.id &&
      candidate.type === 'shape' &&
      clean(candidate) &&
      is_rectangle(candidate) &&
      original &&
      visible &&
      clipKeys.every((key) => original[key] === visible[key]) &&
      visible.width > 0 &&
      original.width > visible.width &&
      visible.x + visible.width === crop.x + crop.width
    ) {
      paints.push({ id: candidate.id, frame: original, crop: visible });
    }
    (childrenByParent.get(candidate.id) || []).forEach(collectPaints);
  };
  collectPaints(card);
  return {
    firstId: first[0].id,
    secondId: layer.id,
    firstFrame: frameOf(first[0]),
    crop,
    gap,
    titleFrame: title.frame as SourceFrame,
    barId: bar.id,
    textId: text.id,
    paints,
  };
};
