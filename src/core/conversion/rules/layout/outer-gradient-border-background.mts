import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { readBoxLengths } from '../../../style/box-lengths.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
interface Box {
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
}
interface OuterGradientBorderNode {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  rowDims?: Box;
  children?: unknown;
}
interface ChildNode {
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  rowDims?: Box;
  children?: unknown;
}

const close = (left: unknown, right: unknown, tolerance = 0.5) =>
  finite(left) && finite(right) && Math.abs(left - right) <= tolerance;
const closeExact = (left: unknown, right: unknown) => finite(left) && finite(right) && Math.abs(left - right) <= 1e-6;
const inRoundedRect = (
  x: number,
  y: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
  radius: number
) => {
  if (x < left - 1e-6 || x > right + 1e-6 || y < top - 1e-6 || y > bottom + 1e-6) return false;
  const dx = x < left + radius ? left + radius - x : x > right - radius ? x - (right - radius) : 0;
  const dy = y < top + radius ? top + radius - y : y > bottom - radius ? y - (bottom - radius) : 0;
  if (dx > 0 && dy > 0 && dx * dx + dy * dy > (radius + 1e-6) * (radius + 1e-6)) return false;
  return true;
};
const oneOf = (values: readonly unknown[], value: unknown) => values.includes(value);
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const neutralValue = (value: unknown) => neutral.has(value) || ['none', ''].includes(String(value ?? '').trim());
const radiusLonghands = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;
const parseColor = (value: unknown): number[] | null => {
  const text = String(value ?? '').trim();
  if (/^transparent$/i.test(text)) return [0, 0, 0, 0];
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
const expandRadii = (values: readonly number[]) =>
  values.length === 1
    ? [values[0], values[0], values[0], values[0]]
    : values.length === 2
      ? [values[0], values[1], values[0], values[1]]
      : values.length === 3
        ? [values[0], values[1], values[2], values[1]]
        : [values[0], values[1], values[2], values[3]];
const borderRadiusMatches = (value: unknown, radius: number) => {
  if (value === undefined || value === null || value === '') return radius === 0;
  if (typeof value === 'number') return finite(value) && value >= 0 && Math.abs(value - radius) <= 0.5;
  if (typeof value !== 'string') return false;
  if (value.includes('/') || value.includes('%')) return false;
  const tokens = value.trim().split(/\s+/);
  if (!tokens.length || tokens.length > 4) return false;
  const values: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)(?:px)?$/.exec(token);
    if (!match) return false;
    values.push(Number(match[1]));
  }
  return expandRadii(values).every((item) => item >= 0 && Math.abs(item - radius) <= 0.5);
};

