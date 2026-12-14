import { resolveNestedBindings } from './bindings.mts';

type Style = Record<string, unknown>;
interface StyleSource {
  type?: unknown;
  style?: Style;
  rowDims?: { width?: unknown } | null;
  styleObj?: unknown;
  props?: { style?: unknown; styleObj?: unknown };
}
interface StyleOptions<Node> {
  sourceLayoutStyles?: ReadonlyMap<Node, Style>;
  parentStyle?: { display?: unknown; flexDirection?: unknown; justifyContent?: unknown };
}
export const isNonArrayObject = (value: unknown): value is Style =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const includes = (items: readonly unknown[], value: unknown): boolean => items.includes(value);
const hasIntegerZIndex = (style: Style | undefined): style is Style & { zIndex: number } =>
  Number.isInteger(style?.zIndex);
const flexSizingKeys = ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'minWidth', 'maxWidth'] as const;

// A loop template expands from one source child. DDS can omit the template
// column's width from the generated props.style while the source style and
// rowDims still agree on it. Restore it only for the first instance (which owns
// the template frame), when the parent is a space-between flex row and the
// column is a flex column; later instances and every unrelated expression keep
// their generated sizing. The source box is the proof, not a name or glyph metric.
const restoreLoopTemplateColumnWidth = (
  node: StyleSource,
  loopContext: { index?: unknown } | null | undefined,
  parentStyle: { display?: unknown; flexDirection?: unknown; justifyContent?: unknown } | null | undefined,
  style: Style,
  generatedStyle: Style | null
): void => {
  if (!loopContext || loopContext.index !== 0 || node.type !== 'lanhublock') return;
  if (!generatedStyle || Object.hasOwn(generatedStyle, 'width')) return;
  if (Object.hasOwn(style, 'width') || !includes(['flex', 'inline-flex'], style.display)) return;
  if (style.flexDirection !== 'column') return;
  if (!includes(['flex', 'inline-flex'], parentStyle?.display)) return;
  if (parentStyle?.flexDirection !== 'row' || parentStyle?.justifyContent !== 'space-between') return;
  if (flexSizingKeys.some((key) => Object.hasOwn(style, key))) return;
  const width = node.style?.width;
  const rowWidth = node.rowDims?.width;
  if (typeof width !== 'number' || !(width > 0) || typeof rowWidth !== 'number') return;
  if (Math.abs(rowWidth - width) > 1e-6) return;
  style.width = width;
};

// Generated base, bound declarations, and proven static corrections keep their
// original spread order. Split source text proof remains with the caller.
export const assembleStyle = <Node extends StyleSource, Options extends StyleOptions<Node>>(
  node: Node,
  loopContext: { index?: unknown; item?: unknown } | null | undefined,
  options: Options,
  isSourceSplitText: (node: Node, style: Style, options: Options) => boolean
): Style => {
  const generatedStyle = isNonArrayObject(node.props?.style) ? node.props.style : null;
  const baseStyle = generatedStyle ?? (isNonArrayObject(node.style) ? node.style : {});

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
  restoreLoopTemplateColumnWidth(node, loopContext, options.parentStyle, style, generatedStyle);
  return style;
};
