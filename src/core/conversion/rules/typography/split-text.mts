import type { DdsNode } from '../../../source/adapters/dds-conversion.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readSignedPixelLength } from '../../../style/box-lengths.mts';
import { isThisItemBinding } from '../../bindings.mts';

interface TextStyle {
  display?: unknown;
  position?: unknown;
  width?: unknown;
  height?: unknown;
  zIndex?: unknown;
  fontSize?: unknown;
  lineHeight?: unknown;
  fontFamily?: unknown;
}
// Keep restored runs assignable to the recursive source model, rather than
// erasing their fields to unknown and asserting the whole children array later.
// This is a read view only; spread still retains unlisted source metadata.
type SourceTextNode = Pick<
  DdsNode,
  'layerId' | 'type' | 'loopType' | 'condition' | 'styleObj' | 'style' | 'props' | 'data' | 'children' | 'rowDims'
>;
interface SplitTextOptions {
  layerDataIndex?: VectorFactIndex<'inline'>;
  sourceSchema?: SourceTextNode | null;
  parentStyle?: { display?: unknown } | null;
}
const dimensions = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const sizes = ['width', 'height'] as const;
const includes = (values: readonly unknown[], value: unknown): boolean => values.includes(value);
const plainText = (value: unknown) =>
  typeof value === 'string' && !/[<>]|&(?!nbsp;)/i.test(value) && !isThisItemBinding(value)
    ? value.replace(/&nbsp;|\u00a0/gi, ' ')
    : null;

export const isSourceSplitText = (node: SourceTextNode, style: TextStyle, options: SplitTextOptions): boolean => {
  const entry = options.layerDataIndex?.[`inline:${node.layerId}`];
  const children = node.children,
    box = node.rowDims;
  const plain = plainText;
  if (
    node.type !== 'lanhublock' ||
    entry?.kind !== 'text' ||
    !options.sourceSchema ||
    !includes(['flex', 'inline-flex'], options.parentStyle?.display) ||
    !includes([undefined, 'static'], style.position) ||
    !includes([undefined, 'block', 'inline', 'inline-block'], style.display) ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    !box ||
    !dimensions.every((key, i) => box[key] === entry.frame[frameKeys[i]]) ||
    !sizes.every((key) => readSignedPixelLength(style[key]) === box[key]) ||
    !Array.isArray(children) ||
    children.length < 2 ||
    plain(node.data?.value) === null ||
    plain((node.data as { value?: unknown }).value) !== plain(entry.text)
  )
    return false;
  let occurrences = 0;
  const count = (current: SourceTextNode): void => {
    if (current.layerId === node.layerId) occurrences++;
    if (Array.isArray(current.children)) current.children.forEach(count);
  };
  count(options.sourceSchema);
  if (occurrences !== 1) return false;
  // DDS may omit whitespace-only runs. Compare visible content without
  // changing the emitted text; the wrapper must still match the full source.
  return (
    children.every((child) => {
      const s = child?.props?.style || child?.style || {};
      return (
        child?.type === 'lanhutext' &&
        !child.children?.length &&
        !child.loopType &&
        !child.condition &&
        !Object.keys(child.styleObj || {}).length &&
        !Object.keys(child.props?.styleObj || {}).length &&
        plain(child.data?.value) !== null &&
        dimensions.every((key) => child.rowDims?.[key] === box[key]) &&
        includes([undefined, 'static'], s.position) &&
        includes([undefined, 'auto'], s.zIndex) &&
        includes([undefined, 'auto'], child.style?.zIndex) &&
        !Object.keys(s).some((key) =>
          /^(?:transform|translate|rotate|scale|opacity|filter|backdropFilter|isolation|mixBlendMode|mask|clip|contain|willChange|background|border|outline|boxShadow)/.test(
            key
          )
        )
      );
    }) &&
    children
      .map((child) => plain((child.data as { value?: unknown }).value))
      .join('')
      .replace(/\s+/g, '') === (plain(entry.text) as string).replace(/\s+/g, '')
  );
};

// A DDS text wrapper can preserve the full source text while omitting whitespace-
// only runs. The wrapper text is itself the source aggregate; when every child is
// a plain inline run in the same box and their visible content is exactly that
// aggregate, the missing separators can be restored without an inline paint fact.
// This proof is intentionally text-only: independent effects/margins/padding and
// non-flex parents stay unchanged.
const isSourceRunSpacing = (
  node: SourceTextNode,
  style: TextStyle,
  parentStyle: { display?: unknown } | null | undefined
) => {
  const children = node.children,
    box = node.rowDims;
  const text = plainText(node.data?.value);
  if (
    node.type !== 'lanhublock' ||
    !text ||
    !/\s/.test(text) ||
    !includes(['flex', 'inline-flex'], parentStyle?.display) ||
    !includes([undefined, 'static'], style.position) ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    !box ||
    !dimensions.every((key) => Number.isFinite(box[key])) ||
    !Array.isArray(children) ||
    children.length < 2
  )
    return false;
  const visibleText = text.replace(/\s+/g, '');
  const childTexts = children.map((child) => plainText(child?.data?.value));
  return (
    childTexts.every((value): value is string => value !== null) &&
    children.every((child) => {
      const s = (child?.props?.style || child?.style || {}) as Record<string, unknown>;
      return (
        child?.type === 'lanhutext' &&
        !child.children?.length &&
        !child.loopType &&
        !child.condition &&
        !Object.keys(child.styleObj || {}).length &&
        !Object.keys(child.props?.styleObj || {}).length &&
        dimensions.every((key) => child.rowDims?.[key] === box[key]) &&
        includes([undefined, 'auto'], s.zIndex) &&
        includes([undefined, 'auto'], child.style?.zIndex) &&
        includes([undefined, 'inline', 'inline-block'], s.display) &&
        includes([undefined, 'static'], s.position) &&
        !Object.keys(s).some((key) =>
          /^(?:transform|translate|rotate|scale|opacity|filter|backdropFilter|isolation|mixBlendMode|mask|clip|contain|willChange|background|border|outline|boxShadow|margin|padding)/.test(
            key
          )
        )
      );
    }) &&
    childTexts.join('').replace(/\s+/g, '') === visibleText
  );
};

