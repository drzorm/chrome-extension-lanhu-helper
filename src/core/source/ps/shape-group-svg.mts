import { isFiniteNumber as finite, roundCssLength as round } from '../../style/css-values.mts';

interface Point {
  x: number;
  y: number;
}
interface AnchorPoint {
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
interface GradientContent {
  type?: unknown;
  angle?: { value?: unknown; units?: unknown } | null;
  reverse?: unknown;
  align?: unknown;
  scale?: { value?: unknown; units?: unknown } | null;
  offset?: {
    horizontal?: { value?: unknown; units?: unknown } | null;
    vertical?: { value?: unknown; units?: unknown } | null;
  } | null;
  gradient?: { colors?: unknown; transparency?: unknown } | null;
}
interface PsFill extends GradientContent {
  class?: unknown;
}
interface StrokeStyle {
  strokeEnabled?: unknown;
  fillEnabled?: unknown;
  strokeStyleLineWidth?: unknown;
  strokeStyleLineDashOffset?: { value?: unknown } | null;
  strokeStyleMiterLimit?: unknown;
  strokeStyleLineCapType?: unknown;
  strokeStyleLineJoinType?: unknown;
  strokeStyleLineAlignment?: unknown;
  strokeStyleScaleLock?: unknown;
  strokeStyleStrokeAdjust?: unknown;
  strokeStyleBlendMode?: unknown;
  strokeStyleOpacity?: { value?: unknown; units?: unknown } | null;
  strokeStyleLineDashSet?: unknown;
  strokeStyleContent?: unknown;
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
  layerEffects?: unknown;
  fill?: PsFill | null;
  strokeStyle?: StrokeStyle | null;
  path?: { pathComponents?: unknown } | null;
}
interface GroupLayer extends ShapeLayer {
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  _orgBounds?: { top?: unknown; left?: unknown; bottom?: unknown; right?: unknown } | null;
  realFrame?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown } | null;
  ddsImages?: { orgUrl?: unknown; base?: unknown } | null;
  hasExportDDSImage?: unknown;
}

