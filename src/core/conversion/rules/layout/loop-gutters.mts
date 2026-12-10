import type { BoxLengthStyle } from '../../../style/box-lengths.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';

export interface LoopTemplate {
  condition?: unknown;
  loopType?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
interface LoopSource extends LoopTemplate {
  children?: ArrayLike<LoopTemplate | null | undefined>;
}
export interface GutterStyle extends BoxLengthStyle {
  [property: string]: unknown;
}
export interface LoopPosition {
  index: number;
  count: number;
}
const allowedWrap: readonly unknown[] = [undefined, 'nowrap'];
const allowedPosition: readonly unknown[] = [undefined, 'static', 'relative'];
const emptyLengths: readonly unknown[] = [0, '0', '0px', 'none', undefined];

export const normalizeLoopGutter = (
  node: LoopSource,
  children: readonly { style: GutterStyle }[],
  style: GutterStyle
): void => {
  const template = node.children?.[0];
  // DDS sometimes omits nthConfig on a single-row loop. Infer only the final
  // gutter when the exact fixed-width equation proves it is the overflow.
  const paintOnly = (raw: LoopTemplate | null | undefined) =>
    [raw?.styleObj, raw?.props?.styleObj].every((overrides) =>
      Object.keys(overrides || {}).every((key) =>
        ['background', 'backgroundImage', 'backgroundColor', 'color'].includes(key)
      )
    );
  if (
    node.children?.length !== 1 ||
    template?.condition ||
    template?.loopType ||
    !paintOnly(node) ||
    !paintOnly(template) ||
    children.length < 2 ||
    style.display !== 'flex' ||
    style.flexDirection !== 'row' ||
    style.justifyContent !== 'space-between' ||
    !allowedWrap.includes(style.flexWrap) ||
    (style.direction !== undefined && style.direction !== 'ltr') ||
    style.writingMode ||
    style.transform ||
    style.minWidth !== undefined ||
    style.maxWidth !== undefined ||
    Object.keys(style).some(
      (key) => /^(?:padding|border|gap|rowGap|columnGap)/.test(key) && !emptyLengths.includes(style[key])
    )
  )
    return;
  const width = readSignedPixelLength(style.width);
  const itemWidth = readSignedPixelLength(children[0].style.width);
  const gutter = readBoxLengths(children[0].style, 'margin')?.[1];
  if (
    width === null ||
    !(width > 0) ||
    itemWidth === null ||
    !(itemWidth > 0) ||
    gutter == null ||
    !(gutter > 0) ||
    Math.abs(children.length * itemWidth + (children.length - 1) * gutter - width) > 1e-6 ||
    children.some((child) => {
      const s = child.style;
      const margin = readBoxLengths(s, 'margin');
      return (
        readSignedPixelLength(s.width) !== itemWidth ||
        !margin ||
        margin[1] !== gutter ||
        margin[3] !== 0 ||
        s.boxSizing !== 'border-box' ||
        s.display === 'none' ||
        !allowedPosition.includes(s.position) ||
        s.transform ||
        ['left', 'right', 'top', 'bottom', 'inset', 'translate', 'rotate', 'scale'].some(
          (key) => s[key] !== undefined
        ) ||
        (s.direction !== undefined && s.direction !== 'ltr') ||
        ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'minWidth', 'maxWidth', 'order'].some(
          (key) => s[key] !== undefined
        )
      );
    })
  )
    return;
  const last = children[children.length - 1].style;
  delete last.marginRight;
  last.marginRight = 0;
};

export const applyNthConfig = (
  node: { nthConfig?: unknown },
  options: { loopPosition?: LoopPosition | null },
  style: Pick<BoxLengthStyle, 'marginRight' | 'marginBottom'>
): void => {
  // DDS grid templates encode trailing gutter resets as nthConfig, not styleObj.
  // Only a single unconditional template has a provable emitted sibling position.
  if (options.loopPosition && Array.isArray(node.nthConfig)) {
    const { index, count } = options.loopPosition;
    for (const rule of node.nthConfig) {
      if (typeof rule !== 'string') continue;
      const nth = /^nth-child\(([1-9]\d*)n\)$/.exec(rule);
      const last = /^nth-last-child\(-n\+([1-9]\d*)\)$/.exec(rule);
      if (nth && (index + 1) % Number(nth[1]) === 0) {
        delete style.marginRight;
        style.marginRight = 0;
      }
      if (last && count - index <= Number(last[1])) {
        delete style.marginBottom;
        style.marginBottom = 0;
      }
    }
  }
};
