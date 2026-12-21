import type { ConvertedNode } from '../../converted-node.mts';

type Style = Record<string, unknown>;
interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface SourceChildLike {
  children?: unknown;
  layerId?: unknown;
  condition?: unknown;
  loopType?: unknown;
  loopExpandedFrom?: unknown;
  loopTemplate?: unknown;
  style?: Style;
  styleObj?: unknown;
  props?: { style?: Style; styleObj?: unknown };
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const positioned: readonly unknown[] = ['relative', 'absolute', 'fixed', 'sticky'];
const flexOrGrid: readonly string[] = ['flex', 'inline-flex', 'grid', 'inline-grid'];

const nonNeutralPaint = (value: unknown) => {
  if (value === undefined || value === null || value === '') return false;
  if (typeof value !== 'string') return true;
  const text = value.trim();
  return !(!text || /^(?:none|transparent)$/i.test(text) || /^rgba\([^()]*,\s*0(?:\.0+)?\s*\)$/i.test(text));
};
const hasPaint = (style: Style | undefined) =>
  Boolean(style) &&
  [
    'background',
    'backgroundColor',
    'backgroundImage',
    'boxShadow',
    'border',
    'borderTop',
    'borderRight',
    'borderBottom',
    'borderLeft',
    'outline',
  ].some((key) => nonNeutralPaint(style?.[key]));
const createsStackingContext = (style: Style | undefined) => {
  if (!style) return false;
  if (style.opacity !== undefined && style.opacity !== null && Number(style.opacity) < 1) return true;
  return [
    'transform',
    'translate',
    'rotate',
    'scale',
    'filter',
    'backdropFilter',
    'perspective',
    'mixBlendMode',
    'isolation',
    'mask',
    'maskImage',
    'clipPath',
    'contain',
    'containerType',
    'contentVisibility',
    'willChange',
  ].some((key) => {
    const value = style[key];
    return (
      value !== undefined &&
      value !== null &&
      value !== '' &&
      value !== 'none' &&
      value !== 'normal' &&
      value !== 'auto'
    );
  });
};
const overlaps = (a: Bounds, b: Bounds) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

// A DDS solid/background shape can be used as a synthetic flex/grid parent for
// unrelated higher-painted layers. Its fallback z-index orders only that shape;
// when it also creates a stacking context, higher children stay trapped below a
// later positioned sibling with an intermediate z-index. Remove only the
// fallback z-index after proving every sibling paints above it and that a later
// painted sibling actually overlaps a higher painted descendant.
export const clearTrappedWrapperZIndex = (
  node: SourceChildLike,
  parent: ConvertedNode,
  decorationCount: number
): void => {
  const sourceChildren = node.children;
  if (!Array.isArray(sourceChildren) || !sourceChildren.length) return;
  const converted = parent.children;
  if (!Array.isArray(converted) || converted.length !== decorationCount + sourceChildren.length) return;
  const parentStyle = parent.style as Style | undefined;
  if (!flexOrGrid.includes(String(parentStyle?.display ?? '').trim())) return;
  const candidates: ConvertedNode[] = [];
  for (let index = 0; index < sourceChildren.length; index += 1) {
    const source = sourceChildren[index];
    const child = converted[decorationCount + index];
    if (
      !isRecord(source) ||
      !child ||
      child.type !== 'block' ||
      !Array.isArray(child.children) ||
      !child.children.length
    )
      continue;
    const style = child.style as Style | undefined;
    const bounds = child.bounds as Bounds | undefined;
    if (!style || !bounds) continue;
    if (style.position !== undefined && style.position !== 'static') continue;
    const zIndex = style.zIndex;
    if (!Number.isInteger(zIndex) || (zIndex as number) <= 0) continue;
    const childZ = zIndex as number;
    if (createsStackingContext(style)) continue;
    const sourceStyle = isRecord(source.style) ? (source.style as Style) : null;
    const generated = isRecord(source.props) && isRecord(source.props.style) ? (source.props.style as Style) : null;
    if (!sourceStyle || sourceStyle.zIndex !== childZ || !generated || Object.hasOwn(generated, 'zIndex')) continue;
    if (
      source.condition !== undefined ||
      source.loopType !== undefined ||
      source.loopExpandedFrom !== undefined ||
      source.loopTemplate !== undefined
    )
      continue;
    if (
      Object.keys(isRecord(source.styleObj) ? source.styleObj : {}).length ||
      Object.keys(isRecord(source.props) && isRecord(source.props.styleObj) ? source.props.styleObj : {}).length
    )
      continue;
    if (source.layerId !== undefined && child.layerId !== undefined && source.layerId !== child.layerId) continue;
    if (!hasPaint(style)) continue;
    const painted: ConvertedNode[] = [];
    let descendantsValid = true;
    const visit = (current: ConvertedNode): void => {
      for (const next of current.children || []) {
        if (!next || typeof next !== 'object') {
          descendantsValid = false;
          return;
        }
        if (
          Array.isArray(next.children) &&
          next.children.length &&
          createsStackingContext(next.style as Style | undefined)
        ) {
          descendantsValid = false;
          return;
        }
        if (next.type === 'text' || next.type === 'image' || hasPaint(next.style as Style | undefined)) {
          const nextZ = (next.style as Style | undefined)?.zIndex;
          if (!Number.isInteger(nextZ) || (nextZ as number) <= childZ) {
            descendantsValid = false;
            return;
          }
          painted.push(next);
        }
        visit(next);
        if (!descendantsValid) return;
      }
    };
    visit(child);
    if (!descendantsValid || !painted.length) continue;
    let siblingsOrdered = true;
    for (let siblingIndex = 0; siblingIndex < sourceChildren.length; siblingIndex += 1) {
      if (siblingIndex === index) continue;
      const sibling = converted[decorationCount + siblingIndex];
      const siblingStyle = sibling?.style as Style | undefined;
      const siblingZ = siblingStyle?.zIndex;
      if (!Number.isInteger(siblingZ) || (siblingZ as number) <= childZ) {
        siblingsOrdered = false;
        break;
      }
    }
    if (!siblingsOrdered) continue;
    const maxDescendantZ = Math.max(...painted.map((entry) => (entry.style as Style).zIndex as number));
    const trapped = (() => {
      for (let siblingIndex = index + 1; siblingIndex < sourceChildren.length; siblingIndex += 1) {
        const sibling = converted[decorationCount + siblingIndex];
        const siblingStyle = sibling?.style as Style | undefined;
        const siblingBounds = sibling?.bounds as Bounds | undefined;
        const siblingZ = siblingStyle?.zIndex;
        if (!siblingStyle || !siblingBounds) continue;
        if (!Number.isInteger(siblingZ) || (siblingZ as number) <= childZ || (siblingZ as number) >= maxDescendantZ)
          continue;
        if (!positioned.includes(siblingStyle.position)) continue;
        if (!hasPaint(siblingStyle)) continue;
        if (
          painted.some((entry) => {
            const entryZ = (entry.style as Style).zIndex as number;
            const entryBounds = entry.bounds as Bounds | undefined;
            return entryZ > (siblingZ as number) && entryBounds && overlaps(entryBounds, siblingBounds);
          })
        )
          return true;
      }
      return false;
    })();
    if (trapped) candidates.push(child);
  }
  for (const child of candidates) delete (child.style as Style).zIndex;
};
