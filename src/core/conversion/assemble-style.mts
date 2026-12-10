import { resolveNestedBindings } from './bindings.mts';

type Style = Record<string, unknown>;
interface StyleSource {
  type?: unknown;
  style?: Style;
  styleObj?: unknown;
  props?: { style?: unknown; styleObj?: unknown };
}
interface StyleOptions<Node> {
  sourceLayoutStyles?: ReadonlyMap<Node, Style>;
  parentStyle?: { display?: unknown };
}
export const isNonArrayObject = (value: unknown): value is Style =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const includes = (items: readonly unknown[], value: unknown): boolean => items.includes(value);
const hasIntegerZIndex = (style: Style | undefined): style is Style & { zIndex: number } =>
  Number.isInteger(style?.zIndex);

// Generated base, bound declarations, and proven static corrections keep their
// original spread order. Split source text proof remains with the caller.
export const assembleStyle = <Node extends StyleSource, Options extends StyleOptions<Node>>(
  node: Node,
  loopContext: { item?: unknown } | null | undefined,
  options: Options,
  isSourceSplitText: (node: Node, style: Style, options: Options) => boolean
): Style => {
  const baseStyle = isNonArrayObject(node.props?.style)
    ? node.props.style
    : isNonArrayObject(node.style)
      ? node.style
      : {};

  const styleObj = isNonArrayObject(node.styleObj) ? node.styleObj : {};
  const propStyleObj = isNonArrayObject(node.props?.styleObj) ? node.props.styleObj : {};

  const style: Style = {
    ...baseStyle,
    ...(resolveNestedBindings(styleObj, loopContext?.item) as Style),
    ...(resolveNestedBindings(propStyleObj, loopContext?.item) as Style),
    ...(!loopContext && options.sourceLayoutStyles?.get(node)),
  };

  // Generated props can omit the source paint order. Restore only painted nodes
  // where CSS z-index is effective; synthetic, unpainted layout wrappers must not
  // create stacking contexts that trap a header below a later sidebar wrapper.
  const hasPaint =
    includes(['lanhutext', 'lanhuimage'], node.type) ||
    (!loopContext && isSourceSplitText(node, style, options)) ||
    ['background', 'backgroundColor', 'backgroundImage'].some(
      (key) =>
        typeof style[key] === 'string' &&
        style[key].trim() &&
        !/^(?:none|transparent)$/i.test(style[key].trim()) &&
        !/^rgba\([^()]*,\s*0(?:\.0+)?\s*\)$/i.test(style[key].trim())
    );
  if (
    style.zIndex === undefined &&
    hasIntegerZIndex(node.style) &&
    node.style.zIndex > 0 &&
    hasPaint &&
    (includes(['relative', 'absolute', 'fixed', 'sticky'], style.position) ||
      includes(['flex', 'inline-flex'], options.parentStyle?.display))
  )
    style.zIndex = node.style.zIndex;
  return style;
};
