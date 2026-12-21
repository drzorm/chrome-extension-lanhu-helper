import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
interface CircleBorderNode {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  rowDims?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
  props?: { styleObj?: unknown };
  children?: unknown;
}
interface CircleBorderChild {
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown; style?: Style };
  style?: Style;
  rowDims?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
}

const close = (left: unknown, right: unknown, tolerance = 0.5) =>
  finite(left) && finite(right) && Math.abs(left - right) <= tolerance;
const oneOf = (values: readonly unknown[], value: unknown) => values.includes(value);
const closeExact = (left: unknown, right: unknown) => finite(left) && finite(right) && Math.abs(left - right) <= 1e-6;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const neutralValue = (value: unknown) => neutral.has(value) || ['none', ''].includes(String(value ?? '').trim());
const neutralBorder = new Set<unknown>([undefined, null, '', 'none', 0, '0', '0px']);
const radiusLonghands = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;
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
const circularRadius = (value: unknown, size: number) => {
  if (typeof value === 'number') return finite(value) && Math.abs(value - size / 2) <= 0.5;
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (/^50(?:\.0+)?%$/.test(text)) return true;
  const px = /^(\d+(?:\.\d+)?)(?:px)?$/.exec(text);
  return Boolean(px && Math.abs(Number(px[1]) - size / 2) <= 0.5);
};
const boxOffset = (value: unknown, expected: number) => close(readSignedPixelLength(value), expected);

// A proven border-only ellipse can be painted with an inset box-shadow so the
// fractional source stroke keeps its width in CSS layout (border-width is
// truncated to whole CSS pixels by Chrome). The schema coordinates are relative
// to the border box, so removing the layout border keeps children at the source
// positions; gate every child box/margin/offset to prove that relationship.
export const resolveCircleBorderShadow = (
  node: CircleBorderNode | null | undefined,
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
  if (!entry || !('kind' in entry) || entry.kind !== 'circleBorder') return null;
  const borderMatch = /^(\d+(?:\.\d+)?)px\s+solid\s+(.+)$/i.exec(String(style.border ?? '').trim());
  if (!borderMatch) return null;
  const thickness = Number(borderMatch[1]);
  if (!closeExact(thickness, entry.thickness) || !sameColor(borderMatch[2].trim(), entry.color)) return null;
  const frame = entry.layer.ddsOriginFrame;
  if (
    !frame ||
    !finite(frame.x) ||
    !finite(frame.y) ||
    !finite(frame.width) ||
    !finite(frame.height) ||
    Math.abs(frame.width - frame.height) > 1e-6 ||
    close(css_pixels(style.width), frame.width) === false ||
    close(css_pixels(style.height), frame.height) === false ||
    !circularRadius(style.borderRadius, frame.width)
  )
    return null;
  if (
    (style.boxSizing !== undefined && style.boxSizing !== 'border-box') ||
    radiusLonghands.some((name) => style[name] !== undefined && !neutralBorder.has(style[name])) ||
    Object.keys(style).some(
      (name) => /^border/.test(name) && name !== 'border' && name !== 'borderRadius' && !neutralBorder.has(style[name])
    ) ||
    (style.opacity !== undefined &&
      !(typeof style.opacity === 'number' && finite(style.opacity) && style.opacity >= 0 && style.opacity <= 1) &&
      style.opacity !== '1') ||
    [
      'background',
      'backgroundColor',
      'backgroundImage',
      'backgroundSize',
      'backgroundPosition',
      'backgroundRepeat',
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
    ].some((name) => style[name] !== undefined && !neutralValue(style[name]))
  )
    return null;
  const padding = readBoxLengths(style, 'padding');
  if (!padding || !padding.every((value) => value === 0)) return null;
  const parentBox = node.rowDims;
  if (
    !parentBox ||
    !close(parentBox.left, frame.x) ||
    !close(parentBox.top, frame.y) ||
    !close(parentBox.width, frame.width) ||
    !close(parentBox.height, frame.height)
  )
    return null;
  let flowChildren = 0;
  const children = node.children === undefined ? [] : node.children;
  if (!Array.isArray(children)) return null;
  for (const raw of children) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const child = raw as CircleBorderChild;
    if (
      child.loopType ||
      child.condition ||
      Object.keys(child.styleObj || {}).length ||
      Object.keys(child.props?.styleObj || {}).length
    )
      return null;
    const childStyle = child.props?.style ?? child.style;
    const childBox = child.rowDims;
    if (
      !childStyle ||
      !childBox ||
      !finite(childBox.left) ||
      !finite(childBox.top) ||
      !finite(childBox.width) ||
      !finite(childBox.height) ||
      !finite(parentBox.left) ||
      !finite(parentBox.top)
    )
      return null;
    const deltaLeft = childBox.left - parentBox.left;
    const deltaTop = childBox.top - parentBox.top;
    const margin = readBoxLengths(childStyle, 'margin');
    if (!margin || margin.some((value) => value === null)) return null;
    const margins = margin as number[];
    if (childStyle.position === 'absolute') {
      if (
        !boxOffset(childStyle.left, deltaLeft - margins[3]) ||
        !boxOffset(childStyle.top, deltaTop - margins[0]) ||
        !neutralValue(childStyle.right) ||
        !neutralValue(childStyle.bottom)
      )
        return null;
      continue;
    }
    if (childStyle.position !== undefined && childStyle.position !== 'static') return null;
    flowChildren += 1;
    if (
      flowChildren > 1 ||
      !close(css_pixels(childStyle.width), childBox.width) ||
      !close(css_pixels(childStyle.height), childBox.height) ||
      !close(margins[3], deltaLeft) ||
      !close(margins[0], deltaTop) ||
      childStyle.order ||
      childStyle.flexGrow ||
      childStyle.flexShrink
    )
      return null;
  }
  if (
    (style.display !== undefined && style.display !== 'flex') ||
    !oneOf(['row', 'column', undefined], style.flexDirection) ||
    !oneOf(['nowrap', undefined], style.flexWrap) ||
    !oneOf(['normal', 'start', 'flex-start', undefined], style.justifyContent) ||
    !oneOf(['normal', 'stretch', 'start', 'flex-start', undefined], style.alignItems) ||
    (style.gap !== undefined && style.gap !== 0 && style.gap !== '0px') ||
    (style.rowGap !== undefined && style.rowGap !== 0 && style.rowGap !== '0px') ||
    (style.columnGap !== undefined && style.columnGap !== 0 && style.columnGap !== '0px')
  )
    return null;
  const nextStyle = { ...resolved };
  delete nextStyle.border;
  nextStyle.boxShadow = `inset 0 0 0 ${entry.thickness}px ${entry.color}`;
  nextStyle.boxSizing = 'border-box';
  return { style: nextStyle };
};
