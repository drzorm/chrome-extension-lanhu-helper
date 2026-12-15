import type { InlineTextEvidence } from '../../../source/box-evidence.mts';
import type { compilePsPointText } from '../../../source/ps/text-and-stroke.mts';
import { readSignedPixelLength } from '../../../style/box-lengths.mts';

const dimensions = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const sizes = ['width', 'height'] as const;
// A single-line design declaration plus a box too short for two lines is direct
// source evidence even when no inline/fixed-line proof exists (e.g. a block-parent
// title): the design renderer keeps one line, so CSS wrapping would move or clip
// glyphs. An existing inline/point fact means the narrow proofs above already had
// their chance; this fallback must not bypass their geometry gates.
const isDeclaredSingleLine = (node: TextSource, style: TextStyle, options: SourceOptions) => {
  const text = node.data?.value ?? node.props?.text ?? node.value;
  if (typeof text !== 'string') return false;
  const line = text.replace(/<br\s*\/?>\s*$/i, '');
  const height = readSignedPixelLength(style.height);
  const fontSize = readSignedPixelLength(style.fontSize);
  const index = options.layerDataIndex;
  return (
    !/<br\s*\/?>/i.test(line) &&
    !/[<>&\r\n]/.test(line) &&
    node.type === 'lanhutext' &&
    node.props?.lines === 1 &&
    !node.loopType &&
    !node.condition &&
    !node.children?.length &&
    !Object.keys(node.styleObj || {}).length &&
    !Object.keys(node.props?.styleObj || {}).length &&
    node.style?.whiteSpace === undefined &&
    style.whiteSpace === undefined &&
    style.overflowWrap === 'break-word' &&
    !index?.[`inline:${node.layerId}`] &&
    !index?.[`pointText:${node.layerId}`] &&
    height !== null &&
    fontSize !== null &&
    height < fontSize * 2
  );
};
interface TextStyle {
  whiteSpace?: unknown;
  overflowWrap?: unknown;
  width?: unknown;
  height?: unknown;
  lineHeight?: unknown;
  fontSize?: unknown;
  fontFamily?: unknown;
}
interface TextSource {
  layerId?: unknown;
  type?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  children?: TextSource[];
  style?: TextStyle;
  rowDims?: Partial<Record<(typeof dimensions)[number], unknown>>;
  data?: { value?: unknown };
  props?: { lines?: unknown; text?: unknown; styleObj?: unknown };
  value?: unknown;
}
// This path intentionally does not gate on `kind`: the read accepts any
// entry that carries fixedLine. Fields reference the producers' fact types.
interface InlineRecord {
  text: InlineTextEvidence['text'];
  frame: InlineTextEvidence['frame'];
  fixedLine?: InlineTextEvidence['fixedLine'];
}
type PointTextRecord = NonNullable<ReturnType<typeof compilePsPointText>>;
interface SourceOptions {
  layerDataIndex?: Partial<
    Record<`inline:${string}`, InlineRecord | null> & Record<`pointText:${string}`, PointTextRecord | null>
  >;
  sourceSchema?: TextSource | null;
  parentStyle?: { display?: unknown; flexDirection?: unknown };
}

