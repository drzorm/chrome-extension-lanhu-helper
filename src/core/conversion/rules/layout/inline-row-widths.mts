import type { InlineEvidence } from '../../../source/box-evidence.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import type { BoxLengthStyle } from '../../../style/box-lengths.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';

type RowStyle = BoxLengthStyle & Record<string, unknown>;
interface RowNode {
  props?: { style?: RowStyle; styleObj?: unknown; text?: unknown };
  style?: RowStyle;
  styleObj?: unknown;
  loopType?: unknown;
  condition?: unknown;
  type?: unknown;
  rowDims?: Partial<Record<(typeof boundsKeys)[number], unknown>>;
  layerId?: unknown;
  children?: RowNode[];
  data?: { value?: unknown };
  value?: unknown;
}
// Existing internals of the mixed layer index; the producer owns the record view.
type InlineIndex = VectorFactIndex<'inline'>;
const boundsKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const oneOf = (values: readonly unknown[], value: unknown): boolean => values.includes(value);
const isPresent = (entry: InlineEvidence | null | undefined): entry is InlineEvidence => Boolean(entry);
const nonnegative = (value: number | null): value is number => value !== null && !(value < 0);

export const resolveInlineRowWidths = <Child extends RowNode>(
  node: RowNode & { children?: Child[] },
  value: InlineIndex | null | undefined
): [Child, { width: number }][] | null => {
  const index = value;
  const styleOf = (raw: RowNode) => raw.props?.style || raw.style || {};
  const safe = (raw: RowNode): boolean =>
    raw &&
    !raw.loopType &&
    !raw.condition &&
    !Object.keys(raw.styleObj || {}).length &&
    !Object.keys(raw.props?.styleObj || {}).length &&
    oneOf([undefined, 'static'], styleOf(raw).position) &&
    [
      'transform',
      'translate',
      'scale',
      'rotate',
      'direction',
      'writingMode',
      'order',
      'minWidth',
      'maxWidth',
      'flex',
      'flexBasis',
      'flexGrow',
      'flexShrink',
    ].every((key) => styleOf(raw)[key] === undefined) &&
    (raw.children === undefined || (Array.isArray(raw.children) && raw.children.every(safe)));
  const style = styleOf(node),
    box = node.rowDims;
  const children: Child[] | undefined = node.children;
  const close = (a: unknown, b: unknown) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6;
  const emptyEdges = (s: RowStyle, key: 'padding') => readBoxLengths(s, key)?.every((value) => value === 0);
  if (
    !safe(node) ||
    !box ||
    !Array.isArray(children) ||
    children.length < 4 ||
    style.display !== 'flex' ||
    style.flexDirection !== 'row' ||
    !oneOf([undefined, 'nowrap'], style.flexWrap) ||
    !oneOf([undefined, 'normal', 'start', 'flex-start'], style.justifyContent) ||
    !oneOf([undefined, 'normal', 'stretch', 'start', 'flex-start'], style.alignItems) ||
    !close(readSignedPixelLength(style.width), box.width) ||
    !emptyEdges(style, 'padding') ||
    Object.keys(style).some(
      (key) =>
        /^(?:border(?!.*Radius$)|gap|rowGap|columnGap)/.test(key) &&
        !oneOf([undefined, 0, '0', '0px', 'none'], style[key])
    )
  )
    return null;
  const entries = children.map((raw) => index?.[`inline:${raw.layerId}`]);
  if (
    !entries.every(isPresent) ||
    entries.filter((entry) => entry.kind === 'text').length < 3 ||
    entries.filter((entry) => entry.kind === 'paint').length !== 1
  )
    return null;
  const sameText = (raw: RowNode, entry: InlineEvidence) =>
    raw.type === 'lanhutext' &&
    entry.kind === 'text' &&
    (raw.data?.value ?? raw.props?.text ?? raw.value) === entry.text &&
    styleOf(raw).whiteSpace === 'nowrap' &&
    !raw.children?.length;
  const corrections: [Child, { width: number }][] = [];
  // These assertions describe operands at the original read sites, not a
  // validated/cached numeric box. Changing getters must retain native coercion.
  let cursor = box.left as number;
  for (let i = 0; i < children.length; i++) {
    const raw = children[i],
      entry = entries[i],
      s = styleOf(raw),
      f = entry.frame;
    const margins = readBoxLengths(s, 'margin');
    if (
      !margins ||
      !margins.every(nonnegative) ||
      !oneOf([undefined, 'border-box'], s.boxSizing) ||
      !oneOf([undefined, 'auto', 'normal', 'stretch', 'start', 'flex-start'], s.alignSelf) ||
      Object.keys(s).some((key) => /^border(?!.*Radius$)/.test(key) && !oneOf([0, '0', '0px', 'none'], s[key])) ||
      !raw.rowDims ||
      !boundsKeys.every((key, j) => {
        // biome-ignore lint/style/noNonNullAssertion: preserve the original property read for each field
        return close(raw.rowDims![key], f[frameKeys[j]]);
      }) ||
      !close(readSignedPixelLength(raw.style?.width), f.width) ||
      (s.width !== undefined && !close(readSignedPixelLength(s.width), f.width)) ||
      !close(f.x, cursor + margins[3]) ||
      !close(f.y, (box.top as number) + margins[0])
    )
      return null;
    cursor += margins[3] + f.width + margins[1];
    if (entry.kind === 'text') {
      if (!sameText(raw, entry) || !emptyEdges(s, 'padding')) return null;
    } else {
      // A real paint span anchors the row. Preserve its original URL and layout;
      // all inner slots must belong to that same source group and stay inside it.
      const pattern = /^url\(\s*(['"]?)(.*?)\1\s*\)\s+100%\s+no-repeat$/;
      const url: RegExpExecArray | null = Reflect.apply(pattern.exec, pattern, [s.background || '']);
      const padding = readBoxLengths(s, 'padding');
      if (
        raw.type !== 'lanhublock' ||
        !url ||
        url[2] !== entry.image ||
        s.backgroundSize !== '100% 100%' ||
        s.display !== 'flex' ||
        s.flexDirection !== 'column' ||
        !padding ||
        !padding.every(nonnegative) ||
        !close(f.height, box.height) ||
        !Array.isArray(raw.children) ||
        !raw.children.length
      )
        return null;
      const nested = raw.children.map((child) => index?.[`inline:${child.layerId}`]);
      if (
        nested.some((proof, j) => {
          // biome-ignore lint/style/noNonNullAssertion: preserves the direct read after the array gate
          const child = raw.children![j];
          const b = child.rowDims;
          return (
            !proof ||
            !entry.parentId ||
            proof.parentId !== entry.parentId ||
            !b ||
            child.children?.length ||
            !close(b.left, proof.frame.x) ||
            !close(b.top, proof.frame.y) ||
            !close(b.width, proof.frame.width) ||
            proof.frame.x < f.x ||
            proof.frame.x + proof.frame.width > f.x + f.width ||
            proof.frame.y < f.y ||
            proof.frame.y + proof.frame.height > f.y + f.height ||
            (proof.kind === 'text' && !sameText(child, proof))
          );
        }) ||
        // The preceding predicate has rejected absent proofs.
        !(nested as InlineEvidence[]).some(
          (proof) =>
            proof.kind === 'text' &&
            close(proof.frame.x, f.x + padding[3]) &&
            close(proof.frame.width + padding[3] + padding[1], f.width)
        )
      )
        return null;
    }
    if (s.width === undefined) corrections.push([raw, { width: f.width }]);
  }
  return close(cursor, (box.left as number) + (box.width as number)) ? corrections : null;
};
