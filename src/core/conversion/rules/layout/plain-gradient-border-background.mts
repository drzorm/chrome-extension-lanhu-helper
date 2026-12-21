import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
interface PlainGradientBorderSource {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  rowDims?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
  props?: { styleObj?: unknown };
}
export interface PlainGradientBorderConversion {
  style: Style;
  convertedFrom: { sourceImage: string; sourceStyle: Style };
}

const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const dimensions = ['width', 'height'] as const;
const radiusLonghands = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const neutralBorders = new Set<unknown>([undefined, null, '', 'none', 0, '0', '0px']);
const neutralValue = (value: unknown) => neutral.has(value) || ['none', ''].includes(String(value ?? '').trim());
const close = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;
const closeExact = (left: unknown, right: unknown) => finite(left) && finite(right) && Math.abs(left - right) <= 1e-6;

const expandRadii = (values: readonly number[]): number[] =>
  values.length === 1
    ? [values[0], values[0], values[0], values[0]]
    : values.length === 2
      ? [values[0], values[1], values[0], values[1]]
      : values.length === 3
        ? [values[0], values[1], values[2], values[1]]
        : [values[0], values[1], values[2], values[3]];
const declaredRadiiMatch = (value: unknown, radii: readonly number[]) => {
  if (value === undefined || value === null || value === '' || value === 'none') return true;
  let values: number[];
  if (typeof value === 'number') {
    if (!finite(value) || value < 0) return false;
    values = [value];
  } else if (typeof value === 'string') {
    if (value.includes('/') || value.includes('%')) return false;
    const tokens = value.trim().split(/\s+/);
    if (!tokens.length || tokens.length > 4) return false;
    values = [];
    for (const token of tokens) {
      if (token === '0') {
        values.push(0);
        continue;
      }
      const match = /^(\d+(?:\.\d+)?)px$/.exec(token);
      if (!match) return false;
      values.push(Number(match[1]));
    }
  } else return false;
  return expandRadii(values).every((radius, index) => Math.abs(radius - radii[index]) <= 0.5);
};

const parseColor = (value: unknown): number[] | null => {
  const text = String(value ?? '').trim();
  const rgba = /^rgba?\(([^)]*)\)$/i.exec(text);
  if (rgba) {
    const tokens = rgba[1].split(',').map((token) => token.trim());
    if (tokens.some((token) => !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token))) return null;
    const values = tokens.map(Number);
    if (values.length !== 3 && values.length !== 4) return null;
    const alpha = values.length === 4 ? values[3] : 1;
    if (
      !values.slice(0, 3).every((channel) => finite(channel) && channel >= 0 && channel <= 255) ||
      !finite(alpha) ||
      alpha < 0 ||
      alpha > 1
    )
      return null;
    return [values[0], values[1], values[2], alpha];
  }
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(text);
  if (!hex) return null;
  const digits = hex[1];
  const expanded = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join('') : digits;
  return [
    parseInt(expanded.slice(0, 2), 16),
    parseInt(expanded.slice(2, 4), 16),
    parseInt(expanded.slice(4, 6), 16),
    expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1,
  ];
};
const sameColor = (left: unknown, right: unknown) => {
  const first = parseColor(left);
  const second = parseColor(right);
  return Boolean(first && second && first.every((channel, index) => Math.abs(channel - second[index]) <= 1e-6));
};

// LaHu writes an uncolored generated border as `1px solid `; after normalization
// it is the transparent layout reserve that leaves space for an inside stroke.
const transparentBorderWidth = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const match = /^(\d+(?:\.\d+)?)px\s+solid\s+(.+)$/i.exec(value.trim());
  if (!match) return null;
  const color = match[2].trim();
  if (/^transparent$/i.test(color)) return Number(match[1]);
  const parsed = parseColor(color);
  return parsed && parsed[3] === 0 ? Number(match[1]) : null;
};

const neutralBackgroundValue = (name: string, value: unknown) => {
  if (value === undefined || value === null) return true;
  if (name === 'background') return ['', 'none', 'transparent'].includes(String(value).trim());
  if (name === 'backgroundImage') return ['', 'none'].includes(String(value).trim());
  if (name === 'backgroundSize') return ['', 'auto', 'auto auto'].includes(String(value).trim().replace(/\s+/g, ' '));
  if (name === 'backgroundPosition')
    return ['', '0% 0%', '0 0', '0px 0px', 'left top'].includes(String(value).trim().replace(/\s+/g, ' '));
  if (name === 'backgroundRepeat')
    return ['', 'repeat', 'repeat repeat'].includes(String(value).trim().replace(/\s+/g, ' '));
  if (name === 'backgroundBlendMode') return value === 'normal';
  if (name === 'backgroundAttachment') return value === 'scroll';
  if (name === 'backgroundClip') return value === 'border-box';
  if (name === 'backgroundOrigin') return value === 'padding-box';
  return false;
};

