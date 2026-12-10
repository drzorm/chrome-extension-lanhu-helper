import { isFiniteNumber as finite } from '../../style/css-values.mts';
import { validSourceFrame as valid_page_box } from '../shape-facts.mts';
import type { PsSourceBounds } from './placed-image.mts';

interface Transform {
  xx?: number;
  xy?: unknown;
  yx?: unknown;
  yy?: unknown;
  tx?: unknown;
  ty?: unknown;
}
interface TextInfo {
  text?: unknown;
  size?: unknown;
  fontPostScriptName?: unknown;
  textShape?: { length: number; [index: number]: { char?: unknown; orientation?: unknown; transform?: Transform } };
  _orgTransform?: Transform;
  textStyleRange?: unknown;
}
interface PointTextLayer {
  type?: unknown;
  visible?: unknown;
  clipped?: unknown;
  left: number;
  top: number;
  width: number;
  height: number;
  _orgBounds?: PsSourceBounds | null;
  textInfo?: TextInfo;
}
interface GradientContent {
  type?: unknown;
  angle?: { value?: unknown; units?: unknown };
  gradient?: { colors?: unknown; transparency?: unknown };
}
interface GradientStrokeLayer {
  type?: unknown;
  visible?: unknown;
  layers?: unknown;
  strokeStyle?: {
    strokeEnabled?: unknown;
    fillEnabled?: unknown;
    strokeStyleLineWidth?: unknown;
    strokeStyleLineAlignment?: unknown;
    strokeStyleOpacity?: { value?: unknown };
    strokeStyleContent?: GradientContent;
  };
  path?: { pathComponents?: { length: number; [index: number]: { subpathListKey?: unknown } } };
  left: number;
  top: number;
  width: number;
  height: number;
}
const boundsKeys = ['left', 'top', 'right', 'bottom'] as const;
const transformKeys = ['xx', 'xy', 'yx', 'yy', 'tx', 'ty'] as const;
const zeroKeys = ['xy', 'yx', 'tx', 'ty'] as const;

// PS point text has no paragraph-box wrapping width. Its _orgBounds is a
// derived ink box, not permission to introduce soft breaks between hard lines.
export const compilePsPointText = (layer: PointTextLayer) => {
  const info = layer.textInfo,
    bounds = layer._orgBounds;
  const shape = info?.textShape?.length === 1 ? info.textShape[0] : undefined;
  const transform = info?._orgTransform;
  const frame = { x: layer.left, y: layer.top, width: layer.width, height: layer.height };
  if (
    layer.type !== 'textLayer' ||
    layer.visible === false ||
    layer.clipped === true ||
    !valid_page_box(frame) ||
    !bounds ||
    !boundsKeys.every((key) => finite(bounds[key])) ||
    bounds.left !== frame.x ||
    bounds.top !== frame.y ||
    // Keep post-finite-gate getter rereads and their native arithmetic behavior.
    (bounds.right as number) - (bounds.left as number) !== frame.width ||
    (bounds.bottom as number) - (bounds.top as number) !== frame.height ||
    typeof info?.text !== 'string' ||
    !/[\r\n]/.test(info.text) ||
    !finite(info.size) ||
    info.size <= 0 ||
    typeof info.fontPostScriptName !== 'string' ||
    shape?.char !== 'paint' ||
    shape.orientation !== 'horizontal' ||
    !transformKeys.every((key) => shape.transform?.[key] === (['xx', 'yy'].includes(key) ? 1 : 0)) ||
    !finite(transform?.xx) ||
    transform.xx <= 0 ||
    transform.yy !== transform.xx ||
    !zeroKeys.every((key) => transform[key] === 0) ||
    !Array.isArray(info.textStyleRange) ||
    !info.textStyleRange.length ||
    !info.textStyleRange.every(
      (run) =>
        run.textStyle?.fontPostScriptName === info.fontPostScriptName && run.textStyle.impliedFontSize === info.size
    )
  )
    return null;
  const text = info.text.replace(/\r\n?/g, '\n');
  if (text.split('\n').some((line) => !line)) return null;
  return { frame, text, fontSize: info.size, fontFamily: info.fontPostScriptName };
};

// PS keeps a stroke-only rectangle as a 1px gradient stroke. DDS's schema drops the
// gradient and leaves a solid fallback, so recover only that proven paint here.
const compileStrokeGradient = (content: GradientContent | null | undefined) => {
  if (!content || typeof content !== 'object' || content.type !== 'linear') return null;
  const angle = content.angle;
  if (!angle || !finite(angle.value) || (angle.units !== undefined && angle.units !== 'angleUnit')) return null;
  const gradient = content.gradient,
    stops = gradient?.colors;
  if (!Array.isArray(stops) || stops.length < 2) return null;
  const transparency = gradient?.transparency;
  if (
    Array.isArray(transparency) &&
    transparency.length &&
    !transparency.every((entry) => entry?.opacity === undefined || Number(entry.opacity.value) === 100)
  )
    return null;
  const parsed = [];
  for (const stop of stops) {
    const color = stop?.color,
      location = Number(stop?.location);
    if (
      !color ||
      !['red', 'green', 'blue'].every((key) => finite(color[key]) && color[key] >= 0 && color[key] <= 255) ||
      !finite(location) ||
      location < 0 ||
      location > 4096
    )
      return null;
    parsed.push({
      value: `rgba(${Math.round(color.red)},${Math.round(color.green)},${Math.round(color.blue)},1)`,
      position: Math.round((location / 4096) * 100 * 1e6) / 1e6,
    });
  }
  // Photoshop angles run counter-clockwise from left-to-right; CSS runs clockwise from bottom.
  const cssAngle = Math.round(((((90 - angle.value) % 360) + 360) % 360) * 1e6) / 1e6;
  const sorted = parsed.sort((a, b) => a.position - b.position);
  return `linear-gradient(${cssAngle}deg, ${sorted.map((stop) => `${stop.value} ${stop.position}%`).join(', ')})`;
};

export const compilePsGradientStroke = (layer: GradientStrokeLayer) => {
  if (layer?.type !== 'shapeLayer' || layer.visible === false || (Array.isArray(layer.layers) && layer.layers.length))
    return null;
  const stroke = layer.strokeStyle;
  if (!stroke || typeof stroke !== 'object' || stroke.strokeEnabled !== true || stroke.fillEnabled !== false)
    return null;
  const width = stroke.strokeStyleLineWidth;
  if (!finite(width) || width <= 0 || width > 8) return null;
  if (stroke.strokeStyleLineAlignment !== undefined && stroke.strokeStyleLineAlignment !== 'strokeStyleAlignInside')
    return null;
  if (stroke.strokeStyleOpacity !== undefined && Number(stroke.strokeStyleOpacity?.value) !== 100) return null;
  const components = layer.path?.pathComponents,
    subpaths = components?.[0]?.subpathListKey;
  if (
    !Array.isArray(components) ||
    components.length !== 1 ||
    !Array.isArray(subpaths) ||
    subpaths.length !== 1 ||
    subpaths[0]?.closedSubpath !== true ||
    !Array.isArray(subpaths[0].points) ||
    subpaths[0].points.length !== 4
  )
    return null;
  const paint = compileStrokeGradient(stroke.strokeStyleContent);
  const frame = { width: layer.width, height: layer.height };
  if (!paint || !valid_page_box({ x: layer.left, y: layer.top, ...frame })) return null;
  return { width, paint, frame, signature: [width, paint, frame.width, frame.height].join('|') };
};