// A rounded source rectangle can paint its fill inside the padding box and an
// outer linear gradient stroke with border-image over a transparent layout
// border. Keep the schema border for layout, clip background to padding-box so
// the fill does not show under the stroke, and clip the square border image to
// the source outer rounded silhouette.
export const resolveOuterGradientBorderBackground = (
  node: OuterGradientBorderNode | null | undefined,
  index: ShapeIndex | null | undefined,
  style: Style | null | undefined,
  resolved: Style | null | undefined
): { style: Style } | null => {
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
  if (!entry || !('kind' in entry) || entry.kind !== 'outerGradientBorder') return null;
  const frame = entry.layer.ddsOriginFrame;
  if (
    !frame ||
    !finite(frame.x) ||
    !finite(frame.y) ||
    !finite(frame.width) ||
    !finite(frame.height) ||
    !close(node.rowDims?.left, frame.x) ||
    !close(node.rowDims?.top, frame.y) ||
    !close(node.rowDims?.width, frame.width) ||
    !close(node.rowDims?.height, frame.height) ||
    !close(css_pixels(style.width), frame.width) ||
    !close(css_pixels(style.height), frame.height) ||
    (style.boxSizing !== undefined && style.boxSizing !== 'border-box') ||
    !borderRadiusMatches(style.borderRadius, entry.radius) ||
    radiusLonghands.some((name) => style[name] !== undefined && !neutralValue(style[name]))
  )
    return null;
  const borderMatch = /^(\d+(?:\.\d+)?)px\s+solid\s+(.+)$/i.exec(String(style.border ?? '').trim());
  if (!borderMatch) return null;
  const borderColor = parseColor(borderMatch[2].trim());
  const thickness = Number(borderMatch[1]);
  if (
    !closeExact(thickness, entry.thickness) ||
    !borderColor ||
    borderColor[3] !== 0 ||
    !sameColor(style.backgroundColor, entry.fill)
  )
    return null;
  if (
    Object.keys(style).some(
      (name) => /^border/.test(name) && name !== 'border' && name !== 'borderRadius' && !neutralValue(style[name])
    ) ||
    (style.opacity !== undefined &&
      !(typeof style.opacity === 'number' && finite(style.opacity) && style.opacity >= 0 && style.opacity <= 1) &&
      style.opacity !== '1') ||
    (style.backgroundClip !== undefined && !oneOf(['border-box', 'padding-box'], style.backgroundClip)) ||
    [
      'background',
      'backgroundImage',
      'backgroundSize',
      'backgroundPosition',
      'backgroundRepeat',
      'backgroundBlendMode',
      'backgroundAttachment',
      'backgroundOrigin',
      'boxShadow',
      'outline',
      'outlineOffset',
      'transform',
      'transformOrigin',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'clip',
      'mixBlendMode',
      'isolation',
      'overflow',
      'overflowX',
      'overflowY',
      'borderImage',
      'borderImageSource',
      'borderImageSlice',
      'borderImageWidth',
      'borderImageOutset',
      'borderImageRepeat',
    ].some((name) => style[name] !== undefined && !neutralValue(style[name]))
  )
    return null;
  const padding = readBoxLengths(style, 'padding');
  if (!padding || !padding.every((value) => value === 0)) return null;
  const clipRadius = entry.radius > 0 ? entry.radius + entry.thickness : 0;
  let clipChildren = clipRadius > 0;
  if (clipChildren) {
    const parentBox = node.rowDims as { left: number; top: number; width: number; height: number };
    const children = node.children === undefined ? [] : node.children;
    if (!Array.isArray(children)) return null;
    const stack: unknown[] = [...children];
    while (stack.length && clipChildren) {
      const raw = stack.pop();
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const child = raw as ChildNode;
      if (
        child.loopType ||
        child.condition ||
        Object.keys(child.styleObj || {}).length ||
        Object.keys(child.props?.styleObj || {}).length
      ) {
        clipChildren = false;
        break;
      }
      const box = child.rowDims;
      if (!box || !finite(box.left) || !finite(box.top) || !finite(box.width) || !finite(box.height)) {
        clipChildren = false;
        break;
      }
      const left = parentBox.left;
      const top = parentBox.top;
      const right = left + parentBox.width;
      const bottom = top + parentBox.height;
      const rightEdge = box.left + box.width;
      const bottomEdge = box.top + box.height;
      if (
        !inRoundedRect(box.left, box.top, left, top, right, bottom, clipRadius) ||
        !inRoundedRect(rightEdge, box.top, left, top, right, bottom, clipRadius) ||
        !inRoundedRect(box.left, bottomEdge, left, top, right, bottom, clipRadius) ||
        !inRoundedRect(rightEdge, bottomEdge, left, top, right, bottom, clipRadius)
      ) {
        clipChildren = false;
        break;
      }
      if (child.children !== undefined) {
        if (!Array.isArray(child.children)) return null;
        stack.push(...child.children);
      }
    }
  }
  const nextStyle = { ...resolved };
  nextStyle.backgroundClip = 'padding-box';
  nextStyle.borderImage = `${entry.stroke} 1`;
  if (clipChildren) nextStyle.clipPath = `inset(0 round ${clipRadius}px)`;
  return { style: nextStyle };
};
