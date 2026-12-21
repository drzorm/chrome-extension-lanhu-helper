import { isFiniteNumber as finite, roundCssLength as round } from '../../style/css-values.mts';

interface Point {
  x: number;
  y: number;
}
interface HandlePoint {
  anchor?: { x?: unknown; y?: unknown } | null;
  forward?: { x?: unknown; y?: unknown } | null;
  backward?: { x?: unknown; y?: unknown } | null;
}
interface Subpath {
  closedSubpath?: unknown;
  points?: unknown;
}
interface PathComponent {
  shapeOperation?: unknown;
  subpathListKey?: unknown;
}
interface StrokeStyle {
  strokeEnabled?: unknown;
  fillEnabled?: unknown;
  strokeStyleLineDashOffset?: { value?: unknown } | null;
  strokeStyleLineWidth?: unknown;
  strokeStyleLineCapType?: unknown;
  strokeStyleLineJoinType?: unknown;
  strokeStyleLineAlignment?: unknown;
  strokeStyleMiterLimit?: unknown;
  strokeStyleScaleLock?: unknown;
  strokeStyleStrokeAdjust?: unknown;
  strokeStyleBlendMode?: unknown;
  strokeStyleOpacity?: { value?: unknown; units?: unknown } | null;
  strokeStyleLineDashSet?: unknown;
  strokeStyleContent?: unknown;
}
interface InnerGlowEffect {
  enabled?: unknown;
  present?: unknown;
  mode?: unknown;
  glowTechnique?: unknown;
  innerGlowSource?: unknown;
  noise?: { value?: unknown } | null;
  shadingNoise?: { value?: unknown } | null;
  inputRange?: { value?: unknown } | null;
  color?: { red?: unknown; green?: unknown; blue?: unknown } | null;
  opacity?: { value?: unknown; units?: unknown } | null;
  blur?: unknown;
  chokeMatte?: unknown;
}
interface ShapeLayer {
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
  blendOptions?: { mode?: unknown; fillOpacity?: { value?: unknown; units?: unknown } | null } | null;
  blur?: { isEnabled?: unknown } | null;
  layers?: unknown;
  fill?: { class?: unknown; color?: { red?: unknown; green?: unknown; blue?: unknown } | null } | null;
  strokeStyle?: StrokeStyle | null;
  layerEffects?: Record<string, unknown> | null;
  path?: { pathComponents?: unknown } | null;
  _orgBounds?: { top?: unknown; left?: unknown; bottom?: unknown; right?: unknown } | null;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  realFrame?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown } | null;
  ddsImages?: { orgUrl?: unknown; base?: unknown } | null;
  hasExportDDSImage?: unknown;
}

