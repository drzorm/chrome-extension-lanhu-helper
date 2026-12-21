import { type SourceFrame, validSourceFrame } from '../shape-facts.mts';

interface PaddedImageLayer {
  type?: unknown;
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  _orgBounds?: { top?: unknown; left?: unknown; bottom?: unknown; right?: unknown } | null;
  realFrame?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
  ddsImages?: { orgUrl?: unknown };
  isClippingMask?: unknown;
  isSlice?: unknown;
  isAsset?: unknown;
  clipped?: unknown;
  visible?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  blendOptions?: { mode?: unknown; opacity?: { value?: unknown; units?: unknown } | null } | null;
  influenceLeft?: unknown;
  influenceTop?: unknown;
  influenceWidth?: unknown;
  influenceHeight?: unknown;
  hasExportDDSImage?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  isVisible?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  layers?: unknown;
  layerEffects?: { outerGlow?: unknown } | null;
  image?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
}
const valid_page_box = (box: unknown): box is SourceFrame => Boolean(validSourceFrame(box));
const hasHttpsImage = <T extends { imageUrl?: unknown }>(image: T | undefined): image is T & { imageUrl: string } =>
  // RegExp.test keeps its native coercion; this does not validate a string URL.
  /^https:\/\//.test((image?.imageUrl || '') as string);
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const psFrame = (value: PaddedImageLayer['_orgBounds']): SourceFrame | null => {
  if (!value || !finite(value.left) || !finite(value.top) || !finite(value.bottom) || !finite(value.right)) return null;
  const frame = { x: value.left, y: value.top, width: value.right - value.left, height: value.bottom - value.top };
  return valid_page_box(frame) ? frame : null;
};
const psPaint = (value: PaddedImageLayer['realFrame']): SourceFrame | null => {
  if (!value || !finite(value.left) || !finite(value.top) || !finite(value.width) || !finite(value.height)) return null;
  const frame = { x: value.left, y: value.top, width: value.width, height: value.height };
  return valid_page_box(frame) ? frame : null;
};
const psLocalFrame = (layer: PaddedImageLayer): SourceFrame | null => {
  const { left, top, width, height } = layer;
  if (!finite(left) || !finite(top) || !finite(width) || !finite(height)) return null;
  const frame = { x: left, y: top, width, height };
  return valid_page_box(frame) ? frame : null;
};
const neutralSliceBlend = (blend: PaddedImageLayer['blendOptions']) => {
  if (blend === undefined || blend === null) return true;
  if (typeof blend !== 'object' || Array.isArray(blend)) return false;
  if (blend.mode !== undefined && blend.mode !== 'passThrough' && blend.mode !== 'normal') return false;
  const opacity = blend.opacity;
  if (opacity === undefined) return true;
  return (
    opacity !== null &&
    typeof opacity === 'object' &&
    !Array.isArray(opacity) &&
    opacity.value === 100 &&
    (opacity.units === undefined || opacity.units === 'percentUnit')
  );
};
export interface PsOuterGlowEvidence {
  color: string;
  blur: number;
}
const readPsOuterGlow = (value: unknown): PsOuterGlowEvidence | null => {
  if (!value || typeof value !== 'object') return null;
  const glow = value as {
    enabled?: unknown;
    mode?: unknown;
    color?: { red?: unknown; green?: unknown; blue?: unknown };
    opacity?: { value?: unknown; units?: unknown };
    glowTechnique?: unknown;
    blur?: unknown;
    chokeMatte?: unknown;
    noise?: { value?: unknown };
    inputRange?: { value?: unknown };
  };
  if (glow.enabled !== true) return null;
  if (glow.mode !== undefined && glow.mode !== 'screen' && glow.mode !== 'normal') return null;
  if (glow.glowTechnique !== undefined && glow.glowTechnique !== 'softMatte') return null;
  if ((glow.noise?.value ?? 0) !== 0 || (glow.inputRange?.value ?? 50) !== 50) return null;
  if (!glow.color || !finite(glow.color.red) || !finite(glow.color.green) || !finite(glow.color.blue)) return null;
  if (!glow.opacity || !finite(glow.opacity.value) || glow.opacity.value < 0 || glow.opacity.value > 100) return null;
  if (glow.opacity.units !== undefined && glow.opacity.units !== 'percentUnit') return null;
  if (!finite(glow.blur) || glow.blur < 0 || !finite(glow.chokeMatte) || glow.chokeMatte < 0) return null;
  return {
    color: `rgba(${Math.round(glow.color.red)}, ${Math.round(glow.color.green)}, ${Math.round(glow.color.blue)}, ${glow.opacity.value / 100})`,
    blur: glow.blur / 2,
  };
};
const padded = (
  frame: SourceFrame,
  paint: SourceFrame,
  image: unknown,
  glow?: PsOuterGlowEvidence | null,
  sourceImage?: unknown
) => ({
  frame,
  paint,
  image,
  ...(sourceImage ? { sourceImage } : {}),
  ...(glow ? { glow } : {}),
});
// PS slice assets export their realFrame pixels 1:1 while the DDS schema keeps
// the logical layer box (which can extend only by fractional pixel rounding, so
// one axis may grow by exactly 1px). Paint the export frame without changing the
// flex occupant when the slice section is neutral and complete.
const compilePsSliceImage = (layer: PaddedImageLayer) => {
  if (
    layer.type !== 'layerSection' ||
    layer.isSlice !== true ||
    layer.isAsset !== true ||
    layer.hasExportDDSImage !== true ||
    layer.clipped !== false ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.isClippingMask === true ||
    layer.shouldBreakMaskChain ||
    layer.isVisible === false ||
    layer.visible === false ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    !neutralSliceBlend(layer.blendOptions) ||
    !Array.isArray(layer.layers) ||
    layer.layers.length !== 0
  )
    return null;
  const frame = psLocalFrame(layer);
  const org = psFrame(layer._orgBounds);
  const paint = psPaint(layer.realFrame);
  const image = layer.ddsImages?.orgUrl;
  if (
    !frame ||
    !org ||
    !paint ||
    typeof image !== 'string' ||
    !/^https:\/\//.test(image) ||
    Math.abs(org.width - frame.width) > 0.01 ||
    Math.abs(org.height - frame.height) > 0.01 ||
    ![paint.x, paint.y, paint.width, paint.height].every(Number.isInteger) ||
    paint.x > frame.x + 1e-6 ||
    paint.y > frame.y + 1e-6 ||
    paint.x + paint.width < frame.x + frame.width - 1e-6 ||
    paint.y + paint.height < frame.y + frame.height - 1e-6 ||
    (paint.width === frame.width && paint.height === frame.height)
  )
    return null;
  return padded(frame, paint, image);
};
export const compilePaddedImage = (layer: PaddedImageLayer) => {
  if (layer.type === 'shapeLayer') return compilePsPaddedImage(layer);
  if (layer.type === 'layerSection') return compilePsSliceImage(layer);
  const frame = layer.layerOriginFrame;
  const paint = layer.ddsOriginFrame;
  const influence = {
    x: layer.influenceLeft,
    y: layer.influenceTop,
    width: layer.influenceWidth,
    height: layer.influenceHeight,
  };
  if (
    layer.type !== 'layer-group' ||
    layer.hasExportDDSImage !== true ||
    !valid_page_box(frame) ||
    !valid_page_box(paint) ||
    !valid_page_box(influence) ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.isVisible === false ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    (layer.layers !== undefined && !Array.isArray(layer.layers)) ||
    !hasHttpsImage(layer.ddsImage) ||
    paint.width !== layer.ddsImage.size?.width ||
    paint.height !== layer.ddsImage.size?.height ||
    (layer.image !== undefined &&
      (!hasHttpsImage(layer.image) ||
        layer.image.size?.width !== paint.width ||
        layer.image.size?.height !== paint.height)) ||
    paint.x !== Math.floor(influence.x + 1e-6) ||
    paint.y !== Math.floor(influence.y + 1e-6) ||
    paint.x + paint.width !== Math.ceil(influence.x + influence.width - 1e-6) ||
    paint.y + paint.height !== Math.ceil(influence.y + influence.height - 1e-6) ||
    influence.x > frame.x ||
    influence.y > frame.y ||
    influence.x + influence.width < frame.x + frame.width - 1e-6 ||
    influence.y + influence.height < frame.y + frame.height - 1e-6 ||
    (influence.width <= frame.width + 1 && influence.height <= frame.height + 1)
  )
    return null;
  return padded(frame, paint, layer.ddsImage.imageUrl, undefined, layer.image?.imageUrl);
};

