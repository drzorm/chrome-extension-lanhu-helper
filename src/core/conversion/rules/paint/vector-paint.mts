import { normalizeCroppedAxisPaint as normalize_cropped_axis_paint } from '../../../source/cropped-axis-paint.mts';
import { isStandardEllipse as is_standard_ellipse } from '../../../source/curve-shapes.mts';
import type { RawLayer } from '../../../source/layer-index.mts';
import {
  normalizeStraightRectangle as normalize_straight_rectangle,
  normalizeSymmetricRectangle as normalize_symmetric_rectangle,
  normalizeUniformBorder as normalize_uniform_border,
  type PaintLayer,
} from '../../../source/paint-normalization.mts';
import { isRectangle as is_rectangle } from '../../../source/rectangle.mts';
import { enabledSourceEffects as enabled, type SourceFrame } from '../../../source/shape-facts.mts';
import { findVectorAlias } from '../../../source/vector-aliases.mts';
import type { VectorAliasIndex } from '../../../source/vector-index.mts';
import {
  colorCss as color_css,
  parseUnsignedCssPixels as css_pixels,
  isFiniteNumber as finite,
  roundCssLength as rounded_length,
} from '../../../style/css-values.mts';
import { solidSliceCoversBox as solid_slice_covers_box } from './slice-coverage.mts';
import { compileVectorFill as fill_css, supportsVectorEffect as supported_effect } from './vector-fill.mts';
import {
  type PaintEffect,
  resolveLine as resolve_line,
  resolvePolygonSvg as resolve_polygon_svg,
  resolveRectangleSvg as resolve_rectangle_svg,
  type SvgPaintLayer,
} from './vector-svg-paint.mts';

