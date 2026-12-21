import type { RoundedBorderShapeEvidence } from '../../../source/rounded-shape.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface ShapeBoxNode {
  type?: unknown;
  layerId?: unknown;
  bounds?: Partial<Bounds>;
  style: Style;
  convertedFrom?: { sourceImage?: unknown };
}
type ShapeIndex = VectorFactIndex<'shape'>;

const frameKeys = ['x', 'y', 'width', 'height'] as const;
const boundsKeys = ['left', 'top', 'width', 'height'] as const;
const neutral = (value: unknown) =>
  value === undefined || value === null || value === '' || value === 'none' || value === 'normal';
const close = (a: unknown, b: unknown) => finite(a) && finite(b) && Math.abs(a - b) <= 1e-6;
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

const rgba = (value: unknown): [number, number, number, number] | null => {
  if (typeof value !== 'string') return null;
  const match = /^rgba?\(([^)]+)\)$/.exec(value.trim());
  if (!match) return null;
  const tokens = match[1].split(',').map((part) => Number(part.trim()));
  if (tokens.length < 3 || tokens.length > 4 || !tokens.every(Number.isFinite)) return null;
  const [r, g, b, a = 1] = tokens;
  return [r, g, b, a];
};
const sameColor = (a: unknown, b: unknown) => {
  const left = rgba(a),
    right = rgba(b);
  return Boolean(left && right && left.every((value, i) => Math.abs(value - right[i]) <= 1e-6));
};
const uniformRadius = (value: unknown): number | null => {
  if (typeof value !== 'string') return null;
  const tokens = value.trim().split(/\s+/);
  if (!tokens.length || tokens.length > 4) return null;
  const radii: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)px$/.exec(token);
    if (!match) return null;
    radii.push(Number(match[1]));
  }
  return radii.every((radius) => Math.abs(radius - (radii[0] as number)) <= 1e-6) ? (radii[0] as number) : null;
};
const paddingPx = (value: unknown): [number, number, number, number] | null => {
  if (typeof value !== 'string') return null;
  const tokens = value.trim().split(/\s+/);
  if (!tokens.length || tokens.length > 4) return null;
  const values: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)px$/.exec(token);
    if (!match) return null;
    values.push(Number(match[1]));
  }
  const [top, right = top, bottom = top, left = right] = values as number[];
  return [top, right, bottom, left];
};
const noEffectConflicts = (style: Style) =>
  ['boxShadow', 'clipPath', 'mask', 'maskImage', 'outline', 'backgroundBlendMode', 'mixBlendMode', 'isolation'].every(
    (key) => neutral(style[key])
  ) &&
  (style.opacity === undefined || style.opacity === 1 || style.opacity === '1') &&
  !Object.keys(style).some(
    (key) => /^border(?:Top|Right|Bottom|Left)/.test(key) || (/^borderRadius/.test(key) && key !== 'borderRadius')
  );
const noPaintConflicts = (style: Style) => noEffectConflicts(style) && neutral(style.border);

const applyRoundedBorder = (
  frame: Partial<Record<(typeof frameKeys)[number], unknown>> | undefined,
  bounds: readonly [unknown, unknown, unknown, unknown],
  entry: RoundedBorderShapeEvidence,
  style: Style
) => {
  if (!frame) return false;
  const fx = frame.x,
    fy = frame.y,
    fw = frame.width,
    fh = frame.height;
  const source = [fx, fy, fw, fh] as const;
  if (
    !source.every(finite) ||
    !boundsKeys.every((_, i) => close(bounds[i], source[i])) ||
    style.borderRadius !== undefined ||
    !neutral(style.backgroundColor) ||
    !neutral(style.background) ||
    !neutral(style.backgroundImage) ||
    !noEffectConflicts(style) ||
    ['borderStyle', 'borderColor', 'transform', 'filter', 'backdropFilter'].some((key) => !neutral(style[key]))
  )
    return false;
  const match = /^(\d+(?:\.\d+)?)px\s+solid\s+(.+)$/i.exec(String(style.border ?? '').trim());
  if (!match) return false;
  const thickness = Number(match[1]);
  if (!close(thickness, entry.thickness) || !sameColor(match[2].trim(), entry.color)) return false;
  if (style.borderWidth !== undefined && !close(style.borderWidth, entry.thickness)) return false;
  style.borderRadius = `${round6(entry.radius)}px`;
  return true;
};