export interface PsShapeGroupSvgEvidence {
  image: string;
  width: number;
  height: number;
  background: string;
  signature: string;
}
export type PsShapeLayerPaintEvidence =
  | {
      kind: 'fillGradientCss';
      image: string;
      width: number;
      height: number;
      background: string;
      clipPath: string;
      signature: string;
    }
  | {
      kind: 'insideStrokeSvg';
      image: string;
      width: number;
      height: number;
      background: string;
      signature: string;
    };

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface LinearGradientStop {
  position: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
}
interface LinearGradient {
  direction: 'to-right' | 'to-left' | 'to-top' | 'to-bottom';
  stops: LinearGradientStop[];
}
interface CompiledPaint {
  kind: 'fill' | 'stroke';
  path: string;
  points: Point[];
  bbox: Frame;
  gradient: LinearGradient;
  strokeWidth?: number;
  miterLimit?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const closeTo = (value: unknown, expected: number) => finite(value) && Math.abs(value - expected) <= 1e-6;
const number = (value: number) => round(value);
const encodeSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const knownEffectKeys = new Set([
  'innerGlow',
  'outerGlow',
  'dropShadow',
  'innerShadow',
  'bevelEmboss',
  'satin',
  'colorOverlay',
  'gradientFill',
  'patternOverlay',
  'patternFill',
  'frameFX',
  'stroke',
  'overlay',
  'solidColor',
]);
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

// PS writes a disabled layer style under an explicit master switch; the
// remaining metadata is inert and must stay known rather than guessed away.
const effectsOff = (effects: unknown): boolean => {
  if (effects === undefined || effects === null) return true;
  if (!isRecord(effects) || effects.masterFXSwitch !== false) return false;
  return Object.keys(effects).every((key) => key === 'masterFXSwitch' || knownEffectKeys.has(key));
};

const dormantStroke = (stroke: unknown): boolean => {
  if (stroke === undefined || stroke === null) return true;
  if (!isRecord(stroke) || stroke.strokeEnabled !== false) return false;
  if (!Object.keys(stroke).every((key) => dormantStrokeKeys.has(key))) return false;
  const content = stroke.strokeStyleContent;
  if (content === undefined || content === null) return true;
  return isRecord(content) && Object.keys(content).every((key) => key === 'color');
};

const readDimensions = (source: { value?: unknown; units?: unknown } | null | undefined, expected: number) => {
  if (source === undefined || source === null) return true;
  return (
    isRecord(source) &&
    finite(source.value) &&
    source.value === expected &&
    (source.units === undefined || source.units === 'percentUnit')
  );
};

const readGradient = (source: unknown): LinearGradient | null => {
  if (!isRecord(source) || source.type !== 'linear') return null;
  const angle = source.angle;
  if (!isRecord(angle) || !finite(angle.value) || (angle.units !== undefined && angle.units !== 'angleUnit'))
    return null;
  if (source.reverse === true || source.align !== true) return null;
  if (!readDimensions(source.scale as { value?: unknown; units?: unknown } | null | undefined, 100)) return null;
  const offset = source.offset;
  if (offset !== undefined && offset !== null) {
    if (!isRecord(offset)) return null;
    if (
      !readDimensions(offset.horizontal as { value?: unknown; units?: unknown } | null | undefined, 0) ||
      !readDimensions(offset.vertical as { value?: unknown; units?: unknown } | null | undefined, 0)
    )
      return null;
  }
  const normalized = ((angle.value % 360) + 360) % 360;
  const quarter = Math.round(normalized / 90);
  if (Math.abs(normalized - quarter * 90) > 1e-6) return null;
  const direction = quarter === 0 ? 'to-right' : quarter === 1 ? 'to-top' : quarter === 2 ? 'to-left' : 'to-bottom';
  const gradient = source.gradient;
  if (!isRecord(gradient) || !Array.isArray(gradient.colors) || gradient.colors.length < 2) return null;
  const colors: { location: number; r: number; g: number; b: number }[] = [];
  for (const entry of gradient.colors) {
    if (!isRecord(entry) || !isRecord(entry.color)) return null;
    const { red, green, blue } = entry.color;
    if (!finite(red) || !finite(green) || !finite(blue)) return null;
    if (red < 0 || red > 255 || green < 0 || green > 255 || blue < 0 || blue > 255) return null;
    if (!finite(entry.location) || entry.location < 0 || entry.location > 4096) return null;
    if (entry.midpoint !== undefined && entry.midpoint !== 50) return null;
    colors.push({ location: entry.location, r: red, g: green, b: blue });
  }
  colors.sort((a, b) => a.location - b.location);
  if (colors.some((stop, index) => index > 0 && stop.location === colors[index - 1].location)) return null;
  const rawTransparency = gradient.transparency;
  let transparency: { location: number; alpha: number }[];
  if (rawTransparency === undefined || rawTransparency === null) {
    transparency = [
      { location: 0, alpha: 1 },
      { location: 4096, alpha: 1 },
    ];
  } else {
    if (!Array.isArray(rawTransparency) || rawTransparency.length === 0) return null;
    transparency = [];
    for (const entry of rawTransparency) {
      if (!isRecord(entry) || !isRecord(entry.opacity)) return null;
      const opacity = entry.opacity;
      if (!finite(opacity.value) || opacity.value < 0 || opacity.value > 100) return null;
      if (opacity.units !== undefined && opacity.units !== 'percentUnit') return null;
      if (!finite(entry.location) || entry.location < 0 || entry.location > 4096) return null;
      if (entry.midpoint !== undefined && entry.midpoint !== 50) return null;
      transparency.push({ location: entry.location, alpha: opacity.value / 100 });
    }
    transparency.sort((a, b) => a.location - b.location);
    if (transparency.some((stop, index) => index > 0 && stop.location === transparency[index - 1].location))
      return null;
  }
  const sampleColor = (location: number) => {
    if (location <= colors[0].location) return colors[0];
    const last = colors[colors.length - 1];
    if (location >= last.location) return last;
    const right = colors.findIndex((stop) => stop.location >= location);
    const after = colors[right];
    const before = colors[right - 1];
    const ratio = (location - before.location) / (after.location - before.location);
    return {
      r: before.r + (after.r - before.r) * ratio,
      g: before.g + (after.g - before.g) * ratio,
      b: before.b + (after.b - before.b) * ratio,
    };
  };
  const sampleAlpha = (location: number) => {
    if (location <= transparency[0].location) return transparency[0].alpha;
    const last = transparency[transparency.length - 1];
    if (location >= last.location) return last.alpha;
    const right = transparency.findIndex((stop) => stop.location >= location);
    const after = transparency[right];
    const before = transparency[right - 1];
    const ratio = (location - before.location) / (after.location - before.location);
    return before.alpha + (after.alpha - before.alpha) * ratio;
  };
  const locations = [
    ...new Set([0, 4096, ...colors.map((stop) => stop.location), ...transparency.map((stop) => stop.location)]),
  ].sort((a, b) => a - b);
  const stops = locations.map((location) => {
    const color = sampleColor(location);
    return {
      position: number(location / 4096),
      r: Math.round(color.r),
      g: Math.round(color.g),
      b: Math.round(color.b),
      alpha: number(sampleAlpha(location)),
    };
  });
  return { direction, stops };
};

const readPolygon = (shape: ShapeLayer, frame: Frame): { path: string; points: Point[]; bbox: Frame } | null => {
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
  if (subpath.points.length < 3 || subpath.points.length > 64) return null;
  const points: Point[] = [];
  for (const entry of subpath.points) {
    if (!isRecord(entry) || !isRecord(entry.anchor)) return null;
    const anchor = entry.anchor as { x?: unknown; y?: unknown };
    if (!finite(anchor.x) || !finite(anchor.y)) return null;
    for (const key of ['forward', 'backward'] as const) {
      const handle = (entry as AnchorPoint)[key];
      if (handle === undefined || handle === null) continue;
      if (
        !isRecord(handle) ||
        !finite(handle.x) ||
        !finite(handle.y) ||
        Math.abs(handle.x - anchor.x) > 1e-6 ||
        Math.abs(handle.y - anchor.y) > 1e-6
      )
        return null;
    }
    points.push({ x: anchor.x, y: anchor.y });
  }
  const tolerance = 0.05;
  if (
    points.some(
      (point) =>
        point.x < frame.x - tolerance ||
        point.x > frame.x + frame.width + tolerance ||
        point.y < frame.y - tolerance ||
        point.y > frame.y + frame.height + tolerance
    )
  )
    return null;
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    area += current.x * next.y - next.x * current.y;
  }
  if (Math.abs(area / 2) < 1e-6) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const bbox = { x: minX - frame.x, y: minY - frame.y, width: maxX - minX, height: maxY - minY };
  if (!(bbox.width > 0) || !(bbox.height > 0)) return null;
  const localPoints = points.map((point) => ({ x: number(point.x - frame.x), y: number(point.y - frame.y) }));
  const pathData = `${localPoints.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} Z`;
  return { path: pathData, points: localPoints, bbox };
};

