import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import { enabledSourceEffects as enabled, type SourceFrame } from './shape-facts.mts';

type Color = Parameters<typeof color_css>[0];
interface IconPoint {
  x?: unknown;
  y?: unknown;
}
interface IconVertex {
  point?: IconPoint;
  curveFrom?: IconPoint;
  curveTo?: IconPoint;
  hasCurveFrom?: unknown;
  hasCurveTo?: unknown;
  cornerRadius?: unknown;
}
interface IconEffect {
  type?: unknown;
  fillType?: unknown;
  isEnabled?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  position?: unknown;
  thickness?: unknown;
  color?: Color;
}
interface IconLayer {
  id?: unknown;
  type?: unknown;
  ddsType?: unknown;
  isVisible?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  clippingMaskMode?: unknown;
  booleanOperation?: unknown;
  isClosed?: unknown;
  windingRule?: unknown;
  points?: unknown;
  radius?: unknown;
  fills?: unknown;
  borders?: unknown;
  shadow?: unknown;
  blur?: { isEnabled?: unknown };
  borderOptions?: { dashPattern?: unknown; lineCapStyle?: unknown; lineJoinStyle?: unknown };
  startMarkerType?: unknown;
  endMarkerType?: unknown;
  layerOriginFrame?: Partial<SourceFrame>;
  ddsOriginFrame?: Partial<SourceFrame>;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  layers?: unknown;
  parentID?: unknown;
}
type Children = ReadonlyMap<unknown, readonly IconLayer[]>;

export interface IconSvgEvidence {
  image: string;
  background: string;
  width: number;
  height: number;
  signature: string;
}

const frameKeys = ['x', 'y', 'width', 'height'] as const;
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const centeredPositions: readonly unknown[] = ['center', '中心边框'];
const round = (value: number) => Math.round(value * 1e6) / 1e6;
const number = (value: number) => {
  const rounded = round(value);
  return Object.is(rounded, -0) ? '0' : String(rounded);
};
const encodeSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
const validFrame = (value: unknown): value is SourceFrame => {
  const frame = value as Partial<SourceFrame> | null | undefined;
  return Boolean(
    frame && frameKeys.every((key) => finite(frame[key])) && (frame.width as number) > 0 && (frame.height as number) > 0
  );
};
const validShapeFrame = (value: unknown): value is SourceFrame => {
  const frame = value as Partial<SourceFrame> | null | undefined;
  return Boolean(
    frame &&
      frameKeys.every((key) => finite(frame[key])) &&
      (frame.width as number) >= 0 &&
      (frame.height as number) >= 0
  );
};
// Only upright, unclipped, effect-free layers are compiled. Rotation, flips,
// masks and blend/opacity modes change geometry or compositing without a local
// proof here, so those icons stay with their original bitmap.
const cleanLayer = (layer: IconLayer) => {
  if (
    layer.isVisible === false ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.blur?.isEnabled ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    enabled(layer.shadow).length ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0)
  )
    return false;
  const rotation = layer.rotation;
  return (
    rotation === undefined || rotation === null || (finite(rotation) && Math.abs((rotation as number) % 360) <= 1e-6)
  );
};
const childrenOf = (layer: IconLayer, childrenByParent: Children): IconLayer[] => {
  const declared = Array.isArray(layer.layers) ? (layer.layers as IconLayer[]) : [];
  const indexed = (layer.id !== undefined && layer.id !== null && childrenByParent.get(layer.id)) || [];
  return [...new Set([...declared, ...indexed])].filter((child) => child?.isVisible !== false);
};
const vertexPoint = (value: unknown): { x: number; y: number } | null =>
  value && finite((value as IconPoint).x) && finite((value as IconPoint).y)
    ? { x: (value as IconPoint).x as number, y: (value as IconPoint).y as number }
    : null;