// PS shape layers export the effect-expanded realFrame while the DDS schema keeps
// the logical _orgBounds. This is the same logical-box/larger-export relation as
// the DDS influence proof above, but the source has no influence rectangle. Only
// a complete, visible HTTPS export strictly larger than the logical box qualifies;
// clipping masks, rotation and child-bearing layers stay with their own rules.
const compilePsPaddedImage = (layer: PaddedImageLayer) => {
  if (
    layer.type !== 'shapeLayer' ||
    layer.hasExportDDSImage !== true ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.isClippingMask === true ||
    layer.shouldBreakMaskChain ||
    layer.isVisible === false ||
    layer.visible === false ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length))
  )
    return null;
  const frame = psFrame(layer._orgBounds);
  const paint = psPaint(layer.realFrame);
  const image = layer.ddsImages?.orgUrl;
  if (
    !frame ||
    !paint ||
    typeof image !== 'string' ||
    !/^https:\/\//.test(image) ||
    paint.x > frame.x + 1e-6 ||
    paint.y > frame.y + 1e-6 ||
    paint.x + paint.width < frame.x + frame.width - 1e-6 ||
    paint.y + paint.height < frame.y + frame.height - 1e-6 ||
    (paint.width <= frame.width + 1 && paint.height <= frame.height + 1)
  )
    return null;
  return padded(frame, paint, image, readPsOuterGlow(layer.layerEffects?.outerGlow));
};
