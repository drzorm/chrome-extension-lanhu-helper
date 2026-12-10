import { isFiniteNumber } from '../style/css-values.mts';

interface Point {
  x: number;
  y: number;
}
interface CurveVertex {
  point?: Partial<Point>;
  hasCurveFrom?: unknown;
  hasCurveTo?: unknown;
  curveMode?: unknown;
  cornerRadius?: unknown;
}
export interface RectangleSource {
  ddsType?: unknown;
  type?: unknown;
  isClosed?: unknown;
  booleanOperation?: unknown;
  points?: unknown;
  radius?: unknown;
}
const axes = ['x', 'y'] as const;
const rectangleTypes: readonly unknown[] = ['rectangle', 'rounded-rectangle'];

// Explicit path geometry is authoritative over a rectangle label.
export const isRectangle = (layer: RectangleSource) => {
  const declaredRectangle = rectangleTypes.includes(layer.ddsType || layer.type);
  // DDS may label a slanted polygon as a rectangle. Explicit path geometry wins:
  // a rectangular CSS fill cannot reproduce its transparent outline.
  if (declaredRectangle && layer.points === undefined) return true;
  if (
    (!declaredRectangle && (layer.ddsType !== undefined || layer.type !== 'shape')) ||
    layer.isClosed !== true ||
    (layer.booleanOperation !== undefined && layer.booleanOperation !== -1) ||
    !Array.isArray(layer.points) ||
    layer.points.length < 4
  )
    return false;
  let points = layer.points;
  // Typed rectangles may contain redundant straight-edge vertices. Removing only
  // zero-radius, collinear points preserves the outline, not a polygon's slanted edge.
  if (declaredRectangle) {
    if (
      points.some(
        (vertex) =>
          vertex?.hasCurveFrom !== false ||
          vertex.hasCurveTo !== false ||
          (vertex.curveMode !== undefined && vertex.curveMode !== 1) ||
          ![vertex.point?.x, vertex.point?.y].every(isFiniteNumber) ||
          (vertex.cornerRadius !== undefined && (!isFiniteNumber(vertex.cornerRadius) || vertex.cornerRadius < 0))
      )
    )
      return false;
    points = points.filter((vertex, i) => {
      if (vertex.cornerRadius) return true;
      const previous = (layer.points as CurveVertex[])[
        (i + (layer.points as CurveVertex[]).length - 1) % (layer.points as CurveVertex[]).length
      ].point as Point;
      const next = (layer.points as CurveVertex[])[(i + 1) % (layer.points as CurveVertex[]).length].point as Point;
      return !axes.some((axis) => {
        const along = axis === 'x' ? 'y' : 'x';
        return (
          Math.abs(previous[axis] - (vertex.point as Point)[axis]) <= 1e-6 &&
          Math.abs(next[axis] - (vertex.point as Point)[axis]) <= 1e-6 &&
          (vertex.point as Point)[along] > Math.min(previous[along], next[along]) &&
          (vertex.point as Point)[along] < Math.max(previous[along], next[along])
        );
      });
    });
  }
  if (points.length !== 4) return false;
  const corners: number[][] = [];
  for (const vertex of points) {
    if (
      vertex?.hasCurveFrom !== false ||
      vertex.hasCurveTo !== false ||
      (vertex.curveMode !== undefined && vertex.curveMode !== 1) ||
      (vertex.cornerRadius !== undefined && (!isFiniteNumber(vertex.cornerRadius) || vertex.cornerRadius < 0))
    )
      return false;
    const coordinates: unknown[] = [vertex.point?.x, vertex.point?.y];
    if (!coordinates.every((n): n is number => isFiniteNumber(n) && Math.min(Math.abs(n), Math.abs(n - 1)) <= 1e-6))
      return false;
    corners.push(coordinates.map((n) => Math.round(n)));
  }
  if (layer.radius !== undefined) {
    const declared = Array.isArray(layer.radius) ? layer.radius : [layer.radius];
    const radii = corners
      .map(([x, y], i) => ({ index: y === 0 ? x : 3 - x, radius: points[i].cornerRadius || 0 }))
      .sort((a, b) => a.index - b.index)
      .map((corner) => corner.radius);
    if (!declared.length || declared.length > 4 || !declared.every((r) => isFiniteNumber(r) && r >= 0)) return false;
    const expanded = [
      declared[0],
      declared[1] ?? declared[0],
      declared[2] ?? declared[0],
      declared[3] ?? declared[1] ?? declared[0],
    ];
    if (radii.some((r, i) => r !== expanded[i])) return false;
  }
  return (
    new Set(corners.map((corner) => corner.join(','))).size === 4 &&
    corners.every((corner, i) => {
      const next = corners[(i + 1) % 4];
      return Math.abs(corner[0] - next[0]) + Math.abs(corner[1] - next[1]) === 1;
    })
  );
};
