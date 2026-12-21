import { sameBorderPaint as same_border } from '../conversion/rules/paint/border-equivalence.mts';
import {
  compileVectorFill as fill_css,
  supportsVectorEffect as supported_effect,
} from '../conversion/rules/paint/vector-fill.mts';
import {
  type CurveVertex,
  type PaintEffect,
  resolvePolygonSvg as resolve_polygon_svg,
  resolveRectangleSvg as resolve_rectangle_svg,
} from '../conversion/rules/paint/vector-svg-paint.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import {
  isStandardEllipse as is_standard_ellipse,
  readUniformCornerRadii as uniform_corner_radii,
} from './curve-shapes.mts';
import { matchLayerIdentity, type RawLayer, type RawLayerIndex } from './layer-index.mts';
import { isRectangle as is_rectangle } from './rectangle.mts';
import { enabledSourceEffects as enabled, type SourceFrame } from './shape-facts.mts';
import type { VectorAliasIndex } from './vector-index.mts';

type Style = Record<string, unknown>;
// Producer-owned decorations. Alias/wire readers still treat statusLabel and
// cssSideBar as unvalidated payloads; these contracts describe only these rules.
export interface StatusLabelBaseDecoration extends Style {
  position: 'absolute';
  top: number;
  bottom: 0;
  left: 0;
  right: 0;
  zIndex: -1;
  pointerEvents: 'none';
  background: string;
  borderRadius: string;
  boxShadow: string;
}
export interface StatusLabelIconDecoration extends Style {
  position: 'absolute';
  left: 0;
  top: 0;
  width: number;
  height: number;
  zIndex: -1;
  pointerEvents: 'none';
  background: string;
}
export type StatusLabelDecoration = StatusLabelBaseDecoration | StatusLabelIconDecoration;
export interface SideBarDecoration extends Style {
  position: 'absolute';
  left: 0;
  top: 0;
  bottom: 0;
  width: number;
  borderRadius: string;
  background: ReturnType<typeof color_css>;
  pointerEvents: 'none';
}
// Rule-owned source view. It is deliberately looser than the adapter's
// VectorLayer: group rules may be invoked on fixtures without left/top/width/
// height, and the contract tests assert those fields are not required. Unknown
// payload fields stay on the source object and are never trimmed.
type ResolveVectorStyles = (value: unknown, index: VectorAliasIndex, style?: Style) => Style | null;

// Minimal view of the raw layer fields these group rules read; unknown payload fields
// stay on the source object and are never trimmed. DDS images/exports and opacity
// are not prevalidated. PropertyKey casts below preserve native URL coercion;
// captured-frame assertions retain each rule's existing gates and getter reads.
export interface VectorGroupLayer extends RawLayer {
  [key: string]: unknown;
  type?: unknown;
  ddsType?: unknown;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  image?: { imageUrl?: unknown; svgUrl?: unknown };
  layerOriginFrame: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  exportable?: unknown;
  isVisible?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  clippingMaskMode?: unknown;
  shouldBreakMaskChain?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  blur?: {
    isEnabled?: unknown;
    type?: unknown;
    blurType?: unknown;
    radius?: number;
    saturation?: unknown;
    motionAngle?: unknown;
  };
  borderOptions?: { dashPattern?: { length?: unknown }[]; lineCapStyle?: unknown };
  layers?: VectorGroupLayer[];
  fills?: PaintEffect[];
  borders?: PaintEffect[];
  shadow?: PaintEffect[];
  radius?: number | number[];
  points?: CurveVertex[];
  isClosed?: unknown;
  booleanOperation?: unknown;
  startMarkerType?: unknown;
  endMarkerType?: unknown;
  height?: number;
  width?: number;
  circleBackground?: { x: number; y: number; rx: number; ry: number };
  gradientGlowLayers?: string[];
  gradientCard?: unknown;
  gradientPaintFrame?: { width: number; height: number };
  statusLabel?: unknown;
  cssSideBar?: unknown;
  cssLayerPaint?: unknown;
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
  paintedIcon?: unknown;
  iconBackground?: Style;
  gradientCardStyles?: Style;
  transparentGroup?: unknown;
}
type Children = Map<unknown, VectorGroupLayer[]>;
type Counts = RawLayerIndex['idCounts'];
interface GroupPorts {
  resolveVectorStyles: ResolveVectorStyles;
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
// One resolver alias entry for an already-evaluated value. Spreads stay inline:
// the computed key must coerce before the spread's getters run, as before.
// The computed key is intentional: object/Symbol URLs keep their source key.
const aliasSlots = (url: unknown, value: unknown): VectorAliasIndex => ({
  [url as PropertyKey]: value,
});
const solidTypes: readonly unknown[] = ['color', undefined];
const solidFillTypes: readonly unknown[] = [0, undefined];
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const sameFrame = (a: SourceFrame | null | undefined, b: SourceFrame | null | undefined) =>
  Boolean(a && b && frameKeys.every((key) => finite(a[key]) && finite(b[key]) && Math.abs(a[key] - b[key]) <= 1e-6));

// The export list is in paint order; only a uniform single fill, effect-free children
// and a full-frame base can become one rectangle SVG.
export const resolveRectangleGroup = (group: VectorGroupLayer, childrenByParent: Children) => {
  if (
    group.type !== 'layer-group' ||
    !group.ddsImage?.imageUrl ||
    group.hasClippingMask ||
    group.rotation ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    group.blur?.isEnabled ||
    (group.opacity !== undefined && group.opacity !== 100) ||
    (group.blendMode !== undefined && group.blendMode !== 0) ||
    (group.layers !== undefined && !Array.isArray(group.layers)) ||
    ['fills', 'borders', 'shadow'].some(
      (key) => group[key] !== undefined && (!Array.isArray(group[key]) || enabled(group[key]).length)
    )
  )
    return null;
  const children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child.isVisible !== false);
  if (
    children.length < 2 ||
    children.length > 16 ||
    children.some((child) => child.hasClippingMask || child.shouldBreakMaskChain)
  )
    return null;
  // The export list is in paint order. Require the first child to be the opaque base;
  // decorations must not overlap, so their relative order does not matter.
  // The bases filter below proves this captured export before its arithmetic uses.
  const exported = group.ddsOriginFrame as SourceFrame;
  const bases = children.filter(
    (child) =>
      child.layerOriginFrame &&
      exported &&
      frameKeys.every(
        (key) => finite(child.layerOriginFrame[key]) && Math.abs(child.layerOriginFrame[key] - exported[key]) <= 1e-6
      )
  );
  if (bases.length !== 1 || children[0] !== bases[0]) return null;
  const base = bases[0];
  const decorations = children.filter((child) => child !== base);
  for (const [i, child] of decorations.entries()) {
    const frame = child.layerOriginFrame;
    if (
      !frame ||
      !exported ||
      !frameKeys.every((key) => finite(frame[key])) ||
      frame.x < exported.x - 1e-6 ||
      frame.y < exported.y - 1e-6 ||
      frame.x + frame.width > exported.x + exported.width + 1e-6 ||
      frame.y + frame.height > exported.y + exported.height + 1e-6 ||
      decorations.slice(0, i).some((other) => {
        const b = other.layerOriginFrame;
        return (
          frame.x < b.x + b.width &&
          b.x < frame.x + frame.width &&
          frame.y < b.y + b.height &&
          b.y < frame.y + frame.height
        );
      })
    )
      return null;
  }
  let paintedBase = base;
  // Lanhu sometimes reports the export height as the origin frame height, while
  // the actual opaque base and group height leave transparent space at the bottom.
  if (base.height !== undefined && Math.abs(base.height - exported.height) > 1e-6) {
    if (
      !finite(base.height) ||
      !Number.isInteger(base.height) ||
      base.height <= 0 ||
      base.height >= exported.height ||
      base.height !== group.height ||
      !finite(base.width) ||
      Math.abs(base.width - exported.width) > 1e-6 ||
      enabled(base.fills).length !== 1 ||
      enabled(base.fills)[0]?.type !== 'color' ||
      enabled(base.borders).length ||
      enabled(base.shadow).length ||
      (base.radius !== undefined && (Array.isArray(base.radius) ? base.radius : [base.radius]).some((r) => r !== 0)) ||
      decorations.some(
        (child) =>
          child.layerOriginFrame.y + child.layerOriginFrame.height > exported.y + (base.height as number) + 1e-6
      )
    )
      return null;
    paintedBase = { ...base, layerOriginFrame: { ...base.layerOriginFrame, height: base.height } };
  }
  const ordered = [paintedBase, ...decorations];
  return resolve_rectangle_svg(ordered, group.ddsOriginFrame) ? { ...group, rectangleLayers: ordered } : null;
};

