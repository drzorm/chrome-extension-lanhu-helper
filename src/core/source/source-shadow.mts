import { colorCss } from '../style/css-values.mts';
import {
  type EffectRecord,
  enabledSourceEffects as enabled,
  type SourceFrame,
  validSourceFrame,
} from './shape-facts.mts';

// DDS can round a source inner shadow's fractional offset to an integer in the
// schema's box-shadow string. Preserve the source shadow only for a plain shape
// where the schema's zero-blur/zero-spread shadow matches that rounded form.
interface ShadowRecord extends EffectRecord {
  offsetX?: unknown;
  offsetY?: unknown;
  blurRadius?: unknown;
  spread?: unknown;
}
interface SourceShadowLayer {
  id?: unknown;
  type?: unknown;
  isVisible?: unknown;
  exportable?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  layers?: unknown;
  fills?: unknown;
  borders?: unknown;
  shadow?: ShadowRecord[];
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
}
export interface SourceShadowEvidence {
  frame: SourceFrame;
  offsetX: number;
  offsetY: number;
  boxShadow: string;
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isFrame = (frame: SourceFrame | undefined): frame is SourceFrame => Boolean(validSourceFrame(frame));
const sameFrame = (a: SourceFrame, b: SourceFrame) => frameKeys.every((key) => Math.abs(a[key] - b[key]) <= 1e-6);

export const compileSourceShadow = (
  layer: SourceShadowLayer | null | undefined,
  idCounts: ReadonlyMap<unknown, number>
): SourceShadowEvidence | null => {
  if (
    !layer ||
    layer.type !== 'shape' ||
    !layer.id ||
    idCounts.get(layer.id) !== 1 ||
    layer.isVisible === false ||
    layer.exportable === true ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.blur?.isEnabled ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length))
  )
    return null;
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  if (!isFrame(frame) || !isFrame(exported) || !sameFrame(frame, exported)) return null;
  const fills = enabled(layer.fills);
  const borders = enabled(layer.borders);
  const shadows = enabled<ShadowRecord>(layer.shadow);
  if (
    fills.length !== 1 ||
    (fills[0].type !== 'color' && fills[0].type !== undefined) ||
    !blendValues.includes(fills[0].blendMode) ||
    (fills[0].opacity !== undefined && fills[0].opacity !== 1) ||
    fills[0].color?.a !== 1 ||
    !colorCss(fills[0].color) ||
    borders.length !== 0 ||
    shadows.length !== 1
  )
    return null;
  const shadow = shadows[0];
  if (
    shadow.type !== '内阴影' ||
    (shadow.blendMode !== undefined && shadow.blendMode !== 0) ||
    (shadow.opacity !== undefined && (!finite(shadow.opacity) || shadow.opacity < 0 || shadow.opacity > 1)) ||
    shadow.blurRadius !== 0 ||
    shadow.spread !== 0 ||
    !finite(shadow.offsetX) ||
    !finite(shadow.offsetY) ||
    (Number.isInteger(shadow.offsetX) && Number.isInteger(shadow.offsetY))
  )
    return null;
  const color = colorCss(shadow.color, shadow.opacity as number | undefined);
  if (!color) return null;
  return {
    frame,
    offsetX: shadow.offsetX,
    offsetY: shadow.offsetY,
    boxShadow: `inset ${shadow.offsetX}px ${shadow.offsetY}px 0px 0px ${color}`,
  };
};
