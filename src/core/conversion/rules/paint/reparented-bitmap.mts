import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readSignedPixelLength } from '../../../style/box-lengths.mts';

type Style = Record<string, unknown>;
type OrderedStyle = Style & { zIndex: number };
export interface ReparentedBitmapDecoration {
  position: 'absolute';
  left: 0;
  top: 0;
  width: unknown;
  height: unknown;
  background: unknown;
  backgroundSize: unknown;
  zIndex: unknown;
  pointerEvents: 'none';
}
const boundsKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const sizeKeys = ['width', 'height'] as const;
interface BitmapNode {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  value?: unknown;
  style?: Style;
  styleObj?: unknown;
  rowDims?: Partial<Record<(typeof boundsKeys)[number], unknown>>;
  props?: { style?: Style; styleObj?: unknown; src?: unknown; text?: unknown };
  data?: { value?: unknown };
  children?: BitmapNode[];
}
interface BitmapOptions {
  layerDataIndex?: VectorFactIndex<'bitmapLeaf'>;
  sourceSchema?: BitmapNode | null;
}
const includes = (values: readonly unknown[], value: unknown): boolean => values.includes(value);
const isInteger = (value: unknown): value is number => Number.isInteger(value);
const hasPaintOrder = (style: Style | undefined): style is OrderedStyle => isInteger(style?.zIndex);

// DDS can use a source bitmap leaf as a layout parent for unrelated higher
// layers. Its fallback index orders only that bitmap, not the synthetic group.
export const separateReparentedBitmapPaint = (node: BitmapNode, style: Style, options: BitmapOptions) => {
  const source = options.layerDataIndex?.[`bitmapLeaf:${node.layerId}`];
  const raw = node.props?.style;
  const box = node.rowDims;
  if (
    !source ||
    !options.sourceSchema ||
    node.type !== 'lanhublock' ||
    !node.children?.length ||
    !raw ||
    raw.zIndex !== undefined ||
    !hasPaintOrder(node.style) ||
    node.style.zIndex <= 0 ||
    style.zIndex !== node.style.zIndex ||
    style.position !== 'absolute' ||
    !box ||
    !boundsKeys.every((key, i) => box[key] === source.frame[frameKeys[i]]) ||
    !sizeKeys.every((key) => readSignedPixelLength(style[key]) === box[key]) ||
    style.backgroundSize !== '100% 100%' ||
    Object.keys(style).some(
      (key) =>
        !includes(['background', 'backgroundSize'], key) &&
        /^(?:background|border|outline|boxShadow|textShadow|opacity|transform|translate|rotate|scale|perspective|filter|backdropFilter|isolation|mixBlendMode|mask|clip|contain|containerType|contentVisibility|willChange|overflow)/.test(
          key
        )
    )
  )
    return null;
  const pattern = /^url\(\s*(['"]?)(.*?)\1\s*\)\s+100%\s+no-repeat$/;
  const match: RegExpExecArray | null = Reflect.apply(pattern.exec, pattern, [raw.background || '']);
  if (!match || match[2] !== source.image) return null;
  let occurrences = 0;
  const count = (current: BitmapNode) => {
    if (current.layerId === node.layerId) occurrences++;
    if (Array.isArray(current.children)) current.children.forEach(count);
  };
  count(options.sourceSchema);
  if (occurrences !== 1) return null;
  const independent = (current: BitmapNode): boolean => {
    if (
      !current ||
      current.loopType ||
      current.condition ||
      (current.children !== undefined && !Array.isArray(current.children)) ||
      Object.keys(current.styleObj || {}).length ||
      Object.keys(current.props?.styleObj || {}).length ||
      [current.data?.value, current.props?.src, current.props?.text, current.value].some(
        (value) => typeof value === 'string' && /^\s*(?:this\.)?item(?:\.|\[)/.test(value)
      )
    )
      return false;
    if (current !== node) {
      const generated = current.props?.style || current.style || {};
      const z = current.style?.zIndex;
      const draws =
        includes(['lanhutext', 'lanhuimage'], current.type) ||
        Object.keys(generated).some((key) =>
          /^(?:background|border(?!.*Radius$)|outline|boxShadow|textShadow)/.test(key)
        );
      if (
        includes(['fixed', 'sticky'], generated.position) ||
        current.props?.style?.zIndex !== undefined ||
        (draws && (!isInteger(z) || z <= (node.style as OrderedStyle).zIndex)) ||
        (z !== undefined && z !== 'auto' && (!isInteger(z) || z <= (node.style as OrderedStyle).zIndex))
      )
        return false;
      if (
        Object.keys(generated).some((key) =>
          /^(?:opacity|transform|translate|rotate|scale|perspective|filter|backdropFilter|isolation|mixBlendMode|mask|clip|contain|containerType|contentVisibility|willChange)/.test(
            key
          )
        )
      )
        return false;
    }
    return (current.children || []).every(independent);
  };
  if (!independent(node)) return null;
  const layoutStyle = { ...style };
  for (const key of ['zIndex', 'background', 'backgroundSize']) delete layoutStyle[key];
  return {
    style: layoutStyle,
    decorations: [
      {
        position: 'absolute',
        left: 0,
        top: 0,
        width: box.width,
        height: box.height,
        background: style.background,
        backgroundSize: style.backgroundSize,
        zIndex: style.zIndex,
        pointerEvents: 'none',
      } satisfies ReparentedBitmapDecoration,
    ],
    convertedFrom: { sourceImage: source.image, sourceStyle: { ...style } },
  };
};
