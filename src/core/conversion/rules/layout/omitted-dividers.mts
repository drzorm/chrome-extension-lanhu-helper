import type { VectorFactIndex } from '../../../source/vector-index.mts';
import type { ConvertedBounds } from '../../converted-node.mts';

type Style = Record<string, unknown>;
export interface OmittedDividerDecoration extends Style {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  background: string;
  pointerEvents: 'none';
  boxSizing: 'border-box';
}
interface SourceSlot {
  layerId?: unknown;
  children?: SourceSlot[];
  style?: Style;
  props?: { style?: Style; styleObj?: unknown };
  styleObj?: unknown;
  loopType?: unknown;
  condition?: unknown;
  bounds?: ConvertedBounds;
}
interface RenderedSlot extends SourceSlot {
  type?: unknown;
  style: Style;
  bounds?: ConvertedBounds;
  children?: RenderedSlot[];
}
type DividerIndex = VectorFactIndex<'dividers'>;
const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const justifyValues: readonly unknown[] = [undefined, 'normal', 'start', 'flex-start'];
const outOfFlow: readonly unknown[] = ['absolute', 'fixed', 'sticky'];

export const resolveOmittedDividers = (
  raw: SourceSlot,
  node: RenderedSlot,
  index: DividerIndex | null | undefined
): OmittedDividerDecoration[] => {
  const source = index?.[`dividers:${node.layerId}`];
  const style = node.style;
  const box = node.bounds;
  if (
    !source ||
    !box ||
    node.type !== 'block' ||
    style.display !== 'flex' ||
    style.flexDirection !== 'column' ||
    (style.position !== undefined && style.position !== 'static') ||
    style.transform ||
    style.border ||
    style.background ||
    style.backgroundImage ||
    style.opacity !== undefined ||
    style.filter ||
    style.flexWrap ||
    style.direction ||
    style.writingMode ||
    !justifyValues.includes(style.justifyContent) ||
    Number(style.width) !== box.width ||
    (style.height !== undefined && Number(style.height) !== box.height) ||
    rowKeys.some((key, i) => Math.abs(box[key] - source.frame[frameKeys[i]]) > 0.5001)
  )
    return [];
  const represented = new Set<unknown>();
  const safe = (slot: SourceSlot, ownedAncestor = false): boolean => {
    if (
      slot.loopType ||
      slot.condition ||
      Object.keys(slot.styleObj || {}).length ||
      Object.keys(slot.props?.styleObj || {}).length ||
      [slot.style, slot.props?.style].some(
        (candidate) => candidate && (candidate.transform || candidate.filter || outOfFlow.includes(candidate.position))
      )
    )
      return false;
    const owned = source.owned[slot.layerId as PropertyKey];
    if (owned) represented.add(slot.layerId);
    else if (!ownedAncestor && slot !== raw && !slot.children?.length) return false;
    // Generated wrappers/text runs can change descendant boxes; ownership is
    // sufficient there. Placement uses only the card's verified empty gaps.
    return (slot.children || []).every((child) => safe(child, ownedAncestor || (slot !== raw && Boolean(owned))));
  };
  if (!safe(raw)) return [];
  return source.lines
    .filter((line) => {
      const f = line.frame;
      return (
        !represented.has(line.id) &&
        f.x >= box.left &&
        f.x + f.width <= box.left + box.width &&
        f.y > box.top &&
        f.y + f.height < box.top + box.height &&
        (node.children || []).every(
          (child) =>
            child.bounds && (child.bounds.top + child.bounds.height <= f.y || child.bounds.top >= f.y + f.height)
        )
      );
    })
    .map((line) => ({
      position: 'absolute',
      left: line.frame.x - box.left,
      top: line.frame.y - box.top,
      width: line.frame.width,
      height: line.frame.height,
      // Browsers may snap the background painting box to a whole CSS pixel.
      // Keep the source paint extent explicit rather than thickening a hairline.
      background:
        line.frame.height < 1
          ? `linear-gradient(180deg, ${line.background} ${line.frame.height}px, transparent ${line.frame.height}px)`
          : line.background,
      pointerEvents: 'none',
      boxSizing: 'border-box',
    }));
};
