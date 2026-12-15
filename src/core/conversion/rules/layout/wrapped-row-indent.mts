import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import type { ConvertedNode } from '../../converted-node.mts';

type Style = Record<string, unknown>;
interface Item {
  child: ConvertedNode;
  left: number;
  marginLeft: number;
  outer: number;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const px = (value: unknown): number | null => {
  if (finite(value)) return value;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '0') return 0;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(text);
  return match ? Number(match[1]) : null;
};
const marginLeft = (style: Style): number => {
  const own = px(style.marginLeft);
  if (own !== null) return own;
  const value = style.margin;
  if (typeof value !== 'string') return 0;
  const parts = value.trim().split(/\s+/).map(px);
  if (!parts.length || parts.some((part) => part === null)) return 0;
  if (parts.length === 1) return parts[0] as number;
  if (parts.length === 2 || parts.length === 3) return parts[1] as number;
  return parts[3] as number;
};
const marginRight = (style: Style): number => {
  const own = px(style.marginRight);
  if (own !== null) return own;
  const value = style.margin;
  if (typeof value !== 'string') return 0;
  const parts = value.trim().split(/\s+/).map(px);
  if (!parts.length || parts.some((part) => part === null)) return 0;
  if (parts.length === 1) return parts[0] as number;
  if (parts.length === 2) return parts[0] as number;
  if (parts.length === 3) return parts[1] as number;
  return parts[1] as number;
};
const paddingLeft = (style: Style): number => {
  const own = px(style.paddingLeft);
  if (own !== null) return own;
  const value = style.padding;
  if (typeof value !== 'string') return 0;
  const parts = value.trim().split(/\s+/).map(px);
  if (!parts.length || parts.some((part) => part === null)) return 0;
  if (parts.length === 1) return parts[0] as number;
  if (parts.length === 2 || parts.length === 3) return parts[1] as number;
  return parts[3] as number;
};
const hasBoxEdge = (style: Style) =>
  ['border', 'borderLeft', 'borderRight', 'padding', 'paddingLeft', 'paddingRight'].some(
    (key) => style[key] !== undefined
  ) || paddingLeft(style) !== 0;
const staticChild = (raw: SourceNode) =>
  !raw.loopType &&
  !raw.condition &&
  (raw.style?.position === undefined || raw.style.position === 'static') &&
  !Object.keys(raw.styleObj || {}).length &&
  !Object.keys(raw.props?.styleObj || {}).length;
const fixedWidth = (style: Style) =>
  style.flexGrow === undefined &&
  (style.flexShrink === undefined || Number(style.flexShrink) === 0 || Number(style.flexShrink) === 1) &&
  (style.boxSizing === undefined || style.boxSizing === 'border-box') &&
  px(style.width) !== null;

// A wrapped flex row whose first item starts at a source indentation must keep
// that indentation: CSS restarts every line at the container edge, while the
// design placed the line under a wider first column. Only identical, fixed-size
// children with source coordinates are eligible; the indent is derived from the
// first item's source x and verified against every item on that line, and the
// shifted line must still fit the container.
export const applyWrappedRowIndent = (node: SourceNode, nextNode: ConvertedNode, decoratedCount: number): void => {
  const parentStyle = nextNode.style;
  if (
    nextNode.type !== 'block' ||
    parentStyle.display !== 'flex' ||
    parentStyle.flexDirection !== 'row' ||
    parentStyle.flexWrap !== 'wrap' ||
    (parentStyle.justifyContent !== undefined && parentStyle.justifyContent !== 'flex-start') ||
    hasBoxEdge(parentStyle) ||
    !node.children?.length
  )
    return;
  const children = nextNode.children.slice(decoratedCount);
  if (children.length !== node.children.length) return;
  const parentWidth = nextNode.bounds?.width ?? px(parentStyle.width);
  const parentLeft = nextNode.bounds?.left ?? px(node.rowDims?.left);
  if (!finite(parentWidth) || !finite(parentLeft)) return;
  const items: Item[] = [];
  for (let index = 0; index < node.children.length; index += 1) {
    const raw = node.children[index];
    const child = children[index];
    const left = px(raw.rowDims?.left);
    const width = px(child.style.width);
    if (!staticChild(raw) || !fixedWidth(child.style) || !finite(left) || width === null) return;
    const leftMargin = marginLeft(child.style);
    const rightMargin = marginRight(child.style);
    items.push({ child, left: left as number, marginLeft: leftMargin, outer: leftMargin + width + rightMargin });
  }
  const lines: Item[][] = [];
  let line: Item[] = [];
  let used = 0;
  for (const item of items) {
    if (line.length && used + item.outer > parentWidth + 0.5) {
      lines.push(line);
      line = [];
      used = 0;
    }
    line.push(item);
    used += item.outer;
  }
  if (line.length) lines.push(line);
  if (lines.length < 2) return;
  const contentLeft = parentLeft + paddingLeft(parentStyle);
  for (let index = 1; index < lines.length; index += 1) {
    const first = lines[index][0];
    const indent = first.left - contentLeft;
    if (indent <= 0.5) continue;
    let occupied = indent;
    for (let position = 0; position < lines[index].length; position += 1) {
      const item = lines[index][position];
      const expected = contentLeft + occupied + (position === 0 ? 0 : item.marginLeft);
      if (Math.abs(expected - item.left) > 0.5) return;
      occupied += item.outer;
    }
    if (occupied > parentWidth + 0.5) return;
    const current = marginLeft(first.child.style);
    first.child.style.marginLeft = current + indent;
  }
};