// Status labels have a flexible bottom plate and a fixed-size, mirrored corner tab.
export const resolveStatusLabelGroup = (group: VectorGroupLayer, childrenByParent: Children) => {
  const frame = group.layerOriginFrame;
  const exported = group.ddsOriginFrame;
  const clean = (layer: VectorGroupLayer | null | undefined) =>
    layer &&
    !layer.rotation &&
    !layer.isFlippedVertical &&
    !layer.hasClippingMask &&
    !layer.shouldBreakMaskChain &&
    !layer.blur?.isEnabled &&
    (layer.opacity === undefined || layer.opacity === 100) &&
    (layer.blendMode === undefined || layer.blendMode === 0) &&
    ['fills', 'borders', 'shadow'].every((key) => layer[key] === undefined || Array.isArray(layer[key])) &&
    !enabled(layer.shadow).length &&
    !layer.borderOptions?.dashPattern?.length;
  const children = (node: VectorGroupLayer) =>
    [...new Set([...(Array.isArray(node.layers) ? node.layers : []), ...(childrenByParent.get(node.id) || [])])].filter(
      (child) => child.isVisible !== false
    );
  if (
    group.type !== 'layer-group' ||
    !group.ddsImage?.imageUrl ||
    !clean(group) ||
    group.isFlippedHorizontal ||
    (group.layers !== undefined && !Array.isArray(group.layers)) ||
    !sameFrame(frame, exported) ||
    enabled(group.fills).length ||
    enabled(group.borders).length
  )
    return null;
  const entries = children(group);
  if (entries.length !== 3) return null;
  const [base, tab, iconGroup] = entries;
  const baseFrame = base.layerOriginFrame;
  const tabFrame = tab.layerOriginFrame;
  if (
    !clean(base) ||
    base.isFlippedHorizontal ||
    !is_rectangle(base) ||
    children(base).length ||
    !clean(tab) ||
    tab.isFlippedHorizontal !== true ||
    tab.isClosed !== true ||
    tab.points?.length !== 4 ||
    !baseFrame ||
    !tabFrame ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    !sameFrame(baseFrame, base.ddsOriginFrame) ||
    !sameFrame(tabFrame, tab.ddsOriginFrame) ||
    baseFrame.x !== frame.x ||
    baseFrame.width !== frame.width ||
    baseFrame.y <= frame.y ||
    baseFrame.y + baseFrame.height !== frame.y + frame.height ||
    tabFrame.x !== frame.x ||
    tabFrame.y !== frame.y ||
    tabFrame.height !== frame.height ||
    tabFrame.width <= 0 ||
    tabFrame.width >= frame.width ||
    !Array.isArray(base.radius) ||
    base.radius.length !== 1 ||
    !finite(base.radius[0]) ||
    base.radius[0] < 0 ||
    enabled(base.fills).length !== 1 ||
    enabled(base.fills)[0]?.type !== 'gradient' ||
    enabled(tab.fills).length !== 1 ||
    enabled(tab.fills)[0]?.type !== 'color'
  )
    return null;
  const baseFill = enabled(base.fills)[0];
  const tabFill = enabled(tab.fills)[0];
  const border = enabled(base.borders)[0];
  if (
    enabled(base.borders).length !== 1 ||
    enabled(tab.borders).length !== 1 ||
    !same_border(border, enabled(tab.borders)[0], baseFrame) ||
    border.type !== 'color' ||
    !insidePositions.includes(border.position) ||
    !finite(border.thickness) ||
    border.thickness <= 0 ||
    border.thickness >= baseFrame.height / 2 ||
    !supported_effect(border) ||
    !color_css(border.color, border.opacity) ||
    (baseFill.opacity ?? 1) !== 1 ||
    !baseFill.gradient?.colorStops?.every((stop) => stop.color?.a === 1) ||
    (tabFill.opacity ?? 1) !== 1 ||
    tabFill.color?.a !== 1
  )
    return null;
  const gradient = fill_css(baseFill, baseFrame);
  const tabPoints = tab.points.map((point) => ({
    ...point,
    point: { x: 1 - point.point?.x, y: point.point?.y },
  }));
  const tabSvg = resolve_polygon_svg({ ...tab, isFlippedHorizontal: false, points: tabPoints, borders: [] }, {});
  if (
    !gradient ||
    !tabSvg ||
    !clean(iconGroup) ||
    iconGroup.isFlippedHorizontal ||
    iconGroup.type !== 'layer-group' ||
    enabled(iconGroup.fills).length ||
    enabled(iconGroup.borders).length
  )
    return null;
  const icons = children(iconGroup);
  if (icons.length !== 1) return null;
  const icon = icons[0];
  const iconFrame = icon.layerOriginFrame;
  if (
    !clean(icon) ||
    icon.isFlippedHorizontal ||
    enabled(icon.borders).length ||
    children(icon).length ||
    !sameFrame(iconFrame, icon.ddsOriginFrame) ||
    !sameFrame(iconFrame, iconGroup.layerOriginFrame) ||
    !sameFrame(iconFrame, iconGroup.ddsOriginFrame) ||
    iconFrame.width <= 0 ||
    iconFrame.height <= 0 ||
    iconFrame.x < tabFrame.x ||
    iconFrame.y < tabFrame.y ||
    iconFrame.x + iconFrame.width > tabFrame.x + tabFrame.width ||
    iconFrame.y + iconFrame.height > tabFrame.y + tabFrame.height
  )
    return null;
  const decode = (style: Style) => {
    const match = (style.background as string).match(/data:image\/svg\+xml,([^"]+)/) as RegExpMatchArray;
    return decodeURIComponent(match[1]);
  };
  const path = (decode(tabSvg).match(/<path d="([^"]+)"/) as RegExpMatchArray)[1];
  const number = (value: number) => Math.round(value * 1e6) / 1e6;
  const stroke = color_css(border.color, border.opacity);
  let iconMarkup = '';
  let imageStyle: { image?: unknown; x?: number; y?: number; width?: number; height?: number } = {};
  if (icon.points) {
    const iconSvg = resolve_polygon_svg(icon, {});
    if (!iconSvg) return null;
    const decodedIcon = decode(iconSvg);
    // This embedding copies a standalone path, not gradient definitions.
    if (decodedIcon.includes('<defs>')) return null;
    const markup = (decodedIcon.match(/<path [\s\S]*?\/>/) as RegExpMatchArray)[0];
    iconMarkup = `<g transform="translate(${number(iconFrame.x - tabFrame.x)} ${number(iconFrame.y - tabFrame.y)})">${markup}</g>`;
  } else {
    // Merged shape groups lack paths. Keep only the independently exported small icon.
    if (icon.ddsType !== 'shape-group' || !icon.ddsImage?.imageUrl) return null;
    imageStyle = {
      image: icon.ddsImage.imageUrl,
      x: iconFrame.x - tabFrame.x,
      y: iconFrame.y - tabFrame.y,
      width: iconFrame.width,
      height: iconFrame.height,
    };
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tabFrame.width}" height="${tabFrame.height}" viewBox="0 0 ${tabFrame.width} ${tabFrame.height}"><defs><clipPath id="tab"><path d="${path}"/></clipPath></defs><path d="${path}" fill="${color_css(tabFill.color)}" stroke="${stroke}" stroke-width="${number(border.thickness * 2)}" clip-path="url(#tab)"/>${iconMarkup}</svg>`;
  const encoded = encodeURIComponent(svg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const decoration: StatusLabelIconDecoration = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: tabFrame.width,
    height: tabFrame.height,
    zIndex: -1,
    pointerEvents: 'none',
    background: `url("data:image/svg+xml,${encoded}") 0 0 / ${tabFrame.width}px ${tabFrame.height}px no-repeat`,
  };
  if (imageStyle.image)
    decoration.background = `url("${imageStyle.image}") ${imageStyle.x}px ${imageStyle.y}px / ${imageStyle.width}px ${imageStyle.height}px no-repeat, ${decoration.background}`;
  return {
    ...group,
    statusLabel: [
      {
        position: 'absolute',
        top: baseFrame.y - frame.y,
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: -1,
        pointerEvents: 'none',
        background: gradient,
        borderRadius: `${base.radius[0]}px`,
        boxShadow: `inset 0 0 0 ${border.thickness}px ${stroke}`,
      } satisfies StatusLabelBaseDecoration,
      decoration,
    ],
  };
};

// A narrowly supported mask chain: capsule stroke, gradient capsule, then two blurred highlights.
// CSS owns the radius and 1px stroke; only decorative highlights stretch with the button.
export const resolveGlowCapsuleGroup = (group: VectorGroupLayer, childrenByParent: Children, ports: GroupPorts) => {
  const frame = group.layerOriginFrame;
  const exported = group.ddsOriginFrame;
  const url = group.ddsImage?.imageUrl;
  const clean = (layer: VectorGroupLayer) =>
    !layer.rotation &&
    !layer.isFlippedHorizontal &&
    !layer.isFlippedVertical &&
    (layer.blendMode === undefined || layer.blendMode === 0) &&
    !layer.shouldBreakMaskChain &&
    (layer.layers === undefined || (Array.isArray(layer.layers) && !layer.layers.length)) &&
    ['fills', 'borders', 'shadow'].every((key) => layer[key] === undefined || Array.isArray(layer[key])) &&
    !enabled(layer.shadow).length;
  if (
    group.type !== 'layer-group' ||
    !url ||
    !frame ||
    !exported ||
    !clean(group) ||
    group.hasClippingMask ||
    group.blur?.isEnabled ||
    (group.opacity !== undefined && group.opacity !== 100) ||
    enabled(group.fills).length ||
    enabled(group.borders).length ||
    !frameKeys.every(
      (key) => finite(frame[key]) && finite(exported[key]) && Math.abs(frame[key] - exported[key]) <= 1e-6
    ) ||
    frame.height <= 0 ||
    frame.width <= frame.height
  )
    return null;
  const children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child.isVisible !== false);
  if (children.length !== 4) return null;
  const [outline, base, ...highlights] = children;
  for (const mask of [outline, base]) {
    if (
      !clean(mask) ||
      !is_rectangle(mask) ||
      !mask.hasClippingMask ||
      mask.blur?.isEnabled ||
      (mask.opacity !== undefined && mask.opacity !== 100) ||
      (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
      !mask.layerOriginFrame ||
      !frameKeys.every(
        (key) => finite(mask.layerOriginFrame[key]) && Math.abs(mask.layerOriginFrame[key] - frame[key]) <= 1e-6
      ) ||
      !Array.isArray(mask.radius) ||
      mask.radius.length !== 1 ||
      mask.radius[0] !== frame.height / 2 ||
      enabled(mask.borders).length !== 1
    )
      return null;
  }
  const border = enabled(base.borders)[0];
  if (
    enabled(outline.fills).length ||
    enabled(base.fills).length !== 1 ||
    border.type !== 'gradient' ||
    !same_border(border, enabled(outline.borders)[0], frame)
  )
    return null;
  const number = (value: number) => Math.round(value * 1e6) / 1e6;
  const definitions: string[] = [];
  const ellipses: string[] = [];
  for (const [i, highlight] of highlights.entries()) {
    const bounds = highlight.layerOriginFrame;
    const fill = enabled(highlight.fills)[0];
    const blur = highlight.blur;
    const opacity = highlight.opacity ?? 100;
    if (
      !clean(highlight) ||
      highlight.ddsType !== 'oval' ||
      highlight.hasClippingMask ||
      !bounds ||
      !frameKeys.every((key) => finite(bounds[key])) ||
      bounds.width <= 0 ||
      bounds.height <= 0 ||
      bounds.width >= frame.width ||
      bounds.height >= frame.height / 2 ||
      bounds.x < frame.x ||
      bounds.x + bounds.width > frame.x + frame.width ||
      bounds.y < frame.y ||
      bounds.y > frame.y + frame.height ||
      enabled(highlight.fills).length !== 1 ||
      fill?.type !== 'color' ||
      !supported_effect(fill) ||
      enabled(highlight.borders).length ||
      !finite(opacity) ||
      opacity < 0 ||
      opacity > 100 ||
      !blur?.isEnabled ||
      blur.type !== '高斯模糊' ||
      blur.blurType !== 0 ||
      !finite(blur.radius) ||
      blur.radius <= 0 ||
      blur.radius > 2
    )
      return null;
    const color = color_css(fill.color, ((fill.opacity ?? 1) * opacity) / 100);
    if (!color) return null;
    // Sketch blur radius corresponds approximately to twice the Gaussian standard deviation.
    definitions.push(
      `<filter id="glow${i}" x="-50%" y="-200%" width="200%" height="500%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${number(blur.radius / 2)}"/></filter>`
    );
    ellipses.push(
      `<ellipse cx="${number(bounds.x - frame.x + bounds.width / 2)}" cy="${number(bounds.y - frame.y + bounds.height / 2)}" rx="${number(bounds.width / 2)}" ry="${number(bounds.height / 2)}" fill="${color}" filter="url(#glow${i})"/>`
    );
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}" preserveAspectRatio="none"><defs>${definitions.join('')}</defs>${ellipses.join('')}</svg>`;
  const encoded = encodeURIComponent(svg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const candidate = { ...base, hasClippingMask: false, ddsImage: group.ddsImage, ddsOriginFrame: exported };
  if (!ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate))) return null;
  return { ...candidate, capsuleDecoration: `url("data:image/svg+xml,${encoded}")` };
};

// A gradient clipping mask plus blurred circular highlights can be painted as stacked
// CSS gradients inside a mask-shaped decoration. Radial symmetry is required so one
// radial gradient per highlight has the source Gaussian profile.
const cubicGradientFactor = [
  [2, 0.9772498680518208],
  [1, 0.8413447460685429],
  [0, 0.5],
  [-1, 0.15865525393145707],
  [-2, 0.02275013194817921],
] as const;
const roundNumber = (value: number) => Math.round(value * 1e6) / 1e6;
const expandedRadii = (value: unknown): number[] | null => {
  const list = Array.isArray(value) ? value : value === undefined ? [0] : [value];
  if (!list.length || list.length > 4 || !list.every((radius) => finite(radius) && radius >= 0)) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = list as number[];
  return [topLeft, topRight ?? topLeft, bottomRight ?? topLeft, bottomLeft ?? topRight ?? topLeft];
};
export const resolveGradientGlowGroup = (group: VectorGroupLayer, childrenByParent: Children) => {
  const frame = group.layerOriginFrame;
  const exported = group.ddsOriginFrame;
  const url = group.ddsImage?.imageUrl;
  if (
    group.type !== 'layer-group' ||
    !url ||
    group.isVisible === false ||
    group.exportable === true ||
    group.hasClippingMask ||
    group.shouldBreakMaskChain ||
    group.rotation ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    group.blur?.isEnabled ||
    (group.opacity !== undefined && group.opacity !== 100) ||
    (group.blendMode !== undefined && group.blendMode !== 0) ||
    (group.clippingMaskMode !== undefined && group.clippingMaskMode !== 0) ||
    (group.layers !== undefined && !Array.isArray(group.layers)) ||
    ['fills', 'borders', 'shadow'].some(
      (key) => group[key] !== undefined && (!Array.isArray(group[key]) || enabled(group[key]).length)
    ) ||
    !validPageBox(frame) ||
    !validPageBox(exported)
  )
    return null;
  const exportFrame = exported as SourceFrame;
  const imageSize = group.ddsImage?.size;
  if (
    !imageSize ||
    !finite(imageSize.width) ||
    !finite(imageSize.height) ||
    Math.abs(imageSize.width - exportFrame.width) > 0.5 ||
    Math.abs(imageSize.height - exportFrame.height) > 0.5
  )
    return null;
  const expected = {
    x: Math.floor(frame.x + 1e-6),
    y: Math.floor(frame.y + 1e-6),
  } as SourceFrame;
  expected.width = Math.ceil(frame.x + frame.width - 1e-6) - expected.x;
  expected.height = Math.ceil(frame.y + frame.height - 1e-6) - expected.y;
  if (!sameFrame(exportFrame, expected)) return null;
  const children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child?.isVisible !== false);
  if (children.length < 2) return null;
  const [mask, ...highlights] = children;
  if (
    !mask ||
    mask.type !== 'shape' ||
    mask.hasClippingMask !== true ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    mask.shouldBreakMaskChain ||
    mask.rotation ||
    mask.isFlippedHorizontal ||
    mask.isFlippedVertical ||
    mask.blur?.isEnabled ||
    (mask.opacity !== undefined && mask.opacity !== 100) ||
    (mask.blendMode !== undefined && mask.blendMode !== 0) ||
    (mask.layers !== undefined && (!Array.isArray(mask.layers) || mask.layers.length)) ||
    (childrenByParent.get(mask.id) || []).some((child) => child?.isVisible !== false) ||
    ['fills', 'borders', 'shadow'].some((key) => mask[key] !== undefined && !Array.isArray(mask[key])) ||
    enabled(mask.borders).length ||
    enabled(mask.shadow).length ||
    !sameFrame(mask.layerOriginFrame, frame) ||
    !is_rectangle(mask)
  )
    return null;
  const fills = enabled(mask.fills);
  if (fills.length !== 1) return null;
  const paint = fills[0] as PaintEffect & { noiseIntensity?: unknown; noiseIndex?: unknown };
  if (
    !supported_effect(paint) ||
    !(paint.type === 'gradient' || paint.fillType === 1) ||
    (paint.noiseIntensity !== undefined && paint.noiseIntensity !== 0) ||
    (paint.noiseIndex !== undefined && paint.noiseIndex !== 0)
  )
    return null;
  const background = fill_css(paint, mask.layerOriginFrame);
  if (!background?.startsWith('linear-gradient(')) return null;
  const pointRadii = Array.isArray(mask.points) ? uniform_corner_radii(mask) : null;
  const radii = pointRadii ?? expandedRadii(mask.radius);
  if (
    !radii ||
    radii[0] + radii[1] > frame.width ||
    radii[3] + radii[2] > frame.width ||
    radii[0] + radii[3] > frame.height ||
    radii[1] + radii[2] > frame.height
  )
    return null;
  const glowLayers: string[] = [];
  const ids = new Set<unknown>([group.id, mask.id]);
  for (const highlight of highlights) {
    if (
      !highlight?.id ||
      ids.has(highlight.id) ||
      !is_standard_ellipse(highlight, { allowLayerOpacity: true }) ||
      highlight.hasClippingMask ||
      highlight.shouldBreakMaskChain ||
      highlight.rotation ||
      highlight.isFlippedHorizontal ||
      highlight.isFlippedVertical ||
      (highlight.blendMode !== undefined && highlight.blendMode !== 0) ||
      (highlight.layers !== undefined && (!Array.isArray(highlight.layers) || highlight.layers.length)) ||
      (childrenByParent.get(highlight.id) || []).some((child) => child?.isVisible !== false) ||
      ['fills', 'borders', 'shadow'].some((key) => highlight[key] !== undefined && !Array.isArray(highlight[key]))
    )
      return null;
    ids.add(highlight.id);
    const bounds = highlight.layerOriginFrame;
    const blur = highlight.blur;
    const opacity = highlight.opacity ?? 100;
    if (
      !validPageBox(bounds) ||
      Math.abs(bounds.width - bounds.height) > 1e-6 * Math.max(bounds.width, bounds.height) ||
      !finite(opacity) ||
      opacity < 0 ||
      opacity > 100 ||
      !blur?.isEnabled ||
      blur.type !== '高斯模糊' ||
      blur.blurType !== 0 ||
      (blur.saturation !== undefined && blur.saturation !== 1) ||
      (blur.motionAngle !== undefined && blur.motionAngle !== 0) ||
      !finite(blur.radius) ||
      blur.radius <= 0
    )
      return null;
    const fill = enabled(highlight.fills)[0];
    if (!fill || !supported_effect(fill) || !color_css(fill.color, ((fill.opacity ?? 1) * opacity) / 100)) return null;
    const color = fill.color;
    const alpha = color.a * (fill.opacity ?? 1) * (opacity / 100);
    if (!finite(alpha) || alpha < 0 || alpha > 1) return null;
    if (alpha === 0) continue;
    const radius = bounds.width / 2;
    // The source blur radius behaves as the Gaussian standard deviation here.
    const sigma = blur.radius;
    // The planar normal-CDF profile is only faithful once the disk is much wider
    // than the blur; smaller disks need the exact 2-D convolution and stay bitmaps.
    if (radius < 4 * sigma) return null;
    const inner = radius - 3 * sigma;
    const outer = radius + 3 * sigma;
    const centerX = bounds.x + bounds.width / 2 - exportFrame.x;
    const centerY = bounds.y + bounds.height / 2 - exportFrame.y;
    const stop = (factor: number) =>
      `rgba(${roundNumber(color.r)},${roundNumber(color.g)},${roundNumber(color.b)},${roundNumber(alpha * factor)})`;
    const stopPosition = (distance: number) => `${roundNumber((distance / outer) * 100)}%`;
    const stops = [
      `${stop(1)} 0%`,
      `${stop(1)} ${stopPosition(inner)}`,
      ...cubicGradientFactor.map(([z, factor]) => `${stop(factor)} ${stopPosition(radius - z * sigma)}`),
      `${stop(0)} 100%`,
    ];
    // Percent radii keep the highlights scaling with the node box like the 100% 100% bitmap.
    glowLayers.unshift(
      `radial-gradient(ellipse ${roundNumber((outer / exportFrame.width) * 100)}% ${roundNumber((outer / exportFrame.height) * 100)}% at ${roundNumber((centerX / exportFrame.width) * 100)}% ${roundNumber((centerY / exportFrame.height) * 100)}%, ${stops.join(', ')})`
    );
  }
  return {
    ...mask,
    hasClippingMask: false,
    ddsImage: group.ddsImage,
    ddsOriginFrame: exportFrame,
    radius: radii.every((radius) => radius === 0)
      ? undefined
      : radii.every((radius) => radius === radii[0])
        ? [radii[0]]
        : radii,
    gradientGlowLayers: glowLayers,
  };
};

// A transparent export canvas containing only a full-height narrow left strip.
export const resolveSideBarGroup = (group: VectorGroupLayer, childrenByParent: Children) => {
  const clean = (node: VectorGroupLayer | null | undefined) =>
    node &&
    !node.rotation &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.hasClippingMask &&
    !node.shouldBreakMaskChain &&
    !node.blur?.isEnabled &&
    (node.opacity === undefined || node.opacity === 100) &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.layers === undefined || Array.isArray(node.layers)) &&
    ['fills', 'borders', 'shadow'].every((key) => node[key] === undefined || Array.isArray(node[key])) &&
    !enabled(node.borders).length &&
    !enabled(node.shadow).length;
  const children = (node: VectorGroupLayer) =>
    [...new Set([...((node.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(node.id) || [])])].filter(
      (child) => child.isVisible !== false
    );
  const frame = group.layerOriginFrame;
  if (
    group.type !== 'layer-group' ||
    !clean(group) ||
    enabled(group.fills).length ||
    !group.ddsImage?.imageUrl ||
    !sameFrame(frame, group.ddsOriginFrame) ||
    frame.width <= 0 ||
    frame.height <= 0
  )
    return null;
  const entries = children(group);
  if (entries.length !== 1) return null;
  const bar = entries[0];
  const f = bar.layerOriginFrame;
  const fills = enabled(bar.fills);
  const radii = Array.isArray(bar.radius) ? bar.radius : [bar.radius ?? 0];
  if (
    !clean(bar) ||
    !is_rectangle(bar) ||
    children(bar).length ||
    !sameFrame(f, bar.ddsOriginFrame) ||
    !f ||
    Math.abs(f.x - frame.x) > 1e-6 ||
    Math.abs(f.y - frame.y) > 1e-6 ||
    Math.abs(f.height - frame.height) > 1e-6 ||
    f.width <= 0 ||
    f.width > 12 ||
    f.height <= f.width * 2 ||
    frame.width <= f.width * 2 ||
    fills.length !== 1 ||
    fills[0].type !== 'color' ||
    !supported_effect(fills[0]) ||
    (fills[0].opacity ?? 1) !== 1 ||
    fills[0].color?.a !== 1 ||
    !color_css(fills[0].color) ||
    !radii.length ||
    radii.length > 4 ||
    !radii.every((radius) => finite(radius) && radius >= 0 && radius === radii[0])
  )
    return null;
  return {
    ...group,
    cssSideBar: {
      position: 'absolute',
      left: 0,
      top: 0,
      bottom: 0,
      width: f.width,
      borderRadius: `${Math.min(radii[0], f.width / 2)}px`,
      background: color_css(fills[0].color),
      pointerEvents: 'none',
    } satisfies SideBarDecoration,
  };
};

// A solid button plate plus a standalone icon can shed its full-size bitmap.
// Only effect-free, single-child wrappers may be traversed; icon internals stay in the asset.
export const resolvePaintedIconGroup = (group: VectorGroupLayer, childrenByParent: Children, ports: GroupPorts) => {
  const children = (node: VectorGroupLayer) =>
    [...new Set([...(Array.isArray(node.layers) ? node.layers : []), ...(childrenByParent.get(node.id) || [])])].filter(
      (child) => child.isVisible !== false
    );
  const clean = (node: VectorGroupLayer) =>
    !node.rotation &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.hasClippingMask &&
    !node.shouldBreakMaskChain &&
    !node.blur?.isEnabled &&
    (node.opacity === undefined || node.opacity === 100) &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.layers === undefined || Array.isArray(node.layers)) &&
    ['fills', 'borders', 'shadow'].every(
      (key) => node[key] === undefined || (Array.isArray(node[key]) && enabled(node[key]).length === 0)
    );
  const frame = group.layerOriginFrame;
  const url = group.ddsImage?.imageUrl;
  if (
    group.type !== 'layer-group' ||
    !url ||
    !frame ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    !sameFrame(frame, group.ddsOriginFrame)
  )
    return null;
  let container = group;
  const seen = new Set<VectorGroupLayer>();
  let entries: VectorGroupLayer[] | undefined;
  while (
    container.type === 'layer-group' &&
    clean(container) &&
    sameFrame(container.layerOriginFrame, frame) &&
    sameFrame(container.ddsOriginFrame, frame)
  ) {
    if (seen.has(container)) return null;
    seen.add(container);
    entries = children(container);
    if (entries.length !== 1) break;
    container = entries[0];
  }
  if (!entries || entries.length !== 2 || !clean(container)) return null;
  const base = entries.find((node) => node.type === 'shape' && is_rectangle(node));
  let icon = entries.find((node) => node !== base);
  if (
    !base ||
    !icon ||
    children(base).length ||
    !sameFrame(base.layerOriginFrame, frame) ||
    !sameFrame(base.ddsOriginFrame, frame) ||
    enabled(base.fills).length !== 1 ||
    enabled(base.fills)[0]?.type !== 'color' ||
    enabled(base.fills)[0].color?.a !== 1 ||
    (enabled(base.fills)[0].opacity ?? 1) !== 1 ||
    enabled(base.shadow).length ||
    base.blur?.isEnabled ||
    base.shouldBreakMaskChain ||
    enabled(base.borders).some((border) => !insidePositions.includes(border.position))
  )
    return null;
  const paint = ports.resolveVectorStyles(`url("${url}")`, {
    [url as PropertyKey]: { ...base, ddsImage: { imageUrl: url } },
  });
  if (!paint || Object.keys(paint).some((key) => !['background', 'border', 'borderRadius', 'boxSizing'].includes(key)))
    return null;
  const iconSeen = new Set<VectorGroupLayer>();
  while (!icon.ddsImage?.imageUrl) {
    if (iconSeen.has(icon) || icon.type !== 'layer-group' || !clean(icon)) return null;
    iconSeen.add(icon);
    const nested = children(icon);
    if (
      nested.length !== 1 ||
      !sameFrame(icon.layerOriginFrame, nested[0].layerOriginFrame) ||
      !sameFrame(icon.ddsOriginFrame, nested[0].ddsOriginFrame)
    )
      return null;
    icon = nested[0];
  }
  // The existing sameFrame gate below proves the captured export, without an extra read.
  const exported = icon.ddsOriginFrame as SourceFrame;
  if (
    !clean(icon) ||
    !sameFrame(icon.layerOriginFrame, exported) ||
    exported.width <= 0 ||
    exported.height <= 0 ||
    exported.width >= frame.width ||
    exported.height > frame.height ||
    exported.x < frame.x ||
    exported.y < frame.y ||
    exported.x + exported.width > frame.x + frame.width ||
    exported.y + exported.height > frame.y + frame.height
  )
    return null;
  const { background, ...plateStyles } = paint;
  return {
    ...group,
    paintedIcon: true,
    iconBackground: {
      ...plateStyles,
      backgroundColor: background,
      backgroundImage: `url("${icon.ddsImage.imageUrl}")`,
      backgroundPosition: `${exported.x - frame.x}px ${exported.y - frame.y}px`,
      backgroundSize: `${exported.width}px ${exported.height}px`,
      backgroundRepeat: 'no-repeat',
      backgroundOrigin: 'border-box',
    },
  };
};

// Transparent layout rectangles plus one independently exported icon need no full-size bitmap.
export const resolveIconBackgroundGroup = (group: VectorGroupLayer, childrenByParent: Children) => {
  const children = (node: VectorGroupLayer) =>
    [...new Set([...(Array.isArray(node.layers) ? node.layers : []), ...(childrenByParent.get(node.id) || [])])].filter(
      (child) => child.isVisible !== false
    );
  const clean = (node: VectorGroupLayer) =>
    !node.rotation &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.hasClippingMask &&
    !node.shouldBreakMaskChain &&
    !node.blur?.isEnabled &&
    (node.opacity === undefined || node.opacity === 100) &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.layers === undefined || Array.isArray(node.layers)) &&
    ['fills', 'borders', 'shadow'].every((key) => node[key] === undefined || Array.isArray(node[key])) &&
    !enabled(node.borders).length &&
    !enabled(node.shadow).length;
  // Rotation/flips of an unpainted layout rectangle have no visible effect.
  const blank = (node: VectorGroupLayer) =>
    clean({ ...node, rotation: 0, isFlippedHorizontal: false, isFlippedVertical: false }) &&
    is_rectangle(node) &&
    !enabled(node.fills).length &&
    !children(node).length;
  const frame = group.layerOriginFrame;
  if (
    group.type !== 'layer-group' ||
    !group.ddsImage?.imageUrl ||
    !clean(group) ||
    enabled(group.fills).length ||
    !sameFrame(frame, group.ddsOriginFrame) ||
    frame.width <= 0 ||
    frame.height <= 0
  )
    return null;
  const entries = children(group);
  if (entries.length !== 2) return null;
  const base = entries.find(blank);
  const iconGroup = entries.find((node) => node.type === 'layer-group');
  if (
    !base ||
    !sameFrame(base.layerOriginFrame, frame) ||
    !iconGroup ||
    !clean(iconGroup) ||
    enabled(iconGroup.fills).length
  )
    return null;
  const icons = children(iconGroup);
  if (icons.length !== 2 || icons.filter(blank).length !== 1) return null;
  const icon = icons.find((node) => !blank(node));
  const exported = icon?.ddsOriginFrame;
  if (
    !icon ||
    !clean(icon) ||
    icon.ddsType !== 'shape-group' ||
    !icon.ddsImage?.imageUrl ||
    children(icon).length ||
    !exported ||
    !frameKeys.every((key) => finite(exported[key])) ||
    exported.width <= 0 ||
    exported.height <= 0 ||
    exported.width >= frame.width ||
    exported.height > frame.height ||
    exported.x < frame.x ||
    exported.y < frame.y ||
    exported.x + exported.width > frame.x + frame.width ||
    exported.y + exported.height > frame.y + frame.height
  )
    return null;
  const fills = enabled(icon.fills);
  if (
    fills.length !== 1 ||
    fills[0].type !== 'color' ||
    !supported_effect(fills[0]) ||
    !color_css(fills[0].color, fills[0].opacity)
  )
    return null;
  const number = (value: number) => Math.round(value * 1e6) / 1e6;
  return {
    ...group,
    iconBackground: {
      backgroundColor: 'transparent',
      backgroundImage: `url("${icon.ddsImage.imageUrl}")`,
      backgroundPosition: `${number(exported.x - frame.x)}px ${number(exported.y - frame.y)}px`,
      backgroundSize: `${number(exported.width)}px ${number(exported.height)}px`,
      backgroundRepeat: 'no-repeat',
    },
  };
};

