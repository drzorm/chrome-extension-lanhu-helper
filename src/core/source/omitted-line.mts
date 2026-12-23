import { colorCss } from '../style/css-values.mts';
import {
  enabledSourceEffects as enabled,
  hasNoSourceEffects as no_source_effects,
  type SourceFrame,
  validSourceFrame,
} from './shape-facts.mts';

// A source line whose parent group was dropped from the schema. The line owns no
// schema node of its own, so the evidence keeps the group and the full descendant
// set: conversion may attach the line only to a schema ancestor that represents
// those descendants and contains the source group.
interface LinePoint {
  point?: { x?: unknown; y?: unknown };
  hasCurveFrom?: unknown;
  hasCurveTo?: unknown;
  curveFrom?: { x?: unknown; y?: unknown };
  curveTo?: { x?: unknown; y?: unknown };
}
interface LineLayer {
  id?: unknown;
  parentID?: unknown;
  type?: unknown;
  isClosed?: unknown;
  points?: LinePoint[];
  layers?: LineLayer[];
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  fills?: unknown[];
  borderOptions?: { dashPattern?: unknown };
  borders?: {
    isEnabled?: unknown;
    position?: unknown;
    type?: unknown;
    thickness?: unknown;
    opacity?: unknown;
    color?: unknown;
    fillType?: unknown;
  }[];
  shadow?: unknown[];
  blur?: { isEnabled?: unknown };
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  isVisible?: unknown;
  visible?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  exportable?: unknown;
}
type Children = ReadonlyMap<unknown, LineLayer[]>;
export interface OmittedLineEvidence {
  groupId: unknown;
  groupFrame: SourceFrame;
  line: {
    id: unknown;
    frame: SourceFrame;
    thickness: number;
    background: string;
    coverage: number[];
  };
  owned: Record<PropertyKey, SourceFrame | null>;
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const neutralPositions: readonly unknown[] = [undefined, '中心边框', 'center', 'inside'];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const near = (a: unknown, b: number, tolerance = 1e-6) => finite(a) && Math.abs(a - b) <= tolerance;
const validFrame = (frame: SourceFrame | undefined): frame is SourceFrame => Boolean(validSourceFrame(frame));

// The parent must be a neutral, non-exported group. Its members and the line
// geometry are recorded without decoding pixels; the conversion pass proves the
// schema node ownership separately.
export const compileOmittedLine = (
  group: LineLayer,
  childrenByParent: Children,
  idCounts: ReadonlyMap<unknown, number>
): OmittedLineEvidence | null => {
  if (
    group.type !== 'layer-group' ||
    !group.id ||
    idCounts.get(group.id) !== 1 ||
    group.exportable === true ||
    !no_source_effects(group) ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    group.hasClippingMask ||
    group.shouldBreakMaskChain ||
    !opacityValues.includes(group.opacity) ||
    !blendValues.includes(group.blendMode) ||
    !validFrame(group.layerOriginFrame) ||
    !Array.isArray(group.layers) ||
    enabled(group.fills).length ||
    enabled(group.borders).length ||
    enabled(group.shadow).length
  )
    return null;
  const groupFrame = group.layerOriginFrame;
  const members = [...new Set([...(group.layers || []), ...(childrenByParent.get(group.id) || [])])];
  if (members.length < 2) return null;
  const lines = members.filter((member) => member.type === 'shape' && member.isClosed === false);
  if (lines.length !== 1) return null;
  const line = lines[0];
  if (
    !line.id ||
    idCounts.get(line.id) !== 1 ||
    line.isFlippedHorizontal ||
    line.isFlippedVertical ||
    line.rotation ||
    line.blur?.isEnabled ||
    line.hasClippingMask ||
    line.shouldBreakMaskChain ||
    line.isVisible === false ||
    line.visible === false ||
    !opacityValues.includes(line.opacity) ||
    !blendValues.includes(line.blendMode) ||
    !validFrame(line.layerOriginFrame) ||
    !validFrame(line.ddsOriginFrame) ||
    (line.layers !== undefined && (!Array.isArray(line.layers) || line.layers.length))
  )
    return null;
  const lineFrame = line.layerOriginFrame;
  const paint = line.ddsOriginFrame;
  const points = line.points;
  if (!Array.isArray(points) || points.length !== 2) return null;
  if (
    points.some(
      (point) => point.hasCurveFrom || point.hasCurveTo || !near(point.point?.y, 0.5) || !finite(point.point?.x)
    )
  )
    return null;
  if (
    lineFrame.height > 1 ||
    lineFrame.width < 32 ||
    frameKeys.some((key) => !finite(paint[key])) ||
    Math.abs(paint.width - lineFrame.width) > 4 ||
    Math.abs(paint.x - lineFrame.x) > 2 ||
    paint.width <= 0 ||
    paint.height <= 0
  )
    return null;
  const dash = line.borderOptions?.dashPattern;
  if (dash !== undefined && (!Array.isArray(dash) || dash.length)) return null;
  // Endpoints are normalized to the layer, not the cropped export. The export
  // may contain transparent padding around the line, but either it matches the
  // endpoint columns or its padding is symmetric on both sides.
  const [a, b] = points.map(({ point }) => lineFrame.x + (point?.x as number) * lineFrame.width);
  if (a === b) return null;
  const strokeLeft = Math.round(Math.min(a, b));
  const strokeRight = Math.round(Math.max(a, b));
  const strokeWidth = strokeRight - strokeLeft;
  if (strokeWidth <= 0) return null;
  const paddingLeft = strokeLeft - paint.x;
  const paddingRight = paint.x + paint.width - strokeRight;
  const tight = near(paddingLeft, 0) && near(paddingRight, 0);
  const symmetricPadding = paddingLeft > 0 && Math.abs(paddingLeft - paddingRight) <= 1e-6;
  if (!tight && !symmetricPadding) return null;
  const borders = enabled(line.borders);
  if (borders.length !== 1 || enabled(line.fills).length || enabled(line.shadow).length) return null;
  const border = borders[0];
  if (
    border.isEnabled === false ||
    border.type !== 'color' ||
    border.thickness !== 1 ||
    !neutralPositions.includes(border.position) ||
    border.color === undefined ||
    !(border.opacity === undefined || border.opacity === 1)
  )
    return null;
  const background = colorCss(border.color, border.opacity as number | undefined);
  if (typeof background !== 'string' || !/^rgba?\(/.test(background)) return null;
  // A centered 1px stroke can straddle two exported pixel rows. Record the
  // actual row coverage instead of drawing a single opaque 1px line.
  const strokeTop = lineFrame.y + lineFrame.height / 2 - 0.5;
  const paintTop = Math.floor(strokeTop);
  const paintHeight = Math.max(1, Math.ceil(strokeTop + 1) - paintTop);
  if (paint.y > paintTop || paint.y + paint.height < paintTop + paintHeight) return null;
  const coverage = Array.from({ length: paintHeight }, (_, index) => {
    const top = paintTop + index;
    const value = Math.max(0, Math.min(top + 1, strokeTop + 1) - Math.max(top, strokeTop));
    return Math.round(value * 1000) / 1000;
  });
  if (!coverage.some((value) => value > 0)) return null;
  // The line and its owning group must be inside one another; a line that only
  // intersects the group edge is not placed by this proof.
  if (
    lineFrame.x < groupFrame.x - 1e-6 ||
    lineFrame.y < groupFrame.y - 1e-6 ||
    lineFrame.x + lineFrame.width > groupFrame.x + groupFrame.width + 1e-6 ||
    lineFrame.y + lineFrame.height > groupFrame.y + groupFrame.height + 1e-6
  )
    return null;
  const owned: Record<PropertyKey, SourceFrame | null> = {};
  const visit = (layer: LineLayer): boolean => {
    const id = layer.id as PropertyKey;
    if (
      id === undefined ||
      layer === line ||
      Object.hasOwn(owned, id) ||
      idCounts.get(layer.id) !== 1 ||
      (layer.layers !== undefined && !Array.isArray(layer.layers))
    )
      return false;
    owned[id] = layer.layerOriginFrame || null;
    return [...new Set([...(layer.layers || []), ...(childrenByParent.get(layer.id) || [])])].every(visit);
  };
  if (!members.filter((member) => member !== line).every(visit)) return null;
  return {
    groupId: group.id,
    groupFrame,
    line: {
      id: line.id,
      frame: { x: strokeLeft, y: paintTop, width: strokeWidth, height: paintHeight },
      thickness: 1,
      background,
      coverage,
    },
    owned,
  };
};
