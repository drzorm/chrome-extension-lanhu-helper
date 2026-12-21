import { isRectangle as is_rectangle, type RectangleSource } from '../../../source/rectangle.mts';
import { type EffectRecord, enabledSourceEffects as enabled, type SourceFrame } from '../../../source/shape-facts.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../../../style/css-values.mts';
import { compileVectorFill as fill_css, supportsVectorEffect as supported_effect } from './vector-fill.mts';

type Style = Record<string, unknown>;
export interface ColorChannels {
  r: number;
  g: number;
  b: number;
  a: number;
  value?: unknown;
}
export interface GradientStop {
  position: number;
  color: ColorChannels;
}
export interface Gradient {
  type?: unknown;
  from: { x: number; y: number };
  to: { x: number; y: number };
  colorStops: GradientStop[];
}
export interface PaintEffect extends EffectRecord {
  fillType?: unknown;
  opacity?: number;
  thickness: number;
  color: ColorChannels;
  blurRadius: number;
  spread: number;
  offsetX: number;
  offsetY: number;
  gradient: Gradient;
}
export interface CurveVertex {
  point: { x: number; y: number };
  hasCurveFrom?: unknown;
  hasCurveTo?: unknown;
  curveFrom?: { x: number; y: number };
  curveTo?: { x: number; y: number };
  curveMode?: unknown;
  cornerRadius: number;
}
export interface SvgPaintLayer extends RectangleSource {
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  fills?: PaintEffect[];
  borders?: PaintEffect[];
  shadow?: PaintEffect[];
  radius?: number | number[];
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  blur?: { isEnabled?: unknown; type?: unknown; blurType?: unknown; radius?: number };
  borderOptions?: { dashPattern?: { length?: unknown }[]; lineCapStyle?: unknown };
  layers?: unknown;
  points?: CurveVertex[];
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  clippingMaskMode?: unknown;
  isClosed?: unknown;
  booleanOperation?: unknown;
  ddsType?: unknown;
  type?: unknown;
  startMarkerType?: unknown;
  endMarkerType?: unknown;
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const dimensions = ['width', 'height'] as const;
const lineBooleanOperations: readonly unknown[] = [-1, 0];
const lineUncheckedKeys = ['fills', 'shadow'] as const;
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const centeredPositions: readonly unknown[] = ['center', '中心边框'];
const uncheckedKeys = ['fills', 'borders', 'shadow'] as const;
// Escape SVG data URI characters left unchanged by `encodeURIComponent`.
const encodeSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const round = (value: number) => Math.round(value * 1e6) / 1e6;

// Keep fractional geometry and overlapping rectangle paints in an SVG background.
// Only uniform corner radii, linear fills and inside strokes are supported.
export const resolveRectangleSvg = (
  layers: SvgPaintLayer[],
  exported: SourceFrame | null | undefined,
  style: Style = {}
): Style | null => {
  if (
    !exported ||
    !frameKeys.every((key) => finite(exported[key])) ||
    exported.width <= 0 ||
    exported.height <= 0 ||
    (style.transform && style.transform !== 'none') ||
    (style.filter && style.filter !== 'none') ||
    (style.opacity !== undefined && Number(style.opacity) !== 1) ||
    (style.border && style.border !== 'none') ||
    (style.boxShadow && style.boxShadow !== 'none')
  )
    return null;
  const pixels = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
        ? Number(value.replace(/px$/, ''))
        : Number.NaN;
  if (
    dimensions.some(
      (key) =>
        style[key] !== undefined && (!finite(pixels(style[key])) || Math.abs(pixels(style[key]) - exported[key]) > 1e-6)
    )
  )
    return null;
  const number = round;
  const defs: string[] = [];
  const rects: string[] = [];
  const paint = (fill: PaintEffect, frame: SourceFrame, id: string) => {
    if (!supported_effect(fill) || !fill_css(fill, frame)) return null;
    if (fill.type === 'color' || fill.fillType === 0) return color_css(fill.color, fill.opacity);
    const gradient = fill.gradient;
    const stops = gradient.colorStops.slice().sort((a, b) => a.position - b.position);
    defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${number(gradient.from.x * frame.width)}" y1="${number(gradient.from.y * frame.height)}" x2="${number(gradient.to.x * frame.width)}" y2="${number(gradient.to.y * frame.height)}">${stops.map((stop) => `<stop offset="${stop.position}" stop-color="${color_css(stop.color, fill.opacity)}"/>`).join('')}</linearGradient>`
    );
    return `url(#${id})`;
  };
  for (const [i, layer] of layers.entries()) {
    const frame = layer.layerOriginFrame;
    const fills = enabled(layer.fills);
    const borders = enabled(layer.borders);
    const radius = layer.radius === undefined ? [0] : Array.isArray(layer.radius) ? layer.radius : [layer.radius];
    if (
      !is_rectangle(layer) ||
      !frame ||
      !frameKeys.every((key) => finite(frame[key])) ||
      frame.width <= 0 ||
      frame.height <= 0 ||
      layer.rotation ||
      layer.isFlippedHorizontal ||
      layer.isFlippedVertical ||
      (layer.opacity !== undefined && layer.opacity !== 100) ||
      (layer.blendMode !== undefined && layer.blendMode !== 0) ||
      layer.blur?.isEnabled ||
      enabled(layer.shadow).length ||
      layer.borderOptions?.dashPattern?.length ||
      (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) ||
      uncheckedKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
      (layer.hasClippingMask && layer.clippingMaskMode !== undefined && layer.clippingMaskMode !== 0) ||
      fills.length !== 1 ||
      borders.length > 1 ||
      !radius.length ||
      radius.length > 4 ||
      !radius.every((r) => finite(r) && r >= 0 && r === radius[0]) ||
      (layer.radius === undefined && layer.points?.some((point) => point.cornerRadius > 0))
    )
      return null;
    // SVG paints the stroke over the fill, unlike stacked CSS backgrounds.
    // Allow a translucent gradient only for a single unmasked rectangle.
    const fill = fills[0];
    const translucentGradient = layers.length === 1 && !layer.hasClippingMask && fill.type === 'gradient';
    if (
      !translucentGradient &&
      ((fill.opacity ?? 1) !== 1 ||
        (fill.type === 'color' || fill.fillType === 0
          ? fill.color?.a !== 1
          : !fill.gradient?.colorStops?.every((stop) => stop.color?.a === 1)))
    )
      return null;
    const background = paint(fill, frame, `fill${i}`);
    if (!background) return null;
    const rounded = Math.min(radius[0], frame.width / 2, frame.height / 2);
    const geometry = `width="${number(frame.width)}" height="${number(frame.height)}" rx="${number(rounded)}"`;
    let stroke = '';
    if (borders.length) {
      const border = borders[0];
      if (
        !insidePositions.includes(border.position) ||
        !finite(border.thickness) ||
        border.thickness <= 0 ||
        border.thickness * 2 >= Math.min(frame.width, frame.height)
      )
        return null;
      const color = paint(border, frame, `stroke${i}`);
      if (!color) return null;
      defs.push(`<clipPath id="clip${i}"><rect ${geometry}/></clipPath>`);
      stroke = ` stroke="${color}" stroke-width="${number(border.thickness * 2)}" clip-path="url(#clip${i})"`;
    }
    rects.push(
      `<g transform="translate(${number(frame.x - exported.x)} ${number(frame.y - exported.y)})"><rect ${geometry} fill="${background}"${stroke}/></g>`
    );
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${exported.width}" height="${exported.height}" viewBox="0 0 ${exported.width} ${exported.height}" preserveAspectRatio="none"><defs>${defs.join('')}</defs>${rects.join('')}</svg>`;
  const encoded = encodeSvg(svg);
  return { background: `url("data:image/svg+xml,${encoded}") 0 0 / 100% 100% no-repeat` };
};

// Opaque straight-sided panels retain their outline and linear paint in a self-contained SVG.
export const resolvePolygonSvg = (layer: SvgPaintLayer, style: Style): Style | null => {
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  if (
    !frame ||
    !exported ||
    layer.isClosed !== true ||
    !Array.isArray(layer.points) ||
    layer.points.length < 3 ||
    layer.points.length > 32 ||
    layer.booleanOperation !== -1 ||
    layer.hasClippingMask ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0) ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) ||
    uncheckedKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    enabled(layer.borders).length ||
    enabled(layer.shadow).length ||
    (style.transform && style.transform !== 'none') ||
    (style.filter && style.filter !== 'none') ||
    (style.opacity !== undefined && Number(style.opacity) !== 1) ||
    (layer.blur?.isEnabled && (layer.blur.type !== '背景模糊' || layer.blur.blurType !== 3)) ||
    frameKeys.some((key) => !finite(frame[key]) || !finite(exported[key])) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    exported.width <= 0 ||
    exported.height <= 0 ||
    frame.x !== exported.x ||
    frame.y !== exported.y ||
    frame.width !== exported.width ||
    exported.height > frame.height
  )
    return null;
  const fills = enabled(layer.fills);
  if (fills.length !== 1 || !supported_effect(fills[0]) || (fills[0].opacity ?? 1) !== 1) return null;
  const fill = fills[0];
  const colors =
    fill.type === 'color'
      ? [fill.color]
      : fill.type === 'gradient' && fill_css(fill, frame)
        ? fill.gradient.colorStops.map((stop) => stop.color)
        : [];
  const color = colors[0];
  // Opaque paint hides backdrop blur, so no blur filter is needed in the SVG.
  if (!color || !colors.every((c) => c?.a === 1 && color_css(c))) return null;
  const points = layer.points.map((vertex) => {
    if (
      vertex?.hasCurveFrom !== false ||
      vertex.hasCurveTo !== false ||
      ![vertex.point?.x, vertex.point?.y].every(finite) ||
      vertex.point.x < -1e-6 ||
      vertex.point.x > 1 + 1e-6 ||
      vertex.point.y < -1e-6 ||
      vertex.point.y > 1 + 1e-6 ||
      !finite(vertex.cornerRadius ?? 0) ||
      (vertex.cornerRadius ?? 0) < 0
    )
      return null;
    return {
      x: Math.max(0, Math.min(1, vertex.point.x)) * frame.width,
      y: Math.max(0, Math.min(1, vertex.point.y)) * frame.height,
      radius: vertex.cornerRadius ?? 0,
    };
  });
  if (points.some((p) => !p)) return null;
  const corners: { start: { x: number; y: number }; end: { x: number; y: number }; radius: number; sweep: number }[] =
    [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const previous = points[(i + points.length - 1) % points.length];
    const next = points[(i + 1) % points.length];
    if (!p || !previous || !next) return null;
    const a = { x: previous.x - p.x, y: previous.y - p.y };
    const b = { x: next.x - p.x, y: next.y - p.y };
    const al = Math.hypot(a.x, a.y);
    const bl = Math.hypot(b.x, b.y);
    if (al < 1e-6 || bl < 1e-6) return null;
    const angle = Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / al / bl)));
    const tangent = Math.tan(angle / 2);
    const distance = p.radius && tangent > 1e-6 ? Math.min(p.radius / tangent, al / 2, bl / 2) : 0;
    const radius = distance * tangent;
    corners.push({
      start: { x: p.x + (a.x / al) * distance, y: p.y + (a.y / al) * distance },
      end: { x: p.x + (b.x / bl) * distance, y: p.y + (b.y / bl) * distance },
      radius,
      sweep: a.x * b.y - a.y * b.x < 0 ? 1 : 0,
    });
  }
  const number = round;
  const position = (p: { x: number; y: number }) => `${number(p.x)} ${number(p.y)}`;
  const path = `${corners
    .map(
      (corner, i) =>
        `${i ? 'L' : 'M'} ${position(corner.start)} ` +
        (corner.radius > 1e-6
          ? `A ${number(corner.radius)} ${number(corner.radius)} 0 0 ${corner.sweep} ${position(corner.end)}`
          : `L ${position(corner.end)}`)
    )
    .join(' ')} Z`;
  let definitions = '';
  let paint = `rgb(${color.r},${color.g},${color.b})`;
  if (!colors.every((c) => color_css(c) === color_css(color))) {
    const gradient = fill.gradient;
    const stops = gradient.colorStops.slice().sort((a, b) => a.position - b.position);
    definitions = `<defs><linearGradient id="polygon-fill" gradientUnits="userSpaceOnUse" x1="${number(gradient.from.x * frame.width)}" y1="${number(gradient.from.y * frame.height)}" x2="${number(gradient.to.x * frame.width)}" y2="${number(gradient.to.y * frame.height)}">${stops.map((stop) => `<stop offset="${stop.position}" stop-color="${color_css(stop.color)}"/>`).join('')}</linearGradient></defs>`;
    paint = 'url(#polygon-fill)';
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${exported.width}" height="${exported.height}" viewBox="0 0 ${exported.width} ${exported.height}" preserveAspectRatio="none">${definitions}<path d="${path}" fill="${paint}"/></svg>`;
  const encoded = encodeSvg(svg);
  return { background: `url("data:image/svg+xml,${encoded}") 0 0 / 100% 100% no-repeat` };
};

