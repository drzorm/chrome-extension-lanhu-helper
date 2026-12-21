import {
  compileVectorFill as fill_css,
  supportsVectorEffect as supported_effect,
} from '../conversion/rules/paint/vector-fill.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import { readUniformCornerRadii as uniform_corner_radii } from './curve-shapes.mts';
import type { PaintLayer } from './paint-normalization.mts';
import { isRectangle as is_rectangle } from './rectangle.mts';
import { enabledSourceEffects as enabled, type SourceFrame, validSourceFrame } from './shape-facts.mts';

type GradientBorderShadowLayer = PaintLayer & {
  type?: unknown;
  ddsType?: unknown;
  ddsOriginFrame?: SourceFrame;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  hasExportDDSImage?: unknown;
  layers?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  blur?: { isEnabled?: unknown };
  exportable?: unknown;
};
type GradientBorderShadowPaint = NonNullable<GradientBorderShadowLayer['fills']>[number] & {
  noiseIntensity?: unknown;
  noiseIndex?: unknown;
};
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const close = (value: unknown, expected: number) => finite(value) && Math.abs(value - expected) <= 1e-6;
const cornerRadiiFit = (radii: readonly number[], frame: SourceFrame) =>
  radii.length === 4 &&
  radii.every((radius) => finite(radius) && radius >= 0) &&
  radii[0] + radii[1] <= frame.width &&
  radii[3] + radii[2] <= frame.width &&
  radii[0] + radii[3] <= frame.height &&
  radii[1] + radii[2] <= frame.height;
const declaredRadii = (value: unknown): number[] | null => {
  const list = Array.isArray(value) ? value : [value];
  if (!list.length || !list.every((radius) => finite(radius))) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = list as number[];
  return [topLeft, topRight ?? topLeft, bottomRight ?? topLeft, bottomLeft ?? topRight ?? topLeft];
};
const neutralNoise = (paint: GradientBorderShadowPaint) =>
  (paint.noiseIntensity === undefined || paint.noiseIntensity === 0) &&
  (paint.noiseIndex === undefined || paint.noiseIndex === 0);

export interface GradientBorderShadowEvidence {
  kind: 'gradientBorderShadow';
  layer: GradientBorderShadowLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame };
  maskId: unknown;
  image: string;
  frame: SourceFrame;
  paint: SourceFrame;
  background: string;
  border: string;
  radii: [number, number, number, number];
  borderRadius?: string;
  boxShadow: string;
}

