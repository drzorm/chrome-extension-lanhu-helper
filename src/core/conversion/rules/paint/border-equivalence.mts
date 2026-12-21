import type { SourcePaint } from '../../../source/paint-normalization.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import { compileVectorFill as fill_css, supportsVectorEffect as supported_effect } from './vector-fill.mts';

const inside: readonly unknown[] = ['inside', '内边框', '内部'];
const outside: readonly unknown[] = ['outside', '外边框', '外部'];
const center: readonly unknown[] = ['center', '中心边框'];
const uniformSolidBorder = /^(\d+(?:\.\d+)?)px\s+solid\s+(\S.*)$/i;
const otherPaintKeys = [
  'background',
  'backgroundColor',
  'backgroundImage',
  'boxShadow',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
];
const boxLength = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const match = /^(\d+(?:\.\d+)?)(?:px)?$/.exec(value.trim());
  return match ? Number(match[1]) : null;
};

// A uniform border whose two opposite strokes meet inside the same axis paints
// the whole box. A border-box cannot be smaller than its borders (a 1px box
// with 1px top/bottom borders renders 2px and grows the flow), so the only
// faithful paint is a background fill of the proven source box. Both axes must
// be fixed and still equal the design box; any other paint in the same layer
// keeps CSS painting order significant and is left untouched.
interface CoverBox {
  width?: unknown;
  height?: unknown;
}
export const collapseCoveredBorderPaint = (style: Record<string, unknown>, bounds: CoverBox | undefined) => {
  if (!bounds || style.boxSizing !== 'border-box' || typeof style.border !== 'string') return false;
  if (otherPaintKeys.some((key) => Object.hasOwn(style, key))) return false;
  const match = uniformSolidBorder.exec(style.border.trim());
  if (!match) return false;
  const thickness = Number(match[1]);
  const width = boxLength(style.width),
    height = boxLength(style.height),
    frameWidth = boxLength(bounds.width),
    frameHeight = boxLength(bounds.height);
  if (!(thickness > 0) || width === null || height === null || frameWidth === null || frameHeight === null)
    return false;
  if (!(width > 0) || !(height > 0)) return false;
  if (Math.abs(width - frameWidth) > 1e-6 || Math.abs(height - frameHeight) > 1e-6) return false;
  if (thickness * 2 < Math.min(width, height)) return false;
  style.backgroundColor = match[2].trim();
  delete style.border;
  return true;
};

const ddsDashedBorder =
  /^(\d+(?:\.\d+)?(?:px|em|rem|pt)|0)\s+(\d+(?:\.\d+)?)\s+(#[\da-f]{3,8}|rgba?\([\d.,%\s]+\)|transparent|currentColor)$/i;
const thinPaintKeys = [
  'background',
  'backgroundColor',
  'backgroundImage',
  'boxShadow',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'outline',
];

// A 1px-thick box whose only paint is a DDS dashed border cannot use CSS
// `border: 1px dashed`: a border-box must be at least top+bottom (2px), which
// grows the flow and shifts siblings. Draw the same dash/gap pattern as a
// non-layout background instead. Only the raw DDS "1px N color" shorthand is
// transformed; ordinary dashed borders keep their existing CSS behavior.
export const collapseDashedThinBorderPaint = (style: Record<string, unknown>) => {
  if (typeof style.border !== 'string') return false;
  if (style.boxSizing !== undefined && style.boxSizing !== 'border-box') return false;
  if (thinPaintKeys.some((key) => Object.hasOwn(style, key))) return false;
  if (
    style.borderRadius !== undefined &&
    !['0', '0px', 0].includes(style.borderRadius as string | number) &&
    !/^(?:0(?:px)?\s*){1,4}$/.test(String(style.borderRadius).trim())
  )
    return false;
  const match = ddsDashedBorder.exec(style.border.trim());
  if (!match) return false;
  const thickness = boxLength(match[1]);
  const dash = Number(match[2]);
  const width = boxLength(style.width),
    height = boxLength(style.height);
  if (
    thickness === null ||
    thickness <= 0 ||
    width === null ||
    height === null ||
    width <= 0 ||
    height <= 0 ||
    !finite(dash) ||
    dash <= 0
  )
    return false;
  const horizontal = height <= thickness && width > thickness;
  const vertical = width <= thickness && height > thickness;
  if (!horizontal && !vertical) return false;
  const color = match[3].trim();
  const angle = horizontal ? '90deg' : '180deg';
  style.background = `repeating-linear-gradient(${angle}, ${color} 0 ${dash}px, transparent ${dash}px ${dash * 2}px)`;
  delete style.border;
  return true;
};

export const sameBorderPaint = (left: SourcePaint, right: SourcePaint, frame?: Parameters<typeof fill_css>[1]) => {
  if (
    !supported_effect(left) ||
    !supported_effect(right) ||
    left.type !== right.type ||
    !finite(left.thickness) ||
    left.thickness !== right.thickness
  )
    return false;
  const position = (value: unknown) =>
    inside.includes(value) ? 'inside' : outside.includes(value) ? 'outside' : center.includes(value) ? 'center' : value;
  const paint = fill_css(left, frame);
  return Boolean(paint) && paint === fill_css(right, frame) && position(left.position) === position(right.position);
};
