import { appendImageProcess } from '../../../assets/image-url.mts';
import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import { appendExportProcess } from '../../export-image.mts';

type Style = Record<string, unknown>;
interface ImageSource {
  type?: unknown;
  layerId?: unknown;
  rowDims?: Partial<Record<'left' | 'top' | 'width' | 'height', unknown>>;
  style?: Style;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  loopType?: unknown;
  condition?: unknown;
  children?: ImageSource[];
}
export interface PaddedImageDecoration {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  pointerEvents: 'none';
  background: string;
  filter?: string;
}
interface PaddedResult {
  style: Style;
  decorationNodes: PaddedImageDecoration[];
}
// Local read view of an unvalidated alias slot, not compiled paint evidence.
interface PaintLookupSource {
  dividerGroup?: unknown;
  type?: unknown;
  isClosed?: unknown;
  ddsOriginFrame?: Partial<Record<'width' | 'height', unknown>>;
}
type Index = VectorAliasIndex & VectorFactIndex<'image'>;
// URL paint queries do not require the unrelated image: padded-image slots.
export type PaintLookupIndex = VectorAliasIndex;
export interface PaintLookupPorts {
  findLayer: (index: PaintLookupIndex, url: string) => unknown;
  resolveVectorStyles(value: string, index: PaintLookupIndex, originalStyle?: Style): Style | null;
}
const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const dimensions = ['width', 'height'] as const;
const flexParents: readonly unknown[] = ['flex', 'inline-flex'];
const positions: readonly unknown[] = [undefined, 'static', 'relative'];
const displays: readonly unknown[] = [undefined, 'block'];
const fits: readonly unknown[] = [undefined, 'fill'];
const objectPositions: readonly unknown[] = [undefined, '50% 50%'];
const lockedSizes = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'flexBasis'] as const;
const inertValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', 'transparent', 'visible'];
const neutralLengths: readonly unknown[] = [0, '0', '0px', 'none'];
const pixels = (value: unknown) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
      ? Number(value.replace(/px$/, ''))
      : Number.NaN;
const trimmedPixels = (value: unknown) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())
      ? Number(value.trim().replace(/px$/, ''))
      : Number.NaN;

// A flattened DDS group can export an influence frame much larger than its logical
// image box. Retain both frames and never read a resource while doing so.
export const resolvePaddedImage = (
  node: ImageSource,
  index: Index | null | undefined,
  style: Style,
  src: unknown,
  parentStyle: Style | null | undefined,
  output?: { resolvedSrc: unknown; scale: number; format: string }
): PaddedResult | null => {
  const entry = index?.[`image:${node.layerId}`];
  if (
    !entry ||
    (src !== entry.image && (src === undefined || src !== entry.sourceImage)) ||
    node.type !== 'lanhuimage' ||
    node.loopType ||
    node.condition ||
    node.children?.length ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    !flexParents.includes(parentStyle?.display) ||
    /baseline/.test((parentStyle?.alignItems as string | undefined) || '') ||
    /baseline/.test((style.alignSelf as string | undefined) || '') ||
    !positions.includes(style.position) ||
    !displays.includes(style.display) ||
    !fits.includes(style.objectFit) ||
    !objectPositions.includes(style.objectPosition) ||
    Object.keys(style).some(
      (key) =>
        /^(?:padding|border|background|transform|filter|backdropFilter|boxShadow|clip|mask|overflow)/.test(key) &&
        key !== 'boxSizing' &&
        !inertValues.includes(style[key])
    ) ||
    lockedSizes.some((key) => style[key] !== undefined) ||
    // Schema rowDims/width/height are integer-quantized from the source frame;
    // accept only half-pixel quantization while still rejecting a 1px box change.
    !rowKeys.every((key, i) => {
      const value = node.rowDims?.[key];
      const source = entry.frame[frameKeys[i]];
      return typeof value === 'number' && Math.abs(value - source) <= 0.5 + 1e-9;
    }) ||
    // Keep the two reads of each dimension: a changing getter can make the
    // second comparison differ, and caching would silently accept it.
    !dimensions.every(
      (key) => pixels(style[key]) > 0 && pixels(style[key]) === node.rowDims?.[key as (typeof rowKeys)[number]]
    )
  )
    return null;
  // Only the original export or its exact size/format rewrite proves ownership.
  // imageData may canonicalize either declared same-size export URL (image or
  // ddsImage) to the layer's image URL; accept only the two source exports,
  // while a different asset stays on the regular resolved image path.
  let paintSource = typeof src === 'string' ? src : undefined;
  if (output) {
    const owns = (candidate: unknown) =>
      typeof candidate === 'string' &&
      (output.resolvedSrc === candidate ||
        output.resolvedSrc === appendImageProcess(candidate, entry.paint, output.scale, output.format));
    if (!owns(src)) {
      if (owns(entry.image)) paintSource = entry.image as string;
      else if (owns(entry.sourceImage)) paintSource = entry.sourceImage as string;
      else return null;
    }
  }
  const paintSrc = output ? appendExportProcess(paintSource, entry.paint, output.scale, output.format) : src;
  const main = (parentStyle?.flexDirection as string | undefined)?.startsWith('column') ? 'Height' : 'Width';
  // Glow is an optional source fact. Do not read the absent property on the
  // wire (the image-consumption trace has no such read); the real PS
  // energy fact owns it and gets the drop-shadow decoration.
  const glow = Object.hasOwn(entry, 'glow') ? entry.glow : undefined;
  const glowFilter =
    glow && typeof glow.color === 'string' && finite(glow.blur) && glow.blur >= 0
      ? `drop-shadow(0 0 ${glow.blur}px ${glow.color})`
      : undefined;
  // Preserve the replaced image's automatic flex minimum when it becomes a div.
  // Both source dimensions are fixed and bounded by the verified larger bitmap.
  return {
    style: { position: 'relative', [`min${main}`]: pixels(style[main.toLowerCase()]) },
    decorationNodes: [
      {
        position: 'absolute',
        left: entry.paint.x - (node.rowDims?.left as number),
        top: entry.paint.y - (node.rowDims?.top as number),
        width: entry.paint.width,
        height: entry.paint.height,
        pointerEvents: 'none',
        background: `url(${JSON.stringify(paintSrc)}) 0 0 / 100% 100% no-repeat`,
        ...(glowFilter ? { filter: glowFilter } : {}),
      },
    ],
  };
};