// A single rounded solid plate with an inside linear gradient stroke and one
// blurred outer shadow can be exported as a group bitmap with shadow padding.
// Prove that the export is exactly this plate + stroke + shadow and leave the
// group's independent children untouched by emitting a role-specific fact.
export const compileGradientBorderShadow = (
  layer: GradientBorderShadowLayer | null | undefined,
  childrenByParent?: ReadonlyMap<unknown, readonly GradientBorderShadowLayer[]>
): GradientBorderShadowEvidence | null => {
  if (
    !layer ||
    layer.type !== 'layer-group' ||
    layer.hasExportDDSImage !== true ||
    layer.exportable === true ||
    layer.isVisible === false ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.blur?.isEnabled ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    (layer.clippingMaskMode !== undefined && layer.clippingMaskMode !== 0) ||
    effectKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    effectKeys.some((key) => enabled(layer[key]).length) ||
    (layer.layers !== undefined && !Array.isArray(layer.layers))
  )
    return null;
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  const image = layer.ddsImage;
  if (
    !validSourceFrame(frame) ||
    !validSourceFrame(exported) ||
    typeof image?.imageUrl !== 'string' ||
    !/^https:\/\//.test(image.imageUrl) ||
    image.size?.width !== (exported as SourceFrame).width ||
    image.size?.height !== (exported as SourceFrame).height
  )
    return null;
  // The source-frame validator above is a boolean check, not a narrowing predicate.
  const sourceFrame = frame as SourceFrame;
  const exportedFrame = exported as SourceFrame;
  const rawChildren = [
    ...(Array.isArray(layer.layers) ? (layer.layers as GradientBorderShadowLayer[]) : []),
    ...(childrenByParent?.get(layer.id) || []),
  ];
  const seen = new Set<GradientBorderShadowLayer>();
  const children = rawChildren.filter((child) => {
    if (!child || typeof child !== 'object' || seen.has(child) || child.isVisible === false) return false;
    seen.add(child);
    return true;
  });
  if (children.length !== 1) return null;
  const mask = children[0];
  const maskFrame = mask.layerOriginFrame;
  if (
    mask.type !== 'shape' ||
    mask.exportable === true ||
    mask.rotation ||
    mask.isFlippedHorizontal ||
    mask.isFlippedVertical ||
    mask.blur?.isEnabled ||
    mask.shouldBreakMaskChain ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    !opacityValues.includes(mask.opacity) ||
    !blendValues.includes(mask.blendMode) ||
    effectKeys.some((key) => mask[key] !== undefined && !Array.isArray(mask[key])) ||
    (mask.layers !== undefined &&
      (!Array.isArray(mask.layers) ||
        mask.layers.some(
          (child) => child && typeof child === 'object' && (child as { isVisible?: unknown }).isVisible !== false
        ))) ||
    (childrenByParent?.get(mask.id) || []).some((child) => child?.isVisible !== false) ||
    !validSourceFrame(maskFrame) ||
    !frameKeys.every((key) => close((maskFrame as SourceFrame)[key], sourceFrame[key])) ||
    !is_rectangle(mask)
  )
    return null;
  const radii = uniform_corner_radii(mask);
  if (!radii || !cornerRadiiFit(radii, sourceFrame)) return null;
  const corners = radii as [number, number, number, number];
  if (mask.radius !== undefined) {
    const declared = declaredRadii(mask.radius);
    if (!declared || declared.some((radius, index) => Math.abs(radius - corners[index]) > 1e-6)) return null;
  }
  const fills = enabled(mask.fills);
  if (fills.length !== 1) return null;
  const fill = fills[0] as GradientBorderShadowPaint;
  if (
    !supported_effect(fill) ||
    !(fill.type === 'color' || fill.fillType === 0) ||
    (fill.opacity ?? 1) !== 1 ||
    fill.color?.a !== 1 ||
    !neutralNoise(fill)
  )
    return null;
  const fillColor = color_css(fill.color);
  if (!fillColor) return null;
  const borders = enabled(mask.borders);
  if (borders.length !== 1) return null;
  const border = borders[0] as GradientBorderShadowPaint;
  if (
    !supported_effect(border) ||
    !(border.type === 'gradient' || border.fillType === 1) ||
    !insidePositions.includes(border.position) ||
    !finite(border.thickness) ||
    border.thickness <= 0 ||
    border.thickness * 2 >= Math.min(sourceFrame.width, sourceFrame.height) ||
    mask.borderOptions?.dashPattern?.length ||
    !neutralNoise(border)
  )
    return null;
  const stroke = fill_css(border, sourceFrame);
  if (!stroke?.startsWith('linear-gradient(')) return null;
  const shadows = enabled(mask.shadow);
  if (shadows.length !== 1) return null;
  const shadow = shadows[0];
  if (
    shadow.type !== '外阴影' ||
    !supported_effect(shadow) ||
    !finite(shadow.blurRadius) ||
    shadow.blurRadius <= 0 ||
    !finite(shadow.spread) ||
    shadow.spread > 0 ||
    shadow.blurRadius + shadow.spread <= 0 ||
    !finite(shadow.offsetX) ||
    !finite(shadow.offsetY)
  )
    return null;
  const shadowColor = color_css(shadow.color, shadow.opacity);
  if (!shadowColor) return null;
  const extent = shadow.blurRadius + shadow.spread;
  const paint: SourceFrame = {
    x: Math.floor(Math.min(sourceFrame.x, sourceFrame.x + shadow.offsetX - extent)),
    y: Math.floor(Math.min(sourceFrame.y, sourceFrame.y + shadow.offsetY - extent)),
    width:
      Math.ceil(
        Math.max(sourceFrame.x + sourceFrame.width, sourceFrame.x + sourceFrame.width + shadow.offsetX + extent)
      ) - Math.floor(Math.min(sourceFrame.x, sourceFrame.x + shadow.offsetX - extent)),
    height:
      Math.ceil(
        Math.max(sourceFrame.y + sourceFrame.height, sourceFrame.y + sourceFrame.height + shadow.offsetY + extent)
      ) - Math.floor(Math.min(sourceFrame.y, sourceFrame.y + shadow.offsetY - extent)),
  };
  if (
    !frameKeys.every((key) => exportedFrame[key] === paint[key]) ||
    !(paint.width > sourceFrame.width || paint.height > sourceFrame.height)
  )
    return null;
  const background = `linear-gradient(${fillColor}, ${fillColor}) border-box padding-box, ${stroke} border-box border-box`;
  const uniform = corners.every((radius) => radius === corners[0]);
  const borderRadius = uniform
    ? corners[0] > 0
      ? `${corners[0]}px`
      : undefined
    : corners.map((radius) => `${radius}px`).join(' ');
  return {
    kind: 'gradientBorderShadow',
    layer: layer as GradientBorderShadowEvidence['layer'],
    maskId: mask.id,
    image: image.imageUrl,
    frame: sourceFrame,
    paint,
    background,
    border: `${border.thickness}px solid transparent`,
    radii: corners,
    ...(borderRadius ? { borderRadius } : {}),
    boxShadow: `${shadow.offsetX}px ${shadow.offsetY}px ${shadow.blurRadius}px ${shadow.spread}px ${shadowColor}`,
  };
};
