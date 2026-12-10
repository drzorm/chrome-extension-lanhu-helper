import { isFiniteNumber } from '../style/css-values.mts';

export interface EffectRecord {
  isEnabled?: unknown;
  type?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  thickness?: unknown;
  position?: unknown;
  color?: Parameters<typeof import('../style/css-values.mts').colorCss>[0];
}
export interface SourceEffectView {
  isVisible?: unknown;
  rotation?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  borders?: unknown;
  shadow?: unknown;
}
export interface SourceFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}
export function enabledSourceEffects<T extends EffectRecord>(items: readonly T[] | null | undefined): T[];
export function enabledSourceEffects(items: unknown): EffectRecord[];
export function enabledSourceEffects(items: unknown): EffectRecord[] {
  return Array.isArray(items) ? items.filter((item: EffectRecord | null | undefined) => item?.isEnabled !== false) : [];
}
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const effectKeys = ['borders', 'shadow'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;

export const hasNoSourceEffects = (layer: SourceEffectView | null | undefined) =>
  layer &&
  layer.isVisible !== false &&
  !layer.rotation &&
  !layer.hasClippingMask &&
  !layer.shouldBreakMaskChain &&
  !layer.blur?.isEnabled &&
  opacityValues.includes(layer.opacity) &&
  blendValues.includes(layer.blendMode) &&
  effectKeys.every(
    (key) => layer[key] === undefined || (Array.isArray(layer[key]) && !enabledSourceEffects(layer[key]).length)
  );

export const validSourceFrame = (box: unknown) => {
  const value = box as Partial<SourceFrame> | null | undefined;
  return (
    value &&
    frameKeys.every((key) => isFiniteNumber(value[key])) &&
    (value.width as number) > 0 &&
    (value.height as number) > 0
  );
};
