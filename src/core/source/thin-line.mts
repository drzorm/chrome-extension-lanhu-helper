import { colorCss, isFiniteNumber as finite } from '../style/css-values.mts';
import { isRectangle } from './rectangle.mts';
import {
  type EffectRecord,
  enabledSourceEffects as enabled,
  type SourceFrame,
  validSourceFrame,
} from './shape-facts.mts';

type Frame = SourceFrame;
type Point = {
  point?: { x?: unknown; y?: unknown };
  curveFrom?: { x?: unknown; y?: unknown };
  curveTo?: { x?: unknown; y?: unknown };
  hasCurveFrom?: unknown;
  hasCurveTo?: unknown;
  cornerRadius?: unknown;
};
type PaintSource = EffectRecord & {
  type?: unknown;
  fillType?: unknown;
  opacity?: unknown;
  thickness?: unknown;
  color?: { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
  noiseIntensity?: unknown;
  noiseIndex?: unknown;
};
type LineLayer = {
  id?: unknown;
  type?: unknown;
  isVisible?: unknown;
  exportable?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  layers?: unknown;
  fills?: unknown;
  borders?: unknown;
  shadow?: unknown;
  points?: unknown;
  isClosed?: unknown;
  booleanOperation?: unknown;
  borderOptions?: { dashPattern?: unknown; lineCapStyle?: unknown };
  startMarkerType?: unknown;
  endMarkerType?: unknown;
  radius?: unknown;
  layerOriginFrame?: Frame;
  ddsOriginFrame?: Frame;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
};
type Children = ReadonlyMap<unknown, readonly LineLayer[]>;

export interface ThinLineColor {
  r: number;
  g: number;
  b: number;
  a: number;
}
export interface ThinLinePaint {
  x: number;
  y: number;
  width: number;
  height: number;
  color: ThinLineColor;
}
export interface ThinLineVerified {
  mode: 'solid' | 'dashed' | 'uniform';
  pattern?: readonly [number, number];
  uniform?: ThinLineColor;
}
export interface ThinLineEvidence {
  image: string;
  sourceFrame: Frame;
  exportFrame: Frame;
  imageSize: { width: number; height: number };
  kind: 'fill' | 'stroke';
  orientation?: 'horizontal' | 'vertical';
  paint: ThinLinePaint | null;
  sourceColor: ThinLineColor;
  verified?: ThinLineVerified;
}

const frameKeys = ['x', 'y', 'width', 'height'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const centeredPositions: readonly unknown[] = ['center', '中心边框'];
const unitValues: readonly number[] = [0, 0.5, 1];
const sameFrame = (a: Frame, b: Frame) => frameKeys.every((key) => Math.abs(a[key] - b[key]) <= 1e-6);
const quarterTurn = (rotation: unknown) => {
  if (rotation === undefined) return true;
  if (!finite(rotation)) return false;
  const value = ((rotation % 360) + 360) % 360;
  return [0, 90, 180, 270].some((target) => Math.abs(value - target) <= 1e-3);
};
const upright = (rotation: unknown) => rotation === undefined || (finite(rotation) && Math.abs(rotation) <= 1e-3);
const isThin = (frame: Frame) =>
  Math.min(frame.width, frame.height) <= 1.01 && Math.max(frame.width, frame.height) >= 50;
const nearUnit = (value: number) => Math.abs(value) <= 1e-5 || Math.abs(value - 1) <= 1e-5;
const pointMatches = (a: { x?: unknown; y?: unknown } | undefined, b: { x?: unknown; y?: unknown } | undefined) =>
  Boolean(
    a &&
      b &&
      finite(a.x) &&
      finite(a.y) &&
      finite(b.x) &&
      finite(b.y) &&
      Math.abs(a.x - b.x) <= 1e-6 &&
      Math.abs(a.y - b.y) <= 1e-6
  );
const fullRectangle = (points: unknown): boolean => {
  if (!Array.isArray(points) || points.length !== 4) return false;
  const corners = new Set<string>();
  for (const value of points as Point[]) {
    const point = value?.point;
    if (
      !point ||
      !finite(point.x) ||
      !finite(point.y) ||
      !nearUnit(point.x) ||
      !nearUnit(point.y) ||
      (value.cornerRadius !== undefined && value.cornerRadius !== 0)
    )
      return false;
    if (value.hasCurveFrom !== false || value.hasCurveTo !== false) {
      if (
        value.hasCurveFrom !== true ||
        value.hasCurveTo !== true ||
        !pointMatches(value.curveFrom, point) ||
        !pointMatches(value.curveTo, point)
      )
        return false;
    }
    corners.add(`${Math.round(point.x)},${Math.round(point.y)}`);
  }
  return corners.size === 4 && ['0,0', '1,0', '1,1', '0,1'].every((corner) => corners.has(corner));
};
const layerList = (layer: LineLayer) =>
  layer.layers === undefined ? true : Array.isArray(layer.layers) && layer.layers.length === 0;
const active = <T extends EffectRecord>(items: unknown): T[] => (Array.isArray(items) ? enabled<T>(items as T[]) : []);
const neutralLayer = (layer: LineLayer) =>
  layer.isVisible !== false &&
  layer.exportable !== true &&
  layer.hasClippingMask !== true &&
  layer.shouldBreakMaskChain !== true &&
  !layer.blur?.isEnabled &&
  opacityValues.includes(layer.opacity) &&
  blendValues.includes(layer.blendMode) &&
  layerList(layer) &&
  (layer.fills === undefined || Array.isArray(layer.fills)) &&
  (layer.borders === undefined || Array.isArray(layer.borders)) &&
  (layer.shadow === undefined || Array.isArray(layer.shadow));

const solidColor = (paint: PaintSource | undefined): ThinLineColor | null => {
  if (
    !paint ||
    (paint.type !== undefined && paint.type !== 'color') ||
    (paint.fillType !== undefined && paint.fillType !== 0) ||
    (paint.opacity !== undefined && paint.opacity !== 1) ||
    (paint.noiseIntensity !== undefined && paint.noiseIntensity !== 0) ||
    (paint.noiseIndex !== undefined && paint.noiseIndex !== 0) ||
    (paint.blendMode !== undefined && paint.blendMode !== 0) ||
    paint.color?.a !== 1
  )
    return null;
  const raw = paint.color as { r?: unknown; g?: unknown; b?: unknown; a?: unknown } | undefined;
  const r = raw?.r;
  const g = raw?.g;
  const b = raw?.b;
  const a = raw?.a;
  if (!finite(r) || !finite(g) || !finite(b) || !finite(a) || r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255)
    return null;
  const color: ThinLineColor = { r, g, b, a };
  return colorCss(color) ? color : null;
};

const exportFacts = (layer: LineLayer) => {
  const image = layer.ddsImage?.imageUrl;
  const sourceFrame = layer.layerOriginFrame as Frame | undefined;
  const exportFrame = layer.ddsOriginFrame as Frame | undefined;
  const size = layer.ddsImage?.size;
  if (
    typeof image !== 'string' ||
    !image ||
    !validSourceFrame(sourceFrame) ||
    !validSourceFrame(exportFrame) ||
    !sourceFrame ||
    !exportFrame ||
    !size ||
    !finite(size.width) ||
    !finite(size.height) ||
    size.width <= 0 ||
    size.height <= 0 ||
    Math.abs(size.width - exportFrame.width) > 0.5 ||
    Math.abs(size.height - exportFrame.height) > 0.5
  )
    return null;
  return {
    image,
    sourceFrame,
    exportFrame,
    imageSize: { width: size.width, height: size.height },
  };
};

const strokeGeometry = (
  frame: Frame,
  exported: Frame,
  points: readonly Point[],
  thickness: number
): Pick<ThinLineEvidence, 'kind' | 'orientation' | 'paint'> | null => {
  if (
    points.length !== 2 ||
    !points.every(
      (point) =>
        finite(point?.point?.x) &&
        finite(point?.point?.y) &&
        point.hasCurveFrom === false &&
        point.hasCurveTo === false &&
        (point.cornerRadius === undefined || point.cornerRadius === 0)
    )
  )
    return null;
  const [a, b] = points;
  const ax = a.point?.x as number;
  const ay = a.point?.y as number;
  const bx = b.point?.x as number;
  const by = b.point?.y as number;
  const horizontal =
    Math.abs(ay - by) <= 1e-6 &&
    unitValues.some((value) => Math.abs(ay - value) <= 1e-6) &&
    Math.min(ax, bx) >= -1e-6 &&
    Math.max(ax, bx) <= 1 + 1e-6 &&
    Math.min(ax, bx) <= 1e-6 &&
    Math.max(ax, bx) >= 1 - 1e-6;
  const vertical =
    Math.abs(ax - bx) <= 1e-6 &&
    unitValues.some((value) => Math.abs(ax - value) <= 1e-6) &&
    Math.min(ay, by) >= -1e-6 &&
    Math.max(ay, by) <= 1 + 1e-6 &&
    Math.min(ay, by) <= 1e-6 &&
    Math.max(ay, by) >= 1 - 1e-6;
  if (horizontal === vertical) return null;
  if (horizontal) {
    const center = frame.y + ay * frame.height;
    const paintY = center - thickness / 2;
    if (
      exported.x < frame.x - 1e-6 ||
      exported.x + exported.width > frame.x + frame.width + 1e-6 ||
      paintY < exported.y - 1e-6 ||
      paintY + thickness > exported.y + exported.height + 1e-6
    )
      return null;
    return {
      kind: 'stroke',
      orientation: 'horizontal',
      paint: {
        x: exported.x,
        y: paintY,
        width: exported.width,
        height: thickness,
        color: { r: 0, g: 0, b: 0, a: 1 },
      },
    };
  }
  const center = frame.x + ax * frame.width;
  const paintX = center - thickness / 2;
  if (
    exported.y < frame.y - 1e-6 ||
    exported.y + exported.height > frame.y + frame.height + 1e-6 ||
    paintX < exported.x - 1e-6 ||
    paintX + thickness > exported.x + exported.width + 1e-6
  )
    return null;
  return {
    kind: 'stroke',
    orientation: 'vertical',
    paint: {
      x: paintX,
      y: exported.y,
      width: thickness,
      height: exported.height,
      color: { r: 0, g: 0, b: 0, a: 1 },
    },
  };
};

const compileShapeLine = (
  shape: LineLayer,
  container: LineLayer,
  counts?: ReadonlyMap<unknown, number>
): ThinLineEvidence | null => {
  if (
    !shape ||
    shape.type !== 'shape' ||
    !neutralLayer(shape) ||
    !shape.id ||
    (counts && counts.get(shape.id) !== 1) ||
    (shape.rotation !== undefined && !finite(shape.rotation)) ||
    shape.isFlippedHorizontal === true ||
    shape.isFlippedVertical === true ||
    !validSourceFrame(shape.layerOriginFrame) ||
    !validSourceFrame(container.layerOriginFrame) ||
    !sameFrame(container.layerOriginFrame as Frame, shape.layerOriginFrame as Frame)
  )
    return null;
  const facts = exportFacts(container);
  if (!facts) return null;
  const frame = shape.layerOriginFrame as Frame;
  if (!isThin(frame)) return null;
  const fills = active<PaintSource>(shape.fills);
  const borders = active<PaintSource>(shape.borders);
  const shadows = active(shape.shadow);
  if (shape.isClosed === true) {
    if (shape.booleanOperation !== undefined && shape.booleanOperation !== -1) return null;
    const radius = shape.radius;
    if (
      !quarterTurn(shape.rotation) ||
      fills.length !== 1 ||
      borders.length !== 0 ||
      shadows.length !== 0 ||
      (radius !== undefined &&
        (Array.isArray(radius) ? radius : [radius]).some((value) => !finite(value) || value !== 0))
    )
      return null;
    const color = solidColor(fills[0]);
    if (!color) return null;
    if (!Array.isArray(shape.points) || shape.points.length !== 4) return null;
    const geometry = isRectangle(shape) || fullRectangle(shape.points) ? frame : null;
    if (
      geometry &&
      (geometry.x < facts.exportFrame.x - 1e-6 ||
        geometry.y < facts.exportFrame.y - 1e-6 ||
        geometry.x + geometry.width > facts.exportFrame.x + facts.exportFrame.width + 1e-6 ||
        geometry.y + geometry.height > facts.exportFrame.y + facts.exportFrame.height + 1e-6)
    )
      return null;
    return {
      ...facts,
      kind: 'fill',
      paint: geometry ? { ...geometry, color } : null,
      sourceColor: color,
    };
  }
  if (shape.isClosed !== false) return null;
  const dash = shape.borderOptions?.dashPattern;
  if (
    !upright(shape.rotation) ||
    fills.length !== 0 ||
    shadows.length !== 0 ||
    borders.length !== 1 ||
    (dash !== undefined && (!Array.isArray(dash) || dash.length > 0)) ||
    (shape.startMarkerType !== undefined && shape.startMarkerType !== 0) ||
    (shape.endMarkerType !== undefined && shape.endMarkerType !== 0) ||
    !Array.isArray(shape.points) ||
    (shape.layers !== undefined && !layerList(shape))
  )
    return null;
  const border = borders[0];
  if (!centeredPositions.includes(border.position)) return null;
  const thickness = border.thickness;
  if (!finite(thickness) || thickness <= 0 || thickness > 1) return null;
  const color = solidColor(border);
  if (!color) return null;
  const geometry = strokeGeometry(frame, facts.exportFrame, shape.points as Point[], thickness);
  if (!geometry?.paint) return null;
  geometry.paint.color = color;
  return { ...facts, ...geometry, sourceColor: color };
};

export const compileThinLine = (
  layer: LineLayer | null | undefined,
  childrenByParent: Children,
  idCounts: ReadonlyMap<unknown, number>
): ThinLineEvidence | null => {
  if (
    !layer ||
    !layer.id ||
    idCounts.get(layer.id) !== 1 ||
    layer.isVisible === false ||
    (layer.type !== 'shape' && layer.type !== 'layer-group')
  )
    return null;
  if (layer.type === 'shape') return compileShapeLine(layer, layer, idCounts);
  if (
    !neutralLayer(layer) ||
    layer.isFlippedHorizontal === true ||
    layer.isFlippedVertical === true ||
    !upright(layer.rotation) ||
    enabled(layer.fills).length !== 0 ||
    enabled(layer.borders).length !== 0 ||
    enabled(layer.shadow).length !== 0
  )
    return null;
  const children = [
    ...new Set([
      ...(Array.isArray(layer.layers) ? (layer.layers as LineLayer[]) : []),
      ...(childrenByParent.get(layer.id) || []),
    ]),
  ].filter((child) => child?.isVisible !== false);
  if (children.length !== 1 || children[0]?.type !== 'shape') return null;
  return compileShapeLine(children[0], layer, idCounts);
};

const overlap = (start: number, end: number, from: number, to: number) =>
  Math.max(0, Math.min(end, to) - Math.max(start, from));

const pixelMatches = (data: ArrayLike<number>, offset: number, color: ThinLineColor, expectedAlpha: number) => {
  const alpha = data[offset + 3];
  if (expectedAlpha <= 0) return alpha <= 1 ? 'hidden' : null;
  if (alpha <= 1) return 'hidden';
  if (Math.abs(alpha - expectedAlpha) > 8) return null;
  if (
    Math.abs(data[offset] - color.r) > 4 ||
    Math.abs(data[offset + 1] - color.g) > 4 ||
    Math.abs(data[offset + 2] - color.b) > 4
  )
    return null;
  return 'visible';
};

const dashPattern = (mask: readonly boolean[]): readonly [number, number] | null | 'solid' => {
  if (!mask.length) return null;
  if (!mask.includes(false)) return 'solid';
  if (!mask[0]) return null;
  let on = 1;
  while (on < mask.length && mask[on]) on += 1;
  if (on === mask.length) return 'solid';
  let off = 1;
  while (on + off < mask.length && !mask[on + off]) off += 1;
  const period = on + off;
  if (mask.every((visible, index) => visible === index % period < on)) return [on, off];
  return null;
};

export const verifyThinLinePixels = (
  evidence: ThinLineEvidence,
  width: number,
  height: number,
  data: ArrayLike<number>
): ThinLineVerified | null => {
  const exported = evidence.exportFrame;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    Math.abs(width - exported.width) > 1e-6 ||
    Math.abs(height - exported.height) > 1e-6 ||
    data.length !== width * height * 4
  )
    return null;
  const color = evidence.sourceColor;
  if (!evidence.paint) {
    if (!Number.isInteger(exported.width) || !Number.isInteger(exported.height)) return null;
    const r = data[0];
    const g = data[1];
    const b = data[2];
    const a = data[3];
    if (a <= 0) return null;
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset] !== r || data[offset + 1] !== g || data[offset + 2] !== b || data[offset + 3] !== a) return null;
    }
    if (Math.abs(r - color.r) > 4 || Math.abs(g - color.g) > 4 || Math.abs(b - color.b) > 4) return null;
    return { mode: 'uniform', uniform: { r, g, b, a: a / 255 } };
  }
  const paint = evidence.paint;
  const paintRight = paint.x + paint.width;
  const paintBottom = paint.y + paint.height;
  const coverage = (x: number, y: number) => {
    const pixelX = exported.x + x;
    const pixelY = exported.y + y;
    return overlap(pixelX, pixelX + 1, paint.x, paintRight) * overlap(pixelY, pixelY + 1, paint.y, paintBottom);
  };
  const expectedAlpha = (cov: number) => Math.round(cov * (paint.color.a ?? 1) * 255);
  if (evidence.kind === 'fill') {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const alpha = expectedAlpha(coverage(x, y));
        const result = pixelMatches(data, (y * width + x) * 4, color, alpha);
        if (alpha > 0 ? result !== 'visible' : result !== 'hidden') return null;
      }
    }
    return { mode: 'solid' };
  }
  if (evidence.kind !== 'stroke' || !evidence.orientation) return null;
  const horizontal = evidence.orientation === 'horizontal';
  const along = horizontal ? width : height;
  const across = horizontal ? height : width;
  const mask: boolean[] = [];
  for (let axis = 0; axis < along; axis += 1) {
    let visible = false;
    for (let other = 0; other < across; other += 1) {
      const x = horizontal ? axis : other;
      const y = horizontal ? other : axis;
      const cov = coverage(x, y);
      const offset = (y * width + x) * 4;
      if (cov <= 0) {
        if (data[offset + 3] > 1) return null;
        continue;
      }
      const result = pixelMatches(data, offset, color, expectedAlpha(cov));
      if (result === null) return null;
      if (result === 'visible') visible = true;
    }
    mask.push(visible);
  }
  const pattern = dashPattern(mask);
  if (pattern === null) return null;
  if (pattern === 'solid') return { mode: 'solid' };
  return { mode: 'dashed', pattern };
};
