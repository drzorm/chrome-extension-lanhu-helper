import { isFiniteNumber as finite } from '../style/css-values.mts';
import { enabledSourceEffects as enabled } from './shape-facts.mts';

interface Point {
  x: number;
  y: number;
}
interface Vertex {
  point?: Partial<Point>;
  curveFrom?: Point;
  curveTo?: Point;
  hasCurveFrom?: unknown;
  hasCurveTo?: unknown;
  cornerRadius?: unknown;
  curveMode?: unknown;
}
interface CurveShape {
  type?: unknown;
  isClosed?: unknown;
  booleanOperation?: unknown;
  opacity?: unknown;
  points?: Vertex[];
  borders?: unknown;
  shadow?: unknown;
  fills?: unknown;
}
const curveKeys = ['curveFrom', 'curveTo'] as const;
type CurveKey = (typeof curveKeys)[number];
const curveModes: readonly unknown[] = [1, 4];
const hasControl = <K extends CurveKey>(vertex: Vertex, key: K): vertex is Vertex & Record<K, Point> =>
  Boolean(vertex[key]);

// Validate only the standard four-segment ellipse contour (cardinal anchors with
// the Sketch Bezier handle ratio). Border-only ellipses have no fill, so callers
// that prove an inner stroke use this contour check plus their own paint gates.
export const isStandardEllipseContour = (circle: CurveShape) => {
  if (
    circle.type !== 'shape' ||
    circle.isClosed !== true ||
    circle.booleanOperation !== -1 ||
    !Array.isArray(circle.points) ||
    circle.points.length !== 4
  )
    return false;
  const near = (a: unknown, b: number) => finite(a) && Math.abs(a - b) < 1e-6;
  const cardinal = [
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
    [0.5, 0],
  ];
  const ids = circle.points.map((v) => cardinal.findIndex(([x, y]) => near(v?.point?.x, x) && near(v?.point?.y, y)));
  if (new Set(ids).size !== 4 || ids.includes(-1)) return false;
  const k = 0.2761423749153967;
  for (let i = 0; i < 4; i++) {
    const v = circle.points[i];
    const next = cardinal[ids[(i + 1) % 4]];
    const previous = cardinal[ids[(i + 3) % 4]];
    const [x, y] = cardinal[ids[i]];
    if (
      Math.abs(ids[i] - ids[(i + 1) % 4]) % 2 !== 1 ||
      v.hasCurveFrom !== true ||
      v.hasCurveTo !== true ||
      (v.cornerRadius !== undefined && v.cornerRadius !== 0)
    )
      return false;
    const control = (neighbor: readonly number[]) =>
      x === 0.5 ? { x: x + Math.sign(neighbor[0] - x) * k, y } : { x, y: y + Math.sign(neighbor[1] - y) * k };
    const from = control(next);
    const to = control(previous);
    if (
      !near(v.curveFrom?.x, from.x) ||
      !near(v.curveFrom?.y, from.y) ||
      !near(v.curveTo?.x, to.x) ||
      !near(v.curveTo?.y, to.y)
    )
      return false;
  }
  return true;
};

