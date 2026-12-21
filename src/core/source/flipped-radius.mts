import { supportsVectorEffect } from '../conversion/rules/paint/vector-fill.mts';
import { colorCss, isFiniteNumber } from '../style/css-values.mts';
import type { SourceEffectView, SourceFrame } from './shape-facts.mts';
import { enabledSourceEffects, hasNoSourceEffects, validSourceFrame } from './shape-facts.mts';

interface RadiusLayer extends SourceEffectView {
  type?: unknown;
  visible?: unknown;
  clipped?: unknown;
  radius?: unknown;
  fills?: unknown;
  fill?: { class?: unknown; opacity?: unknown; color?: PsColor | null } | null;
  strokeStyle?: { strokeEnabled?: unknown } | null;
  path?: { pathComponents?: unknown } | null;
  _orgBounds?: PsBounds | null;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  layerOriginFrame?: unknown;
}
interface PsColor {
  red?: unknown;
  green?: unknown;
  blue?: unknown;
}
interface PsBounds {
  top?: unknown;
  left?: unknown;
  bottom?: unknown;
  right?: unknown;
}
interface PsAnchor {
  x: number;
  y: number;
}
type Radii = [number, number, number, number];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
// PS path anchors round to hundredths around rounded-rect bounds in captured
// documents; this is coordinate drift proof tolerance, not a visual allowance.
const PATH_TOLERANCE = 0.05;
const near = (value: unknown, target: number): value is number =>
  isFiniteNumber(value) && Math.abs(value - target) <= PATH_TOLERANCE;

