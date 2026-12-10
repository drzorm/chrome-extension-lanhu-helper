interface BitmapColor {
  r?: unknown;
  g?: unknown;
  b?: unknown;
}
type ExpectedPixels = [transparent: true, color?: BitmapColor] | [transparent: false, color: BitmapColor];

// Ignore RGB in transparent pixels; solid paint requires exact source RGB and
// full alpha. Dimensions and alias claims are verified by the caller.
export const matchesBitmapPixels = (pixels: ArrayLike<number>, ...[transparent, color]: ExpectedPixels): boolean => {
  for (let i = 0; i < pixels.length; i += 4) {
    if (
      transparent
        ? pixels[i + 3] !== 0
        : pixels[i] !== color.r || pixels[i + 1] !== color.g || pixels[i + 2] !== color.b || pixels[i + 3] !== 255
    )
      return false;
  }
  return pixels.length > 0;
};
