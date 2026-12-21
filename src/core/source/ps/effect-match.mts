import { isFiniteNumber } from '../../style/css-values.mts';
import type { VectorFacts } from '../vector-index.mts';
import type { FrameEffectFactRecord, TextEffectFactRecord } from './layer-effects.mts';
import { normalizeSourceText } from './layer-effects.mts';

const dimensions = ['left', 'top', 'width', 'height'] as const;
interface EffectSource {
  rowDims?: Partial<Record<(typeof dimensions)[number], unknown>>;
  data?: { value?: unknown };
  props?: { text?: unknown };
  value?: unknown;
}
type NumericBounds = Record<(typeof dimensions)[number], number>;
const numericBounds = (value: EffectSource['rowDims']): value is NumericBounds => {
  if (!value) return false;
  return dimensions.every((key) => isFiniteNumber(value[key]));
};
// The two arrays are the mixed wire's effect fact slots. JSON.parse below is
// still a wire read, not validation; the matcher still checks Array.isArray.
export type EffectFactIndex = Pick<VectorFacts, 'frameEffects' | 'textEffects'>;

// Typed JSON boundary only: parsing the already serialized producer record is
// still a wire read and does not validate its fields.
const parseJsonFact = <Fact,>(json: string): Fact => JSON.parse(json);

// Return an independent JSON record only when all matching aliases serialize
// identically. Do not use source IDs or merge near-equal effect payloads.
export const matchFrameEffect = (raw: EffectSource | null | undefined, index: EffectFactIndex | null | undefined) => {
  const layers = index?.frameEffects;
  const bounds = raw?.rowDims;
  if (!Array.isArray(layers) || !numericBounds(bounds)) return null;
  const close = (left: number, right: unknown) => isFiniteNumber(right) && Math.abs(left - right) <= 0.01;
  const matches = layers
    .filter(
      (layer) =>
        close(bounds.left, layer.bounds.left) &&
        close(bounds.top, layer.bounds.top) &&
        close(bounds.left + bounds.width, layer.bounds.right) &&
        close(bounds.top + bounds.height, layer.bounds.bottom)
    )
    .map((layer) => JSON.stringify(layer));
  const unique = [...new Set(matches)];
  return unique.length === 1 ? parseJsonFact<FrameEffectFactRecord>(unique[0]) : null;
};

export const matchTextEffect = (raw: EffectSource | null | undefined, index: EffectFactIndex | null | undefined) => {
  const layers = index?.textEffects;
  const bounds = raw?.rowDims;
  const text = normalizeSourceText(raw?.data?.value ?? raw?.props?.text ?? raw?.value);
  if (!Array.isArray(layers) || !bounds || !text || !numericBounds(bounds)) return null;
  const close = (left: number, right: unknown) => isFiniteNumber(right) && Math.abs(left - right) <= 0.01;
  const matches = layers
    .filter(
      (layer) =>
        close(bounds.left, layer.bounds.left) &&
        close(bounds.top, layer.bounds.top) &&
        close(bounds.left + bounds.width, layer.bounds.right) &&
        close(bounds.top + bounds.height, layer.bounds.bottom) &&
        layer.text === text
    )
    .map((layer) => JSON.stringify(layer));
  const unique = [...new Set(matches)];
  return unique.length === 1 ? parseJsonFact<TextEffectFactRecord>(unique[0]) : null;
};

// Match only the schema-local text frame and normalized text. PS `_orgBounds`
// stays in artboard coordinates, while schema rowDims uses the layer-local
// left/top/width/height fields carried on opacity-bearing text effect facts.
export const matchTextLayerOpacity = (
  raw: EffectSource | null | undefined,
  index: EffectFactIndex | null | undefined
): number | null => {
  const layers = index?.textEffects;
  const bounds = raw?.rowDims;
  const text = normalizeSourceText(raw?.data?.value ?? raw?.props?.text ?? raw?.value);
  if (!Array.isArray(layers) || !bounds || !text || !numericBounds(bounds)) return null;
  const close = (left: number, right: unknown) => isFiniteNumber(right) && Math.abs(left - right) <= 0.01;
  const values = layers
    .filter((layer) => {
      const local = layer.layerBounds;
      return (
        typeof layer.opacity === 'number' &&
        layer.opacity > 0 &&
        layer.opacity < 1 &&
        local &&
        close(bounds.left, local.left) &&
        close(bounds.top, local.top) &&
        close(bounds.left + bounds.width, local.right) &&
        close(bounds.top + bounds.height, local.bottom) &&
        layer.text === text
      );
    })
    .map((layer) => layer.opacity as number);
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : null;
};
