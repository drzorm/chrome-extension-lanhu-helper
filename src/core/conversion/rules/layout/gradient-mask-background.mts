import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
interface GradientMaskSource {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
const dimensions = ['width', 'height'] as const;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const neutralBorders = new Set<unknown>([undefined, null, '', 'none', '0', '0px']);
const radiusLonghands = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;
const close = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;

const expandRadii = (values: readonly number[]): number[] =>
  values.length === 1
    ? [values[0], values[0], values[0], values[0]]
    : values.length === 2
      ? [values[0], values[1], values[0], values[1]]
      : values.length === 3
        ? [values[0], values[1], values[2], values[1]]
        : [values[0], values[1], values[2], values[3]];

// Accept only the declarations that describe the same circular corner radii. A
// slash (elliptical radii) or a percentage needs a second box-dependent proof.
const declaredRadiiMatch = (value: unknown, radii: readonly number[]) => {
  if (value === undefined || value === null || value === '' || value === 'none') return true;
  let values: number[];
  if (typeof value === 'number') {
    if (!finite(value) || value < 0) return false;
    values = [value];
  } else if (typeof value === 'string') {
    const tokens = value.trim().split(/\s+/);
    if (!tokens.length || tokens.length > 4) return false;
    values = [];
    for (const token of tokens) {
      if (token === '0') {
        values.push(0);
        continue;
      }
      const match = /^(\d+(?:\.\d+)?)px$/.exec(token);
      const radius = match ? Number(match[1]) : Number.NaN;
      if (!finite(radius)) return false;
      values.push(radius);
    }
  } else return false;
  return expandRadii(values).every((radius, index) => Math.abs(radius - radii[index]) <= 0.5);
};

const neutralValue = (value: unknown) => neutral.has(value) || ['none', ''].includes(String(value ?? '').trim());
const zeroLength = (value: unknown) => {
  if (value === undefined || value === null || value === '' || value === 'none') return true;
  if (typeof value === 'number') return value === 0;
  if (typeof value !== 'string') return false;
  return value
    .trim()
    .split(/\s+/)
    .every((token) => token === '0' || token === '0px');
};
const neutralClip = (value: unknown) =>
  value === undefined || ['border-box', 'padding-box'].includes(String(value).trim());
const neutralOrigin = (value: unknown) =>
  value === undefined || ['padding-box', 'border-box'].includes(String(value).trim());
const neutralOverflow = (value: unknown) =>
  value === undefined || ['', 'visible', 'hidden', 'clip'].includes(String(value).trim());

// A clipping-mask shape can be repainted as a CSS gradient while its children keep
// the same rounded clip. The fact is produced only for masks with one opaque linear
// gradient, no effects/children and an export equal to the shape frame; this rule
// additionally proves that the DDS background is that export and the node box is
// exactly the source frame. `overflow: hidden` reproduces the mask's child clip.
export const resolveGradientMaskBackground = (
  node: GradientMaskSource | null | undefined,
  index: ShapeIndex | null | undefined,
  style: Style | null | undefined,
  key: string
): Style | null => {
  if (
    !node ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    !index ||
    !style
  )
    return null;
  const value = style[key];
  if (typeof value !== 'string') return null;
  const urls = [...value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((match) => match[2]);
  if (urls.length !== 1 || /(?:linear-gradient|radial-gradient|conic-gradient|image-set)\(/i.test(value)) return null;
  const source = urls[0];
  const entry = readVectorFact(index, 'shape', node.layerId);
  if (!entry || !('kind' in entry) || entry.kind !== 'gradient') return null;
  const layer = entry.layer;
  const clippingMode = layer.clippingMaskMode;
  if (
    layer.hasClippingMask !== true ||
    (clippingMode !== undefined && clippingMode !== 0) ||
    layer.shouldBreakMaskChain ||
    typeof layer.ddsImage?.imageUrl !== 'string' ||
    layer.ddsImage.imageUrl !== source ||
    style.backgroundSize !== '100% 100%'
  )
    return null;
  if (style.backgroundColor !== undefined && !neutralValue(style.backgroundColor)) return null;
  const otherKey = key === 'background' ? 'backgroundImage' : 'background';
  if (style[otherKey] !== undefined && !neutralValue(style[otherKey])) return null;
  const frame = layer.layerOriginFrame;
  if (!frame || dimensions.some((name) => !close(style[name], frame[name]))) return null;
  if (
    style.boxSizing === 'content-box' &&
    ['padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].some(
      (name) => style[name] !== undefined && !zeroLength(style[name])
    )
  )
    return null;
  if (
    !['overflow', 'overflowX', 'overflowY'].every((name) => neutralOverflow(style[name])) ||
    (style.opacity !== undefined && style.opacity !== 1 && style.opacity !== '1') ||
    !neutralClip(style.backgroundClip) ||
    !neutralOrigin(style.backgroundOrigin) ||
    (style.backgroundBlendMode !== undefined && style.backgroundBlendMode !== 'normal') ||
    (style.backgroundAttachment !== undefined && style.backgroundAttachment !== 'scroll')
  )
    return null;
  if (
    Object.keys(style).some(
      (name) =>
        /^border/.test(name) &&
        name !== 'borderRadius' &&
        !radiusLonghands.includes(name as (typeof radiusLonghands)[number]) &&
        !neutralBorders.has(style[name])
    ) ||
    radiusLonghands.some((name) => style[name] !== undefined) ||
    !declaredRadiiMatch(style.borderRadius, entry.radii) ||
    [
      'boxShadow',
      'transform',
      'transformOrigin',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'outline',
      'outlineOffset',
    ].some((name) => style[name] !== undefined && !neutralValue(style[name])) ||
    (style.clip !== undefined && !neutralValue(style.clip) && style.clip !== 'auto') ||
    (style.mixBlendMode !== undefined && !neutralValue(style.mixBlendMode) && style.mixBlendMode !== 'normal') ||
    (style.isolation !== undefined && !neutralValue(style.isolation) && style.isolation !== 'auto')
  )
    return null;
  const radii = entry.radii;
  const anyRadius = radii.some((radius) => radius > 0);
  return {
    background: entry.background,
    ...(anyRadius
      ? {
          borderRadius: radii.every((radius) => radius === radii[0])
            ? `${radii[0]}px`
            : radii.map((radius) => `${radius}px`).join(' '),
        }
      : {}),
    overflow: 'hidden',
  };
};
