import { isFiniteNumber as finite, roundCssLength as rounded_length } from '../../style/css-values.mts';
import { readEffectColor as effect_color } from './layer-effects.mts';

interface Point {
  x: number;
  y: number;
}
interface Subpath {
  closedSubpath?: unknown;
  points?: ({ anchor?: Point } | null)[];
}
interface NotchLayer {
  type?: unknown;
  isVisible?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  layers?: unknown;
  layerEffects?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  fill?: { class?: unknown; color?: Parameters<typeof effect_color>[0] };
  blendOptions?: { fillOpacity?: { value?: number } };
  strokeStyle?: {
    strokeEnabled?: unknown;
    fillEnabled?: unknown;
    strokeStyleLineAlignment?: unknown;
    strokeStyleOpacity?: { value?: unknown };
    strokeStyleBlendMode?: unknown;
    strokeStyleLineWidth?: unknown;
    strokeStyleContent?: { color?: Parameters<typeof effect_color>[0] };
  };
  ddsImages?: { orgUrl?: unknown };
  path?: { pathComponents?: unknown };
}

const solid_rgba = (color: Parameters<typeof effect_color>[0], opacity: unknown) => {
  const channels = effect_color(color);
  return channels && finite(opacity) && opacity > 0 && opacity <= 1
    ? `rgba(${channels[0]},${channels[1]},${channels[2]},${rounded_length(opacity)})`
    : null;
};

// Map info cards export as one bitmap: an inside-stroked rectangle path plus a square
// rotated 45° added under its bottom edge, which PS unions into a card with a centre
// pointer. A fixed-size slice stretches that pointer with the content, so the proven
// silhouette becomes CSS. Only the silhouette is converted: the 2px chamfers of the
// source octagon become square corners (sub-pixel at the 1px stroke).
export const compileNotchCard = (layer: NotchLayer) => {
  if (
    !layer ||
    layer.type !== 'shapeLayer' ||
    layer.isVisible === false ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.hasClippingMask === true ||
    (Array.isArray(layer.layers) && layer.layers.length) ||
    layer.layerEffects ||
    layer.blur?.isEnabled ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0)
  )
    return null;
  const fill = layer.fill,
    stroke = layer.strokeStyle;
  if (
    fill?.class !== 'solidColorLayer' ||
    !stroke ||
    typeof stroke !== 'object' ||
    stroke.strokeEnabled !== true ||
    stroke.fillEnabled !== true ||
    stroke.strokeStyleLineAlignment !== 'strokeStyleAlignInside' ||
    (stroke.strokeStyleOpacity?.value ?? 100) !== 100 ||
    (stroke.strokeStyleBlendMode ?? 'normal') !== 'normal'
  )
    return null;
  const width = stroke.strokeStyleLineWidth;
  const fillAlpha = (layer.blendOptions?.fillOpacity?.value ?? 100) / 100;
  const fillPaint = solid_rgba(fill.color, fillAlpha);
  const strokePaint = solid_rgba(stroke.strokeStyleContent?.color, 1);
  const image = typeof layer.ddsImages?.orgUrl === 'string' ? layer.ddsImages.orgUrl : null;
  if (!finite(width) || width <= 0 || width > 8 || !fillPaint || !strokePaint || !image) return null;
  const components = layer.path?.pathComponents;
  if (!Array.isArray(components) || components.length !== 2) return null;
  const shapes: (Subpath | null | undefined)[] = [];
  for (const component of components) {
    if (
      component?.shapeOperation !== 'add' ||
      !Array.isArray(component.subpathListKey) ||
      component.subpathListKey.length !== 1
    )
      return null;
    shapes.push(component.subpathListKey[0]);
  }
  const anchors = (subpath: Subpath | null | undefined) => {
    if (subpath?.closedSubpath !== true || !Array.isArray(subpath.points)) return null;
    const points = subpath.points.map((point) => point?.anchor);
    return points.every((anchor): anchor is Point => Boolean(anchor && finite(anchor.x) && finite(anchor.y)))
      ? points
      : null;
  };
  const shapesBySize = shapes.map(anchors);
  const body = shapesBySize.find((points) => points?.length === 8);
  const pointer = shapesBySize.find((points) => points?.length === 4);
  if (!body || !pointer || shapesBySize.some((points) => !points)) return null;
  const box = {
    minX: Math.min(...body.map((p) => p.x)),
    maxX: Math.max(...body.map((p) => p.x)),
    minY: Math.min(...body.map((p) => p.y)),
    maxY: Math.max(...body.map((p) => p.y)),
  };
  const close = (left: number, right: number) => Math.abs(left - right) <= 0.5;
  const onEdge = (point: Point) =>
    close(point.x, box.minX) || close(point.x, box.maxX) || close(point.y, box.minY) || close(point.y, box.maxY);
  // Axis-aligned octagon: every anchor sits on the box edge, every side is straight or 45°.
  if (
    !body.every(onEdge) ||
    !body.every((point, index) => {
      const next = body[(index + 1) % body.length];
      const dx = Math.abs(next.x - point.x),
        dy = Math.abs(next.y - point.y);
      return dx < 1e-6 || dy < 1e-6 || Math.abs(dx - dy) < 0.02;
    })
  )
    return null;
  // The pointer is a 45° square whose lower half protrudes under the body and is centred on it.
  const pointerBox = {
    minX: Math.min(...pointer.map((p) => p.x)),
    maxX: Math.max(...pointer.map((p) => p.x)),
    minY: Math.min(...pointer.map((p) => p.y)),
    maxY: Math.max(...pointer.map((p) => p.y)),
  };
  const half = (pointerBox.maxX - pointerBox.minX) / 2;
  if (
    !(half > 1) ||
    !close(half, (pointerBox.maxY - pointerBox.minY) / 2) ||
    !close((pointerBox.minX + pointerBox.maxX) / 2, (box.minX + box.maxX) / 2) ||
    !(pointerBox.minY < box.maxY - 1 && pointerBox.maxY > box.maxY + 1)
  )
    return null;
  const centreX = (pointerBox.minX + pointerBox.maxX) / 2,
    centreY = (pointerBox.minY + pointerBox.maxY) / 2;
  const corners = [
    [centreX, pointerBox.minY],
    [pointerBox.maxX, centreY],
    [centreX, pointerBox.maxY],
    [pointerBox.minX, centreY],
  ];
  if (!pointer.every((point) => corners.some((corner) => close(point.x, corner[0]) && close(point.y, corner[1]))))
    return null;
  // A 45° square cut by the bottom edge protrudes exactly as deep as it is wide there.
  const depth = pointerBox.maxY - box.maxY;
  if (!(depth > 1) || depth > (box.maxY - box.minY) / 2) return null;
  return {
    stroke: strokePaint,
    fill: fillPaint,
    border: rounded_length(width),
    image,
    box: { width: rounded_length(box.maxX - box.minX), height: rounded_length(pointerBox.maxY - box.minY) },
    body: rounded_length(box.maxY - box.minY),
    signature: [
      fillPaint,
      strokePaint,
      width,
      image,
      box.maxX - box.minX,
      box.maxY - box.minY,
      rounded_length(depth),
    ].join('|'),
  };
};
