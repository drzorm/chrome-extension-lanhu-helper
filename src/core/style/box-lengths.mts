// Parser dialect only: signed numbers / lowercase px, not other units or
// scientific strings. Keep this separate from rule-specific unsigned readers.
export const readSignedPixelLength = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:px)?$/.test(value.trim())) return null;
  return Number(value.trim().replace(/px$/, ''));
};
export interface BoxLengthStyle {
  margin?: unknown;
  marginTop?: unknown;
  marginRight?: unknown;
  marginBottom?: unknown;
  marginLeft?: unknown;
  padding?: unknown;
  paddingTop?: unknown;
  paddingRight?: unknown;
  paddingBottom?: unknown;
  paddingLeft?: unknown;
}
type Shorthand = 'margin' | 'padding';
type Side = 'Top' | 'Right' | 'Bottom' | 'Left';
const sides: readonly Side[] = ['Top', 'Right', 'Bottom', 'Left'];

// Declaration order matters: a later shorthand overrides earlier longhands.
// Preserve null for an unresolved edge; business geometry gates stay in rules.
export const readBoxLengths = (style: BoxLengthStyle, key: Shorthand): (number | null)[] | null => {
  const tokens = String(style[key] ?? 0)
    .trim()
    .split(/\s+/)
    .map(readSignedPixelLength);
  if (tokens.length > 4 || !tokens.every((value): value is number => value !== null)) return null;
  const [top, right = top, bottom = top, left = right] = tokens;
  const keys = Object.keys(style);
  return sides.map((side, index) => {
    const property: `${Shorthand}${Side}` = `${key}${side}`;
    return keys.indexOf(property) > keys.indexOf(key)
      ? readSignedPixelLength(style[property])
      : [top, right, bottom, left][index];
  });
};