const readBlendFillOpacity = (layer: ShapeLayer | GroupLayer): number | null => {
  const options = layer.blendOptions;
  if (options === undefined || options === null) return 100;
  if (!isRecord(options)) return null;
  if (options.mode !== undefined && options.mode !== 'normal' && options.mode !== 'passThrough') return null;
  const fillOpacity = options.fillOpacity;
  if (fillOpacity === undefined) return 100;
  if (
    !isRecord(fillOpacity) ||
    !finite(fillOpacity.value) ||
    fillOpacity.value < 0 ||
    fillOpacity.value > 100 ||
    (fillOpacity.units !== undefined && fillOpacity.units !== 'percentUnit')
  )
    return null;
  return fillOpacity.value;
};

const readGradientEffect = (fill: PsFill | null | undefined, effects: unknown) => {
  if (effects === undefined || effects === null) return null;
  if (!isRecord(effects) || !Object.hasOwn(effects, 'gradientFill')) return null;
  if (Object.keys(effects).some((key) => key !== 'gradientFill')) return null;
  const effect = effects.gradientFill;
  if (!isRecord(effect) || effect.enabled !== true || effect.present === false) return null;
  if (effect.mode !== undefined && effect.mode !== 'normal') return null;
  if (effect.opacity !== undefined) {
    if (
      !isRecord(effect.opacity) ||
      !finite(effect.opacity.value) ||
      effect.opacity.value !== 100 ||
      (effect.opacity.units !== undefined && effect.opacity.units !== 'percentUnit')
    )
      return null;
  }
  if (!fill || !isRecord(fill) || fill.class !== 'solidColorLayer') return null;
  return effect;
};

