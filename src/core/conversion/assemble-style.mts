import { readVectorFact } from '../source/vector-index.mts';
import { resolveNestedBindings } from './bindings.mts';

type Style = Record<string, unknown>;
interface StyleSource {
  type?: unknown;
  layerId?: unknown;
  loop?: unknown;
  style?: Style;
  rowDims?: { width?: unknown; height?: unknown } | null;
  styleObj?: unknown;
  props?: { style?: unknown; styleObj?: unknown };
}
interface StyleOptions<Node> {
  sourceLayoutStyles?: ReadonlyMap<Node, Style>;
  layerDataIndex?: Readonly<Record<string, unknown>> | null;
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
// rowDims still agree on it. Restore it for the first instance (which owns the
// template frame), and for every instance whose node carries its own scoped
// loop item data (a repeated child template whose layout is identical across
// instances), when the parent is a space-between flex row and the column is a
// flex column; later outer-loop instances and every unrelated expression keep
// their generated sizing. When the node's own loop repeats the parent loopData,
// non-first instances only restore the width when loopRow evidence proves every
// source cell has the same width and height as the template (equal-size cells).
// The source box is the proof, not a name or glyph metric.
const restoreLoopTemplateColumnWidth = (
  node: StyleSource,
  loopContext: { index?: unknown; scoped?: unknown } | null | undefined,
  parentStyle: { display?: unknown; flexDirection?: unknown; justifyContent?: unknown } | null | undefined,
  style: Style,
  generatedStyle: Style | null,
  layerDataIndex: Readonly<Record<string, unknown>> | null | undefined
): void => {
  if (!loopContext || node.type !== 'lanhublock') return;
  // A child template can repeat the parent's loopData on its own `loop` field.
  // That scoped context belongs to the node itself, not to a repeated descendant
  // template; only the first instance owns the template column width unless
  // source loopRow evidence proves all repeated cells have the same box.
  const ownsScopedItem =
    Array.isArray(node.loop) &&
    typeof loopContext.index === 'number' &&
    Number.isInteger(loopContext.index) &&
    isNonArrayObject(node.loop[loopContext.index]);
  let preReadWidth: unknown;
  let preReadRowWidth: unknown;
  let equalCellProof = false;
  if (loopContext.index !== 0) {
    if (loopContext.scoped !== true) return;
    if (ownsScopedItem) {
      const fact = readVectorFact(layerDataIndex, 'loopRow', node.layerId);
      const loop = node.loop;
      if (!fact || !Array.isArray(fact.cells) || !Array.isArray(loop) || fact.cells.length !== loop.length) return;
      preReadWidth = node.style?.width;
      preReadRowWidth = node.rowDims?.width;
      const rowHeight = node.rowDims?.height;
      if (
        typeof preReadWidth !== 'number' ||
        !(preReadWidth > 0) ||
        typeof preReadRowWidth !== 'number' ||
        Math.abs(preReadRowWidth - preReadWidth) > 1e-6 ||
        typeof rowHeight !== 'number'
      )
        return;
      const sourceWidth = preReadWidth;
      const sourceHeight = rowHeight;
      if (
        !fact.cells.every(
          (cell) =>
            cell &&
            cell.frame &&
            Math.abs(cell.frame.width - sourceWidth) <= 1e-6 &&
            Math.abs(cell.frame.height - sourceHeight) <= 1e-6
        )
      )
        return;
      equalCellProof = true;
    }
  }
  if (!generatedStyle || Object.hasOwn(generatedStyle, 'width')) return;
  if (Object.hasOwn(style, 'width') || !includes(['flex', 'inline-flex'], style.display)) return;
  if (style.flexDirection !== 'column') return;
  if (!includes(['flex', 'inline-flex'], parentStyle?.display)) return;
  if (parentStyle?.flexDirection !== 'row' || parentStyle?.justifyContent !== 'space-between') return;
  if (flexSizingKeys.some((key) => Object.hasOwn(style, key))) return;
  const width = equalCellProof ? preReadWidth : node.style?.width;
  const rowWidth = equalCellProof ? preReadRowWidth : node.rowDims?.width;
  if (typeof width !== 'number' || !(width > 0) || typeof rowWidth !== 'number') return;
  if (Math.abs(rowWidth - width) > 1e-6) return;
  style.width = width;
};

// Generated base, bound declarations, and proven static corrections keep their
// original spread order. Split source text proof remains with the caller.
export const assembleStyle = <Node extends StyleSource, Options extends StyleOptions<Node>>(
  node: Node,
  loopContext: { index?: unknown; item?: unknown; scoped?: unknown } | null | undefined,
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
  restoreLoopTemplateColumnWidth(node, loopContext, options.parentStyle, style, generatedStyle, options.layerDataIndex);
  return style;
};
