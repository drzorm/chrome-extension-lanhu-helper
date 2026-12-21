import { isFiniteNumber as finite } from '../style/css-values.mts';

// A sharp PS shapeLayer rectangle whose only paint is an inside butt/miter
// dashed stroke. Lanhu exports it as CSS `border: Npx dashed ...`, which loses
// both the stroke opacity (blendOptions.fillOpacity) and the source dash
// lengths; the source fact keeps those values for an exact SVG background.
export interface DashedBorderFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DashedBorderEvidence {
  frame: DashedBorderFrame;
  lineWidth: number;
  dash: number[];
  color: [number, number, number];
  alpha: number;
}

export interface DashedBorderSource {
  layerId: string | number;
  evidence: DashedBorderEvidence;
}

interface DashedLayer {
  [key: string]: unknown;
  id?: unknown;
  type?: unknown;
  visible?: unknown;
  isVisible?: unknown;
  clipped?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  blendOptions?: unknown;
  blur?: unknown;
  layerEffects?: unknown;
  layers?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  _orgBounds?: unknown;
  path?: unknown;
  strokeStyle?: unknown;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const close = (left: number, right: number) => Math.abs(left - right) <= 0.01;
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const idOf = (value: unknown): string | number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value ? value : null;
  return null;
};
const boundsFrame = (value: unknown): DashedBorderFrame | null => {
  if (!record(value)) return null;
  const { left, top, right, bottom } = value;
  if (![left, top, right, bottom].every(finite)) return null;
  const width = (right as number) - (left as number);
  const height = (bottom as number) - (top as number);
  if (width <= 0 || height <= 0) return null;
  return { x: left as number, y: top as number, width, height };
};
const sameFrame = (left: DashedBorderFrame, right: DashedBorderFrame) =>
  close(left.x, right.x) &&
  close(left.y, right.y) &&
  close(left.width, right.width) &&
  close(left.height, right.height);

const fillOpacity = (layer: DashedLayer): number | null => {
  const blend = layer.blendOptions;
  if (blend === undefined || blend === null) return 100;
  if (!record(blend) || Object.keys(blend).some((key) => key !== 'fillOpacity')) return null;
  if (blend.fillOpacity === undefined) return 100;
  if (!record(blend.fillOpacity)) return null;
  const { value, units } = blend.fillOpacity;
  if (!finite(value) || value < 0 || value > 100) return null;
  if (units !== undefined && units !== 'percentUnit') return null;
  return value;
};

const strokeAlpha = (stroke: Record<string, unknown>): number | null => {
  if (stroke.strokeStyleOpacity === undefined || stroke.strokeStyleOpacity === null) return 1;
  if (!record(stroke.strokeStyleOpacity)) return null;
  const { value, units } = stroke.strokeStyleOpacity;
  if (!finite(value) || value <= 0 || value > 100) return null;
  if (units !== undefined && units !== 'percentUnit') return null;
  return value / 100;
};

const readStrokeColor = (content: unknown): [number, number, number] | null => {
  if (!record(content) || Object.keys(content).some((key) => key !== 'color')) return null;
  if (!record(content.color)) return null;
  const { red, green, blue } = content.color;
  if (![red, green, blue].every((channel) => finite(channel) && channel >= 0 && channel <= 255)) return null;
  return [Math.round(red as number), Math.round(green as number), Math.round(blue as number)];
};

const readRectPath = (layer: DashedLayer, frame: DashedBorderFrame): boolean => {
  if (!record(layer.path)) return false;
  if (!Array.isArray(layer.path.pathComponents) || layer.path.pathComponents.length !== 1) return false;
  const component = layer.path.pathComponents[0];
  if (!record(component) || component.shapeOperation !== 'add') return false;
  if (!Array.isArray(component.subpathListKey) || component.subpathListKey.length !== 1) return false;
  const subpath = component.subpathListKey[0];
  if (!record(subpath) || subpath.closedSubpath !== true) return false;
  if (!Array.isArray(subpath.points) || subpath.points.length !== 4) return false;
  const corners: [number, number][] = [
    [frame.x, frame.y],
    [frame.x + frame.width, frame.y],
    [frame.x + frame.width, frame.y + frame.height],
    [frame.x, frame.y + frame.height],
  ];
  for (const [index, point] of subpath.points.entries()) {
    if (!record(point) || !record(point.anchor)) return false;
    if (point.forward !== undefined && point.forward !== null) return false;
    if (point.backward !== undefined && point.backward !== null) return false;
    const { x, y } = point.anchor;
    if (!finite(x) || !finite(y)) return false;
    if (!close(x, corners[index][0]) || !close(y, corners[index][1])) return false;
  }
  if (!record(component.origin) || component.origin.type !== 'rect') return false;
  const origin = boundsFrame(component.origin.bounds);
  if (!origin || !sameFrame(origin, frame)) return false;
  return true;
};

