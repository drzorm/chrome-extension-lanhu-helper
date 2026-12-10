import { isNonArrayObject } from '../../assemble-style.mts';

interface PaintStyle {
  zIndex?: unknown;
  position?: unknown;
}
interface SourceProps {
  style?: PaintStyle;
  styleObj?: unknown;
}
interface SourcePaintNode {
  props?: SourceProps;
  style?: PaintStyle;
  styleObj?: unknown;
}
const includes = (values: readonly unknown[], value: unknown): boolean => values.includes(value);
const hasIntegerZIndex = (style: PaintStyle | undefined): style is PaintStyle & { zIndex: number } =>
  Number.isInteger(style?.zIndex);

// Revert only our own paint-order fallback; independent paint and isolation stay.
export const removeEmptyPaintOrder = (source: SourcePaintNode, node: { style: PaintStyle }): void => {
  const style = node.style;
  if (
    !isNonArrayObject(source.props?.style) ||
    !hasIntegerZIndex(source.style) ||
    source.style.zIndex <= 0 ||
    style.zIndex !== source.style.zIndex ||
    [(source.props as SourceProps).style, source.styleObj, (source.props as SourceProps).styleObj].some(
      (entry) => (entry as PaintStyle | null | undefined)?.zIndex !== undefined
    ) ||
    includes(['fixed', 'sticky'], style.position)
  )
    return;
  const independentPaint = Object.entries(style).some(([key, value]) => {
    if (value === undefined || value === null || value === '') return false;
    if (['background', 'backgroundColor', 'backgroundImage'].includes(key)) {
      return !includes(['none', 'transparent'], value);
    }
    return /^(?:border(?!.*Radius$)|outline|boxShadow|textShadow|opacity|transform|translate|rotate|scale|perspective|filter|backdropFilter|isolation|mixBlendMode|mask|clipPath|contain|containerType|contentVisibility|willChange)/.test(
      key
    );
  });
  if (!independentPaint) delete style.zIndex;
};
