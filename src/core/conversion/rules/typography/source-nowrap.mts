import type { InlineTextEvidence } from '../../../source/box-evidence.mts';
import type { compilePsPointText } from '../../../source/ps/text-and-stroke.mts';
import { readSignedPixelLength } from '../../../style/box-lengths.mts';

const dimensions = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const sizes = ['width', 'height'] as const;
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
};
