import type { BoxLengthStyle } from '../../../style/box-lengths.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';

interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface BorderSpacingStyle extends BoxLengthStyle {
  border?: unknown;
  boxSizing?: unknown;
  display?: unknown;
  transform?: unknown;
  direction?: unknown;
  writingMode?: unknown;
  flexDirection?: unknown;
  flexWrap?: unknown;
  width?: unknown;
  height?: unknown;
  position?: unknown;
  justifyContent?: unknown;
  order?: unknown;
  flex?: unknown;
  flexGrow?: unknown;
  alignSelf?: unknown;
  alignItems?: unknown;
  top?: unknown;
  right?: unknown;
  bottom?: unknown;
  left?: unknown;
}
export interface BorderSpacingNode {
  style: BorderSpacingStyle;
  bounds?: Bounds;
  children: BorderSpacingNode[];
  loopExpandedFrom?: unknown;
  loopTemplate?: unknown;
}
type Side = 'Top' | 'Right' | 'Bottom' | 'Left';
type Offset = 'top' | 'right' | 'bottom' | 'left';
const offsets: readonly (readonly [number, Offset])[] = [
  [0, 'top'],
  [1, 'right'],
  [2, 'bottom'],
  [3, 'left'],
];
const oneOf = (allowed: readonly unknown[], value: unknown): boolean => allowed.includes(value);
const relativeOffset = (style: BorderSpacingStyle) =>
  (['top', 'right', 'bottom', 'left'] as const).some((side) => {
    const value = style[side];
    return value !== undefined && value !== null && value !== '' && value !== 0 && value !== '0' && value !== '0px';
  });
// Proven rotated text keeps its schema layout bounds; allow the absolute border
// origin correction instead of treating its CSS rotate() as an unknown transform.
const rotationOffsetStyles = new WeakSet<object>();
export const markRotationBorderOffset = (style: unknown): void => {
  if (style !== null && typeof style === 'object') rotationOffsetStyles.add(style);
};

export const normalizeBorderSpacing = (node: BorderSpacingNode, firstChildOnly = false): void => {
  const style = node.style;
  const bounds = node.bounds;
  // Scope to uniform borders and forward, unwrapped flex layouts. Bounds on loop
  // copies are template coordinates, not actual positions, so cannot prove spacing.
  const pattern = /^(\d+(?:\.\d+)?)px\s+(?:solid|dashed|dotted|double|groove|ridge|inset|outset)\s+.+$/i;
  // Native RegExp coercion also preserves non-string declarations.
  const border: RegExpExecArray | null = Reflect.apply(pattern.exec, pattern, [style.border || '']);
  if (
    !border ||
    !bounds ||
    style.boxSizing !== 'border-box' ||
    style.display !== 'flex' ||
    node.loopExpandedFrom ||
    node.loopTemplate ||
    style.transform ||
    style.direction === 'rtl' ||
    (style.writingMode && style.writingMode !== 'horizontal-tb') ||
    Object.keys(style).some(
      (key) => /^border(?:Top|Right|Bottom|Left|Width|Style)/.test(key) && !key.endsWith('Radius')
    ) ||
    !oneOf(['column', 'row', undefined], style.flexDirection) ||
    !oneOf([undefined, 'nowrap'], style.flexWrap) ||
    readSignedPixelLength(style.width) !== bounds.width ||
    readSignedPixelLength(style.height) !== bounds.height
  )
    return;
  const width = Number(border[1]);
  if (width <= 0) return;
  const padding = readBoxLengths(style, 'padding');
  if (!padding || !padding.every((value): value is number => value !== null)) return;
  const close = (a: number, b: number) => Math.abs(a - b) < 0.001;
  const column = style.flexDirection === 'column';
  const mainStart = column ? 0 : 3;
  const mainEnd = column ? 2 : 1;
  const crossStart = column ? 3 : 0;
  const crossEnd = column ? 1 : 2;
  const flow = node.children.filter(
    (child) => !oneOf(['absolute', 'fixed'], child.style.position) && child.style.display !== 'none'
  );
  const edgeMatches = (child: BorderSpacingNode | undefined, index: number) => {
    const margin = child && readBoxLengths(child.style, 'margin');
    if (!child?.bounds || !margin || margin[index] === null) return false;
    const distance = column
      ? index === 0
        ? child.bounds.top - bounds.top
        : bounds.top + bounds.height - child.bounds.top - child.bounds.height
      : index === 3
        ? child.bounds.left - bounds.left
        : bounds.left + bounds.width - child.bounds.left - child.bounds.width;
    return close(margin[index] + padding[index], distance);
  };
  // Center/end layouts are only provable when both outer edges exactly match:
  // otherwise changing an inner min-content size can introduce flex shrink.
  const justifyStart =
    (oneOf([undefined, 'normal', 'start', 'flex-start', 'space-between'], style.justifyContent) ||
      (edgeMatches(flow[0], mainStart) && edgeMatches(flow[flow.length - 1], mainEnd))) &&
    !flow.some((child) => child.style.order || child.style.flex || child.style.flexGrow);
  for (const child of node.children) {
    if (firstChildOnly && child !== flow[0]) continue;
    const childStyle = child.style;
    const childBounds = child.bounds;
    const margin = readBoxLengths(childStyle, 'margin');
    if (
      !childBounds ||
      !margin ||
      !margin.every((value): value is number => value !== null) ||
      (childStyle.transform && !(childStyle.position === 'absolute' && rotationOffsetStyles.has(childStyle))) ||
      childStyle.display === 'none' ||
      childStyle.direction === 'rtl' ||
      childStyle.position === 'fixed' ||
      (childStyle.position === 'relative' && relativeOffset(childStyle)) ||
      childStyle.order ||
      childStyle.flex ||
      childStyle.flexGrow ||
      child.loopExpandedFrom
    )
      continue;
    const distances = [
      childBounds.top - bounds.top,
      bounds.left + bounds.width - childBounds.left - childBounds.width,
      bounds.top + bounds.height - childBounds.top - childBounds.height,
      childBounds.left - bounds.left,
    ];
    const sides: readonly Side[] = ['Top', 'Right', 'Bottom', 'Left'];
    if (childStyle.position === 'absolute') {
      if (!oneOf(['relative', 'absolute', 'fixed', 'sticky'], style.position)) continue;
      // Absolute offsets also start inside the parent's border, but not padding.
      for (const [index, key] of offsets) {
        const offset = readSignedPixelLength(childStyle[key]);
        if (offset !== null && close(offset + margin[index], distances[index])) childStyle[key] = offset - width;
      }
      continue;
    }
    const align = childStyle.alignSelf && childStyle.alignSelf !== 'auto' ? childStyle.alignSelf : style.alignItems;
    const edges: number[] = [];
    if (oneOf([undefined, 'normal', 'stretch', 'start', 'flex-start'], align)) edges.push(crossStart);
    if (oneOf(['end', 'flex-end'], align)) edges.push(crossEnd);
    if (justifyStart && child === flow[0]) edges.push(mainStart);
    if (justifyStart && child === flow[flow.length - 1]) edges.push(mainEnd);
    for (const index of edges) {
      // A correct content-origin margin differs by border width, and stays intact.
      if (close(margin[index] + padding[index], distances[index])) {
        const key: `margin${Side}` = `margin${sides[index]}`;
        delete childStyle[key]; // Emit the correction after any existing shorthand.
        childStyle[key] = margin[index] - width;
      }
    }
  }
};