// A plain shape whose source paint is one opaque solid fill plus an inside linear
// gradient stroke exports only its fill in the generated style (with a transparent
// border reserve). Repaint fill and stroke with the same stacked CSS backgrounds
// used by the URL-backed gradient-border path, without changing layout or children.
export const resolvePlainGradientBorderBackground = (
  node: PlainGradientBorderSource | null | undefined,
  index: ShapeIndex | null | undefined,
  style: Style | null | undefined,
  resolved: Style | null | undefined
): PlainGradientBorderConversion | null => {
  if (
    !node ||
    !index ||
    !style ||
    !resolved ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return null;
  const entry = readVectorFact(index, 'shape', node.layerId);
  if (!entry || !('kind' in entry) || entry.kind !== 'gradientBorder') return null;
  const borderWidth = transparentBorderWidth(style.border);
  if (borderWidth === null || !closeExact(borderWidth, entry.thickness)) return null;
  if (!sameColor(style.backgroundColor, entry.fill)) return null;
  if (
    !neutralBackgroundValue('background', style.background) ||
    !neutralBackgroundValue('backgroundImage', style.backgroundImage) ||
    !neutralBackgroundValue('backgroundSize', style.backgroundSize) ||
    !neutralBackgroundValue('backgroundPosition', style.backgroundPosition) ||
    !neutralBackgroundValue('backgroundRepeat', style.backgroundRepeat) ||
    !neutralBackgroundValue('backgroundBlendMode', style.backgroundBlendMode) ||
    !neutralBackgroundValue('backgroundAttachment', style.backgroundAttachment) ||
    !neutralBackgroundValue('backgroundClip', style.backgroundClip) ||
    !neutralBackgroundValue('backgroundOrigin', style.backgroundOrigin)
  )
    return null;
  if (
    Object.keys(style).some(
      (name) =>
        /^border/.test(name) &&
        name !== 'border' &&
        name !== 'borderRadius' &&
        !radiusLonghands.includes(name as (typeof radiusLonghands)[number]) &&
        !neutralBorders.has(style[name])
    ) ||
    radiusLonghands.some((name) => style[name] !== undefined) ||
    !declaredRadiiMatch(style.borderRadius, entry.radii)
  )
    return null;
  if (
    (style.opacity !== undefined && style.opacity !== 1 && style.opacity !== '1') ||
    (style.mixBlendMode !== undefined && !neutralValue(style.mixBlendMode) && style.mixBlendMode !== 'normal') ||
    (style.isolation !== undefined && !['auto', 'isolate'].includes(String(style.isolation).trim())) ||
    (style.clip !== undefined && !neutralValue(style.clip) && style.clip !== 'auto') ||
    [
      'transform',
      'transformOrigin',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'outline',
      'outlineOffset',
      'boxShadow',
    ].some((name) => style[name] !== undefined && !neutralValue(style[name]))
  )
    return null;
  const frame = entry.layer.layerOriginFrame;
  const box = node.rowDims;
  if (
    !box ||
    !rowKeys.every(
      (key, i) =>
        finite(box[key]) && finite(frame[frameKeys[i]]) && Math.abs((box[key] as number) - frame[frameKeys[i]]) <= 0.5
    ) ||
    dimensions.some((key) => style[key] !== undefined && !close(style[key], frame[key]))
  )
    return null;
  const nextStyle = { ...resolved };
  for (const name of [
    'background',
    'backgroundImage',
    'backgroundSize',
    'backgroundPosition',
    'backgroundRepeat',
    'backgroundBlendMode',
    'backgroundAttachment',
    'backgroundClip',
    'backgroundOrigin',
    'backgroundColor',
  ])
    delete nextStyle[name];
  nextStyle.background = `linear-gradient(${entry.fill}, ${entry.fill}) border-box padding-box, ${entry.stroke} border-box border-box`;
  if (style.borderRadius === undefined && entry.borderRadius !== undefined) nextStyle.borderRadius = entry.borderRadius;
  return {
    style: nextStyle,
    convertedFrom: { sourceImage: entry.image, sourceStyle: { ...style } },
  };
};