export const isStandardEllipse = (circle: CurveShape, options?: { allowLayerOpacity?: boolean }) => {
  if (
    circle.type !== 'shape' ||
    circle.isClosed !== true ||
    circle.booleanOperation !== -1 ||
    (circle.opacity !== undefined && circle.opacity !== 100 && !options?.allowLayerOpacity) ||
    !Array.isArray(circle.points) ||
    circle.points.length !== 4 ||
    enabled(circle.borders).length ||
    enabled(circle.shadow).length ||
    enabled(circle.fills).length !== 1 ||
    enabled(circle.fills)[0]?.type !== 'color'
  )
    return false;
  const near = (a: unknown, b: number) => finite(a) && Math.abs(a - b) < 1e-6;
  const cardinal = [
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
    [0.5, 0],
  ];
  const ids = circle.points.map((v) => cardinal.findIndex(([x, y]) => near(v?.point?.x, x) && near(v?.point?.y, y)));
  if (new Set(ids).size !== 4 || ids.includes(-1)) return false;
  const k = 0.2761423749153967;
  for (let i = 0; i < 4; i++) {
    const v = circle.points[i];
    const next = cardinal[ids[(i + 1) % 4]];
    const previous = cardinal[ids[(i + 3) % 4]];
    const [x, y] = cardinal[ids[i]];
    if (
      Math.abs(ids[i] - ids[(i + 1) % 4]) % 2 !== 1 ||
      v.hasCurveFrom !== true ||
      v.hasCurveTo !== true ||
      (v.cornerRadius !== undefined && v.cornerRadius !== 0)
    )
      return false;
    const control = (neighbor: readonly number[]) =>
      x === 0.5 ? { x: x + Math.sign(neighbor[0] - x) * k, y } : { x, y: y + Math.sign(neighbor[1] - y) * k };
    const from = control(next);
    const to = control(previous);
    if (
      !near(v.curveFrom?.x, from.x) ||
      !near(v.curveFrom?.y, from.y) ||
      !near(v.curveTo?.x, to.x) ||
      !near(v.curveTo?.y, to.y)
    )
      return false;
  }
  return true;
};

// Sketch can store a plain rectangle as a closed unit-square path that still carries
// Bezier handles coinciding with their anchors (curveMode 4). Prove that path locally;
// the general shape converter keeps rejecting curves so no slanted polygon slips in.
export const isStraightCornerSquare = (layer: CurveShape) => {
  if (
    !layer ||
    layer.type !== 'shape' ||
    layer.isClosed !== true ||
    (layer.booleanOperation !== undefined && layer.booleanOperation !== -1) ||
    !Array.isArray(layer.points) ||
    layer.points.length !== 4
  )
    return false;
  const corners = new Set();
  for (const vertex of layer.points) {
    const { x, y } = vertex?.point || {};
    if (!finite(x) || !finite(y) || ![0, 1].includes(x) || ![0, 1].includes(y)) return false;
    if (vertex.cornerRadius) return false;
    if (curveKeys.some((key) => hasControl(vertex, key) && (vertex[key].x !== x || vertex[key].y !== y))) return false;
    if (vertex.curveMode !== undefined && !curveModes.includes(vertex.curveMode)) return false;
    corners.add(`${x},${y}`);
  }
  return corners.size === 4;
};

export const readUniformCornerRadii = (layer: CurveShape) => {
  if (!layer || !Array.isArray(layer.points) || layer.points.length !== 4) return null;
  const radii = [0, 0, 0, 0];
  const corners = new Set();
  for (const vertex of layer.points) {
    const { x, y } = vertex?.point || {};
    if (!finite(x) || !finite(y)) return null;
    const cornerX = Math.round(x);
    const cornerY = Math.round(y);
    if (![0, 1].includes(cornerX) || ![0, 1].includes(cornerY)) return null;
    if (Math.abs(x - cornerX) > 0.005 || Math.abs(y - cornerY) > 0.005) return null;
    const radius = vertex.cornerRadius ?? 0;
    if (!finite(radius) || radius < 0) return null;
    if (
      curveKeys.some(
        (key) =>
          hasControl(vertex, key) &&
          (Math.abs(vertex[key].x - cornerX) > 0.005 || Math.abs(vertex[key].y - cornerY) > 0.005)
      )
    )
      return null;
    if (vertex.curveMode !== undefined && !curveModes.includes(vertex.curveMode)) return null;
    if (corners.has(`${cornerX},${cornerY}`)) return null;
    corners.add(`${cornerX},${cornerY}`);
    radii[cornerY === 0 ? cornerX : 3 - cornerX] = radius;
  }
  return corners.size === 4 ? radii : null;
};
