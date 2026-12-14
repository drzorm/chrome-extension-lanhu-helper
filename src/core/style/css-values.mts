// CSS primitive readers/formatters, not source-layer or conversion decisions.
export const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export const parseUnsignedCssPixels = (value: unknown): number =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())
      ? Number(value.trim().replace(/px$/, ''))
      : NaN;
export const roundCssLength = (value: number): number => Number(value.toFixed(6)) || 0;

interface RgbaChannels {
  r?: unknown;
  g?: unknown;
  b?: unknown;
  a?: unknown;
}
const rgbKeys: readonly ('r' | 'g' | 'b')[] = ['r', 'g', 'b'];
export const colorCss = (color: RgbaChannels | null | undefined, opacity = 1): string | null => {
  if (
    !color ||
    !rgbKeys.every((key) => isFiniteNumber(color[key]) && color[key] >= 0 && color[key] <= 255) ||
    !isFiniteNumber(color.a) ||
    color.a < 0 ||
    color.a > 1
  )
    return null;
  return `rgba(${color.r},${color.g},${color.b},${color.a * opacity})`;
};

export const splitCssCommas = (value: unknown): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const character of String(value)) {
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (character === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  parts.push(current);
  return parts;
};

export interface NumericGradientStop {
  color: number[];
  position: number;
  alpha: number;
}
export interface NumericLinearGradient {
  angle: number;
  stops: NumericGradientStop[];
}
// This reads the existing rgba/percentage subset, not all valid CSS gradients.
// Alpha is rejected by default; callers may explicitly request stop alpha for
// further evidence checks. Parsing alone does not authorize paint conversion.
// Do not widen acceptance or clamp channels/positions.
export const parseNumericLinearGradient = (value: unknown, allowAlpha = false): NumericLinearGradient | null => {
  const match = /^linear-gradient\(\s*(?:(-?\d+(?:\.\d+)?)deg\s*,\s*)?(.+)\)$/.exec(String(value).trim());
  if (!match) return null;
  const stops: NumericGradientStop[] = [];
  for (const token of splitCssCommas(match[2])) {
    const stop = /^\s*rgba\(([^)]*)\)\s*(-?\d+(?:\.\d+)?)(%?)\s*$/.exec(token);
    if (!stop) return null;
    const channels = stop[1].split(',').map(Number);
    const alpha = channels[3];
    if (
      channels.length !== 4 ||
      !channels.every(isFiniteNumber) ||
      !(alpha >= 0) ||
      alpha > 1 ||
      (!allowAlpha && alpha !== 1)
    )
      return null;
    const position = stop[3] === '%' ? Number(stop[2]) : Number(stop[2]) === 0 ? 0 : null;
    if (position === null) return null;
    stops.push({ color: channels.slice(0, 3).map(Math.round), position, alpha });
  }
  if (stops.length < 2) return null;
  return { angle: match[1] === undefined ? 180 : Number(match[1]), stops };
};

export const isOpaqueSolidColor = (fill: unknown): boolean => {
  const value = String(fill ?? '').trim();
  const hex = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.exec(value);
  if (hex)
    return (
      hex[1].length === 3 ||
      hex[1].length === 6 ||
      (hex[1].length === 4 ? hex[1].endsWith('f') || hex[1].endsWith('F') : /ff$/i.test(hex[1]))
    );
  const rgb = /^(rgb|rgba)\(([^)]*)\)$/i.exec(value);
  if (!rgb) return false;
  const channels = rgb[2].split(',').map((token) => token.trim());
  if (channels.some((token) => !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token))) return false;
  const values = channels.map(Number);
  return (
    values.length === (rgb[1].toLowerCase() === 'rgba' ? 4 : 3) &&
    values.slice(0, 3).every((channel) => isFiniteNumber(channel) && channel >= 0 && channel <= 255) &&
    (values.length === 3 || values[3] === 1)
  );
};

export const parseOpaqueRgba = (value: unknown): number[] | null => {
  const match = /^rgba\(([^)]*)\)$/i.exec(String(value ?? '').trim());
  if (!match) return null;
  const channels = match[1].split(',').map((token) => token.trim());
  if (channels.length !== 4 || channels.some((token) => !/^\d+(?:\.\d+)?$/.test(token))) return null;
  const values = channels.map(Number);
  if (!values.every((value) => isFiniteNumber(value) && value >= 0 && value <= 255) || values[3] !== 1) return null;
  return values.slice(0, 3);
};

export interface NumericTextShadow {
  dx: number;
  dy: number;
  blur: number;
  color: number[];
  opacity: number;
}
export const parseSingleTextShadow = (value: unknown): NumericTextShadow | null => {
  const match = /^(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+rgba\(([^)]*)\)$/.exec(
    String(value).trim()
  );
  if (!match) return null;
  const channels = match[4].split(',').map(Number);
  if (channels.length !== 4 || !channels.every(isFiniteNumber)) return null;
  return {
    dx: Number(match[1]),
    dy: Number(match[2]),
    blur: Number(match[3]),
    color: channels.slice(0, 3),
    opacity: channels[3],
  };
};
