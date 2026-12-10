import type { VectorFactIndex } from '../../../source/vector-index.mts';
import type { ExportNode } from '../paint/export-consumption.mts';

type Style = Record<string, unknown>;
interface SlotNode extends ExportNode {
  bounds?: Partial<Record<'left' | 'top' | 'width' | 'height', unknown>>;
  layerId?: unknown;
  children?: SlotNode[];
}
type CropIndex = VectorFactIndex<'crop'>;
type SourceSlot<Node> = Omit<SlotNode, 'children'> & { children?: Node[] };
type Patch<Node> = readonly [Node, Style];
const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const wrapValues: readonly unknown[] = [undefined, 'nowrap'];
const neutralLengths: readonly unknown[] = [0, '0px', 'none'];
const columnLocks = [
  'width',
  'minWidth',
  'maxWidth',
  'flex',
  'flexBasis',
  'flexGrow',
  'flexShrink',
  'position',
  'order',
  'overflow',
  'overflowX',
  'margin',
  'marginLeft',
  'marginRight',
] as const;
const titleLocks = [
  'flex',
  'flexShrink',
  'flexGrow',
  'flexBasis',
  'minWidth',
  'maxWidth',
  'position',
  'overflow',
] as const;
const paintLocks = ['background', 'backgroundImage', 'transform', 'position', 'flex', 'flexShrink'] as const;

export const resolveClippedCardRow = <Node extends SourceSlot<Node>>(
  node: Node,
  index: CropIndex | null | undefined
): Patch<Node>[] | null => {
  if (node.children?.length !== 2) return null;
  const [first, second] = node.children as [Node, Node];
  const entry = index?.[`crop:${second.layerId}`];
  const style = (slot: SourceSlot<Node>): Style => slot.props?.style || slot.style || {};
  const pixels = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
        ? Number(value.replace(/px$/, ''))
        : NaN;
  const safe = (slot: SourceSlot<Node>): boolean =>
    !slot.loopType &&
    !slot.condition &&
    !Object.keys(slot.styleObj || {}).length &&
    !Object.keys(slot.props?.styleObj || {}).length &&
    !style(slot).transform &&
    !style(slot).writingMode &&
    !style(slot).direction &&
    (slot.children || []).every(safe);
  const matches = (box: SlotNode['bounds'], frame: Record<(typeof frameKeys)[number], number>) =>
    Boolean(box && rowKeys.every((key, i) => box[key] === frame[frameKeys[i]]));
  const s = style(node);
  if (
    !entry ||
    first.layerId !== entry.firstId ||
    !safe(node) ||
    s.display !== 'flex' ||
    s.flexDirection !== 'row' ||
    s.justifyContent !== 'space-between' ||
    !wrapValues.includes(s.flexWrap) ||
    Object.keys(s).some(
      (key) => /^(?:padding|border|gap|columnGap|rowGap)/.test(key) && !neutralLengths.includes(s[key])
    ) ||
    !matches(first.rowDims, entry.firstFrame) ||
    !matches(second.rowDims, entry.crop) ||
    pixels(s.width) !== entry.firstFrame.width + entry.gap + entry.crop.width ||
    node.rowDims?.left !== entry.firstFrame.x ||
    node.rowDims?.top !== entry.firstFrame.y ||
    [first, second].some((slot) => {
      const c = style(slot);
      return c.display !== 'flex' || c.flexDirection !== 'column' || columnLocks.some((key) => c[key] !== undefined);
    })
  )
    return null;
  const title = second.children?.find(
    (slot) =>
      slot.children?.length === 2 &&
      slot.children[0].layerId === entry.barId &&
      slot.children[1].layerId === entry.textId
  );
  const t = title ? style(title) : undefined;
  if (
    !title ||
    !t ||
    t.display !== 'flex' ||
    t.flexDirection !== 'row' ||
    t.justifyContent !== 'space-between' ||
    title.rowDims?.left !== entry.titleFrame.x ||
    title.rowDims?.top !== entry.titleFrame.y ||
    title.rowDims?.height !== entry.titleFrame.height ||
    pixels(t.width) !== entry.crop.x + entry.crop.width - entry.titleFrame.x ||
    title.rowDims?.width !== pixels(t.width) ||
    titleLocks.some((key) => t[key] !== undefined)
  )
    return null;
  const paintStyles: Patch<Node>[] = [];
  const collectPaints = (slot: Node): boolean => {
    const paint = entry.paints.find((candidate) => candidate.id === slot.layerId);
    if (paint) {
      const c = style(slot);
      if (
        !matches(slot.rowDims, paint.crop) ||
        pixels(c.width) !== paint.crop.width ||
        !c.backgroundColor ||
        paintLocks.some((key) => c[key] !== undefined)
      )
        return false;
      // Preserve the source rounded bar beyond the visible viewport. Keeping
      // its cropped width would invent a rounded end at the artboard edge.
      paintStyles.push([slot, { width: paint.frame.width, flexShrink: 0 }]);
    }
    return (slot.children || []).every(collectPaints);
  };
  if (!collectPaints(second)) return null;
  return [
    [first, { width: entry.firstFrame.width, flexShrink: 0 }],
    [second, { width: entry.crop.width, flexShrink: 0, overflow: 'hidden' }],
    [title, { width: entry.titleFrame.width, flexShrink: 0 }], // The find above already required two children; keep the same single read.
    [(title.children as Node[])[0], { flexShrink: 0 }],
    ...paintStyles,
  ];
};
