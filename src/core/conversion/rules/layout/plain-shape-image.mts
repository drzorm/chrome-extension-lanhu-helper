import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';
import { solidSliceCoversBox as solid_slice_covers_box } from '../paint/slice-coverage.mts';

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
    const entry = readVectorFact(index, 'shape', node?.layerId) ?? null;
    if (
      !node ||
      !entry ||
      !index ||
      !style ||
      'kind' in entry ||
      entry.layer.hasClippingMask ||
      entry.circle ||
      entry.radius !== 0 ||
      !['shape', 'lanhuimage'].includes(node.type as string) ||
      node.loopType ||
      node.condition ||
      Object.keys(node.styleObj || {}).length ||
      Object.keys(node.props?.styleObj || {}).length ||
      typeof src !== 'string' ||
      !src
    )
      return null;
    const frame = entry.layer.layerOriginFrame;
    if (!frame || !finite(frame.width) || !finite(frame.height) || Math.min(frame.width, frame.height) > 1) return null;
    const layerUrl = entry.layer.ddsImage?.imageUrl;
    if (
      typeof layerUrl !== 'string' ||
      JSON.stringify(urlKeys(src)) !== JSON.stringify(urlKeys(layerUrl)) ||
      ['background', 'backgroundImage', 'backgroundColor', 'border', 'boxShadow', 'borderRadius'].some(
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
    return { backgroundColor: entry.color };
  };
  return resolvePlainShapeImage;
};