const compileStroke = (shape: ShapeLayer, stroke: StrokeStyle, frame: Frame): CompiledPaint | null => {
  if (
    stroke.strokeEnabled !== true ||
    stroke.fillEnabled !== false ||
    stroke.strokeStyleLineAlignment !== 'strokeStyleAlignInside'
  )
    return null;
  if (stroke.strokeStyleLineCapType !== undefined && stroke.strokeStyleLineCapType !== 'strokeStyleButtCap')
    return null;
  if (stroke.strokeStyleLineJoinType !== undefined && stroke.strokeStyleLineJoinType !== 'strokeStyleMiterJoin')
    return null;
  if (stroke.strokeStyleBlendMode !== undefined && stroke.strokeStyleBlendMode !== 'normal') return null;
  if (stroke.strokeStyleScaleLock === true || stroke.strokeStyleStrokeAdjust === true) return null;
  if (stroke.strokeStyleOpacity !== undefined) {
    if (
      !isRecord(stroke.strokeStyleOpacity) ||
      !finite(stroke.strokeStyleOpacity.value) ||
      stroke.strokeStyleOpacity.value !== 100 ||
      (stroke.strokeStyleOpacity.units !== undefined && stroke.strokeStyleOpacity.units !== 'percentUnit')
    )
      return null;
  }
  if (Array.isArray(stroke.strokeStyleLineDashSet) && stroke.strokeStyleLineDashSet.length) return null;
  if (stroke.strokeStyleLineDashOffset !== undefined) {
    if (
      !isRecord(stroke.strokeStyleLineDashOffset) ||
      !finite(stroke.strokeStyleLineDashOffset.value) ||
      stroke.strokeStyleLineDashOffset.value !== 0
    )
      return null;
  }
  const width = stroke.strokeStyleLineWidth;
  if (!finite(width) || width <= 0) return null;
  const miter = stroke.strokeStyleMiterLimit === undefined ? 4 : stroke.strokeStyleMiterLimit;
  if (!finite(miter) || miter <= 0) return null;
  if (!effectsOff(shape.layerEffects)) return null;
  const gradient = readGradient(stroke.strokeStyleContent);
  if (!gradient) return null;
  const polygon = readPolygon(shape, frame);
  if (!polygon) return null;
  return {
    kind: 'stroke',
    path: polygon.path,
    points: polygon.points,
    bbox: polygon.bbox,
    gradient,
    strokeWidth: width,
    miterLimit: miter,
  };
};

const compileFill = (shape: ShapeLayer, frame: Frame, fillOpacity: number): CompiledPaint | null => {
  const stroke = shape.strokeStyle;
  if (stroke && stroke.strokeEnabled === true) return null;
  if (!dormantStroke(stroke)) return null;
  if (stroke && stroke.fillEnabled === false) return null;
  const effect = readGradientEffect(shape.fill, shape.layerEffects);
  let gradientSource: unknown;
  if (shape.layerEffects !== undefined && shape.layerEffects !== null) {
    if (!isRecord(shape.layerEffects)) return null;
    if (Object.hasOwn(shape.layerEffects, 'gradientFill')) {
      if (!effect || fillOpacity !== 0) return null;
      gradientSource = effect;
    } else {
      if (!effectsOff(shape.layerEffects) || fillOpacity !== 100) return null;
      if (!shape.fill || !isRecord(shape.fill) || shape.fill.class !== 'gradientLayer') return null;
      gradientSource = shape.fill;
    }
  } else {
    if (fillOpacity !== 100) return null;
    if (!shape.fill || !isRecord(shape.fill) || shape.fill.class !== 'gradientLayer') return null;
    gradientSource = shape.fill;
  }
  const gradient = readGradient(gradientSource);
  if (!gradient) return null;
  const polygon = readPolygon(shape, frame);
  if (!polygon) return null;
  return { kind: 'fill', path: polygon.path, points: polygon.points, bbox: polygon.bbox, gradient };
};

