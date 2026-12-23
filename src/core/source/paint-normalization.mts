import {
  compileVectorFill as fill_css,
  supportsVectorEffect as supported_effect,
} from '../conversion/rules/paint/vector-fill.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import { isStraightCornerSquare as is_straight_corner_square } from './curve-shapes.mts';
import { isRectangle as is_rectangle, type RectangleSource } from './rectangle.mts';
import { type EffectRecord, enabledSourceEffects as enabled, type SourceFrame } from './shape-facts.mts';

export interface SourcePaint extends EffectRecord {
  fillType?: unknown;
  opacity?: number;
  blurRadius?: unknown;
  spread?: unknown;
  offsetX?: unknown;
  offsetY?: unknown;
  gradient?: {
    type?: unknown;
    gradientType?: unknown;
    from?: { x?: number; y?: number };
    to?: { x?: number; y?: number };
    colorStops?: { color?: SourcePaint['color']; position?: unknown }[];
  };
}
export interface PaintLayer extends RectangleSource {
  id?: unknown;
  parentID?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  clippingMaskMode?: unknown;
  shouldBreakMaskChain?: unknown;
  isVisible?: unknown;
  exportable?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  borderOptions?: { dashPattern?: { length?: unknown } };
  fills?: SourcePaint[];
  borders?: SourcePaint[];
  shadow?: SourcePaint[];
  points?: Parameters<typeof is_straight_corner_square>[0]['points'];
  layers?: unknown;
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
}
const rotations: readonly unknown[] = [undefined, 0, 180, -180];
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const solidTypes: readonly unknown[] = ['color', undefined];
const solidFillTypes: readonly unknown[] = [0, undefined];
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;

// Normalize only transforms that cannot change a uniform, symmetric rectangle.
export const normalizeSymmetricRectangle = (layer: PaintLayer | null | undefined) => {
  // Sketch exports can contain numerical noise instead of an exact zero angle.
  // Normalize only verified rectangles, without mutating the captured layer data.
  if (
    layer &&
    finite(layer.rotation) &&
    layer.rotation !== 0 &&
    Math.abs(layer.rotation) <= 0.00001 &&
    is_rectangle(layer) &&
    !layer.hasClippingMask &&
    !layer.blur?.isEnabled
  ) {
    layer = { ...layer, rotation: 0 };
  }
  if (
    !layer ||
    (!layer.rotation && !layer.isFlippedHorizontal && !layer.isFlippedVertical) ||
    !is_rectangle(layer) ||
    !rotations.includes(layer.rotation) ||
    layer.hasClippingMask ||
    layer.blur?.isEnabled ||
    enabled(layer.shadow).length ||
    layer.borderOptions?.dashPattern?.length ||
    layer.shouldBreakMaskChain
  )
    return layer;
  const fills = enabled(layer.fills);
  const borders = enabled(layer.borders);
  const radii = layer.radius === undefined ? [0] : Array.isArray(layer.radius) ? layer.radius : [layer.radius];
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  const verticalGradient =
    fills.length === 1 &&
    fills[0]?.type === 'gradient' &&
    !layer.rotation &&
    layer.isFlippedHorizontal &&
    !layer.isFlippedVertical &&
    fills[0].gradient?.from?.x === fills[0].gradient?.to?.x &&
    Boolean(fill_css(fills[0], frame));
  if (
    fills.length !== 1 ||
    (fills[0]?.type !== 'color' && !verticalGradient) ||
    borders.length > 1 ||
    borders.some((border) => border?.type !== 'color' || !insidePositions.includes(border.position)) ||
    !radii.length ||
    radii.length > 4 ||
    !radii.every((r) => finite(r) && r >= 0 && r === radii[0]) ||
    layer.points?.some((point) => (point.cornerRadius ?? 0) !== radii[0]) ||
    !frame ||
    !exported ||
    !frameKeys.every(
      (key) => finite(frame[key]) && finite(exported[key]) && Math.abs(frame[key] - exported[key]) <= 1e-6
    )
  )
    return layer;
  return { ...layer, rotation: 0, isFlippedHorizontal: false, isFlippedVertical: false };
};

// An opaque fill and an identical inside stroke form one paint before layer opacity.
// Collapsing them avoids double alpha at the edge and leaves child content opaque.
export const normalizeUniformBorder = (layer: PaintLayer | null | undefined, style: Record<string, unknown>) => {
  if (
    !layer ||
    !is_rectangle(layer) ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.blur?.isEnabled ||
    enabled(layer.shadow).length ||
    layer.borderOptions?.dashPattern?.length ||
    effectKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    enabled(layer.fills).length !== 1 ||
    enabled(layer.borders).length !== 1 ||
    (style.border && style.border !== 'none') ||
    (style.boxShadow && style.boxShadow !== 'none')
  )
    return layer;
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  if (
    !frame ||
    !exported ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    frameKeys.some(
      (key) => !finite(frame[key]) || !finite(exported[key]) || Math.abs(frame[key] - exported[key]) > 1e-6
    )
  )
    return layer;
  const border = enabled(layer.borders)[0];
  if (
    !insidePositions.includes(border.position) ||
    !finite(border.thickness) ||
    border.thickness <= 0 ||
    border.thickness * 2 >= Math.min(frame.width, frame.height)
  )
    return layer;
  const solid = (paint: SourcePaint) => {
    if (!supported_effect(paint) || (paint.opacity ?? 1) !== 1 || !fill_css(paint, frame)) return null;
    const colors =
      paint.type === 'color' || paint.fillType === 0
        ? [paint.color]
        : paint.gradient?.colorStops?.map((stop) => stop.color);
    return colors?.length && colors.every((color) => color?.a === 1 && color_css(color) === color_css(colors[0]))
      ? colors[0]
      : null;
  };
  const color = solid(enabled(layer.fills)[0]);
  const stroke = solid(border);
  if (!color || !stroke || color_css(color) !== color_css(stroke)) return layer;
  return { ...layer, fills: [{ type: 'color', color }], borders: [] };
};

// A proven straight-corner square is a rectangle: keep the existing rectangle paint
// gates (fill, radius, border, effect) instead of adding a parallel converter. Only a
// single opaque solid fill without any edge or effect belongs to this rule.
export const normalizeStraightRectangle = (layer: PaintLayer | null | undefined) =>
  layer &&
  layer.ddsType === undefined &&
  layer.radius === undefined &&
  !layer.hasClippingMask &&
  enabled(layer.fills).length === 1 &&
  solidTypes.includes(enabled(layer.fills)[0]?.type) &&
  solidFillTypes.includes(enabled(layer.fills)[0]?.fillType) &&
  enabled(layer.fills)[0]?.color?.a === 1 &&
  (enabled(layer.fills)[0]?.opacity ?? 1) === 1 &&
  !enabled(layer.borders).length &&
  !enabled(layer.shadow).length &&
  !layer.blur?.isEnabled &&
  is_straight_corner_square(layer)
    ? { ...layer, ddsType: 'rectangle', points: undefined, straightCornerRectangle: true }
    : layer;