export const applySourceShapeBox = (node: ShapeBoxNode | null | undefined, index: ShapeIndex | null | undefined) => {
  if (!node || node.type !== 'block') return false;
  const layerId = node.layerId;
  if (layerId === undefined || !index) return false;
  const style = node.style;
  if (!style) return false;
  const rawBounds = node.bounds;
  if (!rawBounds) return false;
  const bounds = [rawBounds.left, rawBounds.top, rawBounds.width, rawBounds.height] as const;
  if (!bounds.every(finite)) return false;
  const entry = readVectorFact(index, 'shape', layerId);
  if (!entry) return false;
  if ('kind' in entry) {
    if (entry.kind !== 'roundedBorder') return false;
    return applyRoundedBorder(entry.layer.layerOriginFrame, bounds, entry, style);
  }
  if ('radii' in entry || entry.circle || typeof entry.radius !== 'number' || entry.radius <= 0) return false;
  const layer = entry.layer;
  const frame = layer?.layerOriginFrame;
  if (!frame) return false;
  const fx = frame.x,
    fy = frame.y,
    fw = frame.width,
    fh = frame.height;
  if (![fx, fy, fw, fh].every(finite)) return false;
  const [left, top, width, height] = bounds as [number, number, number, number];
  const dx = (fx as number) - left;
  const dy = (fy as number) - top;
  const dw = (fw as number) - width;
  const dh = (fh as number) - height;
  if (![dx, dy, dw, dh].every((delta) => Math.abs(delta) <= 0.5 + 1e-6)) return false;
  if ([dx, dy, dw, dh].every((delta) => Math.abs(delta) <= 1e-6)) return false;
  const noMotion = ['transform', 'filter', 'backdropFilter'].every((key) => neutral(style[key]));
  if (!noMotion || !noPaintConflicts(style)) return false;
  if (style.borderWidth !== undefined && !neutral(style.borderWidth)) return false;

  // A rounded export can be one half CSS px taller/wider than the schema box.
  // Extend only the missing bottom band when the node already paints the same
  // solid fill+radius, without moving children or following flow.
  if (Math.abs(dx) <= 1e-6 && Math.abs(dy) <= 1e-6 && Math.abs(dw) <= 1e-6 && dh > 1e-6 && dh <= 0.5 + 1e-6) {
    const color = rgba(entry.color);
    if (
      !color ||
      color[3] !== 1 ||
      !sameColor(style.backgroundColor, entry.color) ||
      uniformRadius(style.borderRadius) !== entry.radius ||
      !neutral(style.background) ||
      !neutral(style.backgroundImage) ||
      (style.overflow !== undefined && !['visible', ''].includes(String(style.overflow))) ||
      (style.overflowX !== undefined && !['visible', ''].includes(String(style.overflowX))) ||
      (style.overflowY !== undefined && !['visible', ''].includes(String(style.overflowY)))
    )
      return false;
    style.boxShadow = `0 ${round6(dh)}px 0 0 ${entry.color}`;
    return true;
  }

  // A half-pixel offset from a rounded source frame (e.g. y=327.5 vs schema
  // top=328): paint the source shape in CSS, translate the box onto the source
  // frame and shift padding oppositely so children keep their page positions.
  if (
    Math.abs(dx) <= 1e-6 &&
    Math.abs(dw) <= 1e-6 &&
    Math.abs(dh) <= 1e-6 &&
    Math.abs(dy) > 1e-6 &&
    Math.abs(dy) <= 0.5 + 1e-6 &&
    style.background !== undefined &&
    style.borderRadius === undefined &&
    neutral(style.backgroundColor) &&
    neutral(style.boxShadow) &&
    node.convertedFrom?.sourceImage === layer?.ddsImage?.imageUrl &&
    typeof layer?.ddsImage?.imageUrl === 'string' &&
    /url\(/.test(String(style.background ?? style.backgroundImage ?? ''))
  ) {
    const padding = paddingPx(style.padding);
    if (
      !padding ||
      ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].some((key) => style[key] !== undefined) ||
      style.border !== undefined
    )
      return false;
    const [topPadding, rightPadding, bottomPadding, leftPadding] = padding;
    const nextTop = topPadding - dy;
    const nextBottom = bottomPadding + dy;
    if (nextTop < -1e-6 || nextBottom < -1e-6) return false;
    for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
      delete style[key];
    style.backgroundColor = entry.color;
    style.borderRadius = `${round6(entry.radius)}px`;
    if (typeof entry.boxShadow === 'string' && entry.boxShadow) style.boxShadow = entry.boxShadow;
    style.transform = `translateY(${round6(dy)}px)`;
    style.padding = `${round6(nextTop)}px ${round6(rightPadding)}px ${round6(nextBottom)}px ${round6(leftPadding)}px`;
    return true;
  }
  return false;
};