type Style = Record<string, unknown>;
export interface VectorPaintLayer extends SvgPaintLayer, RawLayer {
  opacity: number;
  layerOriginFrame: SourceFrame;
  fills?: PaintEffect[];
  borders?: PaintEffect[];
  shadow?: PaintEffect[];
  ddsImage: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  ddsOriginFrame: SourceFrame;
  verifiedTransparentBitmap?: unknown;
  cssLayerPaint?: LayerPaintEvidence;
  cssSideBar?: { width: number } & Style;
  cssShadowGroup?: unknown;
  edgeLinePaint?: {
    side?: unknown;
    color?: unknown;
    edge?: unknown;
    pixelRounded?: unknown;
    decorations?: {
      kind?: unknown;
      x?: unknown;
      y?: unknown;
      width?: unknown;
      height?: unknown;
      radius?: unknown;
      color?: unknown;
    }[];
  };
  iconBackground?: Style;
  transparentGroup?: unknown;
  gradientCardStyles?: Style;
  paintedIcon?: unknown;
  statusLabel?: unknown;
  capsuleDecoration?: string;
  rectangleLayers?: SvgPaintLayer[];
  width?: number;
  height?: number;
  gradientPaintFrame?: SourceFrame;
  gradientGlowLayers?: string[];
  circleBackground?: { x: number; y: number; rx: number; ry: number };
  straightCornerRectangle?: unknown;
  isVisible?: unknown;
  layerId?: unknown;
  image?: { imageUrl?: unknown; svgUrl?: unknown };
}
interface LayeredNode {
  layerId?: unknown;
  children?: LayeredNode[];
}
export interface LayerPaintBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LayerPaintRecord {
  owners: unknown[];
  box?: LayerPaintBox;
  paint?: Style;
  text?: unknown;
  maskClipped?: unknown;
}
// Generated defaults precede the existing raw paint spread. Every field may
// therefore be overwritten by unknown wire paint; do not claim literal/number
// guarantees here or filter those overrides.
export interface LayerPaintDecoration extends Style {
  position: unknown;
  left: unknown;
  top: unknown;
  width: unknown;
  height: unknown;
  zIndex: unknown;
  pointerEvents: unknown;
}
export interface LayerPaintResult extends Style {
  position: unknown;
  isolation: 'isolate';
  decorationNodes: LayerPaintDecoration[];
}
export interface LayerPaintEvidence {
  frame: LayerPaintBox;
  records: LayerPaintRecord[];
}
export interface VectorPaintPorts {
  urlKeys(value: unknown): readonly string[];
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const axes = ['x', 'y'] as const;
const widthKeys = ['x', 'y', 'width'] as const;
const dimensions = ['width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const positioned: readonly unknown[] = ['relative', 'absolute', 'fixed', 'sticky'];
const renderPositions: readonly unknown[] = ['0 0', '0px 0px', '0% 0%'];
const sidebarPositions: readonly unknown[] = ['0 0', '100% 100%'];
const outsidePositions: readonly unknown[] = ['outside', '外边框', '外部'];
const insideShadows: readonly unknown[] = ['内阴影', '外阴影'];
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const centeredPositions: readonly unknown[] = ['center', '中心边框'];
const unitSteps: readonly unknown[] = [0, 0.5, 1];
const neutralSpacing: readonly unknown[] = [undefined, 0, '0', '0px', 'none'];
const unsignedPixelToken = /^\d+(?:\.\d+)?(?:px)?$/;
const overlayShorthandTokens =
  /^(?:[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:px|%)?|\/|auto|cover|contain|left|right|top|bottom|center|repeat|repeat-x|repeat-y|no-repeat|space|round|scroll|fixed|local|border-box|padding-box|content-box)$/;
const noRepeatShorthand = /^-?\d+(?:\.\d+)?px\s+-?\d+(?:\.\d+)?px\s+no-repeat$/;
const glowNeutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const glowNeutralBorders = new Set<unknown>([undefined, null, '', 'none', '0', '0px']);
const glowNeutralOverflow = new Set<unknown>([undefined, null, '', 'visible', 'hidden', 'clip']);
const glowRadiusLonghands = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;
const glowNeutralValue = (value: unknown) =>
  glowNeutral.has(value) || ['none', ''].includes(String(value ?? '').trim());
const glowCloseBox = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;
const glowZeroLength = (value: unknown) => {
  if (value === undefined || value === null || value === '' || value === 'none') return true;
  if (typeof value === 'number') return value === 0;
  if (typeof value !== 'string') return false;
  return value
    .trim()
    .split(/\s+/)
    .every((token) => token === '0' || token === '0px');
};
const glowExpandRadii = (values: readonly number[]): number[] =>
  values.length === 1
    ? [values[0], values[0], values[0], values[0]]
    : values.length === 2
      ? [values[0], values[1], values[0], values[1]]
      : values.length === 3
        ? [values[0], values[1], values[2], values[1]]
        : [values[0], values[1], values[2], values[3]];
const glowDeclaredRadiiMatch = (value: unknown, radii: readonly number[]) => {
  if (value === undefined || value === null || value === '' || value === 'none') return true;
  let values: number[];
  if (typeof value === 'number') {
    if (!finite(value) || value < 0) return false;
    values = [value];
  } else if (typeof value === 'string') {
    if (value.includes('/') || value.includes('%')) return false;
    const tokens = value.trim().split(/\s+/);
    if (!tokens.length || tokens.length > 4) return false;
    values = [];
    for (const token of tokens) {
      if (token === '0') {
        values.push(0);
        continue;
      }
      const match = /^(\d+(?:\.\d+)?)px$/.exec(token);
      const radius = match ? Number(match[1]) : Number.NaN;
      if (!finite(radius)) return false;
      values.push(radius);
    }
  } else return false;
  return glowExpandRadii(values).every((radius, index) => Math.abs(radius - radii[index]) <= 0.5);
};
const gradientGlowMaskImage = (layer: VectorPaintLayer): string | null => {
  const exported = layer.ddsOriginFrame;
  const frame = layer.layerOriginFrame;
  if (!exported || !frame) return null;
  const x = frame.x - exported.x;
  const y = frame.y - exported.y;
  const width = frame.width;
  const height = frame.height;
  if (
    ![x, y, width, height, exported.width, exported.height].every(finite) ||
    width <= 0 ||
    height <= 0 ||
    exported.width <= 0 ||
    exported.height <= 0
  )
    return null;
  const declared = Array.isArray(layer.radius) ? layer.radius : layer.radius === undefined ? [0] : [layer.radius];
  if (!declared.length || declared.length > 4 || !declared.every((radius) => finite(radius) && radius >= 0))
    return null;
  const radii = glowExpandRadii(declared);
  if (
    radii[0] + radii[1] > width ||
    radii[3] + radii[2] > width ||
    radii[0] + radii[3] > height ||
    radii[1] + radii[2] > height
  )
    return null;
  const num = (value: number) => Math.round(value * 1e6) / 1e6;
  let shape: string;
  if (radii.every((radius) => radius === radii[0])) {
    shape =
      radii[0] > 0
        ? `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" rx="${num(radii[0])}" fill="white"/>`
        : `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" fill="white"/>`;
  } else {
    const [topLeft, topRight, bottomRight, bottomLeft] = radii;
    const right = x + width;
    const bottom = y + height;
    const parts = [`M ${num(x + topLeft)} ${num(y)}`, `H ${num(right - topRight)}`];
    parts.push(
      topRight > 0
        ? `A ${num(topRight)} ${num(topRight)} 0 0 1 ${num(right)} ${num(y + topRight)}`
        : `L ${num(right)} ${num(y)}`
    );
    parts.push(`V ${num(bottom - bottomRight)}`);
    parts.push(
      bottomRight > 0
        ? `A ${num(bottomRight)} ${num(bottomRight)} 0 0 1 ${num(right - bottomRight)} ${num(bottom)}`
        : `L ${num(right)} ${num(bottom)}`
    );
    parts.push(`H ${num(x + bottomLeft)}`);
    parts.push(
      bottomLeft > 0
        ? `A ${num(bottomLeft)} ${num(bottomLeft)} 0 0 1 ${num(x)} ${num(bottom - bottomLeft)}`
        : `L ${num(x)} ${num(bottom)}`
    );
    parts.push(`V ${num(y + topLeft)}`);
    parts.push(
      topLeft > 0 ? `A ${num(topLeft)} ${num(topLeft)} 0 0 1 ${num(x + topLeft)} ${num(y)}` : `L ${num(x)} ${num(y)}`
    );
    parts.push('Z');
    shape = `<path d="${parts.join(' ')}" fill="white"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${num(exported.width)}" height="${num(exported.height)}" viewBox="0 0 ${num(exported.width)} ${num(exported.height)}">${shape}</svg>`;
  const encoded = encodeURIComponent(svg).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `data:image/svg+xml,${encoded}`;
};
const validGradientGlowStyle = (layer: VectorPaintLayer, originalStyle: Style, value: unknown): boolean => {
  const exported = layer.ddsOriginFrame;
  if (!exported) return false;
  const size = originalStyle.backgroundSize;
  const sizeText = typeof size === 'string' ? size.trim().replace(/\s+/g, ' ') : size;
  const imageSize = layer.ddsImage?.size;
  const natural =
    imageSize &&
    finite(imageSize.width) &&
    finite(imageSize.height) &&
    Math.abs(imageSize.width - exported.width) <= 0.5 &&
    Math.abs(imageSize.height - exported.height) <= 0.5;
  const stretched = sizeText === '100% 100%';
  const covers = stretched || (sizeText === '100%' && Boolean(natural)) || (sizeText === undefined && Boolean(natural));
  if (
    !covers ||
    !glowCloseBox(originalStyle.width, exported.width) ||
    (originalStyle.height !== undefined && !glowCloseBox(originalStyle.height, exported.height)) ||
    (originalStyle.height === undefined && !stretched)
  )
    return false;
  const otherBackground = originalStyle.background === value ? originalStyle.backgroundImage : originalStyle.background;
  if (otherBackground !== undefined && !glowNeutralValue(otherBackground)) return false;
  if (
    !glowNeutralValue(originalStyle.backgroundColor) ||
    (originalStyle.opacity !== undefined && originalStyle.opacity !== 1 && originalStyle.opacity !== '1') ||
    !['overflow', 'overflowX', 'overflowY'].every((name) => glowNeutralOverflow.has(originalStyle[name])) ||
    ![
      originalStyle.backgroundClip === undefined ||
        ['border-box', 'padding-box'].includes(String(originalStyle.backgroundClip).trim()),
      originalStyle.backgroundOrigin === undefined ||
        ['padding-box', 'border-box'].includes(String(originalStyle.backgroundOrigin).trim()),
      originalStyle.backgroundBlendMode === undefined || String(originalStyle.backgroundBlendMode).trim() === 'normal',
      originalStyle.backgroundAttachment === undefined ||
        String(originalStyle.backgroundAttachment).trim() === 'scroll',
    ].every(Boolean) ||
    (originalStyle.boxSizing === 'content-box' &&
      ['padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].some(
        (name) => originalStyle[name] !== undefined && !glowZeroLength(originalStyle[name])
      )) ||
    Object.keys(originalStyle).some(
      (name) =>
        /^border/.test(name) &&
        name !== 'borderRadius' &&
        !glowRadiusLonghands.includes(name as (typeof glowRadiusLonghands)[number]) &&
        !glowNeutralBorders.has(originalStyle[name])
    ) ||
    glowRadiusLonghands.some((name) => originalStyle[name] !== undefined)
  )
    return false;
  const declared = Array.isArray(layer.radius) ? layer.radius : layer.radius === undefined ? [0] : [layer.radius];
  if (!glowDeclaredRadiiMatch(originalStyle.borderRadius, glowExpandRadii(declared))) return false;
  return (
    ![
      'boxShadow',
      'transform',
      'transformOrigin',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'outline',
      'outlineOffset',
    ].some((name) => originalStyle[name] !== undefined && !glowNeutralValue(originalStyle[name])) &&
    !(originalStyle.clip !== undefined && !glowNeutralValue(originalStyle.clip) && originalStyle.clip !== 'auto') &&
    !(
      originalStyle.mixBlendMode !== undefined &&
      !glowNeutralValue(originalStyle.mixBlendMode) &&
      String(originalStyle.mixBlendMode).trim() !== 'normal'
    ) &&
    !(
      originalStyle.isolation !== undefined &&
      !glowNeutralValue(originalStyle.isolation) &&
      String(originalStyle.isolation).trim() !== 'auto'
    )
  );
};
const urlPattern = /url\(\s*(['"]?)(.*?)\1\s*\)/;
const urlPatternGlobal = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
const matchesUnsigned = (value: unknown) => Boolean(Reflect.apply(RegExp.prototype.test, unsignedPixelToken, [value]));

// Effect-free local paint records become absolutely positioned decoration nodes.
export const renderLayerPaint = (
  data: LayerPaintEvidence,
  style: Style,
  children: LayeredNode[] = [],
  remainder = ''
): LayerPaintResult | null => {
  const pixels = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
        ? Number(value.replace(/px$/, ''))
        : Number.NaN;
  if (
    (remainder && remainder !== '100% no-repeat') ||
    (style.transform && style.transform !== 'none') ||
    (style.filter && style.filter !== 'none') ||
    (style.opacity !== undefined && Number(style.opacity) !== 1) ||
    (style.border && style.border !== 'none') ||
    (style.boxShadow && style.boxShadow !== 'none') ||
    (style.backgroundSize !== undefined && style.backgroundSize !== '100% 100%') ||
    (style.backgroundPosition !== undefined && !renderPositions.includes(style.backgroundPosition)) ||
    (style.backgroundRepeat !== undefined && style.backgroundRepeat !== 'no-repeat') ||
    (style.objectFit !== undefined && style.objectFit !== 'fill') ||
    (style.objectPosition !== undefined && style.objectPosition !== '50% 50%') ||
    dimensions.some(
      (key) =>
        style[key] !== undefined &&
        (!finite(pixels(style[key])) || Math.abs(pixels(style[key]) - Math.round(data.frame[key])) > 0.01)
    ) ||
    Object.keys(style).some(
      (key) =>
        /^(?:padding|border(?:Top|Right|Bottom|Left|Width|Style))/.test(key) && !neutralSpacing.includes(style[key])
    )
  )
    return null;
  const ids = new Set<unknown>();
  const visit = (node: LayeredNode): void => {
    if (node.layerId) ids.add(node.layerId);
    (node.children || []).forEach(visit);
  };
  children.forEach(visit);
  if (data.records.some((record) => record.text && !record.owners.some((id) => ids.has(id)))) return null;
  const number = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    position: positioned.includes(style.position) ? style.position : 'relative',
    isolation: 'isolate',
    decorationNodes: data.records
      .filter((record) => record.paint && !record.owners.some((id) => ids.has(id)))
      .map(({ box, paint }): LayerPaintDecoration => {
        // Only paint records reach this map; their frame-relative box was recorded with them.
        const frame = box as LayerPaintBox;
        return {
          position: 'absolute',
          left: number(frame.x),
          top: number(frame.y),
          width: frame.width,
          height: frame.height,
          zIndex: -1,
          pointerEvents: 'none',
          ...paint,
        };
      }),
  };
};

// Two clipped backgrounds reproduce an inside gradient stroke without moving text.
const resolveGradientBorder = (
  layer: VectorPaintLayer,
  value: string,
  index: VectorAliasIndex,
  style: Style,
  url_keys: VectorPaintPorts['urlKeys'],
  resolveVectorStyles: (value: unknown, index: VectorAliasIndex, style: Style) => Style | null
): Style | null => {
  const border = enabled(layer.borders)[0];
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  if (
    !frame ||
    !exported ||
    !is_rectangle(layer) ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    frameKeys.some(
      (key) => !finite(frame[key]) || !finite(exported[key]) || Math.abs(frame[key] - exported[key]) > 1e-6
    ) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    !insidePositions.includes(border.position) ||
    !finite(border.thickness) ||
    border.thickness <= 0 ||
    border.thickness * 2 >= Math.min(frame.width, frame.height) ||
    layer.borderOptions?.dashPattern?.length ||
    enabled(layer.shadow).length ||
    (layer.hasClippingMask && layer.clippingMaskMode !== undefined && layer.clippingMaskMode !== 0)
  )
    return null;
  const fills = enabled(layer.fills);
  // The upper background must be opaque so the border cannot bleed through it.
  if (
    fills.length !== 1 ||
    !supported_effect(fills[0]) ||
    (fills[0].opacity ?? 1) !== 1 ||
    !(fills[0].type === 'color' || fills[0].fillType === 0
      ? fills[0].color?.a === 1
      : fills[0].gradient?.colorStops?.every((stop) => stop.color?.a === 1))
  )
    return null;
  const stroke = fill_css(border, frame);
  if (!stroke) return null;
  const url = layer.ddsImage?.imageUrl;
  if (!url) return null;
  const candidate = { ...layer, hasClippingMask: false, borders: [] };
  // The value may reach this layer through an alias (e.g. its preview image url);
  // replace every alias or the borderless candidate is never seen and recursion loops.
  const valueUrl = urlPattern.exec(value)?.[2];
  const aliasKeys = [...new Set([...url_keys(url), ...url_keys(valueUrl)])];
  const base = resolveVectorStyles(
    value,
    { ...index, ...Object.fromEntries(aliasKeys.map((key) => [key, candidate])) },
    style
  );
  if (!base) return null;
  const pixels = (v: unknown) =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(v)
        ? Number(v.replace(/px$/, ''))
        : Number.NaN;
  if (
    dimensions.some(
      (key) =>
        style[key] !== undefined && (!finite(pixels(style[key])) || Math.abs(pixels(style[key]) - frame[key]) > 1e-6)
    ) ||
    (style.border && style.border !== 'none')
  )
    return null;
  let shorthand: number[] | undefined;
  if (style.padding !== undefined) {
    const parts =
      typeof style.padding === 'number'
        ? [style.padding]
        : typeof style.padding === 'string'
          ? style.padding.trim().split(/\s+/).map(pixels)
          : [];
    if (!parts.length || parts.length > 4 || !parts.every(finite)) return null;
    shorthand = [parts[0], parts[1] ?? parts[0], parts[2] ?? parts[0], parts[3] ?? parts[1] ?? parts[0]];
  }
  const padding: Style = {};
  const sides = ['Top', 'Right', 'Bottom', 'Left'];
  // Source analysis also probes this rule with no style at all: the result then describes
  // paint for a decoration or a gate, has no layout to preserve, and must not invent
  // padding keys the probe consumers reject. A layout-bearing style keeps the outer box
  // but shrinks its content box by the transparent border, so every side needs an explicit
  // px padding to give back; a missing declaration is unproven and keeps the bitmap.
  const paintOnlyProbe = Object.keys(style).length === 0;
  if (!paintOnlyProbe) {
    for (const [i, side] of sides.entries()) {
      const key = `padding${side}`;
      const amount = style[key] !== undefined ? pixels(style[key]) : shorthand?.[i];
      if (!finite(amount) || rounded_length(amount - border.thickness) < 0) return null;
      padding[key] = rounded_length(amount - border.thickness);
    }
    if (shorthand) padding.padding = sides.map((side) => `${padding[`padding${side}`]}px`).join(' ');
  }
  // A color is only legal in the last CSS background layer. Use a constant gradient above the stroke.
  const baseBackground = base.background as string;
  const paint = baseBackground.startsWith('rgba(')
    ? `linear-gradient(${baseBackground}, ${baseBackground})`
    : baseBackground;
  return {
    ...base,
    background: `${paint} border-box padding-box, ${stroke} border-box border-box`,
    border: `${border.thickness}px solid transparent`,
    boxSizing: 'border-box',
    ...padding,
  };
};

// Sketch paints enabled fills from bottom to top; CSS background layers run top to bottom.
const resolveMultifillRectangle = (
  layer: VectorPaintLayer,
  value: string,
  style: Style,
  url_keys: VectorPaintPorts['urlKeys'],
  resolveVectorStyles: (value: unknown, index: VectorAliasIndex, style: Style) => Style | null
): Style | null => {
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  const pixels = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())
        ? Number(value.trim().replace(/px$/, ''))
        : Number.NaN;
  if (
    !frame ||
    !exported ||
    !is_rectangle(layer) ||
    layer.hasClippingMask ||
    layer.blur?.isEnabled ||
    layer.gradientPaintFrame ||
    layer.circleBackground ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    enabled(layer.borders).length ||
    enabled(layer.shadow).length ||
    (style.border && style.border !== 'none') ||
    (style.boxShadow && style.boxShadow !== 'none') ||
    (style.backgroundBlendMode && style.backgroundBlendMode !== 'normal') ||
    frameKeys.some(
      (key) => !finite(frame[key]) || !finite(exported[key]) || Math.abs(frame[key] - exported[key]) > 1e-6
    ) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    dimensions.some(
      (key) =>
        style[key] !== undefined && (!finite(pixels(style[key])) || Math.abs(pixels(style[key]) - frame[key]) > 1e-6)
    )
  )
    return null;
  const fills = enabled(layer.fills);
  const paints = fills.map((fill) => fill_css(fill, frame));
  const compiled = paints.filter((paint): paint is string => Boolean(paint));
  if (compiled.length !== paints.length) return null;
  const candidate = { ...layer, fills: [fills[0]] };
  const match = urlPattern.exec(value);
  const base =
    match && resolveVectorStyles(value, Object.fromEntries(url_keys(match[2]).map((key) => [key, candidate])), style);
  if (!base || Object.keys(base).some((key) => !['background', 'borderRadius'].includes(key))) return null;
  const background = compiled
    .reverse()
    .map((paint) => (paint.startsWith('rgba(') ? `linear-gradient(${paint}, ${paint})` : paint))
    .join(', ');
  return { ...base, background };
};

const edgeLineNearInteger = (value: unknown): value is number =>
  finite(value) && Math.abs(value - Math.round(value)) <= 1e-6;

type EdgeLineSizeToken = { kind: 'auto' } | { kind: 'px' | 'percent'; value: number } | { kind: 'scale' };

const edgeLineSizeToken = (token: string): EdgeLineSizeToken | null => {
  if (token === 'auto') return { kind: 'auto' };
  if (token === 'cover' || token === 'contain') return { kind: 'scale' };
  const match = /^(\d+(?:\.\d+)?)(px|%)$/.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  if (!finite(value) || value <= 0) return null;
  return { kind: match[2] === '%' ? 'percent' : 'px', value };
};

const resolveEdgeLineSize = (
  tokens: readonly string[],
  boxWidth: number,
  boxHeight: number,
  naturalWidth: number,
  naturalHeight: number
): { width: number; height: number } | null => {
  if (!tokens.length || tokens.length > 2) return null;
  const parsed: EdgeLineSizeToken[] = [];
  for (const token of tokens) {
    const value = edgeLineSizeToken(token);
    if (!value) return null;
    parsed.push(value);
  }
  const first = parsed[0] as EdgeLineSizeToken;
  const second: EdgeLineSizeToken = parsed[1] ?? { kind: 'auto' };
  if (first.kind === 'scale' || second.kind === 'scale') return null;
  if (first.kind === 'auto') {
    if (second.kind === 'auto') return { width: naturalWidth, height: naturalHeight };
    const height = second.kind === 'percent' ? (boxHeight * second.value) / 100 : second.value;
    return { width: (height * naturalWidth) / naturalHeight, height };
  }
  const width = first.kind === 'percent' ? (boxWidth * first.value) / 100 : first.value;
  if (second.kind === 'auto') return { width, height: (width * naturalHeight) / naturalWidth };
  const height = second.kind === 'percent' ? (boxHeight * second.value) / 100 : second.value;
  return { width, height };
};

type EdgeLinePositionToken =
  | { kind: 'keyword'; keyword: 'left' | 'right' | 'top' | 'bottom' | 'center' }
  | { kind: 'px' | 'percent'; value: number };

const edgeLinePositionToken = (token: string): EdgeLinePositionToken | null => {
  if (token === 'left' || token === 'right' || token === 'top' || token === 'bottom' || token === 'center')
    return { kind: 'keyword', keyword: token };
  const match = /^(-?\d+(?:\.\d+)?)(px|%)$/.exec(token);
  if (match) {
    const value = Number(match[1]);
    if (!finite(value)) return null;
    return { kind: match[2] === '%' ? 'percent' : 'px', value };
  }
  if (token === '0') return { kind: 'px', value: 0 };
  return null;
};

const edgeLinePositionTokens = (tokens: readonly string[]): readonly [string, string] | null => {
  if (!tokens.length) return ['0%', '0%'];
  if (tokens.length > 2) return null;
  if (tokens.length === 1) {
    const one = edgeLinePositionToken(tokens[0]);
    if (!one) return null;
    if (one.kind === 'keyword' && (one.keyword === 'top' || one.keyword === 'bottom')) return ['center', tokens[0]];
    if (one.kind === 'keyword' && one.keyword === 'center') return ['center', 'center'];
    return [tokens[0], 'center'];
  }
  const first = edgeLinePositionToken(tokens[0]);
  const second = edgeLinePositionToken(tokens[1]);
  if (!first || !second) return null;
  const horizontal = (token: EdgeLinePositionToken) =>
    token.kind !== 'keyword' || token.keyword === 'left' || token.keyword === 'right' || token.keyword === 'center';
  const vertical = (token: EdgeLinePositionToken) =>
    token.kind !== 'keyword' || token.keyword === 'top' || token.keyword === 'bottom' || token.keyword === 'center';
  const firstVerticalOnly = first.kind === 'keyword' && (first.keyword === 'top' || first.keyword === 'bottom');
  const secondHorizontalOnly = second.kind === 'keyword' && (second.keyword === 'left' || second.keyword === 'right');
  if (firstVerticalOnly && (secondHorizontalOnly || (second.kind === 'keyword' && second.keyword === 'center')))
    return [tokens[1], tokens[0]];
  if (first.kind === 'keyword' && first.keyword === 'center' && secondHorizontalOnly) return [tokens[1], tokens[0]];
  if (!horizontal(first) || !vertical(second)) return null;
  return [tokens[0], tokens[1]];
};

const resolveEdgeLinePosition = (token: string, box: number, size: number): number | null => {
  const parsed = edgeLinePositionToken(token);
  if (!parsed) return null;
  if (parsed.kind === 'keyword') {
    if (parsed.keyword === 'left' || parsed.keyword === 'top') return 0;
    if (parsed.keyword === 'right' || parsed.keyword === 'bottom') return box - size;
    return (box - size) / 2;
  }
  if (parsed.kind === 'percent') return ((box - size) * parsed.value) / 100;
  return parsed.value;
};

interface EdgeLineRepeat {
  x: 'repeat' | 'no-repeat';
  y: 'repeat' | 'no-repeat';
}

const edgeLineRepeat = (tokens: readonly string[]): EdgeLineRepeat | null => {
  if (!tokens.length) return { x: 'repeat', y: 'repeat' };
  if (tokens.length === 1) {
    switch (tokens[0]) {
      case 'repeat':
        return { x: 'repeat', y: 'repeat' };
      case 'no-repeat':
        return { x: 'no-repeat', y: 'no-repeat' };
      case 'repeat-x':
        return { x: 'repeat', y: 'no-repeat' };
      case 'repeat-y':
        return { x: 'no-repeat', y: 'repeat' };
      default:
        return null;
    }
  }
  if (tokens.length === 2) {
    const axis = (token: string) => (token === 'repeat' || token === 'no-repeat' ? token : null);
    const x = axis(tokens[0]);
    const y = axis(tokens[1]);
    if (!x || !y) return null;
    return { x, y };
  }
  return null;
};

const parseEdgeLineBackgroundTokens = (remainder: string) => {
  const tokens = remainder.trim().split(/\s+/).filter(Boolean);
  const position: string[] = [];
  const size: string[] = [];
  const repeat: string[] = [];
  const boxes: string[] = [];
  let attachment: string | undefined;
  let slash = false;
  for (const token of tokens) {
    if (token === '/') {
      if (slash) return null;
      slash = true;
      continue;
    }
    if (['no-repeat', 'repeat', 'repeat-x', 'repeat-y', 'space', 'round'].includes(token)) {
      if (slash && !size.length) return null;
      repeat.push(token);
      continue;
    }
    if (['border-box', 'padding-box', 'content-box'].includes(token)) {
      boxes.push(token);
      continue;
    }
    if (['scroll', 'fixed', 'local'].includes(token)) {
      if (attachment !== undefined) return null;
      attachment = token;
      continue;
    }
    if (slash) size.push(token);
    else position.push(token);
  }
  if (position.length > 2 || size.length > 2 || repeat.length > 2 || boxes.length > 2) return null;
  return { position, size, repeat, attachment };
};

type EdgeLinePlacement = {
  size: { width: number; height: number };
  position: { x: number; y: number };
  probe?: boolean;
};

// Pixel-rounded slices are accepted only when the declared background paints the
// natural bitmap unscaled over the whole node box, with the 1px line on the node edge.
const edgeLinePixelRoundedCovers = (
  layer: VectorPaintLayer,
  style: Style,
  remainder: string
): EdgeLinePlacement | null => {
  const { side } = layer.edgeLinePaint || {};
  const horizontal = side === 'top' || side === 'bottom';
  const vertical = side === 'left' || side === 'right';
  if (!horizontal && !vertical) return null;
  // Alias-equivalence probes resolve the paint without a node style. The box and
  // background placement proof runs when a real node consumes the slice.
  if (Object.keys(style).length === 0) return { size: { width: 0, height: 0 }, position: { x: 0, y: 0 }, probe: true };
  const frame = layer.layerOriginFrame;
  if (!frame) return null;
  const frameWidth = frame.width;
  const frameHeight = frame.height;
  if (!finite(frameWidth) || !finite(frameHeight) || frameWidth <= 0 || frameHeight <= 0) return null;
  const width = css_pixels(style.width);
  const height = css_pixels(style.height);
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return null;
  if (horizontal) {
    if (!edgeLineNearInteger(frame.y) || !edgeLineNearInteger(frameHeight)) return null;
    if (Math.abs(height - frameHeight) > 1e-6) return null;
    if (Math.abs(width - frameWidth) > 0.5 + 1e-6) return null;
  } else {
    if (!edgeLineNearInteger(frame.x) || !edgeLineNearInteger(frameWidth)) return null;
    if (Math.abs(width - frameWidth) > 1e-6) return null;
    if (Math.abs(height - frameHeight) > 0.5 + 1e-6) return null;
  }
  const image = layer.ddsImage?.size;
  if (!image || !finite(image.width) || !finite(image.height) || image.width <= 0 || image.height <= 0) return null;
  const naturalWidth = image.width;
  const naturalHeight = image.height;
  const declaration = parseEdgeLineBackgroundTokens(remainder);
  if (!declaration) return null;
  if (declaration.attachment !== undefined && declaration.attachment !== 'scroll') return null;
  const longhandSize = style.backgroundSize;
  if (longhandSize !== undefined && typeof longhandSize !== 'string') return null;
  const longhandPosition = style.backgroundPosition;
  if (longhandPosition !== undefined && typeof longhandPosition !== 'string') return null;
  const longhandRepeat = style.backgroundRepeat;
  if (longhandRepeat !== undefined && typeof longhandRepeat !== 'string') return null;
  const safeKeywords = (value: unknown, allowed: readonly string[]) =>
    value === undefined ||
    (typeof value === 'string' &&
      value.trim().split(/\s+/).filter(Boolean).length > 0 &&
      value
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .every((token) => allowed.includes(token)));
  if (
    !safeKeywords(style.backgroundClip, ['border-box', 'padding-box', 'content-box']) ||
    !safeKeywords(style.backgroundOrigin, ['border-box', 'padding-box', 'content-box']) ||
    !safeKeywords(style.backgroundAttachment, ['scroll']) ||
    !safeKeywords(style.backgroundBlendMode, ['normal'])
  )
    return null;
  const splitTokens = (value: string) => value.trim().split(/\s+/).filter(Boolean);
  const shorthandSize = declaration.size.length
    ? resolveEdgeLineSize(declaration.size, width, height, naturalWidth, naturalHeight)
    : null;
  if (declaration.size.length && !shorthandSize) return null;
  const longhandSizeResolved =
    longhandSize !== undefined
      ? resolveEdgeLineSize(splitTokens(longhandSize), width, height, naturalWidth, naturalHeight)
      : null;
  if (longhandSize !== undefined && !longhandSizeResolved) return null;
  if (
    shorthandSize &&
    longhandSizeResolved &&
    (Math.abs(shorthandSize.width - longhandSizeResolved.width) > 1e-6 ||
      Math.abs(shorthandSize.height - longhandSizeResolved.height) > 1e-6)
  )
    return null;
  const size = longhandSizeResolved ?? shorthandSize ?? { width: naturalWidth, height: naturalHeight };
  if (Math.abs(size.width - naturalWidth) > 1e-6 || Math.abs(size.height - naturalHeight) > 1e-6) return null;
  const shorthandPositionPair = declaration.position.length ? edgeLinePositionTokens(declaration.position) : null;
  if (declaration.position.length && !shorthandPositionPair) return null;
  const longhandPositionPair =
    longhandPosition !== undefined ? edgeLinePositionTokens(splitTokens(longhandPosition)) : null;
  if (longhandPosition !== undefined && !longhandPositionPair) return null;
  const resolvePositionPair = (pair: readonly [string, string]) => {
    const x = resolveEdgeLinePosition(pair[0], width, size.width);
    const y = resolveEdgeLinePosition(pair[1], height, size.height);
    return x !== null && y !== null ? { x, y } : null;
  };
  const shorthandPosition = shorthandPositionPair ? resolvePositionPair(shorthandPositionPair) : null;
  if (shorthandPositionPair && !shorthandPosition) return null;
  const longhandPositionResolved = longhandPositionPair ? resolvePositionPair(longhandPositionPair) : null;
  if (longhandPositionPair && !longhandPositionResolved) return null;
  if (
    shorthandPosition &&
    longhandPositionResolved &&
    (Math.abs(shorthandPosition.x - longhandPositionResolved.x) > 1e-6 ||
      Math.abs(shorthandPosition.y - longhandPositionResolved.y) > 1e-6)
  )
    return null;
  const position = longhandPositionResolved ?? shorthandPosition ?? { x: 0, y: 0 };
  const shorthandRepeatResolved = declaration.repeat.length ? edgeLineRepeat(declaration.repeat) : null;
  if (declaration.repeat.length && !shorthandRepeatResolved) return null;
  const longhandRepeatResolved = longhandRepeat !== undefined ? edgeLineRepeat(splitTokens(longhandRepeat)) : null;
  if (longhandRepeat !== undefined && !longhandRepeatResolved) return null;
  if (
    shorthandRepeatResolved &&
    longhandRepeatResolved &&
    (shorthandRepeatResolved.x !== longhandRepeatResolved.x || shorthandRepeatResolved.y !== longhandRepeatResolved.y)
  )
    return null;
  if (
    position.x > 1e-6 ||
    position.y > 1e-6 ||
    position.x + size.width < width - 1e-6 ||
    position.y + size.height < height - 1e-6
  )
    return null;
  if (side === 'top' && Math.abs(position.y) > 1e-6) return null;
  if (side === 'bottom' && Math.abs(position.y + size.height - height) > 1e-6) return null;
  if (side === 'left' && Math.abs(position.x) > 1e-6) return null;
  if (side === 'right' && Math.abs(position.x + size.width - width) > 1e-6) return null;
  return { size, position };
};

const edgeLineSvgColor = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const match = /^rgba\((\d+),(\d+),(\d+),1\)$/.exec(value.trim());
  return match ? `rgb(${match[1]},${match[2]},${match[3]})` : null;
};

const edgeLineSvgNumber = (value: number) => String(rounded_length(value));
const encodeEdgeLineSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

const edgeLineSvgBackground = (
  layer: VectorPaintLayer,
  fact: NonNullable<VectorPaintLayer['edgeLinePaint']>,
  placement: EdgeLinePlacement
): Style | null => {
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  if (!frame || !exported) return null;
  const frameWidth = frame.width;
  const frameHeight = frame.height;
  const exportedWidth = exported.width;
  const exportedHeight = exported.height;
  if (
    !finite(frame.x) ||
    !finite(frame.y) ||
    !finite(frameWidth) ||
    !finite(frameHeight) ||
    frameWidth <= 0 ||
    frameHeight <= 0 ||
    !finite(exported.x) ||
    !finite(exported.y) ||
    !finite(exportedWidth) ||
    !finite(exportedHeight) ||
    exportedWidth <= 0 ||
    exportedHeight <= 0 ||
    Math.abs(placement.size.width - exportedWidth) > 1e-6 ||
    Math.abs(placement.size.height - exportedHeight) > 1e-6
  )
    return null;
  const plate = edgeLineSvgColor(fact.color);
  const line = edgeLineSvgColor(fact.edge);
  if (!plate || !line) return null;
  const side = fact.side;
  const horizontal = side === 'top' || side === 'bottom';
  const vertical = side === 'left' || side === 'right';
  if (!horizontal && !vertical) return null;
  const decorations = fact.decorations;
  if (!Array.isArray(decorations) || !decorations.length) return null;
  const ox = frame.x - exported.x;
  const oy = frame.y - exported.y;
  const number = edgeLineSvgNumber;
  const graphics: string[] = [
    `<rect x="${number(ox)}" y="${number(oy)}" width="${number(frameWidth)}" height="${number(frameHeight)}" fill="${plate}"/>`,
  ];
  for (const decoration of decorations) {
    if (!decoration || typeof decoration !== 'object') return null;
    const x = decoration.x;
    const y = decoration.y;
    const width = decoration.width;
    const height = decoration.height;
    const radius = decoration.radius;
    const color = edgeLineSvgColor(decoration.color);
    if (
      !finite(x) ||
      !finite(y) ||
      !finite(width) ||
      !finite(height) ||
      !finite(radius) ||
      width <= 0 ||
      height <= 0 ||
      radius < 0 ||
      !color
    )
      return null;
    if (decoration.kind === 'ellipse') {
      graphics.push(
        `<ellipse cx="${number(ox + x + width / 2)}" cy="${number(oy + y + height / 2)}" rx="${number(width / 2)}" ry="${number(height / 2)}" fill="${color}"/>`
      );
    } else if (decoration.kind === 'rectangle') {
      const corner = Math.min(radius, width / 2, height / 2);
      graphics.push(
        `<rect x="${number(ox + x)}" y="${number(oy + y)}" width="${number(width)}" height="${number(height)}"${corner > 0 ? ` rx="${number(corner)}" ry="${number(corner)}"` : ''} fill="${color}"/>`
      );
    } else return null;
  }
  graphics.push(
    side === 'top'
      ? `<rect x="${number(ox)}" y="${number(oy)}" width="${number(frameWidth)}" height="1" fill="${line}"/>`
      : side === 'bottom'
        ? `<rect x="${number(ox)}" y="${number(oy + frameHeight - 1)}" width="${number(frameWidth)}" height="1" fill="${line}"/>`
        : side === 'left'
          ? `<rect x="${number(ox)}" y="${number(oy)}" width="1" height="${number(frameHeight)}" fill="${line}"/>`
          : `<rect x="${number(ox + frameWidth - 1)}" y="${number(oy)}" width="1" height="${number(frameHeight)}" fill="${line}"/>`
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${number(exportedWidth)}" height="${number(exportedHeight)}" viewBox="0 0 ${number(exportedWidth)} ${number(exportedHeight)}">${graphics.join('')}</svg>`;
  return {
    backgroundImage: `url("data:image/svg+xml,${encodeEdgeLineSvg(svg)}")`,
    backgroundSize: `${number(placement.size.width)}px ${number(placement.size.height)}px`,
    backgroundPosition: `${number(placement.position.x)}px ${number(placement.position.y)}px`,
    backgroundRepeat: 'no-repeat',
  };
};

const resolveVectorPaint = (
  value: unknown,
  index: VectorAliasIndex | null | undefined,
  originalStyle: Style,
  url_keys: VectorPaintPorts['urlKeys']
): Style | null => {
  const resolveVectorStyles = (next: unknown, slots: VectorAliasIndex, style: Style) =>
    resolveVectorPaint(next, slots, style, url_keys);
  if (typeof value !== 'string' || !index) return null;
  const urls = [...value.matchAll(urlPatternGlobal)];
  if (urls.length !== 1) return null;
  // Only understood positioning/sizing tokens may surround the image. Colors and functions
  // in a background shorthand must not disappear when its image is converted to CSS paint.
  const remainder = value.replace(urls[0][0], '').replace(/\//g, ' / ').trim();
  if (remainder && !remainder.split(/\s+/).every((token) => overlayShorthandTokens.test(token))) return null;
  let layer = normalize_uniform_border(
    normalize_cropped_axis_paint(
      normalize_symmetric_rectangle(
        normalize_straight_rectangle(findVectorAlias(index, url_keys(urls[0][2])) as PaintLayer | null | undefined)
      )
    ),
    originalStyle
  ) as VectorPaintLayer | null | undefined;
  if (layer?.verifiedTransparentBitmap) return {};
  const glowLayers = layer?.gradientGlowLayers;
  if (
    glowLayers !== undefined &&
    (!layer ||
      !Array.isArray(glowLayers) ||
      !glowLayers.every(
        (entry): entry is string => typeof entry === 'string' && entry.startsWith('radial-gradient(')
      ) ||
      !validGradientGlowStyle(layer, originalStyle, value))
  )
    return null;
  if (glowLayers !== undefined && layer) {
    const fill = enabled(layer.fills)[0];
    const base = fill ? fill_css(fill, layer.layerOriginFrame) : null;
    const maskImage = gradientGlowMaskImage(layer);
    if (!base || !maskImage || !layer.ddsOriginFrame) return null;
    return {
      ...(positioned.includes(originalStyle.position) ? {} : { position: 'relative' }),
      isolation: 'isolate',
      decorationNodes: [
        {
          position: 'absolute',
          left: 0,
          top: 0,
          width: layer.ddsOriginFrame.width,
          height: layer.ddsOriginFrame.height,
          zIndex: -1,
          pointerEvents: 'none',
          background: [...glowLayers, base].join(', '),
          WebkitMaskImage: `url("${maskImage}")`,
          WebkitMaskSize: '100% 100%',
          WebkitMaskRepeat: 'no-repeat',
          WebkitMaskPosition: '0 0',
        },
      ],
    };
  }
  // Some DDS records echo the same alpha in both color and fill.opacity, while
  // the exported bitmap applies it once. Equality alone cannot prove that two
  // factors are independent: keep the authoritative image for this ambiguity.
  const sourceFills = enabled(layer?.fills);
  const solid = sourceFills.length === 1 ? sourceFills[0] : null;
  if (
    solid &&
    (solid.type === 'color' || solid.fillType === 0) &&
    typeof solid.color?.value === 'string' &&
    finite(solid.color.a) &&
    solid.color.a > 0 &&
    solid.color.a < 1 &&
    finite(solid.opacity) &&
    Math.abs(solid.opacity - solid.color.a) < 1e-6
  )
    return null;
  // Opaque solid fill/stroke are disjoint paints before the layer alpha is applied.
  // Clip the CSS fill to the padding box to avoid applying alpha twice at the border.
  const alphaLayer = layer;
  if (
    alphaLayer &&
    finite(alphaLayer.opacity) &&
    alphaLayer.opacity >= 0 &&
    alphaLayer.opacity < 100 &&
    is_rectangle(alphaLayer) &&
    !alphaLayer.hasClippingMask &&
    !alphaLayer.shouldBreakMaskChain &&
    !alphaLayer.blur?.isEnabled &&
    !enabled(alphaLayer.shadow).length &&
    enabled(alphaLayer.fills).length === 1 &&
    enabled(alphaLayer.borders).length === 1 &&
    !alphaLayer.borderOptions?.dashPattern?.length &&
    alphaLayer.layerOriginFrame &&
    alphaLayer.ddsOriginFrame &&
    frameKeys.every(
      (key) =>
        finite(alphaLayer.layerOriginFrame[key]) &&
        finite(alphaLayer.ddsOriginFrame[key]) &&
        Math.abs(alphaLayer.layerOriginFrame[key] - alphaLayer.ddsOriginFrame[key]) <= 1e-6
    )
  ) {
    const fill = enabled(alphaLayer.fills)[0];
    const border = enabled(alphaLayer.borders)[0];
    if (
      fill.type === 'color' &&
      border.type === 'color' &&
      fill.color?.a === 1 &&
      border.color?.a === 1 &&
      supported_effect(fill) &&
      supported_effect(border) &&
      (fill.opacity ?? 1) === 1 &&
      (border.opacity ?? 1) === 1 &&
      insidePositions.includes(border.position)
    ) {
      const candidate = {
        ...alphaLayer,
        opacity: 100,
        fills: [{ ...fill, opacity: alphaLayer.opacity / 100 }],
        borders: [{ ...border, opacity: alphaLayer.opacity / 100 }],
      };
      const paint = resolveVectorStyles(
        value,
        { ...index, ...Object.fromEntries(url_keys(urls[0][2]).map((key) => [key, candidate])) },
        originalStyle
      );
      return paint ? { ...paint, backgroundClip: 'padding-box' } : null;
    }
  }
  if (layer?.cssLayerPaint) return renderLayerPaint(layer.cssLayerPaint, originalStyle, [], remainder);
  if (layer?.cssSideBar) {
    const pixels = (value: unknown) =>
      typeof value === 'number'
        ? value
        : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
          ? Number(value.replace(/px$/, ''))
          : Number.NaN;
    if (
      (originalStyle.transform && originalStyle.transform !== 'none') ||
      (originalStyle.filter && originalStyle.filter !== 'none') ||
      (originalStyle.opacity !== undefined && Number(originalStyle.opacity) !== 1) ||
      (originalStyle.border && originalStyle.border !== 'none') ||
      (originalStyle.boxShadow && originalStyle.boxShadow !== 'none') ||
      (originalStyle.objectFit && originalStyle.objectFit !== 'fill') ||
      (originalStyle.objectPosition && originalStyle.objectPosition !== '50% 50%') ||
      (originalStyle.backgroundSize !== undefined && originalStyle.backgroundSize !== '100% 100%') ||
      (originalStyle.backgroundPosition && !sidebarPositions.includes(originalStyle.backgroundPosition)) ||
      (remainder && !['100% no-repeat', '0 0 no-repeat'].includes(remainder)) ||
      (originalStyle.width !== undefined &&
        Math.abs(pixels(originalStyle.width) - layer.layerOriginFrame.width) > 1e-6) ||
      (originalStyle.width !== undefined && !finite(pixels(originalStyle.width))) ||
      (originalStyle.height !== undefined &&
        originalStyle.height !== 'auto' &&
        (!finite(pixels(originalStyle.height)) || pixels(originalStyle.height) < layer.cssSideBar.width)) ||
      Object.keys(originalStyle).some(
        (key) =>
          /^(?:padding|border(?:Top|Right|Bottom|Left|Width))/.test(key) && !neutralSpacing.includes(originalStyle[key])
      )
    )
      return null;
    return {
      position: positioned.includes(originalStyle.position) ? originalStyle.position : 'relative',
      decorationNodes: [{ ...layer.cssSideBar }],
    };
  }
  const shadowGroupLayer = layer;
  if (
    shadowGroupLayer?.cssShadowGroup &&
    dimensions.some((key) => {
      const value = originalStyle[key];
      return (
        value !== undefined &&
        ((typeof value !== 'number' && !matchesUnsigned(value)) ||
          Math.abs(Number(String(value).replace(/px$/, '')) - shadowGroupLayer.layerOriginFrame[key]) > 1e-6)
      );
    })
  )
    return null;
  // Independent ellipse exports reuse the verified four-segment path check.
  if (
    layer &&
    is_standard_ellipse(layer) &&
    !layer.hasClippingMask &&
    !layer.shouldBreakMaskChain &&
    !layer.blur?.isEnabled &&
    !layer.rotation &&
    !layer.isFlippedHorizontal &&
    !layer.isFlippedVertical
  ) {
    const frame = layer.layerOriginFrame;
    const exported = layer.ddsOriginFrame;
    if (
      frame &&
      exported &&
      frameKeys.every(
        (key) => finite(frame[key]) && finite(exported[key]) && Math.abs(frame[key] - exported[key]) <= 1e-6
      ) &&
      frame.width > 0 &&
      frame.height > 0
    ) {
      const candidate = { ...layer, ddsType: 'rectangle', radius: undefined, points: undefined };
      // The rectangle path still validates opacity, effects and child layers.
      const styles = resolveVectorStyles(
        value,
        { ...index, ...Object.fromEntries(url_keys(urls[0][2]).map((key) => [key, candidate])) },
        originalStyle
      );
      return styles ? { ...styles, borderRadius: '50%' } : null;
    }
  }
  const edgeLineLayer = layer;
  const edgeLineFact = edgeLineLayer?.edgeLinePaint;
  if (edgeLineLayer && edgeLineFact) {
    const { side, color, edge, pixelRounded, decorations } = edgeLineFact;
    const vertical = side === 'left' || side === 'right';
    let placement: EdgeLinePlacement | null = null;
    // A border would add layout size and a second edge, so the line is always a 1px band
    // of the background itself: the box, its padding and its children stay untouched.
    if (
      (originalStyle.transform && originalStyle.transform !== 'none') ||
      (originalStyle.filter && originalStyle.filter !== 'none') ||
      (originalStyle.opacity !== undefined && Number(originalStyle.opacity) !== 1) ||
      (originalStyle.objectFit && originalStyle.objectFit !== 'fill') ||
      (originalStyle.objectPosition && originalStyle.objectPosition !== '50% 50%') ||
      (originalStyle.border && originalStyle.border !== 'none') ||
      (originalStyle.boxShadow && originalStyle.boxShadow !== 'none') ||
      (originalStyle.outline && originalStyle.outline !== 'none')
    )
      return null;
    if (pixelRounded === true) {
      placement = edgeLinePixelRoundedCovers(edgeLineLayer, originalStyle, remainder);
      if (!placement) return null;
    } else if (
      !solid_slice_covers_box(edgeLineLayer, originalStyle) ||
      dimensions.some(
        (key) =>
          originalStyle[key] !== undefined &&
          (!finite(css_pixels(originalStyle[key])) ||
            Math.abs(css_pixels(originalStyle[key]) - edgeLineLayer.layerOriginFrame[key]) > 1e-6)
      )
    )
      return null;
    if (
      Object.keys(originalStyle).some(
        (key) =>
          /^(?:padding|border(?:Top|Right|Bottom|Left|Width|Style))/.test(key) &&
          !neutralSpacing.includes(originalStyle[key])
      )
    )
      return null;
    if (pixelRounded !== true && Array.isArray(decorations) && decorations.length) return null;
    if (pixelRounded === true && placement && !placement.probe && Array.isArray(decorations) && decorations.length)
      return edgeLineSvgBackground(edgeLineLayer, edgeLineFact, placement);
    return {
      backgroundColor: color,
      backgroundImage: `linear-gradient(${edge}, ${edge})`,
      backgroundSize: vertical ? '1px 100%' : '100% 1px',
      backgroundPosition: side,
      backgroundRepeat: 'no-repeat',
    };
  }
  if (layer?.iconBackground || layer?.transparentGroup || layer?.gradientCardStyles) {
    if (
      (originalStyle.transform && originalStyle.transform !== 'none') ||
      (originalStyle.filter && originalStyle.filter !== 'none') ||
      (originalStyle.opacity !== undefined && Number(originalStyle.opacity) !== 1)
    )
      return null;
    if (layer.iconBackground) {
      if (
        layer.paintedIcon &&
        ((originalStyle.border && originalStyle.border !== 'none') ||
          (originalStyle.boxShadow && originalStyle.boxShadow !== 'none'))
      )
        return null;
      const frame = layer.layerOriginFrame;
      const pixels = (value: unknown) =>
        typeof value === 'number'
          ? value
          : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())
            ? Number(value.trim().replace(/px$/, ''))
            : Number.NaN;
      if (
        dimensions.some(
          (key) =>
            originalStyle[key] !== undefined &&
            (!finite(pixels(originalStyle[key])) || Math.abs(pixels(originalStyle[key]) - frame[key]) > 1e-6)
        )
      )
        return null;
      const neutralPosition = (position: unknown) =>
        position === undefined ||
        position === '' ||
        (typeof position === 'string' &&
          position
            .trim()
            .split(/\s+/)
            .every((token) => /^(?:0(?:px)?|[-+]?\d+(?:\.\d+)?%|left|right|top|bottom|center)$/.test(token)));
      const shorthand = remainder
        .replace(
          /\b(?:no-repeat|repeat-x|repeat-y|repeat|scroll|fixed|local|border-box|padding-box|content-box)\b/g,
          ''
        )
        .trim()
        .split('/');
      if (!neutralPosition(shorthand[0]) || !neutralPosition(originalStyle.backgroundPosition)) return null;
      const size = originalStyle.backgroundSize ?? shorthand[1]?.trim();
      if (size !== undefined && size !== '') {
        const parts = typeof size === 'string' ? size.trim().split(/\s+/) : [];
        if (
          !(parts.length === 1 && parts[0] === 'auto') &&
          !(
            parts.length === 2 &&
            parts.every(
              (part, i) =>
                part === 'auto' ||
                part === '100%' ||
                Math.abs(pixels(part) - frame[i === 0 ? 'width' : 'height']) <= 1e-6
            )
          )
        )
          return null;
      }
    }
    if (layer.gradientCardStyles) {
      const { width, height } = layer.layerOriginFrame;
      const pixels = (value: unknown) =>
        typeof value === 'number'
          ? value
          : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
            ? Number(value.replace(/px$/, ''))
            : Number.NaN;
      if (
        dimensions.some(
          (key) =>
            originalStyle[key] !== undefined && Math.abs(pixels(originalStyle[key]) - { width, height }[key]) > 1e-6
        ) ||
        dimensions.some((key) => originalStyle[key] !== undefined && !finite(pixels(originalStyle[key]))) ||
        (originalStyle.border && originalStyle.border !== 'none') ||
        (originalStyle.boxShadow && originalStyle.boxShadow !== 'none')
      )
        return null;
    }
    return layer.gradientCardStyles || layer.iconBackground || {};
  }
  if (layer?.statusLabel) {
    if (
      (originalStyle.transform && originalStyle.transform !== 'none') ||
      (originalStyle.filter && originalStyle.filter !== 'none') ||
      (originalStyle.opacity !== undefined && Number(originalStyle.opacity) !== 1)
    )
      return null;
    return {
      position: positioned.includes(originalStyle.position) ? originalStyle.position : 'relative',
      isolation: 'isolate',
      decorationNodes: layer.statusLabel,
    };
  }
  const capsuleLayer = layer;
  if (capsuleLayer?.capsuleDecoration) {
    const { capsuleDecoration, ...paintLayer } = capsuleLayer;
    const capsuleValueUrl = urlPattern.exec(value)?.[2];
    const paintIndex = {
      ...index,
      ...Object.fromEntries(
        [...new Set([...url_keys(capsuleLayer.ddsImage.imageUrl), ...url_keys(capsuleValueUrl)])].map((key) => [
          key,
          paintLayer,
        ])
      ),
    };
    const styles = resolveVectorStyles(value, paintIndex, originalStyle);
    return styles
      ? {
          ...styles,
          background: `${capsuleDecoration} 0 0 / 100% 100% no-repeat border-box border-box, ${styles.background}`,
        }
      : null;
  }
  if (layer?.rectangleLayers) return resolve_rectangle_svg(layer.rectangleLayers, layer.ddsOriginFrame, originalStyle);
  // Solid capsules do not need raster padding or subpixel export offsets.
  // Bake opacity into the paint, never into the container and its children.
  const capsulePaintLayer = layer;
  if (
    capsulePaintLayer &&
    finite(capsulePaintLayer.opacity) &&
    capsulePaintLayer.opacity >= 0 &&
    capsulePaintLayer.opacity < 100 &&
    !capsulePaintLayer.hasClippingMask &&
    enabled(capsulePaintLayer.fills).length === 1 &&
    enabled(capsulePaintLayer.fills)[0]?.type === 'color' &&
    !enabled(capsulePaintLayer.borders).length
  ) {
    const frame = capsulePaintLayer.layerOriginFrame;
    const exported = capsulePaintLayer.ddsOriginFrame;
    const fill = enabled(capsulePaintLayer.fills)[0];
    const position = value.replace(urls[0][0], '').trim();
    const size = originalStyle.backgroundSize;
    if (
      frame &&
      exported &&
      frameKeys.every((key) => finite(frame[key]) && finite(exported[key])) &&
      frame.width > 0 &&
      frame.height > 0 &&
      axes.every((key) => exported[key] === Math.floor(frame[key])) &&
      exported.width === Math.ceil(frame.x + frame.width) - exported.x &&
      exported.height === Math.ceil(frame.y + frame.height) - exported.y &&
      noRepeatShorthand.test(position) &&
      size === `${exported.width}px ${exported.height}px` &&
      supported_effect(fill)
    ) {
      const radius = Array.isArray(capsulePaintLayer.radius) ? capsulePaintLayer.radius : [capsulePaintLayer.radius];
      const background = color_css(fill.color, ((fill.opacity ?? 1) * capsulePaintLayer.opacity) / 100);
      if (
        is_rectangle(capsulePaintLayer) &&
        !capsulePaintLayer.rotation &&
        !capsulePaintLayer.isFlippedHorizontal &&
        !capsulePaintLayer.isFlippedVertical &&
        (capsulePaintLayer.blendMode === undefined || capsulePaintLayer.blendMode === 0) &&
        !capsulePaintLayer.blur?.isEnabled &&
        !enabled(capsulePaintLayer.shadow).length &&
        !capsulePaintLayer.borderOptions?.dashPattern?.length &&
        (capsulePaintLayer.layers === undefined ||
          (Array.isArray(capsulePaintLayer.layers) && !capsulePaintLayer.layers.length)) &&
        effectKeys.every((key) => capsulePaintLayer[key] === undefined || Array.isArray(capsulePaintLayer[key])) &&
        radius.length >= 1 &&
        radius.length <= 4 &&
        radius.every((r) => finite(r) && r === radius[0] && r >= frame.height / 2) &&
        (!originalStyle.transform || originalStyle.transform === 'none') &&
        (!originalStyle.filter || originalStyle.filter === 'none') &&
        (originalStyle.opacity === undefined || Number(originalStyle.opacity) === 1) &&
        (!originalStyle.border || originalStyle.border === 'none') &&
        (!originalStyle.boxShadow || originalStyle.boxShadow === 'none') &&
        background
      ) {
        return { background, borderRadius: '999px' };
      }
    }
  }
  if (
    layer &&
    enabled(layer.borders).length === 1 &&
    !layer.hasClippingMask &&
    layer.layerOriginFrame &&
    layer.ddsOriginFrame
  ) {
    const frame = layer.layerOriginFrame;
    const exported = layer.ddsOriginFrame;
    const roundedExport =
      axes.every((key) => exported[key] === Math.floor(frame[key])) &&
      exported.width === Math.ceil(frame.x + frame.width) - exported.x &&
      exported.height === Math.ceil(frame.y + frame.height) - exported.y &&
      frameKeys.some((key) => Math.abs(frame[key] - exported[key]) > 1e-6);
    const fill = enabled(layer.fills)[0];
    const matchingExport = frameKeys.every(
      (key) => finite(frame[key]) && finite(exported[key]) && Math.abs(frame[key] - exported[key]) <= 1e-6
    );
    const translucentGradient =
      (matchingExport || roundedExport) &&
      enabled(layer.fills).length === 1 &&
      fill?.type === 'gradient' &&
      ((fill.opacity ?? 1) !== 1 || fill.gradient?.colorStops?.some((stop) => stop.color?.a !== 1));
    if ((roundedExport && fill?.type === 'color') || translucentGradient) {
      const svg = resolve_rectangle_svg([layer], exported, originalStyle);
      if (svg) return svg;
    }
  }
  const gradientBorderLayer = layer;
  if (
    gradientBorderLayer &&
    enabled(gradientBorderLayer.borders).length === 1 &&
    enabled(gradientBorderLayer.borders)[0]?.type === 'gradient' &&
    gradientBorderLayer.layerOriginFrame &&
    gradientBorderLayer.ddsOriginFrame &&
    frameKeys.some(
      (key) => Math.abs(gradientBorderLayer.layerOriginFrame[key] - gradientBorderLayer.ddsOriginFrame[key]) > 1e-6
    )
  ) {
    const frame = gradientBorderLayer.layerOriginFrame;
    const exported = gradientBorderLayer.ddsOriginFrame;
    // Preserve real fractional coverage, not just a larger geometry tolerance.
    const rounded =
      dimensions.some((key) => Math.abs(frame[key] - exported[key]) > 1e-6) &&
      axes.every((key) => Math.abs(exported[key] - Math.floor(frame[key] + 1e-6)) <= 1e-6) &&
      dimensions.every((key) => Math.abs(exported[key] - Math.ceil(frame[key] - 1e-6)) <= 1e-6);
    if (rounded) return resolve_rectangle_svg([gradientBorderLayer], exported, originalStyle);
  }
  if (layer?.type === 'shape' && layer.isClosed === false) {
    let line = layer;
    const frame = layer.layerOriginFrame;
    const exported = layer.ddsOriginFrame;
    const points = layer.points;
    if (
      frame &&
      exported &&
      [frame.x, frame.y, frame.width, frame.height, exported.x, exported.y, exported.width, exported.height].every(
        finite
      ) &&
      Array.isArray(points) &&
      points.length === 2
    ) {
      const constantAlong = (axis: 'x' | 'y') => {
        const along = axis === 'x' ? 'y' : 'x';
        const values = points.map((p) => p.point?.[along]);
        return (
          values.every((v) => v === values[0] && unitSteps.includes(v)) &&
          points
            .map((p) => p.point?.[axis])
            .slice()
            .sort((a, b) => a - b)
            .join(',') === '0,1'
        );
      };
      const horizontal = constantAlong('x');
      const vertical = constantAlong('y');
      const axis = horizontal ? 'x' : 'y';
      const length = horizontal ? 'width' : 'height';
      if (
        (horizontal || vertical) &&
        frame[length] > exported[length] &&
        exported[length] > 0 &&
        Math.abs(frame[axis] - exported[axis]) <= 1e-6
      ) {
        line = {
          ...layer,
          points: points.map((p) => ({
            ...p,
            point: {
              ...p.point,
              [axis]: Math.min(p.point[axis] * frame[length], exported[length]) / frame[length],
            },
          })),
        };
      }
    }
    return resolve_line(line, originalStyle);
  }
  if (
    layer?.type === 'shape' &&
    layer.isClosed === true &&
    ((layer.points?.length ?? 0) > 4 || ((layer.points?.length ?? 0) >= 3 && !is_rectangle(layer)))
  ) {
    const svg = resolve_polygon_svg(layer, originalStyle);
    if (svg) return svg;
  }
  // Keep a cropped inside stroke on the original rectangle in a clipped SVG viewport.
  // Drawing a border around the shorter export would invent bottom corners and an edge.
  if (
    layer &&
    is_rectangle(layer) &&
    enabled(layer.borders).length === 1 &&
    insidePositions.includes(enabled(layer.borders)[0].position) &&
    enabled(layer.borders)[0].type === 'color' &&
    enabled(layer.borders)[0].color?.a === 1 &&
    (enabled(layer.borders)[0].opacity ?? 1) === 1 &&
    !layer.hasClippingMask &&
    !layer.shouldBreakMaskChain
  ) {
    const frame = layer.layerOriginFrame;
    const exported = layer.ddsOriginFrame;
    if (
      frame &&
      exported &&
      widthKeys.every(
        (key) => finite(frame[key]) && finite(exported[key]) && Math.abs(frame[key] - exported[key]) <= 1e-6
      ) &&
      finite(frame.height) &&
      finite(exported.height) &&
      exported.height > 0 &&
      exported.height < frame.height
    ) {
      const cropped = resolve_rectangle_svg([layer], exported, originalStyle);
      if (cropped) return cropped;
    }
  }
  if (layer && enabled(layer.fills).length > 1)
    return resolveMultifillRectangle(layer, value, originalStyle, url_keys, resolveVectorStyles);
  if (layer && enabled(layer.borders).length === 1 && enabled(layer.borders)[0]?.type === 'gradient') {
    return resolveGradientBorder(layer, value, index, originalStyle, url_keys, resolveVectorStyles);
  }
  // A single gradient without overlapping effects can bake layer opacity into its stops.
  // Never put opacity on the container: its independent text must stay opaque.
  const translucentGradient =
    layer &&
    finite(layer.opacity) &&
    layer.opacity >= 0 &&
    layer.opacity < 100 &&
    !layer.hasClippingMask &&
    !layer.blur?.isEnabled &&
    !layer.circleBackground &&
    enabled(layer.fills).length === 1 &&
    enabled(layer.fills)[0]?.type === 'gradient' &&
    enabled(layer.borders).length === 0 &&
    enabled(layer.shadow).length === 0;
  // A single solid paint can bake opacity too, provided no crop or raster padding changes its box.
  const raster_rounded_bounds = (frame: SourceFrame | undefined, exported: SourceFrame | undefined) =>
    frame &&
    exported &&
    axes.every(
      (key) =>
        finite(frame[key]) && finite(exported[key]) && Math.abs(exported[key] - Math.floor(frame[key] + 1e-6)) <= 1e-6
    ) &&
    dimensions.every((key) => {
      if (!finite(frame[key]) || !finite(exported[key]) || exported[key] <= 0) return false;
      const expected =
        key === 'width'
          ? Math.ceil(frame.x + frame.width - 1e-6) - exported.x
          : Math.ceil(frame.y + frame.height - 1e-6) - exported.y;
      return Math.abs(exported[key] - expected) <= 1e-6;
    });
  const translucentSolidLayer = layer;
  const translucentSolid =
    translucentSolidLayer &&
    finite(translucentSolidLayer.opacity) &&
    translucentSolidLayer.opacity >= 0 &&
    translucentSolidLayer.opacity < 100 &&
    !translucentSolidLayer.hasClippingMask &&
    !translucentSolidLayer.blur?.isEnabled &&
    !translucentSolidLayer.circleBackground &&
    enabled(translucentSolidLayer.fills).length === 1 &&
    (enabled(translucentSolidLayer.fills)[0]?.type === 'color' ||
      enabled(translucentSolidLayer.fills)[0]?.fillType === 0) &&
    enabled(translucentSolidLayer.borders).length === 0 &&
    enabled(translucentSolidLayer.shadow).length === 0 &&
    ((!translucentSolidLayer.layerOriginFrame && !translucentSolidLayer.ddsOriginFrame) ||
      frameKeys.every(
        (key) =>
          finite(translucentSolidLayer.layerOriginFrame?.[key]) &&
          finite(translucentSolidLayer.ddsOriginFrame?.[key]) &&
          Math.abs(translucentSolidLayer.layerOriginFrame[key] - translucentSolidLayer.ddsOriginFrame[key]) <= 1e-6
      ));
  // Layer alpha applies once to both paints; an inside stroke cannot add a cropped edge.
  const translucentBorderedLayer = layer;
  const translucentBordered =
    translucentBorderedLayer &&
    finite(translucentBorderedLayer.opacity) &&
    translucentBorderedLayer.opacity > 0 &&
    translucentBorderedLayer.opacity < 100 &&
    !translucentBorderedLayer.hasClippingMask &&
    !translucentBorderedLayer.blur?.isEnabled &&
    !translucentBorderedLayer.circleBackground &&
    enabled(translucentBorderedLayer.fills).length === 1 &&
    enabled(translucentBorderedLayer.fills)[0]?.type === 'color' &&
    enabled(translucentBorderedLayer.fills)[0].color?.a === 1 &&
    (enabled(translucentBorderedLayer.fills)[0].opacity ?? 1) === 1 &&
    enabled(translucentBorderedLayer.borders).length === 1 &&
    enabled(translucentBorderedLayer.borders)[0]?.type === 'color' &&
    insidePositions.includes(enabled(translucentBorderedLayer.borders)[0].position) &&
    enabled(translucentBorderedLayer.shadow).length === 0 &&
    raster_rounded_bounds(translucentBorderedLayer.layerOriginFrame, translucentBorderedLayer.ddsOriginFrame);
  if (translucentBordered) {
    const k = translucentBorderedLayer.opacity / 100;
    layer = {
      ...translucentBorderedLayer,
      opacity: 100,
      fills: [{ ...enabled(translucentBorderedLayer.fills)[0], opacity: k }],
      borders: [
        {
          ...enabled(translucentBorderedLayer.borders)[0],
          opacity: (enabled(translucentBorderedLayer.borders)[0].opacity ?? 1) * k,
        },
      ],
    };
  }
  // Only proven simple rectangles are safe. Effects baked into other bitmaps must not be applied twice.
  if (
    !layer ||
    !is_rectangle(layer) ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) ||
    (layer.rotation !== undefined && layer.rotation !== 0) ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    (layer.opacity !== undefined && layer.opacity !== 100 && !translucentGradient && !translucentSolid) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0) ||
    effectKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    (originalStyle.transform && originalStyle.transform !== 'none') ||
    (originalStyle.filter && originalStyle.filter !== 'none') ||
    (originalStyle.opacity !== undefined && Number(originalStyle.opacity) !== 1)
  )
    return null;

  // An unpainted rectangular mask exports only a transparent placeholder.
  if (
    layer.hasClippingMask &&
    (layer.clippingMaskMode === undefined || layer.clippingMaskMode === 0) &&
    effectKeys.every((key) => enabled(layer[key]).length === 0)
  )
    return {};
  if (layer.hasClippingMask) return null;

  let fills = enabled(layer.fills);
  // Border-only rectangles have transparent interiors. Inside strokes need matching
  // export bounds; centered strokes use the expanded bounds/offset proof below and
  // the existing pair of non-layout outer/inset shadows (half the source thickness).
  if (fills.length === 0) {
    const borders = enabled(layer.borders);
    const frame = layer.layerOriginFrame;
    const exported = layer.ddsOriginFrame;
    const centered = centeredPositions.includes(borders[0]?.position);
    if (
      borders.length !== 1 ||
      borders[0]?.type !== 'color' ||
      (!centered && !insidePositions.includes(borders[0].position)) ||
      layer.blur?.isEnabled ||
      enabled(layer.shadow).length ||
      layer.circleBackground ||
      !frame ||
      !exported ||
      frame.width <= 0 ||
      frame.height <= 0 ||
      frameKeys.some(
        (key) =>
          !finite(frame[key]) || !finite(exported[key]) || (!centered && Math.abs(frame[key] - exported[key]) > 1e-6)
      )
    )
      return null;
    if (
      centered &&
      ((originalStyle.boxSizing && originalStyle.boxSizing !== 'border-box') ||
        Object.keys(originalStyle).some(
          (key) =>
            /^border(?:$|Top|Right|Bottom|Left|Width|Style)/.test(key) &&
            !key.endsWith('Radius') &&
            originalStyle[key] !== 'none'
        ))
    )
      return null;
    // A synthetic transparent placeholder is not a source effect; only its type/color are read.
    fills = [{ type: 'color', color: { r: 0, g: 0, b: 0, a: 0 } } as PaintEffect];
  }
  if (fills.length !== 1) return null;
  if (!supported_effect(fills[0])) return null;
  const fill =
    translucentGradient || translucentSolid
      ? { ...fills[0], opacity: ((fills[0].opacity ?? 1) * layer.opacity) / 100 }
      : fills[0];
  let background = fill_css(fill, layer.gradientPaintFrame || layer.layerOriginFrame);
  if (!background) return null;
  if (layer.circleBackground) {
    const { x, y, rx, ry } = layer.circleBackground;
    if (![x, y, rx, ry].every(finite) || rx <= 0 || ry <= 0 || !background.startsWith('rgba(')) return null;
    background = `radial-gradient(ellipse ${rx}px ${ry}px at ${x}px ${y}px, ${background} 100%, transparent 100%)`;
  }
  const borders = enabled(layer.borders);
  let radius = layer.radius;
  if (radius === undefined && layer.ddsType === undefined && layer.type === 'shape') {
    const corners = (layer.points ?? [])
      .map((vertex) => ({
        index: Math.round(vertex.point.y) === 0 ? Math.round(vertex.point.x) : 3 - Math.round(vertex.point.x),
        radius: vertex.cornerRadius || 0,
      }))
      .sort((a, b) => a.index - b.index)
      .map((corner) => corner.radius);
    if (corners.some((r) => r > 0)) radius = corners;
  }
  const flatColor =
    background.startsWith('rgba(') &&
    borders.length === 0 &&
    enabled(layer.shadow).length === 0 &&
    (radius === undefined || (Array.isArray(radius) ? radius : [radius]).every((r) => r === 0));
  if (flatColor && layer.straightCornerRectangle && !solid_slice_covers_box(layer, originalStyle)) return null;
  const outside = borders.length === 1 && outsidePositions.includes(borders[0]?.position);
  const centered = borders.length === 1 && centeredPositions.includes(borders[0]?.position);
  const expansion = outside ? borders[0].thickness : centered ? borders[0].thickness / 2 : 0;
  if (!finite(expansion) || expansion < 0) return null;
  const frame = layer.layerOriginFrame;
  const exportFrame = layer.ddsOriginFrame;
  // An outside border is drawn inside the expanded export box; layout stays unchanged.
  if ((outside || centered) && (!frame || !exportFrame || enabled(layer.shadow).length)) return null;
  const sharpShadows = enabled(layer.shadow);
  const shadow = sharpShadows.length === 1 ? sharpShadows[0] : null;
  const sharpShadow =
    !borders.length &&
    shadow?.type === '外阴影' &&
    shadow.blurRadius === 0 &&
    shadow.spread === 0 &&
    finite(shadow.offsetX) &&
    finite(shadow.offsetY) &&
    frame &&
    exportFrame;
  const rasterBounds = (dx: number, dy: number, spread: number) => {
    const x = Math.floor(Math.min(frame.x, frame.x + dx - spread));
    const y = Math.floor(Math.min(frame.y, frame.y + dy - spread));
    return {
      x,
      y,
      width: Math.ceil(Math.max(frame.x + frame.width, frame.x + frame.width + dx + spread)) - x,
      height: Math.ceil(Math.max(frame.y + frame.height, frame.y + frame.height + dy + spread)) - y,
    };
  };
  const roundedBounds = centered
    ? rasterBounds(0, 0, expansion)
    : sharpShadow
      ? rasterBounds(shadow.offsetX, shadow.offsetY, 0)
      : null;
  const offsets = { x: -expansion, y: -expansion, width: expansion * 2, height: expansion * 2 };
  // Artboard exports may cut off the bottom while the source rectangle stays full-height.
  const croppedBottom =
    outside &&
    finite(frame.height) &&
    finite(exportFrame.height) &&
    exportFrame.height > expansion &&
    exportFrame.height < frame.height + expansion * 2 - 0.01;
  const pixels = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^-?\d+(?:\.\d+)?(?:px)?$/.test(value.trim())
        ? Number(value.replace(/px$/, ''))
        : Number.NaN;
  const cornerRadii = radius === undefined ? [0, 0, 0, 0] : Array.isArray(radius) ? radius : [radius];
  const expandedRadii = [
    cornerRadii[0],
    cornerRadii[1] ?? cornerRadii[0],
    cornerRadii[2] ?? cornerRadii[0],
    cornerRadii[3] ?? cornerRadii[1] ?? cornerRadii[0],
  ];
  // A solid rectangle clipped above its bottom corners needs only its original top corners.
  // Do not resize the layout or introduce new rounded corners at the crop edge.
  // A bottom crop cannot create or remove a horizontal inset stroke, and the fill
  // alpha is already baked into the background color, so both survive the crop.
  const insetSideShadows =
    sharpShadows.length <= 1 &&
    sharpShadows.every(
      (shadow) =>
        shadow.type === '内阴影' &&
        shadow.blurRadius === 0 &&
        shadow.spread === 0 &&
        shadow.offsetY === 0 &&
        finite(shadow.offsetX)
    );
  const solidCroppedBottom =
    background.startsWith('rgba(') &&
    !layer.blur?.isEnabled &&
    !borders.length &&
    insetSideShadows &&
    frame &&
    exportFrame &&
    cornerRadii.length >= 1 &&
    cornerRadii.length <= 4 &&
    expandedRadii.every((r) => finite(r) && r >= 0) &&
    Math.abs(exportFrame.x - frame.x) <= 1e-6 &&
    Math.abs(exportFrame.y - frame.y) <= 1e-6 &&
    Math.abs(exportFrame.width - frame.width) <= 1e-6 &&
    exportFrame.y + exportFrame.height <= frame.y + frame.height + 1e-6 &&
    exportFrame.height > 0 &&
    exportFrame.height < frame.height - 0.01 &&
    exportFrame.height >= Math.max(expandedRadii[0], expandedRadii[1]) &&
    exportFrame.height <= frame.height - Math.max(expandedRadii[2], expandedRadii[3]) &&
    expandedRadii[0] + expandedRadii[1] <= frame.width &&
    expandedRadii[2] + expandedRadii[3] <= frame.width &&
    expandedRadii[0] + expandedRadii[3] <= frame.height &&
    expandedRadii[1] + expandedRadii[2] <= frame.height &&
    dimensions.every(
      (key) => originalStyle[key] === undefined || Math.abs(pixels(originalStyle[key]) - exportFrame[key]) <= 1e-6
    ) &&
    (!originalStyle.boxShadow || originalStyle.boxShadow === 'none');
  // Simple paint can follow the CSS box despite integer-rounded PNG bounds.
  // Keep crops and effect-expanded exports out of this relaxation.
  const roundedPaintBounds =
    frame &&
    exportFrame &&
    !layer.blur?.isEnabled &&
    !borders.length &&
    !sharpShadows.length &&
    (background.startsWith('rgba(') || background.startsWith('linear-gradient(')) &&
    dimensions.every(
      (key) =>
        finite(frame[key]) &&
        frame[key] > 0 &&
        (layer[key] === undefined || (finite(layer[key]) && Math.abs(layer[key] - frame[key]) <= 1e-6))
    ) &&
    axes.every(
      (key) =>
        finite(frame[key]) &&
        finite(exportFrame[key]) &&
        Math.abs(exportFrame[key] - Math.floor(frame[key] + 1e-6)) <= 1e-6
    ) &&
    dimensions.every((key, i) => {
      const axis = i === 0 ? 'x' : 'y';
      return (
        finite(exportFrame[key]) &&
        exportFrame[key] > 0 &&
        Math.abs(exportFrame[key] - (Math.ceil(frame[axis] + frame[key] - 1e-6) - exportFrame[axis])) <= 1e-6
      );
    });
  const clippedLeft =
    flatColor &&
    frame &&
    exportFrame &&
    frame.x >= -1 &&
    frame.x < 0 &&
    exportFrame.x === 0 &&
    exportFrame.width === Math.floor(frame.width) &&
    exportFrame.width === Math.ceil(frame.x + frame.width) &&
    exportFrame.width > 0;
  if (
    frame &&
    exportFrame &&
    Object.keys(offsets).some((key) => {
      const name = key as keyof typeof offsets;
      if (!finite(frame[name]) || !finite(exportFrame[name])) return true;
      if (roundedBounds) return exportFrame[name] !== roundedBounds[name];
      if (roundedPaintBounds) return false;
      if (clippedLeft && name === 'x') return false;
      if (solidCroppedBottom) return name !== 'height' && Math.abs(exportFrame[name] - frame[name]) > 1e-6;
      if (name === 'height' && croppedBottom) return false;
      // Uniform fills are unaffected by pixel rounding of export bounds.
      if (flatColor && ['x', 'y'].includes(name) && exportFrame[name] === Math.floor(frame[name])) return false;
      if (flatColor && ['width', 'height'].includes(name) && frame[name] > 0 && Number.isInteger(exportFrame[name])) {
        return exportFrame[name] !== Math.floor(frame[name]) || exportFrame[name] <= 0;
      }
      return Math.abs(exportFrame[name] - frame[name] - offsets[name]) > 0.01;
    })
  )
    return null;
  if (
    croppedBottom &&
    ((originalStyle.width !== undefined && pixels(originalStyle.width) !== frame.width) ||
      (originalStyle.height !== undefined &&
        (!finite(pixels(originalStyle.height)) ||
          pixels(originalStyle.height) <= 0 ||
          pixels(originalStyle.height) > frame.height)))
  )
    return null;
  if (
    sharpShadow &&
    dimensions.some((key) => originalStyle[key] !== undefined && pixels(originalStyle[key]) !== frame[key])
  )
    return null;
  const originalBox =
    croppedBottom || centered || (outside && dimensions.every((key) => pixels(originalStyle[key]) === frame[key]));
  if (
    centered &&
    Object.keys(originalStyle).length &&
    dimensions.some((key) => originalStyle[key] !== undefined && pixels(originalStyle[key]) !== frame[key])
  )
    return null;
  if (originalBox && (!croppedBottom || Object.keys(originalStyle).length)) {
    const position = value.replace(urls[0][0], '').trim().split(/\s+/);
    const size =
      typeof originalStyle.backgroundSize === 'string' ? originalStyle.backgroundSize.trim().split(/\s+/) : [];
    if (
      position.length !== 3 ||
      pixels(position[0]) !== (centered ? exportFrame.x - frame.x : -expansion) ||
      pixels(position[1]) !== (centered ? exportFrame.y - frame.y : -expansion) ||
      position[2] !== 'no-repeat' ||
      size.length !== 2 ||
      pixels(size[0]) !== exportFrame.width ||
      pixels(size[1]) !== exportFrame.height ||
      (originalStyle.boxShadow && originalStyle.boxShadow !== 'none')
    )
      return null;
  } else if (
    outside &&
    dimensions.some((key) => originalStyle[key] !== undefined && pixels(originalStyle[key]) !== exportFrame[key])
  )
    return null;

  const styles: Style = { background };
  if (translucentBordered) styles.backgroundClip = 'padding-box';
  if (layer.gradientPaintFrame) {
    const gradientFrame = layer.gradientPaintFrame;
    if (
      (originalStyle.height !== undefined && pixels(originalStyle.height) !== layer.ddsOriginFrame.height) ||
      (originalStyle.width !== undefined && pixels(originalStyle.width) !== layer.ddsOriginFrame.width)
    )
      return null;
    styles.backgroundSize = `100% ${gradientFrame.height}px`;
    styles.backgroundPosition = '0 0';
    styles.backgroundRepeat = 'no-repeat';
  }
  if (clippedLeft) {
    // Preserve the partially covered last PNG column instead of filling it opaquely.
    const right = frame.x + frame.width;
    const full = Math.floor(right);
    const coverage = right - full;
    if (coverage > 0) {
      const edgeFill = fills[0];
      const edge = color_css({
        ...edgeFill.color,
        a: Math.round(edgeFill.color.a * (edgeFill.opacity ?? 1) * coverage * 255) / 255,
      });
      const stop = (full / exportFrame.width) * 100;
      styles.background = `linear-gradient(90deg, ${background} ${stop}%, ${edge} ${stop}%)`;
    }
  }
  if (croppedBottom) {
    styles.width = frame.width;
    styles.height = frame.height;
  }
  if (solidCroppedBottom && radius !== undefined) radius = [expandedRadii[0], expandedRadii[1], 0, 0];
  if (radius !== undefined) {
    const radii = Array.isArray(radius) ? radius : [radius];
    if (radii.length < 1 || radii.length > 4 || !radii.every((r) => finite(r) && r >= 0)) return null;
    styles.borderRadius = radii.map((r) => `${r > 0 && !originalBox ? r + expansion : r}px`).join(' ');
  }
  if (borders.length > 1) return null;
  if (borders.length) {
    const border = borders[0];
    const color = color_css(border?.color, border?.opacity);
    if (
      !supported_effect(border) ||
      border.type !== 'color' ||
      !color ||
      !finite(border.thickness) ||
      border.thickness < 0 ||
      (!outside && !centered && !insidePositions.includes(border.position)) ||
      layer.borderOptions?.dashPattern?.length
    )
      return null;
    if (originalBox) {
      // Draw the outside stroke without shrinking the content box or shifting children.
      styles.boxShadow = centered
        ? `0 0 0 ${expansion}px ${color}, inset 0 0 0 ${expansion}px ${color}`
        : `0 0 0 ${border.thickness}px ${color}`;
    } else {
      styles.border = `${border.thickness}px solid ${color}`;
      styles.boxSizing = 'border-box';
      // Bitmap strokes do not participate in layout. On auto-sized containers a
      // newly added CSS border must replace proven padding, not enlarge the box.
      // Fixed-size spacing is handled separately by the parser's bounds checks.
      if (
        border.thickness > 0 &&
        !outside &&
        !centered &&
        Object.keys(originalStyle).length &&
        (!originalStyle.border || originalStyle.border === 'none') &&
        dimensions.some((key) => originalStyle[key] === undefined || originalStyle[key] === 'auto')
      ) {
        if (
          (originalStyle.boxSizing && originalStyle.boxSizing !== 'border-box') ||
          Object.keys(originalStyle).some(
            (key) => /^border(?:Top|Right|Bottom|Left|Width|Style)/.test(key) && !key.endsWith('Radius')
          )
        )
          return null;
        let padding = [0, 0, 0, 0];
        const sides = ['Top', 'Right', 'Bottom', 'Left'];
        // Iterate in declaration order: a later shorthand resets prior longhands.
        for (const [key, value] of Object.entries(originalStyle)) {
          if (key === 'padding') {
            const parts = String(value).trim().split(/\s+/).map(pixels);
            if (!parts.length || parts.length > 4 || !parts.every(finite)) return null;
            const [top, right = top, bottom = top, left = right] = parts;
            padding = [top, right, bottom, left];
          } else if (sides.some((side) => key === `padding${side}`)) {
            padding[sides.findIndex((side) => key === `padding${side}`)] = pixels(value);
          }
        }
        if (padding.some((value) => !finite(value) || rounded_length(value - border.thickness) < 0)) return null;
        padding = padding.map((value) => rounded_length(value - border.thickness));
        styles.padding = padding.map((value) => `${value}px`).join(' ');
        for (const [i, side] of sides.entries()) styles[`padding${side}`] = padding[i];
      }
    }
  }
  const shadows = enabled(layer.shadow);
  const shadowValues: string[] = [];
  for (const shadow of shadows) {
    const color = color_css(shadow?.color, shadow?.opacity);
    if (
      !supported_effect(shadow) ||
      !color ||
      !insideShadows.includes(shadow.type) ||
      ![shadow.offsetX, shadow.offsetY, shadow.blurRadius, shadow.spread].every(finite) ||
      shadow.blurRadius < 0
    )
      return null;
    shadowValues.push(
      `${shadow.type === '内阴影' ? 'inset ' : ''}${shadow.offsetX}px ${shadow.offsetY}px ${shadow.blurRadius}px ${shadow.spread}px ${color}`
    );
  }
  if (shadowValues.length) styles.boxShadow = shadowValues.join(', ');
  return styles;
};

// The paint resolver reads the mixed wire index through the caller's URL keys only.
export const createVectorPaintResolver =
  ({ urlKeys }: VectorPaintPorts) =>
  (value: unknown, index: VectorAliasIndex | null | undefined, originalStyle: Style = {}) =>
    resolveVectorPaint(value, index, originalStyle, urlKeys);