// Keep the fixed-line and explicit hard-break switches in original order. In
// particular the raw text fallback is read even when there is no point evidence.
export const applySourceNoWrap = (
  node: TextSource,
  style: TextStyle,
  loopContext: unknown,
  options: SourceOptions
): void => {
  // The `false` branch is the short-circuit when a loop context exists; it
  // stays a type-only cast, so the read order is unchanged.
  const singleLine = (!loopContext && options.layerDataIndex?.[`inline:${node.layerId}`]) as
    | InlineRecord
    | null
    | undefined;
  if (
    singleLine?.fixedLine &&
    node.type === 'lanhutext' &&
    node.props?.lines === 1 &&
    !node.loopType &&
    !node.condition &&
    !node.children?.length &&
    !Object.keys(node.styleObj || {}).length &&
    !Object.keys(node.props?.styleObj || {}).length &&
    node.style?.whiteSpace === undefined &&
    style.whiteSpace === undefined &&
    style.overflowWrap === 'break-word' &&
    options.parentStyle?.display === 'flex' &&
    options.parentStyle.flexDirection === 'row' &&
    (node.data?.value ?? node.props?.text ?? node.value) === singleLine.text &&
    !/[<>]|^\s*(?:this\.)?item(?:\.|\[)/.test(singleLine.text) &&
    dimensions.every((key, i) => node.rowDims?.[key] === singleLine.frame[frameKeys[i]]) &&
    sizes.every((key) => readSignedPixelLength(style[key]) === singleLine.frame[key]) &&
    readSignedPixelLength(style.lineHeight) === singleLine.fixedLine.height &&
    readSignedPixelLength(style.fontSize) === singleLine.fixedLine.fontSize
  )
    style.whiteSpace = 'nowrap';
  // The fixed-line proof above requires inline/flex evidence; a plain block text
  // with `lines: 1` has the same source declaration and must not wrap either.
  else if (isDeclaredSingleLine(node, style, options)) style.whiteSpace = 'nowrap';
  // A hard break defines the source lines; a box tall enough for exactly those
  // lines must not add another wrap inside a line when fallback glyphs are wider.
  const hardText = node.data?.value ?? node.props?.text ?? node.value;
  if (
    style.whiteSpace === undefined &&
    node.type === 'lanhutext' &&
    !node.loopType &&
    !node.condition &&
    !node.children?.length &&
    !Object.keys(node.styleObj || {}).length &&
    !Object.keys(node.props?.styleObj || {}).length &&
    node.style?.whiteSpace === undefined &&
    style.overflowWrap === 'break-word' &&
    typeof hardText === 'string' &&
    hardText.includes('<br')
  ) {
    const lines = hardText.split(/<br\s*\/?>/i).map((line) => line.replace(/&nbsp;/g, ' '));
    if (
      lines.length > 1 &&
      lines.every((line) => line.trim() && !/[<>&\r\n]/.test(line)) &&
      readSignedPixelLength(style.height) !== null &&
      readSignedPixelLength(style.lineHeight) !== null &&
      Math.abs(
        (readSignedPixelLength(style.height) as number) -
          (readSignedPixelLength(style.lineHeight) as number) * lines.length
      ) <= 0.5
    )
      style.whiteSpace = 'nowrap';
  }
  const pointText = !loopContext && options.layerDataIndex?.[`pointText:${node.layerId}`];
  const hardBreakText = node.data?.value ?? node.props?.text ?? node.value;
  if (
    pointText &&
    options.sourceSchema &&
    node.type === 'lanhutext' &&
    !node.loopType &&
    !node.condition &&
    !node.children?.length &&
    !Object.keys(node.styleObj || {}).length &&
    !Object.keys(node.props?.styleObj || {}).length &&
    node.style?.whiteSpace === undefined &&
    style.whiteSpace === undefined &&
    style.overflowWrap === 'break-word' &&
    typeof hardBreakText === 'string' &&
    /<br\s*\/?\s*>/i.test(hardBreakText) &&
    !/[<>&\r\n]/.test(hardBreakText.replace(/<br\s*\/?\s*>/gi, '')) &&
    hardBreakText.replace(/<br\s*\/?\s*>/gi, '\n') === pointText.text &&
    dimensions.every((key, i) => node.rowDims?.[key] === pointText.frame[frameKeys[i]]) &&
    sizes.every((key) => readSignedPixelLength(style[key]) === pointText.frame[key]) &&
    readSignedPixelLength(style.fontSize) === pointText.fontSize &&
    style.fontFamily === pointText.fontFamily
  ) {
    let occurrences = 0;
    const count = (current: TextSource): void => {
      if (current.layerId === node.layerId) occurrences++;
      if (Array.isArray(current.children)) current.children.forEach(count);
    };
    count(options.sourceSchema);
    if (occurrences === 1) style.whiteSpace = 'nowrap';
  }
  // A single-line text box shorter than its declared line box would center the
  // glyph below the source frame; the box height is the source line extent.
  const height = readSignedPixelLength(style.height);
  const lineHeight = readSignedPixelLength(style.lineHeight);
  const text = node.data?.value ?? node.props?.text ?? node.value;
  if (
    style.whiteSpace === 'nowrap' &&
    height !== null &&
    lineHeight !== null &&
    lineHeight > height &&
    node.type === 'lanhutext' &&
    node.props?.lines === 1 &&
    !node.loopType &&
    !node.condition &&
    !node.children?.length &&
    !Object.keys(node.styleObj || {}).length &&
    !Object.keys(node.props?.styleObj || {}).length &&
    typeof text === 'string' &&
    !/<br\s*\/?>/i.test(text.replace(/<br\s*\/?>\s*$/i, ''))
  )
    style.lineHeight = height;
};