export interface PsInnerGlowSvgEvidence {
  image: string;
  width: number;
  height: number;
  frame: { x: number; y: number; width: number; height: number };
  exportFrame: { x: number; y: number; width: number; height: number };
  background: string;
  signature: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const closeTo = (value: unknown, expected: number) => finite(value) && Math.abs(value - expected) <= 1e-6;
const number = (value: number) => round(value);
const encodeSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const dormantStrokeKeys = new Set([
  'strokeStyleVersion',
  'strokeEnabled',
  'fillEnabled',
  'strokeStyleLineWidth',
  'strokeStyleLineDashOffset',
  'strokeStyleMiterLimit',
  'strokeStyleLineCapType',
  'strokeStyleLineJoinType',
  'strokeStyleLineAlignment',
  'strokeStyleScaleLock',
  'strokeStyleStrokeAdjust',
  'strokeStyleLineDashSet',
  'strokeStyleBlendMode',
  'strokeStyleOpacity',
  'strokeStyleContent',
  'strokeStyleResolution',
]);
const dormantStroke = (stroke: unknown): boolean => {
  if (stroke === undefined || stroke === null) return true;
  if (!isRecord(stroke) || stroke.strokeEnabled !== false) return false;
  if (!Object.keys(stroke).every((key) => dormantStrokeKeys.has(key))) return false;
  if (stroke.fillEnabled === false) return false;
  const content = stroke.strokeStyleContent;
  if (content === undefined || content === null) return true;
  return isRecord(content) && Object.keys(content).every((key) => key === 'color');
};
const readBlendFillOpacity = (layer: ShapeLayer): number | null => {
  const options = layer.blendOptions;
  if (options === undefined || options === null) return 100;
  if (!isRecord(options)) return null;
  if (options.mode !== undefined && options.mode !== 'normal' && options.mode !== 'passThrough') return null;
  const fillOpacity = options.fillOpacity;
  if (fillOpacity === undefined) return 100;
  if (
    !isRecord(fillOpacity) ||
    !finite(fillOpacity.value) ||
    fillOpacity.value !== 100 ||
    (fillOpacity.units !== undefined && fillOpacity.units !== 'percentUnit')
  )
    return null;
  return 100;
};

const readFrame = (layer: ShapeLayer) => {
  const bounds = layer._orgBounds;
  if (
    !isRecord(bounds) ||
    !finite(bounds.left) ||
    !finite(bounds.top) ||
    !finite(bounds.right) ||
    !finite(bounds.bottom)
  )
    return null;
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  if (!(width > 0) || !(height > 0)) return null;
  const frame = { x: bounds.left, y: bounds.top, width, height };
  if (
    !closeTo(layer.left, frame.x) ||
    !closeTo(layer.top, frame.y) ||
    !closeTo(layer.width, frame.width) ||
    !closeTo(layer.height, frame.height)
  )
    return null;
  const real = layer.realFrame;
  if (!real || !finite(real.left) || !finite(real.top) || !finite(real.width) || !finite(real.height)) return null;
  if (!(real.width > 0) || !(real.height > 0)) return null;
  const exportFrame = { x: real.left, y: real.top, width: real.width, height: real.height };
  if (
    exportFrame.x > frame.x + 1e-6 ||
    exportFrame.y > frame.y + 1e-6 ||
    exportFrame.x + exportFrame.width < frame.x + frame.width - 1e-6 ||
    exportFrame.y + exportFrame.height < frame.y + frame.height - 1e-6
  )
    return null;
  return { frame, exportFrame };
};

const readInnerGlow = (layer: ShapeLayer) => {
  const effects = layer.layerEffects;
  if (!isRecord(effects)) return null;
  const keys = Object.keys(effects);
  if (keys.length !== 1 || keys[0] !== 'innerGlow') return null;
  const glow = effects.innerGlow as InnerGlowEffect | null | undefined;
  if (!isRecord(glow) || glow.enabled !== true || glow.present === false) return null;
  if (glow.mode !== undefined && glow.mode !== 'normal') return null;
  if (glow.glowTechnique !== undefined && glow.glowTechnique !== 'softMatte') return null;
  if (glow.innerGlowSource !== undefined && glow.innerGlowSource !== 'edgeGlow') return null;
  const numericValue = (entry: unknown, fallback: number) =>
    entry === undefined || entry === null
      ? fallback
      : isRecord(entry) && finite(entry.value)
        ? entry.value
        : Number.NaN;
  if (numericValue(glow.noise, 0) !== 0 || numericValue(glow.shadingNoise, 0) !== 0) return null;
  if (numericValue(glow.inputRange, 50) !== 50) return null;
  const color = glow.color;
  if (!color || !isRecord(color)) return null;
  const { red, green, blue } = color;
  if (!finite(red) || !finite(green) || !finite(blue)) return null;
  if (red < 0 || red > 255 || green < 0 || green > 255 || blue < 0 || blue > 255) return null;
  const opacity = glow.opacity;
  if (!opacity || !isRecord(opacity) || !finite(opacity.value) || opacity.value < 0 || opacity.value > 100) return null;
  if (opacity.units !== undefined && opacity.units !== 'percentUnit') return null;
  if (!finite(glow.blur) || glow.blur < 0) return null;
  if (!finite(glow.chokeMatte) || glow.chokeMatte !== 0) return null;
  return {
    color: [Math.round(red), Math.round(green), Math.round(blue)] as const,
    opacity: number(opacity.value / 100),
    blur: glow.blur,
  };
};

const readPath = (shape: ShapeLayer, frame: { x: number; y: number; width: number; height: number }) => {
  const path = shape.path;
  if (!path || typeof path !== 'object') return null;
  const components = path.pathComponents;
  if (!Array.isArray(components) || components.length !== 1) return null;
  const component = components[0] as PathComponent | null | undefined;
  if (
    !component ||
    component.shapeOperation !== 'add' ||
    !Array.isArray(component.subpathListKey) ||
    component.subpathListKey.length !== 1
  )
    return null;
  const subpath = component.subpathListKey[0] as Subpath | null | undefined;
  if (!subpath || subpath.closedSubpath !== true || !Array.isArray(subpath.points)) return null;
  if (subpath.points.length < 3 || subpath.points.length > 4096) return null;
  const anchors: Point[] = [];
  const forwards: (Point | null)[] = [];
  const backwards: (Point | null)[] = [];
  const inFrame = (point: Point) =>
    point.x >= frame.x - 0.05 &&
    point.x <= frame.x + frame.width + 0.05 &&
    point.y >= frame.y - 0.05 &&
    point.y <= frame.y + frame.height + 0.05;
  for (const entry of subpath.points) {
    if (!isRecord(entry) || !isRecord(entry.anchor)) return null;
    const { x, y } = entry.anchor as { x?: unknown; y?: unknown };
    if (!finite(x) || !finite(y)) return null;
    const anchor = { x, y };
    if (!inFrame(anchor)) return null;
    const controls: (Point | null)[] = [];
    for (const key of ['forward', 'backward'] as const) {
      const handle = (entry as HandlePoint)[key];
      if (handle === undefined || handle === null) {
        controls.push(null);
        continue;
      }
      if (!isRecord(handle) || !finite(handle.x) || !finite(handle.y)) return null;
      const point = { x: handle.x, y: handle.y };
      if (!inFrame(point)) return null;
      controls.push(point);
    }
    anchors.push(anchor);
    forwards.push(controls[0]);
    backwards.push(controls[1]);
  }
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const local = (point: Point) => ({ x: number(point.x - frame.x), y: number(point.y - frame.y) });
  const drawn: string[] = [];
  for (let index = 0; index < anchors.length; index += 1) {
    const nextIndex = (index + 1) % anchors.length;
    const start = anchors[index];
    const end = anchors[nextIndex];
    const control1 = forwards[index] ?? start;
    const control2 = backwards[nextIndex] ?? end;
    const straight = distance(control1, start) <= 1e-6 && distance(control2, end) <= 1e-6;
    if (distance(start, end) <= 1e-6) {
      if (!straight) return null;
      continue;
    }
    if (straight) {
      const point = local(end);
      drawn.push(`L ${point.x} ${point.y}`);
    } else {
      const first = local(control1);
      const second = local(control2);
      const point = local(end);
      drawn.push(`C ${first.x} ${first.y} ${second.x} ${second.y} ${point.x} ${point.y}`);
    }
  }
  if (!drawn.length) return null;
  const xs = anchors.map((point) => point.x);
  const ys = anchors.map((point) => point.y);
  if (Math.max(...xs) - Math.min(...xs) < 1e-6 || Math.max(...ys) - Math.min(...ys) < 1e-6) return null;
  const origin = local(anchors[0]);
  return `M ${origin.x} ${origin.y} ${drawn.join(' ')} Z`;
};

export const compilePsInnerGlowSvg = (value: unknown): PsInnerGlowSvgEvidence | null => {
  if (!isRecord(value)) return null;
  const layer = value as ShapeLayer;
  if (layer.type !== 'shapeLayer') return null;
  if (
    layer.visible === false ||
    layer.isVisible === false ||
    layer.clipped === true ||
    layer.hasClippingMask === true ||
    layer.shouldBreakMaskChain === true ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0 && layer.blendMode !== 'normal')
  )
    return null;
  if (layer.blur !== undefined && layer.blur !== null) {
    if (!isRecord(layer.blur) || layer.blur.isEnabled === true) return null;
  }
  if (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) return null;
  if (readBlendFillOpacity(layer) !== 100) return null;
  const fill = layer.fill;
  if (!fill || !isRecord(fill) || fill.class !== 'solidColorLayer' || !fill.color || !isRecord(fill.color)) return null;
  const { red, green, blue } = fill.color;
  if (!finite(red) || !finite(green) || !finite(blue)) return null;
  if (red < 0 || red > 255 || green < 0 || green > 255 || blue < 0 || blue > 255) return null;
  if (!dormantStroke(layer.strokeStyle)) return null;
  const glow = readInnerGlow(layer);
  if (!glow) return null;
  if (layer.hasExportDDSImage !== true) return null;
  const dds = layer.ddsImages;
  if (!isRecord(dds) || typeof dds.orgUrl !== 'string' || !/^https:\/\//.test(dds.orgUrl)) return null;
  if (dds.base !== undefined && dds.base !== 'Web @1x') return null;
  const frames = readFrame(layer);
  if (!frames) return null;
  const path = readPath(layer, frames.frame);
  if (!path) return null;
  const width = number(frames.frame.width);
  const height = number(frames.frame.height);
  const sigma = number(glow.blur * 0.425);
  const fillPaint = `rgb(${Math.round(red)},${Math.round(green)},${Math.round(blue)})`;
  const glowPaint = `rgb(${glow.color[0]},${glow.color[1]},${glow.color[2]})`;
  const opacity = glow.opacity === 1 ? '' : ` flood-opacity="${number(glow.opacity)}"`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">` +
    `<defs><filter id="innerGlow" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">` +
    `<feGaussianBlur in="SourceAlpha" stdDeviation="${sigma}" result="blur"/>` +
    `<feComponentTransfer in="blur" result="fade"><feFuncA type="linear" slope="-2" intercept="2"/></feComponentTransfer>` +
    `<feComposite in="fade" in2="SourceAlpha" operator="in" result="mask"/>` +
    `<feFlood flood-color="${glowPaint}"${opacity} result="color"/>` +
    `<feComposite in="color" in2="mask" operator="in" result="glow"/>` +
    `<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="glow"/></feMerge>` +
    `</filter></defs><path d="${path}" fill="${fillPaint}" filter="url(#innerGlow)"/></svg>`;
  const background = `url("data:image/svg+xml,${encodeSvg(svg)}") 0 0 / 100% 100% no-repeat`;
  const signature = [
    dds.orgUrl,
    background,
    frames.frame.x,
    frames.frame.y,
    frames.frame.width,
    frames.frame.height,
    frames.exportFrame.x,
    frames.exportFrame.y,
    frames.exportFrame.width,
    frames.exportFrame.height,
  ].join('|');
  return {
    image: dds.orgUrl,
    width: frames.frame.width,
    height: frames.frame.height,
    frame: frames.frame,
    exportFrame: frames.exportFrame,
    background,
    signature,
  };
};