// A standard four-segment ellipse plus invisible layout rectangles can be a CSS background.
export const resolveCircleGroup = (group: VectorGroupLayer, childrenByParent: Children, ports: GroupPorts) => {
  if (
    group.type !== 'layer-group' ||
    !group.ddsImage?.imageUrl ||
    group.hasClippingMask ||
    (group.layers !== undefined && !Array.isArray(group.layers)) ||
    ['fills', 'borders', 'shadow'].some(
      (key) => group[key] !== undefined && (!Array.isArray(group[key]) || enabled(group[key]).length)
    )
  )
    return null;
  const children = [
    ...new Set([...(Array.isArray(group.layers) ? group.layers : []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child.isVisible !== false);
  if (children.some((child) => child.hasClippingMask || child.shouldBreakMaskChain)) return null;
  const painted = children.filter((child) => !(child.opacity === 0 && is_rectangle(child)));
  if (painted.length !== 1) return null;
  const circle = painted[0];
  if (!is_standard_ellipse(circle)) return null;
  const frame = group.layerOriginFrame;
  const inner = circle.layerOriginFrame;
  if (
    !frame ||
    !inner ||
    frameKeys.some((key) => !finite(frame[key]) || !finite(inner[key])) ||
    inner.width <= 0 ||
    inner.height <= 0 ||
    inner.x < frame.x ||
    inner.y < frame.y ||
    inner.x + inner.width > frame.x + frame.width ||
    inner.y + inner.height > frame.y + frame.height
  )
    return null;
  const url = group.ddsImage.imageUrl;
  if (!ports.resolveVectorStyles(`url("${url}")`, { [url as PropertyKey]: { ...circle, ddsType: 'rectangle' } }))
    return null;
  const candidate = {
    ...group,
    ddsType: 'rectangle',
    layers: [],
    fills: circle.fills,
    circleBackground: {
      x: inner.x - frame.x + inner.width / 2,
      y: inner.y - frame.y + inner.height / 2,
      rx: inner.width / 2,
      ry: inner.height / 2,
    },
  };
  return ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate)) ? candidate : null;
};

// Split a verified gradient plate from masked decoration; the SVG remains the source of
// truth for decoration geometry and effects, so no shadow coordinates are guessed.
export const resolveGradientCardGroup = (group: VectorGroupLayer, childrenByParent: Children) => {
  const children = (node: VectorGroupLayer) =>
    [...new Set([...(Array.isArray(node.layers) ? node.layers : []), ...(childrenByParent.get(node.id) || [])])].filter(
      (child) => child?.isVisible !== false
    );
  const clean = (node: VectorGroupLayer) =>
    node &&
    (node.layers === undefined || Array.isArray(node.layers)) &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.shouldBreakMaskChain &&
    !node.blur?.isEnabled &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    ['fills', 'borders', 'shadow'].every((key) => node[key] === undefined || Array.isArray(node[key]));
  const opaque = (node: VectorGroupLayer) => node.opacity === undefined || node.opacity === 100;
  if (
    group.type !== 'layer-group' ||
    !clean(group) ||
    !opaque(group) ||
    group.rotation ||
    group.hasClippingMask ||
    !sameFrame(group.layerOriginFrame, group.ddsOriginFrame) ||
    typeof group.image?.svgUrl !== 'string' ||
    !/^https:\/\//i.test(group.image.svgUrl) ||
    ['fills', 'borders', 'shadow'].some((key) => enabled(group[key]).length)
  )
    return null;
  const entries = children(group);
  if (entries.length !== 2) return null;
  const [base, decoration] = entries;
  if (!base || !decoration) return null;
  const frame = group.layerOriginFrame;
  const radii =
    base.radius === undefined
      ? Array.isArray(base.points)
        ? base.points.map((point) => point?.cornerRadius ?? 0)
        : [0]
      : Array.isArray(base.radius)
        ? base.radius
        : [base.radius];
  if (
    !clean(base) ||
    !opaque(base) ||
    !is_rectangle(base) ||
    base.rotation ||
    base.hasClippingMask ||
    children(base).length ||
    !sameFrame(base.layerOriginFrame, frame) ||
    !sameFrame(base.ddsOriginFrame, frame) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    enabled(base.shadow).length ||
    base.borderOptions?.dashPattern?.length ||
    !radii.length ||
    radii.length > 4 ||
    !radii.every((r) => finite(r) && r >= 0 && r === radii[0]) ||
    !clean(decoration) ||
    !opaque(decoration) ||
    decoration.type !== 'layer-group' ||
    decoration.rotation ||
    decoration.hasClippingMask ||
    ['fills', 'borders', 'shadow'].some((key) => enabled(decoration[key]).length)
  )
    return null;
  const fill = enabled(base.fills)[0];
  const border = enabled(base.borders)[0];
  if (
    enabled(base.fills).length !== 1 ||
    fill?.type !== 'gradient' ||
    !fill_css(fill, frame) ||
    (fill.opacity ?? 1) !== 1 ||
    !fill.gradient.colorStops.every((stop) => stop.color.a === 1) ||
    enabled(base.borders).length !== 1 ||
    border?.type !== 'color' ||
    !supported_effect(border) ||
    !insidePositions.includes(border.position) ||
    !finite(border.thickness) ||
    border.thickness <= 0 ||
    border.thickness * 2 >= Math.min(frame.width, frame.height) ||
    !color_css(border.color, border.opacity) ||
    border.color.a !== 1 ||
    (border.opacity ?? 1) !== 1 ||
    (radii[0] !== 0 && radii[0] < border.thickness / 2) ||
    radii[0] > Math.min(frame.width, frame.height) / 2
  )
    return null;
  const clip = decoration.layerOriginFrame;
  if (
    !clip ||
    !frameKeys.every((key) => finite(clip[key])) ||
    clip.width <= 0 ||
    clip.height <= 0 ||
    clip.x < frame.x ||
    clip.y < frame.y ||
    clip.x + clip.width > frame.x + frame.width ||
    clip.y + clip.height > frame.y + frame.height
  )
    return null;
  const parts = children(decoration);
  const mask = parts[0];
  if (
    parts.length < 2 ||
    !mask?.hasClippingMask ||
    !is_rectangle(mask) ||
    !clean(mask) ||
    !opaque(mask) ||
    mask.rotation ||
    children(mask).length ||
    !sameFrame(mask.layerOriginFrame, clip) ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    enabled(mask.borders).length ||
    enabled(mask.shadow).length ||
    enabled(mask.fills).length !== 1
  )
    return null;
  const maskFill = enabled(mask.fills)[0];
  if (
    !fill_css(maskFill, clip) ||
    (maskFill.type === 'color'
      ? maskFill.color.a !== 0
      : !maskFill.gradient?.colorStops.every((stop) => stop.color.a === 0))
  )
    return null;
  for (const part of parts.slice(1)) {
    const shadow = enabled(part.shadow)[0];
    if (
      !clean(part) ||
      part.type !== 'shape' ||
      part.hasClippingMask ||
      children(part).length ||
      enabled(part.fills).length ||
      enabled(part.borders).length ||
      enabled(part.shadow).length !== 1 ||
      shadow?.type !== '内阴影' ||
      !supported_effect(shadow) ||
      !color_css(shadow.color, shadow.opacity) ||
      ![shadow.blurRadius, shadow.offsetX, shadow.offsetY, shadow.spread].every(finite) ||
      shadow.blurRadius < 0 ||
      (part.rotation !== undefined && !finite(part.rotation)) ||
      (part.opacity !== undefined && (!finite(part.opacity) || part.opacity < 0 || part.opacity > 100)) ||
      part.isClosed !== true ||
      !Array.isArray(part.points) ||
      part.points.length < 3 ||
      part.points.some(
        (point) =>
          point.hasCurveTo ||
          point.hasCurveFrom ||
          point.cornerRadius ||
          !finite(point.point?.x) ||
          !finite(point.point?.y)
      )
    )
      return null;
  }
  const gradient = fill.gradient;
  const stops = gradient.colorStops
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((stop) => ({
      position: stop.position,
      color: { r: stop.color.r, g: stop.color.g, b: stop.color.b, a: stop.color.a },
    }));
  const card = {
    svgUrl: group.image.svgUrl,
    width: frame.width,
    height: frame.height,
    radius: radii[0],
    thickness: border.thickness,
    borderColor: color_css(border.color),
    gradient: {
      from: { x: gradient.from.x, y: gradient.from.y },
      to: { x: gradient.to.x, y: gradient.to.y },
      colorStops: stops,
    },
  };
  return { ...group, gradientCard: card };
};

// Recursively prove that an exported group paints nothing; never infer this from its name.
export const resolveTransparentGroup = (group: VectorGroupLayer, childrenByParent: Children) => {
  if (group.type !== 'layer-group' || !group.ddsImage?.imageUrl) return null;
  const seen = new Set<VectorGroupLayer>();
  const empty = (node: VectorGroupLayer): boolean => {
    if (seen.has(node) || (node.layers !== undefined && !Array.isArray(node.layers))) return false;
    seen.add(node);
    if (node.isVisible === false || node.opacity === 0) return true;
    if (
      (node.opacity !== undefined && node.opacity !== 100) ||
      node.blur?.isEnabled ||
      (node.blendMode !== undefined && node.blendMode !== 0) ||
      !['layer-group', 'shape'].includes(node.type as string) ||
      ['fills', 'borders', 'shadow'].some(
        (key) => node[key] !== undefined && (!Array.isArray(node[key]) || enabled(node[key]).length)
      )
    )
      return false;
    const children = [
      ...new Set([...((node.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(node.id) || [])]),
    ];
    return children.every(empty);
  };
  return empty(group) ? { ...group, transparentGroup: true } : null;
};

const edgeLineNearInteger = (value: unknown): value is number =>
  finite(value) && Math.abs(value - Math.round(value)) <= 1e-6;

const edgeLineOverlaps = (a: SourceFrame, b: SourceFrame) =>
  a.x < b.x + b.width - 1e-6 &&
  b.x < a.x + a.width - 1e-6 &&
  a.y < b.y + b.height - 1e-6 &&
  b.y < a.y + a.height - 1e-6;

// Extra group children may only be opaque flat standard ellipses or uniform-radius
// rectangles inside the frame. They are compiled into the same SVG as the line.
const edgeLineSimpleDecoration = (child: VectorGroupLayer, frame: SourceFrame) => {
  if (child.type !== 'shape' || child.exportable === true || child.ddsImage?.imageUrl) return null;
  const box = child.layerOriginFrame;
  if (
    !box ||
    !frameKeys.every((key) => finite(box[key])) ||
    box.width <= 0 ||
    box.height <= 0 ||
    box.x < frame.x - 1e-6 ||
    box.y < frame.y - 1e-6 ||
    box.x + box.width > frame.x + frame.width + 1e-6 ||
    box.y + box.height > frame.y + frame.height + 1e-6
  )
    return null;
  const fills = enabled(child.fills);
  const fill = fills[0];
  const color = fill ? color_css(fill.color) : null;
  const noise = fill as { noiseIntensity?: unknown; noiseIndex?: unknown } | undefined;
  if (
    fills.length !== 1 ||
    !fill ||
    !supported_effect(fill) ||
    (noise?.noiseIntensity !== undefined && noise.noiseIntensity !== 0) ||
    (noise?.noiseIndex !== undefined && noise.noiseIndex !== 0) ||
    (fill.opacity ?? 1) !== 1 ||
    fill.color?.a !== 1 ||
    !solidTypes.includes(fill.type) ||
    !solidFillTypes.includes(fill.fillType) ||
    !color ||
    enabled(child.borders).length ||
    enabled(child.shadow).length ||
    child.blur?.isEnabled ||
    child.hasClippingMask ||
    child.shouldBreakMaskChain ||
    child.rotation ||
    child.isFlippedHorizontal ||
    child.isFlippedVertical
  )
    return null;
  const base = {
    x: box.x - frame.x,
    y: box.y - frame.y,
    width: box.width,
    height: box.height,
    color,
  };
  if (is_standard_ellipse(child)) return { ...base, kind: 'ellipse' as const, radius: 0 };
  if (
    !is_rectangle(child) ||
    !Array.isArray(child.points) ||
    child.points.length !== 4 ||
    child.borderOptions?.dashPattern?.length
  )
    return null;
  const radii = uniform_corner_radii(child);
  if (!radii || !radii.every((radius) => radius === radii[0])) return null;
  return { ...base, kind: 'rectangle' as const, radius: radii[0] };
};

// DDS exports fractional grid cells as the integer pixel bounding box that covers
// their source frame. The bitmap must match that box exactly, not the fractional frame.
const edgeLinePixelExportMatches = (
  frame: SourceFrame,
  exported: SourceFrame,
  image: { width?: unknown; height?: unknown }
) => {
  const snap = (value: number) => (edgeLineNearInteger(value) ? Math.round(value) : value);
  const left = Math.floor(snap(frame.x));
  const top = Math.floor(snap(frame.y));
  const width = Math.ceil(snap(frame.x + frame.width)) - left;
  const height = Math.ceil(snap(frame.y + frame.height)) - top;
  return (
    Math.abs(exported.x - left) <= 1e-6 &&
    Math.abs(exported.y - top) <= 1e-6 &&
    Math.abs(exported.width - width) <= 1e-6 &&
    Math.abs(exported.height - height) <= 1e-6 &&
    Math.abs((image.width as number) - exported.width) <= 1e-6 &&
    Math.abs((image.height as number) - exported.height) <= 1e-6
  );
};

// Some exports store group children in the flat info array, linked only by parentID.
// A row slice is often two shapes: a full-frame opaque plate plus a full-span strip whose
// only inner shadow (blur 0, spread 0, 1px offset) paints exactly the band the shifted
// strip leaves uncovered, i.e. one 1px line on the frame edge. That is flat paint.
export const resolveEdgeLineGroup = (
  group: VectorGroupLayer,
  childrenByParent: Children,
  idCounts: Counts,
  sourceIndex: RawLayerIndex
) => {
  const frame = group.layerOriginFrame;
  // validPageBox below remains the runtime gate; retain the original captured frame.
  const exported = group.ddsOriginFrame as SourceFrame;
  const image = group.ddsImage?.size;
  if (
    group.type !== 'layer-group' ||
    !group.ddsImage?.imageUrl ||
    group.exportable !== false ||
    group.hasClippingMask ||
    group.shouldBreakMaskChain ||
    group.rotation ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    group.blur?.isEnabled ||
    (group.opacity !== undefined && group.opacity !== 100) ||
    (group.blendMode !== undefined && group.blendMode !== 0) ||
    (group.layers !== undefined && (!Array.isArray(group.layers) || group.layers.length)) ||
    ['fills', 'borders', 'shadow'].some(
      (key) => group[key] !== undefined && (!Array.isArray(group[key]) || enabled(group[key]).length)
    ) ||
    idCounts?.get(group.id) !== 1 ||
    !validPageBox(frame) ||
    !validPageBox(exported) ||
    !image ||
    !finite(image.width) ||
    !finite(image.height)
  )
    return null;
  const exact = !(
    Math.abs(image.width - frame.width) > 1e-6 ||
    Math.abs(image.height - frame.height) > 1e-6 ||
    frameKeys.some((key) => !finite(exported[key]) || Math.abs(exported[key] - Math.round(frame[key])) > 1e-6)
  );
  if (!exact && !edgeLinePixelExportMatches(frame, exported, image)) return null;
  // DDS paints a cell only where its ancestors' boxes reach, so a cell that overflows an
  // ancestor exports transparent columns (this batch: 14 rows ending in 33..127 empty
  // columns). Such a slice cannot prove it covers the css box and must stay a bitmap.
  const contains = (outer: SourceFrame | null | undefined, inner: SourceFrame) =>
    outer &&
    frameKeys.every((key) => finite(outer[key])) &&
    inner.x >= outer.x - 1e-6 &&
    inner.y >= outer.y - 1e-6 &&
    inner.x + inner.width <= outer.x + outer.width + 1e-6 &&
    inner.y + inner.height <= outer.y + outer.height + 1e-6;
  const walked = new Set<unknown>([group.id]);
  const uniqueParent = (id: unknown) => {
    const match = matchLayerIdentity(sourceIndex, id);
    return match.kind === 'unique' ? (match.layer as VectorGroupLayer) : null;
  };
  for (let parent = uniqueParent(group.parentID); parent; parent = uniqueParent(parent.parentID)) {
    if (!parent.id || walked.has(parent.id) || walked.size > 64) return null;
    walked.add(parent.id);
    if (parent.layerOriginFrame && !contains(parent.layerOriginFrame, frame)) return null;
  }
  const clean = (node: VectorGroupLayer) =>
    node &&
    idCounts?.get(node.id) === 1 &&
    node.isVisible !== false &&
    !node.hasClippingMask &&
    !node.shouldBreakMaskChain &&
    !node.rotation &&
    !node.isFlippedHorizontal &&
    !node.isFlippedVertical &&
    !node.blur?.isEnabled &&
    (node.opacity === undefined || node.opacity === 100) &&
    (node.blendMode === undefined || node.blendMode === 0) &&
    (node.layers === undefined || (Array.isArray(node.layers) && !node.layers.length)) &&
    !(childrenByParent.get(node.id) || []).length &&
    ['fills', 'borders', 'shadow'].every((key) => node[key] === undefined || Array.isArray(node[key]));
  const children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child.isVisible !== false);
  if (children.length < 2 || !children.every(clean)) return null;
  const shapes = children.filter((child) => child.type === 'shape' && is_rectangle(child));
  if (shapes.length < 2) return null;
  const plates = shapes.filter((child) => {
    const fills = enabled(child.fills);
    const box = child.layerOriginFrame;
    const radii = child.radius === undefined ? [0] : Array.isArray(child.radius) ? child.radius : [child.radius];
    return (
      fills.length === 1 &&
      supported_effect(fills[0]) &&
      (fills[0].opacity ?? 1) === 1 &&
      fills[0].color?.a === 1 &&
      solidTypes.includes(fills[0].type) &&
      solidFillTypes.includes(fills[0].fillType) &&
      color_css(fills[0].color) &&
      !enabled(child.borders).length &&
      !enabled(child.shadow).length &&
      radii.every((radius) => radius === 0) &&
      (child.points || []).every((vertex) => !vertex.cornerRadius) &&
      box &&
      frameKeys.every((key) => finite(box[key]) && Math.abs(box[key] - frame[key]) <= 1e-6)
    );
  });
  if (plates.length !== 1) return null;
  const plate = plates[0];
  const strips = shapes.filter(
    (child) =>
      child !== plate &&
      !enabled(child.fills).length &&
      !enabled(child.borders).length &&
      enabled(child.shadow).length === 1
  );
  if (strips.length !== 1) return null;
  const strip = strips[0];
  const extras = children.filter((child) => child !== plate && child !== strip);
  const box = strip.layerOriginFrame;
  const shadows = enabled(strip.shadow);
  if (!box || enabled(strip.fills).length || enabled(strip.borders).length || shadows.length !== 1) return null;
  const effect = shadows[0];
  const edge = effect.color;
  if (
    !supported_effect(effect) ||
    effect.type !== '内阴影' ||
    effect.blurRadius !== 0 ||
    effect.spread !== 0 ||
    (effect.opacity !== undefined && effect.opacity !== 1) ||
    edge?.a !== 1 ||
    !color_css(edge) ||
    !finite(effect.offsetX) ||
    !finite(effect.offsetY)
  )
    return null;
  // Only a 1px offset draws a 1px band, and that band must land on the frame edge while
  // spanning the whole edge; anything else would move, thicken or clip the line.
  const same = (a: unknown, b: unknown) => finite(a) && finite(b) && Math.abs(a - b) <= 1e-6;
  let side: string;
  if (effect.offsetX === 0 && Math.abs(effect.offsetY) === 1 && box.height >= 1) {
    side = effect.offsetY < 0 ? 'bottom' : 'top';
    if (!same(box.x, frame.x) || !same(box.width, frame.width)) return null;
    if (side === 'bottom' ? !same(box.y + box.height, frame.y + frame.height) : !same(box.y, frame.y)) return null;
  } else if (effect.offsetY === 0 && Math.abs(effect.offsetX) === 1 && box.width >= 1) {
    side = effect.offsetX < 0 ? 'right' : 'left';
    if (!same(box.y, frame.y) || !same(box.height, frame.height)) return null;
    if (side === 'right' ? !same(box.x + box.width, frame.x + frame.width) : !same(box.x, frame.x)) return null;
  } else return null;
  if (
    !exact &&
    (side === 'top' || side === 'bottom'
      ? !(edgeLineNearInteger(frame.y) && edgeLineNearInteger(frame.height))
      : !(edgeLineNearInteger(frame.x) && edgeLineNearInteger(frame.width)))
  )
    return null;
  const decorations: {
    kind: 'ellipse' | 'rectangle';
    x: number;
    y: number;
    width: number;
    height: number;
    radius: number;
    color: string;
  }[] = [];
  if (extras.length) {
    if (exact) return null;
    const band: SourceFrame =
      side === 'top'
        ? { x: frame.x, y: frame.y, width: frame.width, height: 1 }
        : side === 'bottom'
          ? { x: frame.x, y: frame.y + frame.height - 1, width: frame.width, height: 1 }
          : side === 'left'
            ? { x: frame.x, y: frame.y, width: 1, height: frame.height }
            : { x: frame.x + frame.width - 1, y: frame.y, width: 1, height: frame.height };
    const plateIndex = children.indexOf(plate);
    for (const extra of extras) {
      if (children.indexOf(extra) < plateIndex) return null;
      const decoration = edgeLineSimpleDecoration(extra, frame);
      if (!decoration) return null;
      const absolute: SourceFrame = {
        x: decoration.x + frame.x,
        y: decoration.y + frame.y,
        width: decoration.width,
        height: decoration.height,
      };
      if (edgeLineOverlaps(absolute, band)) return null;
      if (
        decorations.some((previous) =>
          edgeLineOverlaps(absolute, {
            x: previous.x + frame.x,
            y: previous.y + frame.y,
            width: previous.width,
            height: previous.height,
          })
        )
      )
        return null;
      decorations.push(decoration);
    }
  }
  return {
    ...group,
    edgeLinePaint: {
      side,
      color: color_css(enabled(plate.fills)[0].color),
      edge: color_css(edge),
      ...(exact ? {} : { pixelRounded: true }),
      ...(decorations.length ? { decorations } : {}),
    },
  };
};

// Some exports store group children in the flat info array, linked only by parentID.
export const resolveSimpleGroup = (
  group: VectorGroupLayer,
  childrenByParent: Children,
  idCounts: Counts,
  ports: GroupPorts
) => {
  const url = group.ddsImage?.imageUrl;
  if (
    !url ||
    group.type !== 'layer-group' ||
    group.hasClippingMask ||
    (group.layers !== undefined && !Array.isArray(group.layers)) ||
    group.rotation ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    (group.opacity !== undefined && group.opacity !== 100) ||
    (group.blendMode !== undefined && group.blendMode !== 0) ||
    ['fills', 'borders', 'shadow'].some(
      (key) => group[key] !== undefined && (!Array.isArray(group[key]) || enabled(group[key]).length)
    )
  )
    return null;
  let children = [
    ...new Set([...((group.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(group.id) || [])]),
  ].filter((child) => child.isVisible !== false);
  // Transparent wrappers do not change a same-frame plate's paint. Follow only
  // a bounded, unique, single-child chain; text, masks, effects and shifts reject.
  const wrappers = new Set<unknown>([group.id]);
  while (children.length === 1 && children[0].type === 'layer-group') {
    const wrapper = children[0];
    const frame = group.layerOriginFrame;
    if (
      !wrapper.id ||
      wrappers.has(wrapper.id) ||
      wrappers.size >= 8 ||
      idCounts?.get(group.id) !== 1 ||
      idCounts?.get(wrapper.id) !== 1 ||
      !frame ||
      !wrapper.layerOriginFrame ||
      frameKeys.some((key) => !finite(frame[key]) || frame[key] !== wrapper.layerOriginFrame[key]) ||
      wrapper.hasClippingMask ||
      wrapper.shouldBreakMaskChain ||
      wrapper.rotation ||
      wrapper.isFlippedHorizontal ||
      wrapper.isFlippedVertical ||
      wrapper.blur?.isEnabled ||
      (wrapper.opacity !== undefined && wrapper.opacity !== 100) ||
      (wrapper.blendMode !== undefined && wrapper.blendMode !== 0) ||
      ['fills', 'borders', 'shadow'].some(
        (key) => wrapper[key] !== undefined && (!Array.isArray(wrapper[key]) || enabled(wrapper[key]).length)
      ) ||
      (wrapper.layers !== undefined && !Array.isArray(wrapper.layers))
    )
      return null;
    wrappers.add(wrapper.id);
    children = [
      ...new Set([...((wrapper.layers as VectorGroupLayer[]) || []), ...(childrenByParent.get(wrapper.id) || [])]),
    ].filter((child) => child.isVisible !== false);
  }
  if (wrappers.size > 1 && (children.length !== 1 || idCounts?.get(children[0].id) !== 1)) return null;
  const masks = children.filter((child) => child.hasClippingMask);
  if (!masks.length && children.length === 1 && is_rectangle(children[0])) {
    const child = children[0];
    const frame = group.layerOriginFrame;
    if (!frame || !child.layerOriginFrame || frameKeys.some((key) => frame[key] !== child.layerOriginFrame[key]))
      return null;
    let candidate: VectorGroupLayer = {
      ...child,
      ddsImage: group.ddsImage,
      ddsOriginFrame: group.ddsOriginFrame,
      dividerGroup: frame.width <= 2 || frame.height <= 2,
    };
    const exported = group.ddsOriginFrame;
    const shadows = enabled(child.shadow);
    const shadow = shadows.length === 1 ? shadows[0] : null;
    // Render simple solid shadow plates on their original CSS box, not the padded PNG box.
    if (
      exported &&
      shadow?.type === '外阴影' &&
      supported_effect(shadow) &&
      [shadow.blurRadius, shadow.spread, shadow.offsetX, shadow.offsetY].every(finite) &&
      shadow.blurRadius > 0 &&
      shadow.spread <= 0 &&
      shadow.blurRadius + shadow.spread > 0 &&
      !child.blur?.isEnabled &&
      !enabled(child.borders).length &&
      enabled(child.fills).length === 1 &&
      enabled(child.fills)[0]?.type === 'color' &&
      enabled(child.fills)[0]?.color?.a === 1 &&
      frameKeys.every((key) => finite(frame[key])) &&
      frame.width > 0 &&
      frame.height > 0
    ) {
      const extent = shadow.blurRadius + shadow.spread;
      const x = Math.floor(Math.min(frame.x, frame.x + shadow.offsetX - extent));
      const y = Math.floor(Math.min(frame.y, frame.y + shadow.offsetY - extent));
      const width = Math.ceil(Math.max(frame.x + frame.width, frame.x + frame.width + shadow.offsetX + extent)) - x;
      const height = Math.ceil(Math.max(frame.y + frame.height, frame.y + frame.height + shadow.offsetY + extent)) - y;
      if (frameKeys.every((key) => exported[key] === { x, y, width, height }[key])) {
        const plate = { ...candidate, ddsOriginFrame: { ...frame }, cssShadowGroup: true };
        if (ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, plate))) return plate;
      }
    }
    // Some tall panels export transparent space below the painted rectangle.
    const fill = enabled(child.fills);
    if (
      exported &&
      frame.x === exported.x &&
      frame.y === exported.y &&
      frame.width === exported.width &&
      exported.height === Math.ceil(frame.height) &&
      finite(child.height) &&
      child.height > 0 &&
      child.height === group.height &&
      child.height < frame.height &&
      Number.isInteger(child.height) &&
      !child.hasClippingMask &&
      !child.blur?.isEnabled &&
      !enabled(child.borders).length &&
      !enabled(child.shadow).length &&
      fill.length === 1 &&
      fill[0]?.type === 'gradient' &&
      fill[0].gradient?.type === 'linear' &&
      [fill[0].gradient.from?.x, fill[0].gradient.from?.y, fill[0].gradient.to?.x, fill[0].gradient.to?.y].every(
        finite
      ) &&
      Array.isArray(child.radius) &&
      child.radius.length === 1 &&
      finite(child.radius[0]) &&
      child.radius[0] >= 0 &&
      child.height > child.radius[0] * 2
    ) {
      const gradient = fill[0].gradient;
      const ratio = frame.height / child.height;
      candidate = {
        ...candidate,
        layerOriginFrame: { ...exported },
        radius: [child.radius[0], child.radius[0], 0, 0],
        gradientPaintFrame: { width: frame.width, height: child.height },
        fills: [
          {
            ...fill[0],
            gradient: {
              ...gradient,
              from: { ...gradient.from, y: gradient.from.y * ratio },
              to: { ...gradient.to, y: gradient.to.y * ratio },
            },
          },
        ],
      };
    }
    return ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate)) ? candidate : null;
  }
  if (!masks.length && children.length === 1 && children[0].type === 'shape' && children[0].isClosed === false) {
    const child = children[0];
    const exported = group.ddsOriginFrame;
    const frame = child.layerOriginFrame;
    const candidate = { ...child, ddsImage: group.ddsImage, ddsOriginFrame: exported };
    // Full-height vertical strokes can reuse the verified line geometry without normalization.
    if (
      (exported?.width as number) <= 4 &&
      (exported as SourceFrame).height > 4 &&
      frame &&
      !child.shouldBreakMaskChain &&
      ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate))
    )
      return candidate;
    // Treat subpixel drawing drift as a horizontal divider, not an intentional diagonal.
    if (
      !exported ||
      exported.height !== 1 ||
      !frame ||
      exported.width < 32 ||
      child.shouldBreakMaskChain ||
      !ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate))
    )
      return null;
    const [a, b] = child.points as CurveVertex[];
    const dx = Math.abs(a.point.x - b.point.x) * frame.width;
    const dy = Math.abs(a.point.y - b.point.y) * frame.height;
    if (dy > 0.5001 || dy / dx > 0.002 || Math.abs(dx - exported.width) > 0.5001) return null;
    const normalized = {
      ...candidate,
      rotation: 0,
      layerOriginFrame: { ...exported },
      points: (child.points as CurveVertex[]).map((point, i) => ({
        ...point,
        point: { x: i === 0 ? (a.point.x < b.point.x ? 0 : 1) : a.point.x < b.point.x ? 1 : 0, y: 0.5 },
      })),
    };
    return ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, normalized)) ? normalized : null;
  }
  if (masks.length !== 1) return null;
  const mask = masks[0];
  if (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) return null;
  const frame = group.layerOriginFrame;
  if (
    !frame ||
    !mask.layerOriginFrame ||
    frameKeys.some((key) => !finite(frame[key]) || frame[key] !== mask.layerOriginFrame[key])
  )
    return null;
  // A lone painted rectangle has nothing to clip. Preserve its paint, not the mask flag.
  if (
    children.length === 1 &&
    is_rectangle(mask) &&
    !mask.shouldBreakMaskChain &&
    !mask.blur?.isEnabled &&
    !enabled(mask.shadow).length &&
    !enabled(mask.borders).length &&
    (mask.opacity === undefined || mask.opacity === 100) &&
    group.ddsOriginFrame &&
    mask.ddsOriginFrame &&
    // Retain the direct property rereads after the original truthy frame gates.
    frameKeys.every(
      (key) =>
        finite((group.ddsOriginFrame as SourceFrame)[key]) &&
        finite((mask.ddsOriginFrame as SourceFrame)[key]) &&
        frame[key] === (group.ddsOriginFrame as SourceFrame)[key] &&
        frame[key] === (mask.ddsOriginFrame as SourceFrame)[key]
    )
  ) {
    const candidate = {
      ...mask,
      hasClippingMask: false,
      ddsImage: group.ddsImage,
      ddsOriginFrame: group.ddsOriginFrame,
    };
    if (ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate))) return candidate;
  }
  const fills = enabled(mask.fills);
  if (
    fills.length !== 1 ||
    fills[0]?.color?.a !== 1 ||
    (fills[0].opacity !== undefined && fills[0].opacity !== 1) ||
    !solidTypes.includes(fills[0].type) ||
    !color_css(fills[0].color)
  )
    return null;
  const candidate = { ...mask, hasClippingMask: false, ddsImage: group.ddsImage, ddsOriginFrame: group.ddsOriginFrame };
  const styles = ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, candidate));
  if (!styles) return null;
  // Opaque same-color rectangles are redundant under the mask, even if clipped at its edge.
  for (const child of children.filter((child) => child !== mask)) {
    if (child.type === 'layer-group' || child.hasClippingMask) return null;
    const childStyles = ports.resolveVectorStyles(`url("${url}")`, aliasSlots(url, child));
    if (
      !childStyles ||
      childStyles.background !== styles.background ||
      Object.keys(childStyles).some((key) => !['background', 'borderRadius'].includes(key))
    )
      return null;
  }
  return candidate;
};

const validPageBox = (box: unknown) => {
  const value = box as Partial<SourceFrame> | null | undefined;
  return (
    value && frameKeys.every((key) => finite(value[key])) && (value.width as number) > 0 && (value.height as number) > 0
  );
};

// Bind the shared paint resolver once per composition.
export const createPaintGroupAnalyzers = (ports: GroupPorts) => ({
  resolveRectangleGroup,
  resolveStatusLabelGroup,
  resolveGlowCapsuleGroup: (group: VectorGroupLayer, children: Children) =>
    resolveGlowCapsuleGroup(group, children, ports),
  resolveGradientGlowGroup,
  resolveSideBarGroup,
  resolvePaintedIconGroup: (group: VectorGroupLayer, children: Children) =>
    resolvePaintedIconGroup(group, children, ports),
  resolveIconBackgroundGroup,
  resolveCircleGroup: (group: VectorGroupLayer, children: Children) => resolveCircleGroup(group, children, ports),
  resolveGradientCardGroup,
  resolveTransparentGroup,
  resolveEdgeLineGroup,
  resolveSimpleGroup: (group: VectorGroupLayer, children: Children, counts: Counts) =>
    resolveSimpleGroup(group, children, counts, ports),
});
