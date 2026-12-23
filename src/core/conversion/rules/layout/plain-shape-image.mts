import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';
import { solidSliceCoversBox as solid_slice_covers_box } from '../paint/slice-coverage.mts';
import { resolveLine, type SvgPaintLayer } from '../paint/vector-svg-paint.mts';

type Style = Record<string, unknown>;
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
interface PlainShapeImageSource {
  type?: unknown;
  layerId?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  loopType?: unknown;
  condition?: unknown;
}
interface PlainShapeImagePorts {
  urlKeys(value: string): readonly string[];
}
const dimensions = ['width', 'height'] as const;
const neutralValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', 'transparent', 'visible'];
const neutralLengths: readonly unknown[] = [undefined, 0, '0', '0px', 'none'];
const close = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;
// `border-radius` keeps the CSS corner order: top-left, top-right, bottom-right,
// bottom-left. A single value still covers all four corners.
const entryCorners = (entry: { radius?: number | null; radii?: readonly number[] }): readonly number[] =>
  Array.isArray(entry.radii) ? entry.radii : typeof entry.radius === 'number' ? [entry.radius] : [];
// A positive corner must be corroborated by transparent export corners; the host
// marks the source layer after decoding the bitmap.
const cornersVerified = (entry: {
  layer: unknown;
  radius?: number | null;
  radii?: readonly number[];
  circle?: boolean;
}) =>
  entry.circle === true
    ? (entry.layer as { roundedCornersVerified?: unknown }).roundedCornersVerified === true
    : entryCorners(entry).every((corner) => corner <= 0) ||
      (entry.layer as { roundedCornersVerified?: unknown }).roundedCornersVerified === true;

// A solid one-pixel divider may be painted as CSS even when the image branch keeps
// flex images for their intrinsic minimum. Only a zero-radius, non-mask shape whose
// export is the source itself is accepted; no flex constraint is emitted, so the
// existing overflow pass can still prove and freeze the parent's item sizes.
export const createPlainShapeImageResolver = ({ urlKeys }: PlainShapeImagePorts) => {
  const resolvePlainShapeImage = (
    node: PlainShapeImageSource | null | undefined,
    index: ShapeIndex | null | undefined,
    src: unknown,
    style: Style | null | undefined
  ): Style | null => {
    const eligible =
      node &&
      index &&
      style &&
      ['shape', 'lanhuimage', 'lanhublock'].includes(node.type as string) &&
      !node.loopType &&
      !node.condition &&
      !Object.keys(node.styleObj || {}).length &&
      !Object.keys(node.props?.styleObj || {}).length &&
      typeof src === 'string' &&
      src;
    if (!eligible) return null;
    const raw = index[src as string] as (SvgPaintLayer & { ddsImage?: { imageUrl?: unknown } }) | null | undefined;
    if (raw && raw.type === 'shape' && raw.isClosed === false) {
      const frame = raw.layerOriginFrame;
      const layerUrl = raw.ddsImage?.imageUrl;
      const points = raw.points;
      const finitePoints =
        Array.isArray(points) &&
        points.length === 2 &&
        points.every((point) => finite(point?.point?.x) && finite(point?.point?.y));
      const centered =
        finitePoints &&
        (points.every((point) => Math.abs((point?.point?.y as number) - 0.5) <= 1e-6) ||
          points.every((point) => Math.abs((point?.point?.x as number) - 0.5) <= 1e-6));
      if (
        !raw ||
        !frame ||
        !centered ||
        !finite(frame.width) ||
        !finite(frame.height) ||
        typeof layerUrl !== 'string' ||
        JSON.stringify(urlKeys(src as string)) !== JSON.stringify(urlKeys(layerUrl)) ||
        dimensions.some((key) => !close(style[key], frame[key])) ||
        ['backgroundColor', 'border', 'borderRadius'].some(
          (key) => style[key] !== undefined && !neutralValues.includes(style[key])
        ) ||
        (style.objectFit !== undefined && style.objectFit !== 'fill') ||
        (style.objectPosition !== undefined && style.objectPosition !== '50% 50%') ||
        ['transform', 'filter', 'backdropFilter', 'mask', 'maskImage', 'clipPath', 'clip', 'outline'].some(
          (key) => style[key] !== undefined && !['none', ''].includes(String(style[key]).trim())
        ) ||
        Object.keys(style).some(
          (key) =>
            /^(?:border(?:Top|Right|Bottom|Left|Width|Style|Color)|padding)/.test(key) &&
            !neutralLengths.includes(style[key])
        )
      )
        return null;
      return resolveLine(raw, style);
    }
    const entry =
      readVectorFact(index, 'shape', node.layerId) ??
      (typeof src === 'string' && index?.[src]
        ? readVectorFact(index, 'shape', (index[src] as { id?: unknown }).id)
        : null);
    if (
      !entry ||
      !index ||
      !style ||
      'kind' in entry ||
      ('boxShadow' in entry && entry.boxShadow) ||
      (entry.layer.hasClippingMask && entry.maskPlate !== true) ||
      !cornersVerified(entry) ||
      !['shape', 'lanhuimage', 'lanhublock'].includes(node.type as string) ||
      node.loopType ||
      node.condition ||
      Object.keys(node.styleObj || {}).length ||
      Object.keys(node.props?.styleObj || {}).length ||
      typeof src !== 'string' ||
      !src
    )
      return null;
    const frame = entry.layer.ddsOriginFrame ?? entry.layer.layerOriginFrame;
    if (!frame || !finite(frame.width) || !finite(frame.height)) return null;
    const layerUrl = entry.layer.ddsImage?.imageUrl;
    const backgroundUrls = [style.background, style.backgroundImage]
      .filter((value): value is string => typeof value === 'string')
      .flatMap((value) => [...value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((match) => match[2]));
    const backgroundMatches = backgroundUrls.every(
      (value) => typeof layerUrl === 'string' && JSON.stringify(urlKeys(value)) === JSON.stringify(urlKeys(layerUrl))
    );
    if (
      typeof layerUrl !== 'string' ||
      JSON.stringify(urlKeys(src)) !== JSON.stringify(urlKeys(layerUrl)) ||
      !backgroundMatches ||
      ((style.background !== undefined || style.backgroundImage !== undefined) && backgroundUrls.length === 0) ||
      ['backgroundColor', 'border', 'boxShadow', 'borderRadius'].some(
        (key) => style[key] !== undefined && !neutralValues.includes(style[key])
      ) ||
      (style.objectFit !== undefined && style.objectFit !== 'fill') ||
      (style.objectPosition !== undefined && style.objectPosition !== '50% 50%') ||
      ['transform', 'filter', 'backdropFilter', 'mask', 'maskImage', 'clipPath', 'clip', 'outline'].some(
        (key) => style[key] !== undefined && !['none', ''].includes(String(style[key]).trim())
      ) ||
      Object.keys(style).some(
        (key) =>
          /^(?:border(?:Top|Right|Bottom|Left|Width|Style|Color)|padding)/.test(key) &&
          !neutralLengths.includes(style[key])
      ) ||
      dimensions.some((key) => !close(style[key], frame[key])) ||
      !solid_slice_covers_box(entry.layer, style)
    )
      return null;
    const corners = entryCorners(entry);
    return {
      backgroundColor: entry.color,
      ...(entry.circle
        ? { borderRadius: '50%' }
        : corners.some((corner) => corner > 0)
          ? { borderRadius: corners.map((corner) => `${corner}px`).join(' ') }
          : {}),
    };
  };
  return resolvePlainShapeImage;
};