const readPoints = (layer: IconLayer) => {
  if (!Array.isArray(layer.points) || layer.points.length < 2 || layer.points.length > 256) return null;
  const points: {
    point: { x: number; y: number };
    from: { x: number; y: number } | null;
    to: { x: number; y: number } | null;
    radius: number;
    curved: boolean;
  }[] = [];
  for (const raw of layer.points as IconVertex[]) {
    const point = vertexPoint(raw?.point);
    if (!point || point.x < -1e-6 || point.x > 1 + 1e-6 || point.y < -1e-6 || point.y > 1 + 1e-6) return null;
    const hasFrom = raw?.hasCurveFrom === true;
    const hasTo = raw?.hasCurveTo === true;
    const from = hasFrom ? vertexPoint(raw.curveFrom) : null;
    const to = hasTo ? vertexPoint(raw.curveTo) : null;
    if ((hasFrom && !from) || (hasTo && !to)) return null;
    const cornerRadius = raw?.cornerRadius ?? 0;
    if (!finite(cornerRadius) || cornerRadius < 0) return null;
    points.push({ point, from, to, radius: cornerRadius, curved: hasFrom || hasTo });
  }
  return points;
};
const roundedCorners = (points: { point: { x: number; y: number }; radius: number }[]) => {
  const count = points.length;
  const corners: {
    start: { x: number; y: number };
    end: { x: number; y: number };
    radius: number;
    sweep: number;
  }[] = [];
  for (let index = 0; index < count; index++) {
    const p = points[index];
    const previous = points[(index + count - 1) % count];
    const next = points[(index + 1) % count];
    const a = { x: previous.point.x - p.point.x, y: previous.point.y - p.point.y };
    const b = { x: next.point.x - p.point.x, y: next.point.y - p.point.y };
    const al = Math.hypot(a.x, a.y);
    const bl = Math.hypot(b.x, b.y);
    if (al < 1e-9 || bl < 1e-9) return null;
    const angle = Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / al / bl)));
    const tangent = Math.tan(angle / 2);
    const distance = p.radius && tangent > 1e-9 ? Math.min(p.radius / tangent, al / 2, bl / 2) : 0;
    const radius = distance * tangent;
    corners.push({
      start: { x: p.point.x + (a.x / al) * distance, y: p.point.y + (a.y / al) * distance },
      end: { x: p.point.x + (b.x / bl) * distance, y: p.point.y + (b.y / bl) * distance },
      radius,
      sweep: a.x * b.y - a.y * b.x < 0 ? 1 : 0,
    });
  }
  return corners;
};
const cornersPath = (
  corners: { start: { x: number; y: number }; end: { x: number; y: number }; radius: number; sweep: number }[]
) => {
  const position = (point: { x: number; y: number }) => `${number(point.x)} ${number(point.y)}`;
  return `${corners
    .map(
      (corner, index) =>
        `${index ? 'L' : 'M'} ${position(corner.start)} ` +
        (corner.radius > 1e-6
          ? `A ${number(corner.radius)} ${number(corner.radius)} 0 0 ${corner.sweep} ${position(corner.end)}`
          : `L ${position(corner.end)}`)
    )
    .join(' ')} Z`;
};
const curvedPath = (
  points: {
    point: { x: number; y: number };
    from: { x: number; y: number } | null;
    to: { x: number; y: number } | null;
    radius: number;
    curved: boolean;
  }[]
) => {
  if (points.some((point) => point.radius > 1e-9)) return null;
  const position = (point: { x: number; y: number }) => `${number(point.x)} ${number(point.y)}`;
  let path = `M ${position(points[0].point)}`;
  for (let i = 0; i < points.length; i++) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    if (current.curved || next.curved) {
      const first = current.from || current.point;
      const second = next.to || next.point;
      path += ` C ${position(first)} ${position(second)} ${position(next.point)}`;
    } else {
      path += ` L ${position(next.point)}`;
    }
  }
  return `${path} Z`;
};
const shapePaint = (layer: IconLayer) => {
  const fills = enabled(layer.fills as IconEffect[] | null | undefined);
  const borders = enabled(layer.borders as IconEffect[] | null | undefined);
  if (fills.length > 1 || borders.length > 1) return null;
  const solid = (effect: IconEffect) => {
    if (
      (effect.type !== 'color' && effect.fillType !== 0) ||
      (effect.blendMode !== undefined && effect.blendMode !== 0) ||
      (effect.opacity !== undefined && (!finite(effect.opacity) || effect.opacity < 0 || effect.opacity > 1))
    )
      return null;
    return color_css(effect.color, effect.opacity as number | undefined) || null;
  };
  let fill: string | null = null;
  if (fills.length === 1) {
    const fillEffect = fills[0];
    if (fillEffect.type !== 'color' && fillEffect.fillType !== 0) return null;
    if (
      (fillEffect.blendMode !== undefined && fillEffect.blendMode !== 0) ||
      (fillEffect.opacity !== undefined &&
        (!finite(fillEffect.opacity) || fillEffect.opacity < 0 || fillEffect.opacity > 1))
    )
      return null;
    const color = solid(fillEffect);
    if (!color) return null;
    const colorAlpha = fillEffect.color?.a;
    if (colorAlpha !== undefined && !finite(colorAlpha)) return null;
    const alpha = (fillEffect.opacity ?? 1) * (colorAlpha ?? 1);
    if (!finite(alpha) || alpha < 0 || alpha > 1) return null;
    if (alpha > 0) fill = color;
  }
  let border: { position: unknown; thickness: number; color: string } | null = null;
  if (borders.length === 1) {
    const borderEffect = borders[0];
    if (borderEffect.type !== 'color' && borderEffect.fillType !== 0) return null;
    if (!insidePositions.includes(borderEffect.position) && !centeredPositions.includes(borderEffect.position))
      return null;
    if (
      !finite(borderEffect.thickness) ||
      borderEffect.thickness <= 0 ||
      (borderEffect.blendMode !== undefined && borderEffect.blendMode !== 0) ||
      (borderEffect.opacity !== undefined &&
        (!finite(borderEffect.opacity) || borderEffect.opacity < 0 || borderEffect.opacity > 1))
    )
      return null;
    const color = solid(borderEffect);
    if (!color) return null;
    const colorAlpha = borderEffect.color?.a;
    if (colorAlpha !== undefined && !finite(colorAlpha)) return null;
    const alpha = (borderEffect.opacity ?? 1) * (colorAlpha ?? 1);
    if (!finite(alpha) || alpha < 0 || alpha > 1) return null;
    if (alpha > 0) border = { position: borderEffect.position, thickness: borderEffect.thickness, color };
  }
  if (fill && border) return null;
  if (
    layer.borderOptions?.dashPattern &&
    Array.isArray(layer.borderOptions.dashPattern) &&
    layer.borderOptions.dashPattern.length
  )
    return null;
  if (layer.borderOptions?.lineCapStyle && layer.borderOptions.lineCapStyle !== 0) return null;
  if (layer.borderOptions?.lineJoinStyle && layer.borderOptions.lineJoinStyle !== 0) return null;
  if (layer.startMarkerType || layer.endMarkerType) return null;
  return { fill, border };
};
const compileShape = (layer: IconLayer, root: SourceFrame, clipIndex: number): string | null => {
  if (!cleanLayer(layer) || layer.type !== 'shape') return null;
  if (Array.isArray(layer.layers) && layer.layers.length) return null;
  if (layer.booleanOperation !== undefined && layer.booleanOperation !== -1) return null;
  const paint = shapePaint(layer);
  if (!paint) return null;
  const frame = layer.layerOriginFrame;
  if (!validShapeFrame(frame)) return null;
  const points = readPoints(layer);
  if (!points) return null;
  const closed = layer.isClosed === true;
  if (!closed) return null;
  const curved = points.some((point) => point.curved);
  const mapped = points.map((point) => ({
    point: {
      x: frame.x - root.x + point.point.x * frame.width,
      y: frame.y - root.y + point.point.y * frame.height,
    },
    from: point.from
      ? {
          x: frame.x - root.x + point.from.x * frame.width,
          y: frame.y - root.y + point.from.y * frame.height,
        }
      : null,
    to: point.to
      ? {
          x: frame.x - root.x + point.to.x * frame.width,
          y: frame.y - root.y + point.to.y * frame.height,
        }
      : null,
    radius: point.radius,
    curved: point.curved,
  }));
  let path: string | null = null;
  if (curved) path = curvedPath(mapped);
  else {
    const corners = roundedCorners(mapped);
    path = corners && cornersPath(corners);
  }
  if (!path) return null;
  if (paint.fill) return `<path d="${path}" fill="${paint.fill}"/>`;
  const border = paint.border;
  if (!border) return '';
  if (insidePositions.includes(border.position)) {
    if (!closed || border.thickness * 2 >= Math.min(frame.width, frame.height)) return null;
    const id = `c${clipIndex}`;
    return `<defs><clipPath id="${id}"><path d="${path}"/></clipPath></defs><path d="${path}" fill="none" stroke="${border.color}" stroke-width="${number(border.thickness * 2)}" clip-path="url(#${id})"/>`;
  }
  if (!centeredPositions.includes(border.position)) return null;
  return `<path d="${path}" fill="none" stroke="${border.color}" stroke-width="${number(border.thickness)}" stroke-linecap="butt" stroke-linejoin="miter"/>`;
};