// DDS can omit whitespace-only runs while keeping the source wrapper text intact.
// The separator belongs to the following run, as in the source's `&nbsp;`-prefixed
// run, so a missing separator is prepended there. Existing leading/trailing
// whitespace is left untouched, never duplicated.
export const restoreSplitTextSpacing = (
  node: SourceTextNode,
  style: TextStyle,
  options: SplitTextOptions
): SourceTextNode[] | null => {
  if (!isSourceRunSpacing(node, style, options.parentStyle)) return null;
  const children = node.children;
  const canonical = plainText(node.data?.value);
  if (!canonical || !children) return null;
  const canonicalChars = Array.from(canonical);
  const visiblePositions: number[] = [];
  const visibleChars: string[] = [];
  canonicalChars.forEach((char, index) => {
    if (!/\s/.test(char)) {
      visiblePositions.push(index);
      visibleChars.push(char);
    }
  });
  const canonicalVisible = visibleChars;
  let cursor = 0;
  let previousTrailing = false;
  let changed = false;
  const restored: SourceTextNode[] = [];
  for (const child of children) {
    const childPlain = plainText(child.data?.value);
    if (childPlain === null) return null;
    const childVisible = childPlain.replace(/\s+/g, '');
    if (!childVisible) {
      restored.push(child);
      previousTrailing ||= /\s$/.test(childPlain);
      continue;
    }
    // Positions and cursor both count Unicode code points, not UTF-16 units.
    const length = Array.from(childVisible).length;
    const start = cursor;
    if (canonicalVisible.slice(start, start + length).join('') !== childVisible) return null;
    const startChar = visiblePositions[start];
    const previousEnd = cursor === 0 ? 0 : visiblePositions[cursor - 1] + 1;
    const before = canonicalChars.slice(previousEnd, startChar);
    if (before.some((char) => !/\s/.test(char))) return null;
    const childLeading = /^\s/.test(childPlain);
    const childTrailing = /\s$/.test(childPlain);
    if (before.length && !previousTrailing && !childLeading) {
      const separator = '&nbsp;'.repeat(before.length);
      const value = child.data?.value;
      if (typeof value !== 'string') return null;
      restored.push({ ...child, data: { ...child.data, value: separator + value } });
      changed = true;
    } else {
      restored.push(child);
    }
    cursor = start + length;
    previousTrailing = childTrailing;
  }
  if (cursor !== canonicalVisible.length) return null;
  const trailingEnd = cursor === 0 ? 0 : visiblePositions[cursor - 1] + 1;
  const trailing = canonicalChars.slice(trailingEnd);
  if (trailing.length && !previousTrailing) {
    const lastIndex = restored.length - 1;
    const last = restored[lastIndex];
    const value = last?.data?.value;
    if (!last || typeof value !== 'string') return null;
    restored[lastIndex] = { ...last, data: { ...last.data, value: value + '&nbsp;'.repeat(trailing.length) } };
    changed = true;
  }
  return changed ? restored : null;
};

export const normalizeTextRunFont = (node: SourceTextNode, style: TextStyle): void => {
  const size = readSignedPixelLength(node.style?.fontSize);
  const line = readSignedPixelLength(style.lineHeight);
  const children = node.children;
  // DDS code generation zeros the wrapper font, but keeps a positive line-height.
  // Its strut then enlarges multiline line boxes. Use the original source font only
  // for a complete, same-size split of that frame in one family (weights may differ).
  if (
    node.type !== 'lanhublock' ||
    readSignedPixelLength(style.fontSize) !== 0 ||
    size === null ||
    !(size > 0) ||
    line === null ||
    !(line > 0) ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    !dimensions.every((key) => Number.isFinite(node.rowDims?.[key])) ||
    (node.style as TextStyle).fontFamily !== style.fontFamily ||
    readSignedPixelLength((node.style as TextStyle).lineHeight) !== line ||
    !Array.isArray(children) ||
    children.length < 2 ||
    typeof node.data?.value !== 'string' ||
    children.map((child) => child?.data?.value).join('') !== node.data.value
  )
    return;
  const family = (value: unknown) =>
    typeof value === 'string'
      ? value.replace(/-(?:Regular|Medium|SemiBold|DemiBold|Bold|Light|Thin|Heavy|Black)$/i, '').toLowerCase()
      : null;
  const matches = children.every((child) => {
    const childStyle = child?.props?.style || child?.style;
    return (
      child?.type === 'lanhutext' &&
      !child.condition &&
      !child.loopType &&
      typeof child.data?.value === 'string' &&
      !isThisItemBinding(child.data.value) &&
      !Object.keys(child.styleObj || {}).length &&
      !Object.keys(child.props?.styleObj || {}).length &&
      dimensions.every(
        (key) => child.rowDims?.[key] === (node.rowDims as NonNullable<SourceTextNode['rowDims']>)[key]
      ) &&
      readSignedPixelLength(childStyle?.fontSize) === size &&
      readSignedPixelLength(childStyle?.lineHeight) === line &&
      family(childStyle?.fontFamily) !== null &&
      family(childStyle?.fontFamily) === family(style.fontFamily)
    );
  });
  if (matches) style.fontSize = size;
};