const compilePaint = (shape: unknown, frame: Frame): CompiledPaint | null => {
  if (!isRecord(shape)) return null;
  const layer = shape as ShapeLayer;
  if (
    layer.type !== 'shapeLayer' ||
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
  const fillOpacity = readBlendFillOpacity(layer);
  if (fillOpacity === null) return null;
  if (layer.strokeStyle !== undefined && layer.strokeStyle !== null) {
    if (!isRecord(layer.strokeStyle)) return null;
    if (layer.strokeStyle.strokeEnabled === true) return compileStroke(layer, layer.strokeStyle, frame);
  }
  return compileFill(layer, frame, fillOpacity);
};

const readGroupFrame = (group: GroupLayer): Frame | null => {
  const real = group.realFrame;
  if (!real || !finite(real.left) || !finite(real.top) || !finite(real.width) || !finite(real.height)) return null;
  const frame = { x: real.left, y: real.top, width: real.width, height: real.height };
  if (!(frame.width > 0) || !(frame.height > 0)) return null;
  const bounds = group._orgBounds;
  if (
    !isRecord(bounds) ||
    !closeTo(bounds.left, frame.x) ||
    !closeTo(bounds.top, frame.y) ||
    !closeTo(bounds.right, frame.x + frame.width) ||
    !closeTo(bounds.bottom, frame.y + frame.height)
  )
    return null;
  if (
    !closeTo(group.left, frame.x) ||
    !closeTo(group.top, frame.y) ||
    !closeTo(group.width, frame.width) ||
    !closeTo(group.height, frame.height)
  )
    return null;
  return frame;
};

const gradientLine = (bbox: Frame, direction: LinearGradient['direction']) => {
  const midX = bbox.x + bbox.width / 2;
  const midY = bbox.y + bbox.height / 2;
  if (direction === 'to-right') return [bbox.x, midY, bbox.x + bbox.width, midY];
  if (direction === 'to-left') return [bbox.x + bbox.width, midY, bbox.x, midY];
  if (direction === 'to-top') return [midX, bbox.y + bbox.height, midX, bbox.y];
  return [midX, bbox.y, midX, bbox.y + bbox.height];
};

const stopMarkup = (stops: LinearGradientStop[]) =>
  stops
    .map(
      (stop) =>
        `<stop offset="${number(stop.position)}" stop-color="rgb(${stop.r},${stop.g},${stop.b})"${
          stop.alpha === 1 ? '' : ` stop-opacity="${number(stop.alpha)}"`
        }/>`
    )
    .join('');

const buildPaintSvg = (paints: CompiledPaint[], width: number, height: number) => {
  const defs: string[] = [];
  const body: string[] = [];
  let gradientIndex = 0;
  let clipIndex = 0;
  for (const paint of paints.slice().reverse()) {
    const [x1, y1, x2, y2] = gradientLine(paint.bbox, paint.gradient.direction);
    const gradientId = `gradient${gradientIndex}`;
    gradientIndex += 1;
    defs.push(
      `<linearGradient id="${gradientId}" gradientUnits="userSpaceOnUse" x1="${number(x1)}" y1="${number(y1)}" x2="${number(x2)}" y2="${number(y2)}">${stopMarkup(paint.gradient.stops)}</linearGradient>`
    );
    if (paint.kind === 'fill') {
      body.push(`<path d="${paint.path}" fill="url(#${gradientId})"/>`);
    } else {
      const clipId = `clip${clipIndex}`;
      defs.push(`<clipPath id="${clipId}"><path d="${paint.path}"/></clipPath>`);
      body.push(
        `<path d="${paint.path}" fill="none" stroke="url(#${gradientId})" stroke-width="${number(
          (paint.strokeWidth ?? 0) * 2
        )}" stroke-linejoin="miter" stroke-linecap="butt" stroke-miterlimit="${number(
          paint.miterLimit ?? 4
        )}" clip-path="url(#${clipId})"/>`
      );
      clipIndex += 1;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><defs>${defs.join(
    ''
  )}</defs>${body.join('')}</svg>`;
};

const cssGradient = (gradient: LinearGradient) => {
  const direction =
    gradient.direction === 'to-right'
      ? 'to right'
      : gradient.direction === 'to-left'
        ? 'to left'
        : gradient.direction === 'to-top'
          ? 'to top'
          : 'to bottom';
  const stops = gradient.stops
    .map((stop) => `rgba(${stop.r},${stop.g},${stop.b},${number(stop.alpha)}) ${number(stop.position * 100)}%`)
    .join(', ');
  return `linear-gradient(${direction}, ${stops})`;
};

export const compilePsShapeLayerPaint = (value: unknown): PsShapeLayerPaintEvidence | null => {
  if (!isRecord(value)) return null;
  const layer = value as GroupLayer;
  if (layer.type !== 'shapeLayer') return null;
  const frame = readGroupFrame(layer);
  if (!frame) return null;
  const paint = compilePaint(layer, frame);
  if (!paint) return null;
  if (layer.hasExportDDSImage !== true) return null;
  const dds = layer.ddsImages;
  if (!isRecord(dds) || typeof dds.orgUrl !== 'string' || !/^https:\/\//.test(dds.orgUrl)) return null;
  if (dds.base !== undefined && dds.base !== 'Web @1x') return null;
  const width = number(frame.width);
  const height = number(frame.height);
  if (paint.kind === 'stroke') {
    const svg = buildPaintSvg([paint], width, height);
    const background = `url("data:image/svg+xml,${encodeSvg(svg)}") 0 0 / 100% 100% no-repeat`;
    return {
      kind: 'insideStrokeSvg',
      image: dds.orgUrl,
      width: frame.width,
      height: frame.height,
      background,
      signature: [dds.orgUrl, background, frame.x, frame.y, frame.width, frame.height].join('|'),
    };
  }
  const background = cssGradient(paint.gradient);
  const clipPath = `polygon(${paint.points.map((point) => `${number(point.x)}px ${number(point.y)}px`).join(', ')})`;
  return {
    kind: 'fillGradientCss',
    image: dds.orgUrl,
    width: frame.width,
    height: frame.height,
    background,
    clipPath,
    signature: [dds.orgUrl, background, clipPath, frame.x, frame.y, frame.width, frame.height].join('|'),
  };
};

export const compilePsShapeGroupSvg = (value: unknown): PsShapeGroupSvgEvidence | null => {
  if (!isRecord(value)) return null;
  const group = value as GroupLayer;
  if (group.type !== 'layerSection') return null;
  if (
    group.visible === false ||
    group.isVisible === false ||
    group.clipped === true ||
    group.hasClippingMask === true ||
    group.shouldBreakMaskChain === true ||
    group.rotation ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    (group.opacity !== undefined && group.opacity !== 100) ||
    (group.blendMode !== undefined && group.blendMode !== 0 && group.blendMode !== 'normal')
  )
    return null;
  if (readBlendFillOpacity(group) !== 100) return null;
  if (!effectsOff(group.layerEffects)) return null;
  if (group.fill || group.strokeStyle || (group.blur && (!isRecord(group.blur) || group.blur.isEnabled === true)))
    return null;
  if (group.hasExportDDSImage !== true) return null;
  const dds = group.ddsImages;
  if (!isRecord(dds) || typeof dds.orgUrl !== 'string' || !/^https:\/\//.test(dds.orgUrl)) return null;
  if (dds.base !== undefined && dds.base !== 'Web @1x') return null;
  const frame = readGroupFrame(group);
  if (!frame) return null;
  const children = group.layers;
  if (!Array.isArray(children) || !children.length || children.length > 64) return null;
  const paints: CompiledPaint[] = [];
  for (const child of children) {
    const paint = compilePaint(child, frame);
    if (!paint) return null;
    paints.push(paint);
  }
  const width = number(frame.width);
  const height = number(frame.height);
  const svg = buildPaintSvg(paints, width, height);
  const background = `url("data:image/svg+xml,${encodeSvg(svg)}") 0 0 / 100% 100% no-repeat`;
  return {
    image: dds.orgUrl,
    width: frame.width,
    height: frame.height,
    background,
    signature: `${dds.orgUrl}|${background}`,
  };
};