// Only nearly full-span, thin dividers become CSS paint; markers, dashes and thick
// strokes stay with the bitmap.
export const resolveLine = (layer: SvgPaintLayer, style: Style): Style | null => {
  if (
    layer.ddsType !== undefined ||
    !lineBooleanOperations.includes(layer.booleanOperation) ||
    !Array.isArray(layer.points) ||
    layer.points.length !== 2 ||
    layer.hasClippingMask ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    (layer.rotation !== undefined && (!finite(layer.rotation) || Math.abs(layer.rotation) > 0.00001)) ||
    (layer.opacity !== undefined && (!finite(layer.opacity) || layer.opacity < 0 || layer.opacity > 100)) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0) ||
    layer.blur?.isEnabled ||
    layer.shouldBreakMaskChain ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) ||
    lineUncheckedKeys.some(
      (key) => layer[key] !== undefined && (!Array.isArray(layer[key]) || enabled(layer[key]).length)
    ) ||
    !Array.isArray(layer.borders) ||
    enabled(layer.borders).length !== 1 ||
    (style.transform && style.transform !== 'none') ||
    (style.filter && style.filter !== 'none') ||
    (style.boxShadow && style.boxShadow !== 'none') ||
    (style.opacity !== undefined && Number(style.opacity) !== 1) ||
    layer.borderOptions?.dashPattern?.length ||
    layer.borderOptions?.lineCapStyle ||
    layer.startMarkerType ||
    layer.endMarkerType
  )
    return null;
  const sourceBorder = enabled(layer.borders)[0];
  const border = sourceBorder && {
    ...sourceBorder,
    // Keep the original post-finite-gate opacity reread (including coercion/failure).
    opacity: ((sourceBorder.opacity ?? 1) * ((layer.opacity ?? 100) as number)) / 100,
  };
  const color = color_css(border?.color, border?.opacity);
  if (
    !supported_effect(sourceBorder) ||
    !supported_effect(border) ||
    border.type !== 'color' ||
    !color ||
    !centeredPositions.includes(border.position) ||
    !finite(border.thickness) ||
    border.thickness <= 0
  )
    return null;
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  if (
    !frame ||
    !exported ||
    frameKeys.some((key) => !finite(frame[key]) || !finite(exported[key])) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    exported.width <= 0 ||
    exported.height <= 0
  )
    return null;
  const pixels = (v: unknown) =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(v)
        ? Number(v.replace(/px$/, ''))
        : Number.NaN;
  const width = style.width === undefined ? exported.width : pixels(style.width);
  const height = style.height === undefined ? exported.height : pixels(style.height);
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return null;
  const points = layer.points.map((v) => {
    if (
      !v ||
      v.hasCurveFrom !== false ||
      v.hasCurveTo !== false ||
      (v.cornerRadius !== undefined && v.cornerRadius !== 0) ||
      ![v.point?.x, v.point?.y].every(finite)
    )
      return null;
    return { x: frame.x + v.point.x * frame.width - exported.x, y: frame.y + v.point.y * frame.height - exported.y };
  });
  if (
    points.some((p) => !p || p.x < -0.01 || p.y < -0.01 || p.x > exported.width + 0.01 || p.y > exported.height + 0.01)
  )
    return null;
  const a = points[0];
  const b = points[1];
  if (!a || !b) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return null;
  const horizontal = Math.abs(dx) >= exported.width - 0.51 && Math.abs(dy) <= 1 && exported.height <= 4;
  const vertical = Math.abs(dy) >= exported.height - 0.51 && Math.abs(dx) <= 1 && exported.width <= 4;
  if ((!horizontal && !vertical) || border.thickness > 1) return null;
  const unionLine = layer.booleanOperation === 0;
  // A flat CSS fill would extend a cropped union line to the full layout box.
  if (
    unionLine &&
    ((horizontal ? frame.width - exported.width : frame.height - exported.height) > 0.01 ||
      Math.abs(horizontal ? dy : dx) > 1e-6 ||
      layer.blur?.isEnabled)
  )
    return null;
  const upright = !horizontal && vertical;
  const across = upright ? exported.width : exported.height;
  const span = upright ? exported.height : exported.width;
  const startAlong = upright ? a.y : a.x;
  const endAlong = upright ? b.y : b.x;
  const centerAcross = upright ? a.x : a.y;
  const axisAligned =
    Math.abs(upright ? dx : dy) < 1e-6 &&
    Math.abs(Math.min(startAlong, endAlong)) < 0.01 &&
    Math.abs(Math.max(startAlong, endAlong) - span) < 0.01 &&
    Number.isInteger(across);
  // Endpoint-padded union lines cannot use the CSS box as their paint box,
  // but retain the existing flat color fallback. Axis-aligned lines must use
  // the row/column coverage proof below so fractional coverage stays explicit.
  if (!axisAligned && unionLine) return { background: color };
  // Axis-aligned exports contain column/row coverage, not a fully opaque 2px stroke.
  if (axisAligned) {
    const entries = Array.from({ length: across }, (_, row) => {
      const coverage = Math.max(
        0,
        Math.min(row + 1, centerAcross + border.thickness / 2) - Math.max(row, centerAcross - border.thickness / 2)
      );
      const alpha = Math.round(border.color.a * (border.opacity ?? 1) * coverage * 255) / 255;
      return { alpha, color: color_css({ ...border.color, a: alpha }) as string };
    });
    const colors = entries.map((entry) => entry.color);
    // A mask may crop the export across the stroke. Only the rows/columns inside
    // the CSS box may paint it; fractional stroke coverage uses its containing
    // CSS pixel row/column, and uncropped 1px boxes may paint adjacent export
    // rows through a zero-blur shadow rather than flattening them opaque.
    const boxAcross = upright ? width : height;
    const startRaw = boxAcross === across ? 0 : (upright ? frame.x : frame.y) - (upright ? exported.x : exported.y);
    const start =
      Math.abs(startRaw - Math.round(startRaw)) <= 0.01 ? Math.round(startRaw) : Math.floor(startRaw + 1e-6);
    if (
      !Number.isInteger(boxAcross) ||
      boxAcross < 1 ||
      !Number.isInteger(start) ||
      start < 0 ||
      start + boxAcross > across
    )
      return null;
    const sliced = colors.slice(start, start + boxAcross);
    // A null color from an out-of-range channel made the original string method below throw;
    // the assertion keeps that native failure instead of inventing a fallback.
    const paint = (
      sliced.every((c) => c === sliced[0])
        ? sliced[0]
        : `linear-gradient(${upright ? 90 : 180}deg, ${sliced.map((c, i) => `${c} ${((i / sliced.length) * 100).toString()}%, ${c} ${(((i + 1) / sliced.length) * 100).toString()}%`).join(', ')})`
    ) as string;
    const alongBox = upright ? height : width;
    const alongExport = upright ? exported.height : exported.width;
    // A 0.5px centered stroke whose continuous center sits on the CSS half-pixel grid
    // can be painted as one CSS-pixel band at the same total ink: rasterization then
    // yields two half-covered device rows at DPR2 and two quarter-covered rows at DPR1.
    // Off-grid centers and cropped lengths stay with the row-coverage expression below.
    const centerRel = centerAcross - start;
    if (
      border.thickness === 0.5 &&
      boxAcross === 1 &&
      across === 2 &&
      alongBox === alongExport &&
      Math.abs(centerRel * 2 - Math.round(centerRel * 2)) <= 1e-3
    ) {
      const alpha = Math.round(border.color.a * (border.opacity ?? 1) * (border.thickness / boxAcross) * 255) / 255;
      const delta = Math.round((centerRel - boxAcross / 2) * 1e6) / 1e6;
      return {
        background: color_css({ ...border.color, a: alpha }) as string,
        ...(delta === 0 ? {} : { transform: `${upright ? 'translateX' : 'translateY'}(${delta}px)` }),
      };
    }
    // A crop along the stroke keeps the visible length exact instead of stretching it.
    if (alongBox !== alongExport) {
      return {
        backgroundImage: paint.startsWith('linear-gradient(') ? paint : `linear-gradient(${paint}, ${paint})`,
        backgroundPosition: '0 0',
        backgroundRepeat: 'no-repeat',
        backgroundSize: upright ? `100% ${alongExport}px` : `${alongExport}px 100%`,
      };
    }
    const shadows =
      boxAcross === 1
        ? entries.flatMap((entry, row) => {
            if (row === start || !(entry.alpha > 0)) return [];
            const delta = row - start;
            return [`${upright ? delta : 0}px ${upright ? 0 : delta}px 0 0 ${entry.color}`];
          })
        : [];
    return { background: paint, ...(shadows.length ? { boxShadow: shadows.join(', ') } : {}) };
  }
  // A stroke cropped along its own axis is only reproducible from export rows;
  // stretching it back to the uncropped length would invent paint.
  if ((upright ? frame.height - exported.height : frame.width - exported.width) > 0.01) return null;
  const sx = width / exported.width;
  const sy = height / exported.height;
  const normalLength = Math.hypot(-dy / distance / sx, dx / distance / sy);
  const nx = -dy / distance / sx / normalLength;
  const ny = dx / distance / sy / normalLength;
  const length = Math.abs(width * nx) + Math.abs(height * ny);
  const center = (a.x * sx - width / 2) * nx + (a.y * sy - height / 2) * ny + length / 2;
  const half = border.thickness / normalLength / 2;
  const antialias = 0.5 / normalLength;
  const peak = color_css(border.color, (border.opacity ?? 1) * border.thickness);
  const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
  const start = round6(((center - half - antialias) / length) * 100);
  const innerStart = round6(((center + half - antialias) / length) * 100);
  const innerEnd = round6(((center - half + antialias) / length) * 100);
  const end = round6(((center + half + antialias) / length) * 100);
  const angle = round6((Math.atan2(nx, -ny) * 180) / Math.PI);
  return {
    background: `linear-gradient(${angle}deg, transparent ${start}%, ${peak} ${innerStart}%, ${peak} ${innerEnd}%, transparent ${end}%)`,
  };
};