const dashedBorder = (layer: DashedLayer): DashedBorderEvidence | null => {
  if (layer.type !== 'shapeLayer') return null;
  if (layer.visible === false || layer.isVisible === false || layer.clipped === true) return null;
  if (
    layer.hasClippingMask === true ||
    layer.shouldBreakMaskChain === true ||
    (layer.rotation !== undefined && layer.rotation !== 0) ||
    layer.isFlippedHorizontal === true ||
    layer.isFlippedVertical === true
  )
    return null;
  if (layer.opacity !== undefined && layer.opacity !== 100) return null;
  if (layer.blendMode !== undefined && layer.blendMode !== 0 && layer.blendMode !== 'normal') return null;
  if (layer.layerEffects !== undefined && layer.layerEffects !== null) return null;
  if (layer.blur !== undefined && layer.blur !== null) {
    if (!record(layer.blur) || layer.blur.isEnabled !== false) return null;
  }
  if (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) return null;
  const { left, top, width, height } = layer;
  if (![left, top, width, height].every(finite)) return null;
  if ((width as number) <= 0 || (height as number) <= 0) return null;
  const frame: DashedBorderFrame = {
    x: left as number,
    y: top as number,
    width: width as number,
    height: height as number,
  };
  const org = boundsFrame(layer._orgBounds);
  if (!org || !sameFrame(org, frame)) return null;
  if (!readRectPath(layer, frame)) return null;
  const fill = fillOpacity(layer);
  if (fill === null) return null;
  const stroke = layer.strokeStyle;
  if (!record(stroke)) return null;
  if (stroke.strokeEnabled !== true || stroke.fillEnabled !== false) return null;
  if (stroke.strokeStyleLineAlignment !== 'strokeStyleAlignInside') return null;
  if (
    stroke.strokeStyleLineCapType !== undefined &&
    stroke.strokeStyleLineCapType !== null &&
    stroke.strokeStyleLineCapType !== 'strokeStyleButtCap'
  )
    return null;
  if (
    stroke.strokeStyleLineJoinType !== undefined &&
    stroke.strokeStyleLineJoinType !== null &&
    stroke.strokeStyleLineJoinType !== 'strokeStyleMiterJoin'
  )
    return null;
  if (
    stroke.strokeStyleBlendMode !== undefined &&
    stroke.strokeStyleBlendMode !== null &&
    stroke.strokeStyleBlendMode !== 'normal'
  )
    return null;
  if (stroke.strokeStyleScaleLock === true || stroke.strokeStyleStrokeAdjust === true) return null;
  if (stroke.strokeStyleLineDashOffset !== undefined) {
    if (!record(stroke.strokeStyleLineDashOffset)) return null;
    const offset = stroke.strokeStyleLineDashOffset;
    if (offset.value !== 0) return null;
    if (offset.units !== undefined && offset.units !== 'pointsUnit') return null;
  }
  const lineWidth = stroke.strokeStyleLineWidth;
  if (!finite(lineWidth) || lineWidth <= 0) return null;
  const dash = stroke.strokeStyleLineDashSet;
  if (!Array.isArray(dash) || dash.length < 2 || dash.length % 2 !== 0) return null;
  if (!dash.every((value) => finite(value) && value > 0)) return null;
  const opacity = strokeAlpha(stroke);
  if (opacity === null) return null;
  const color = readStrokeColor(stroke.strokeStyleContent);
  if (!color) return null;
  const alpha = round6(opacity * (fill / 100));
  if (!(alpha > 0 && alpha <= 1)) return null;
  return { frame, lineWidth, dash: dash.map((value) => value as number), color, alpha };
};

// Canonical board is the only identity source; flat info aliases repeat shape
// layers and are ignored.
export const compilePsDashedBorders = (document: unknown): DashedBorderSource[] => {
  const data = document as { board?: unknown } | null | undefined;
  const board = data?.board;
  if (!record(board) || !Array.isArray(board.layers)) return [];
  const counts = new Map<string, number>();
  const seen = new Set<object>();
  const countIds = (value: unknown) => {
    if (!record(value) || seen.has(value)) return;
    seen.add(value);
    const id = idOf(value.id);
    if (id !== null) {
      const key = String(id);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (Array.isArray(value.layers)) for (const child of value.layers) countIds(child);
  };
  countIds(board);
  const found: DashedBorderSource[] = [];
  const visited = new Set<object>();
  const visit = (value: unknown) => {
    if (!record(value) || visited.has(value)) return;
    visited.add(value);
    const layer = value as DashedLayer;
    const id = idOf(layer.id);
    if (id !== null && counts.get(String(id)) === 1) {
      const evidence = dashedBorder(layer);
      if (evidence) found.push({ layerId: id, evidence });
    }
    if (Array.isArray(layer.layers)) for (const child of layer.layers) visit(child);
  };
  visit(board);
  return found;
};
