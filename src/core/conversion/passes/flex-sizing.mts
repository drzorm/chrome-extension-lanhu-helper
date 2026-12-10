export interface FlexSizingStyle {
  display?: unknown;
  flexWrap?: unknown;
  flexDirection?: unknown;
  width?: unknown;
  height?: unknown;
  position?: unknown;
  margin?: unknown;
  marginTop?: unknown;
  marginRight?: unknown;
  marginBottom?: unknown;
  marginLeft?: unknown;
  minHeight?: unknown;
  maxHeight?: unknown;
  minWidth?: unknown;
  maxWidth?: unknown;
  flex?: unknown;
  flexGrow?: unknown;
  flexShrink?: unknown;
  flexBasis?: unknown;
}
export interface FlexSizingNode {
  style: FlexSizingStyle;
  children?: FlexSizingNode[];
}
type MarginSide = 'Top' | 'Right' | 'Bottom' | 'Left';

// This pass mutates only flexShrink, after text line-box reconciliation. It never
// uses bounds or guesses missing sizes. Its signed length grammar and 0.5px
// overflow threshold intentionally remain different from other CSS readers.
export const preserveFlexItemSizes = <Roots extends FlexSizingNode[]>(roots: Roots): Roots => {
  const px = (value: unknown): number | null => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const match = /^(-?\d+(?:\.\d+)?)(?:px)?$/.exec(String(value ?? '').trim());
    return match ? Number(match[1]) : null;
  };
  const margin = (style: FlexSizingStyle, side: MarginSide): number | null => {
    const direct = px(style[`margin${side}`]);
    if (direct !== null) return direct;
    if (style.margin === undefined) return 0;
    const parts = String(style.margin).trim().split(/\s+/).filter(Boolean).map(px);
    if (!parts.length || parts.length > 4 || parts.some((value) => value === null)) return null;
    const [top, right = top, bottom = top, left = right] = parts;
    return { Top: top, Right: right, Bottom: bottom, Left: left }[side];
  };
  const walk = (node: FlexSizingNode): void => {
    const style = node.style || {};
    if (
      (style.display === 'flex' || style.display === 'inline-flex') &&
      (style.flexWrap === undefined || style.flexWrap === 'nowrap') &&
      Array.isArray(node.children) &&
      node.children.length
    ) {
      const column = String(style.flexDirection ?? '').startsWith('column');
      const size = px(column ? style.height : style.width);
      if (size !== null && size > 0) {
        const items: FlexSizingNode[] = [];
        let total = 0;
        let proven = true;
        for (const child of node.children) {
          const childStyle = child.style || {};
          if (childStyle.position === 'absolute' || childStyle.position === 'fixed') continue;
          const item = px(column ? childStyle.height : childStyle.width);
          const before = margin(childStyle, column ? 'Top' : 'Left');
          const after = margin(childStyle, column ? 'Bottom' : 'Right');
          const constraints: (keyof FlexSizingStyle)[] = column ? ['minHeight', 'maxHeight'] : ['minWidth', 'maxWidth'];
          const flex: (keyof FlexSizingStyle)[] = ['flex', 'flexGrow', 'flexShrink', 'flexBasis', ...constraints];
          if (flex.some((key) => childStyle[key] !== undefined) || item === null || before === null || after === null) {
            proven = false;
            break;
          }
          total += item + before + after;
          items.push(child);
        }
        if (proven && total > size + 0.5) for (const child of items) child.style.flexShrink = 0;
      }
    }
    (node.children || []).forEach(walk);
  };
  for (const root of roots) walk(root);
  return roots;
};
