type Style = Record<string, unknown>;
interface Bounds {
  top?: unknown;
  left?: unknown;
  width?: unknown;
  height?: unknown;
}
interface OverflowSource {
  props?: { style?: Style };
  style?: Style;
  alignJustify?: Style;
  rowDims?: Bounds;
  children?: OverflowSource[];
}
const includes = (values: readonly unknown[], value: unknown): boolean => values.includes(value);

// Restore only an isolated flow child with a proven matching main-axis size
// whose source frame overflows before or after the column container.
export const resolveSourceOverflowOffset = <Child extends OverflowSource>(
  node: (OverflowSource & { children?: Child[] }) | null | undefined
): [Child, Record<string, number>][] | null => {
  const style = {
    // biome-ignore lint/complexity/useOptionalChain: preserve falsy-source and accessor semantics
    ...(node && node.props && node.props.style ? node.props.style : {}),
    // biome-ignore lint/complexity/useOptionalChain: preserve falsy-source and accessor semantics
    ...(node && node.style ? node.style : {}),
    // biome-ignore lint/complexity/useOptionalChain: preserve falsy-source and accessor semantics
    ...(node && node.alignJustify ? node.alignJustify : {}),
  };
  // biome-ignore lint/complexity/useOptionalChain: preserve falsy-source and accessor semantics
  const box = node && node.rowDims;
  const children = node && Array.isArray(node.children) ? node.children : [];
  if (
    !box ||
    !Number.isFinite(box.top) ||
    !Number.isFinite(box.left) ||
    !Number.isFinite(box.width) ||
    !Number.isFinite(box.height) ||
    style.display !== 'flex' ||
    children.length === 0
  )
    return null;
  // Column-only: row main-axis margins are re-derived by flex item sizing elsewhere.
  if (style.flexDirection !== 'column' || !includes([undefined, 'nowrap'], style.flexWrap)) return null;
  const flowChildren = children.filter((child) => {
    const childStyle = { ...child?.props?.style, ...child?.style };
    return !includes(['absolute', 'fixed'], childStyle.position);
  });
  // Other flow items contribute to centering and flex sizing; their free-space
  // equation is not established by matching only the first child's size.
  if (flowChildren.length !== 1) return null;
  const main = 'height';
  const side = 'Top';
  const origin = 'top';
  const child = children[0];
  const childStyle = {
    // biome-ignore lint/complexity/useOptionalChain: preserve falsy-source and accessor semantics
    ...(child && child.props && child.props.style ? child.props.style : {}),
    // biome-ignore lint/complexity/useOptionalChain: preserve falsy-source and accessor semantics
    ...(child && child.style ? child.style : {}),
  };
  // biome-ignore lint/complexity/useOptionalChain: preserve falsy-source and accessor semantics
  const childBox = child && child.rowDims;
  if (!child || !childBox || !Number.isFinite(childBox[origin]) || !Number.isFinite(childBox[main])) return null;
  if (includes(['absolute', 'fixed'], childStyle.position)) return null;
  if (childStyle[`margin${side}`] !== undefined || childStyle.margin !== undefined) return null;
  if (style[`padding${side}`] !== undefined || style.padding !== undefined) return null;
  if (!includes(['center', undefined, 'normal', 'flex-start', 'start'], style.justifyContent)) return null;
  // Keep each post-gate read: accessors can change after Number.isFinite.
  // These assertions describe arithmetic operands, not a validated box snapshot.
  if (Math.abs((childBox[main] as number) - (box[main] as number)) > 0.5) return null;
  const delta = Math.round(((childBox[origin] as number) - (box[origin] as number)) * 10000) / 10000;
  const limit = Math.min(box[main] as number, 64);
  if ((delta >= -0.5 && delta <= 0.5) || Math.abs(delta) >= limit) return null;
  // Centered containers split the positive or negative free space around the
  // margin box, so the margin carries the offset twice to land on source origin.
  const margin = style.justifyContent === 'center' ? delta * 2 : delta;
  return [[child, { [`margin${side}`]: margin }]];
};