const compilePsPathRadius = (layer: RadiusLayer) => {
  if (
    layer.type !== 'shapeLayer' ||
    layer.visible === false ||
    layer.isVisible === false ||
    layer.clipped === true ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.hasClippingMask ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    (layer.strokeStyle?.strokeEnabled !== undefined && layer.strokeStyle.strokeEnabled !== false)
  )
    return null;
  const fill = layer.fill;
  if (!isRecord(fill) || fill.class !== 'solidColorLayer' || !isRecord(fill.color)) return null;
  if (fill.opacity !== undefined && fill.opacity !== 100) return null;
  const color = colorCss({ r: fill.color.red, g: fill.color.green, b: fill.color.blue, a: 1 });
  if (!color) return null;
  const bounds = layer._orgBounds;
  if (!isRecord(bounds)) return null;
  const { top, left, right, bottom } = bounds as PsBounds;
  if (
    !isFiniteNumber(top) ||
    !isFiniteNumber(left) ||
    !isFiniteNumber(right) ||
    !isFiniteNumber(bottom) ||
    right <= left ||
    bottom <= top
  )
    return null;
  const frame: SourceFrame = { x: left, y: top, width: right - left, height: bottom - top };
  const path = layer.path;
  if (!isRecord(path) || !Array.isArray(path.pathComponents) || path.pathComponents.length !== 1) return null;
  const component = path.pathComponents[0];
  if (!isRecord(component) || component.shapeOperation !== 'add' || !isRecord(component.origin)) return null;
  const origin = component.origin;
  if (
    origin.type !== 'roundedRect' ||
    !Array.isArray(origin.radii) ||
    origin.radii.length !== 4 ||
    !origin.radii.every((radius) => isFiniteNumber(radius) && radius >= 0) ||
    !isRecord(origin.bounds)
  )
    return null;
  const pathBounds = origin.bounds;
  if (
    !near(pathBounds.left, left) ||
    !near(pathBounds.top, top) ||
    !near(pathBounds.right, right) ||
    !near(pathBounds.bottom, bottom)
  )
    return null;
  if (!Array.isArray(component.subpathListKey) || component.subpathListKey.length !== 1) return null;
  const subpath = component.subpathListKey[0];
  if (!isRecord(subpath) || subpath.closedSubpath !== true || !Array.isArray(subpath.points)) return null;
  if (subpath.points.length < 4 || subpath.points.length > 8) return null;
  const anchors: PsAnchor[] = [];
  for (const point of subpath.points) {
    if (!isRecord(point) || !isRecord(point.anchor)) return null;
    const { x, y } = point.anchor;
    if (!isFiniteNumber(x) || !isFiniteNumber(y)) return null;
    anchors.push({ x, y });
  }
  const onTop = anchors.filter((point) => near(point.y, top));
  const onBottom = anchors.filter((point) => near(point.y, bottom));
  const onLeft = anchors.filter((point) => near(point.x, left));
  const onRight = anchors.filter((point) => near(point.x, right));
  if (
    !onTop.length ||
    !onBottom.length ||
    !onLeft.length ||
    !onRight.length ||
    anchors.some(
      (point) => !near(point.x, left) && !near(point.x, right) && !near(point.y, top) && !near(point.y, bottom)
    )
  )
    return null;
  const radiusValue = (value: number) => (value < 0 && value >= -PATH_TOLERANCE ? 0 : value);
  const topLeft = [
    radiusValue(Math.min(...onTop.map((point) => point.x)) - left),
    radiusValue(Math.min(...onLeft.map((point) => point.y)) - top),
  ];
  const topRight = [
    radiusValue(right - Math.max(...onTop.map((point) => point.x))),
    radiusValue(Math.min(...onRight.map((point) => point.y)) - top),
  ];
  const bottomRight = [
    radiusValue(bottom - Math.max(...onRight.map((point) => point.y))),
    radiusValue(right - Math.max(...onBottom.map((point) => point.x))),
  ];
  const bottomLeft = [
    radiusValue(bottom - Math.max(...onLeft.map((point) => point.y))),
    radiusValue(Math.min(...onBottom.map((point) => point.x)) - left),
  ];
  const corners: [number[], number[], number[], number[]] = [topLeft, topRight, bottomRight, bottomLeft];
  if (
    corners.some(
      ([a, b]) => !isFiniteNumber(a) || !isFiniteNumber(b) || a < 0 || b < 0 || Math.abs(a - b) > PATH_TOLERANCE
    )
  )
    return null;
  const raw = origin.radii as number[];
  // Photoshop stores roundedRect radii as [TR, BR, BL, TL]; the path anchors
  // independently prove which corners carry each radius before any CSS reorder.
  const css: Radii = [raw[3], raw[0], raw[1], raw[2]];
  if (corners.some(([a, b], index) => Math.abs((a + b) / 2 - css[index]) > PATH_TOLERANCE)) return null;
  if (anchors.length !== 4 + css.filter((radius) => radius > 0).length) return null;
  if (css.every((radius, index) => radius === raw[index])) return null;
  const radii: Radii = [raw[0], raw[1], raw[2], raw[3]];
  return { frame, radii, flipped: css, color };
};

export const compileFlippedRadius = (layer: RadiusLayer, isRectangle: (layer: RadiusLayer) => boolean) => {
  if (layer.type === 'shapeLayer') return compilePsPathRadius(layer);
  if (
    !isRectangle(layer) ||
    !hasNoSourceEffects(layer) ||
    !(layer.isFlippedHorizontal || layer.isFlippedVertical) ||
    !validSourceFrame(layer.layerOriginFrame)
  )
    return null;
  const fills = enabledSourceEffects(layer.fills);
  const radii: unknown[] = Array.isArray(layer.radius) ? layer.radius : [layer.radius];
  if (
    fills.length !== 1 ||
    fills[0].type !== 'color' ||
    !supportsVectorEffect(fills[0]) ||
    !radii.length ||
    radii.length > 4 ||
    !radii.every((r): r is number => isFiniteNumber(r) && r >= 0)
  )
    return null;
  const [a, b = a, c = a, d = b] = radii;
  let flipped: Radii = [a, b, c, d];
  if (layer.isFlippedHorizontal) flipped = [flipped[1], flipped[0], flipped[3], flipped[2]];
  if (layer.isFlippedVertical) flipped = [flipped[3], flipped[2], flipped[1], flipped[0]];
  return {
    frame: layer.layerOriginFrame as SourceFrame,
    radii: [a, b, c, d] as Radii,
    flipped,
    color: colorCss(fills[0].color, fills[0].opacity as number | undefined),
  };
};