export const compileIconSvg = (
  rootLayer: IconLayer | null | undefined,
  childrenByParent: Children
): IconSvgEvidence | null => {
  const root = rootLayer;
  if (!root || !cleanLayer(root)) return null;
  const parentOf = new Map<unknown, unknown>();
  const byId = new Map<unknown, IconLayer>();
  if (root.id !== undefined && root.id !== null) byId.set(root.id, root);
  for (const [parentId, children] of childrenByParent) {
    for (const child of children) {
      if (!child || child.id === undefined || child.id === null) continue;
      byId.set(child.id, child);
      parentOf.set(child.id, parentId);
    }
  }
  // A shape extracted directly from a clipping group is not a standalone icon;
  // its exported bitmap may include mask bounds, so keep the original asset.
  const maskParent = (layer: IconLayer) => {
    const parentId = layer.id === undefined || layer.id === null ? undefined : parentOf.get(layer.id);
    if (parentId === undefined || parentId === null) return false;
    if (byId.get(parentId)?.hasClippingMask) return true;
    const siblings = childrenByParent.get(parentId) || [];
    return siblings.some((child) => child?.isVisible !== false && child.hasClippingMask);
  };
  if (maskParent(root)) return null;
  if (root.type !== 'shape' && root.type !== 'layer-group') return null;
  const exported = root.ddsOriginFrame;
  if (!validFrame(exported)) return null;
  const image = root.ddsImage?.imageUrl;
  const size = root.ddsImage?.size;
  if (
    typeof image !== 'string' ||
    !image ||
    !size ||
    !finite(size.width) ||
    !finite(size.height) ||
    Math.abs((size.width as number) - exported.width) > 1e-6 ||
    Math.abs((size.height as number) - exported.height) > 1e-6
  )
    return null;
  const shapes: string[] = [];
  let shapeCount = 0;
  const visit = (layer: IconLayer): boolean => {
    if (!cleanLayer(layer)) return false;
    if (layer.type === 'layer-group') {
      if (enabled(layer.fills as IconEffect[] | null | undefined).length) return false;
      if (enabled(layer.borders as IconEffect[] | null | undefined).length) return false;
      if (!Array.isArray(layer.layers) && layer.layers !== undefined) return false;
      const children = childrenOf(layer, childrenByParent);
      if (!children.length) return false;
      return children.every(visit);
    }
    if (layer.type !== 'shape') return false;
    if (layer.layers !== undefined && !Array.isArray(layer.layers)) return false;
    if (childrenOf(layer, childrenByParent).length) return false;
    const declaredFills = Array.isArray(layer.fills) ? layer.fills.length : 0;
    const declaredBorders = Array.isArray(layer.borders) ? layer.borders.length : 0;
    if (!declaredFills && !declaredBorders) return false;
    const frame = layer.layerOriginFrame;
    if (!validShapeFrame(frame)) return false;
    const points = readPoints(layer);
    if (!points) return false;
    const paint = shapePaint(layer);
    if (!paint) return false;
    if (!paint.fill && !paint.border) return true;
    const markup = compileShape(layer, exported, shapeCount);
    if (markup === null) return false;
    if (markup) {
      shapes.push(markup);
      shapeCount++;
    }
    return true;
  };
  if (root.type === 'shape') {
    if (childrenOf(root, childrenByParent).length) return null;
    if (!visit(root)) return null;
  } else {
    if (enabled(root.fills as IconEffect[] | null | undefined).length) return null;
    if (enabled(root.borders as IconEffect[] | null | undefined).length) return null;
    if (!Array.isArray(root.layers) && root.layers !== undefined) return null;
    const children = childrenOf(root, childrenByParent);
    if (!children.length || !children.every(visit)) return null;
  }
  if (!shapes.length) return null;
  const width = number(exported.width);
  const height = number(exported.height);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${shapes.join('')}</svg>`;
  const payload = `url("data:image/svg+xml,${encodeSvg(svg)}")`;
  return {
    image,
    background: payload,
    width: exported.width,
    height: exported.height,
    signature: `${image}|${payload}`,
  };
};