// Only a compiled background plus optional radius may replace an image source; the
// lookup and paint compilation themselves stay in the injected ports.
export const createImageStylesResolver = ({ findLayer, resolveVectorStyles }: PaintLookupPorts) => {
  const resolveImageStyles = (
    value: unknown,
    index: PaintLookupIndex | null | undefined,
    style: Style = {}
  ): Style | null => {
    if (
      !index ||
      typeof value !== 'string' ||
      style.background ||
      style.backgroundImage ||
      (style.backgroundColor && style.backgroundColor !== 'transparent') ||
      (style.objectFit && style.objectFit !== 'fill') ||
      (style.objectPosition && style.objectPosition !== '50% 50%') ||
      (style.border && style.border !== 'none') ||
      (style.boxShadow && style.boxShadow !== 'none') ||
      style.borderRadius ||
      Object.keys(style).some(
        (key) =>
          /^(?:border(?:Top|Right|Bottom|Left|Width|Style)|padding)/.test(key) &&
          style[key] !== undefined &&
          !neutralLengths.includes(style[key])
      )
    )
      return null;
    const match = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(value);
    // Read only this rule's source fields; don't normalize or filter the slot.
    const layer = (match ? findLayer(index, match[2]) : null) as PaintLookupSource | null | undefined;
    const frame = layer?.ddsOriginFrame;
    if (
      !frame ||
      layer?.isClosed === false ||
      dimensions.some((key) => {
        const declared = trimmedPixels(style[key]);
        return !finite(frame[key]) || frame[key] <= 0 || !finite(declared) || Math.abs(declared - frame[key]) > 1e-6;
      })
    )
      return null;
    const styles = resolveVectorStyles(value, index, style);
    return styles?.background && Object.keys(styles).every((key) => ['background', 'borderRadius'].includes(key))
      ? styles
      : null;
  };
  return resolveImageStyles;
};

// Open paths and divider groups may keep whatever the paint compiler returned.
export const createDividerStylesResolver = ({ findLayer, resolveVectorStyles }: PaintLookupPorts) => {
  const resolveDividerStyles = (
    value: unknown,
    index: PaintLookupIndex | null | undefined,
    style: Style = {}
  ): Style | null => {
    if (!index || typeof value !== 'string') return null;
    const match = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(value);
    const layer = (match ? findLayer(index, match[2]) : null) as PaintLookupSource | null | undefined;
    if (!layer || !(layer.dividerGroup || (layer.type === 'shape' && layer.isClosed === false))) return null;
    return resolveVectorStyles(value, index, style);
  };
  return resolveDividerStyles;
};
