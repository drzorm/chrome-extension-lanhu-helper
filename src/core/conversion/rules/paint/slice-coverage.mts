import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

interface SliceSize {
  width?: unknown;
  height?: unknown;
}
interface SliceLayer {
  ddsImage?: { size?: SliceSize };
}
const dimensions = ['width', 'height'] as const;
const hasDimensions = (image: SliceSize | undefined): image is { width: number; height: number } =>
  Boolean(image && finite(image.width) && finite(image.height));

// A flat colour paints the whole CSS box, so it may only replace a slice that already
// covered that box; otherwise the colour would appear where the bitmap never painted.
export const solidSliceCoversBox = (layer: SliceLayer, style: Record<string, unknown>) => {
  const size = typeof style.backgroundSize === 'string' ? style.backgroundSize.trim().split(/\s+/) : [];
  if (size.length === 2) return size.every((part) => part === '100%');
  if (size.length) return false;
  // No declared size: the slice paints at its own size, so a declared box must match it.
  const image = layer.ddsImage?.size;
  return (
    hasDimensions(image) &&
    dimensions.every((key) => style[key] === undefined || Math.abs(css_pixels(style[key]) - image[key]) <= 1e-6)
  );
};
