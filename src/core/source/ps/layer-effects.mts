import { isFiniteNumber, roundCssLength } from '../../style/css-values.mts';
import type { PsSourceBounds } from './placed-image.mts';

interface EffectColor {
  red?: unknown;
  green?: unknown;
  blue?: unknown;
  r?: unknown;
  g?: unknown;
  b?: unknown;
}
interface NumericValue {
  value?: unknown;
}
interface ColorStop {
  color?: EffectColor;
  location?: unknown;
}
interface EffectGradient {
  colors?: (ColorStop | null | undefined)[];
  transparency?: { opacity?: NumericValue }[];
}
interface LayerEffect {
  enabled?: unknown;
  present?: unknown;
  type?: unknown;
  align?: unknown;
  angle?: NumericValue;
  reverse?: unknown;
  scale?: NumericValue;
  offset?: { horizontal?: NumericValue; vertical?: NumericValue };
  gradient?: EffectGradient;
  mode?: unknown;
  opacity?: NumericValue;
  distance?: unknown;
  blur?: unknown;
  chokeMatte?: unknown;
  localLightingAngle?: NumericValue;
  color?: EffectColor;
  style?: unknown;
  size?: unknown;
  paintType?: unknown;
}
interface EffectLayer {
  type?: unknown;
  blendOptions?: { opacity?: { value?: unknown; units?: unknown } | null } | null;
  layerEffects?: {
    gradientFill?: LayerEffect;
    dropShadow?: LayerEffect;
    outerGlow?: LayerEffect;
    frameFX?: LayerEffect;
  };
  strokeStyle?: { strokeEnabled?: unknown };
}
// Source reads may change between the color gate and the retained value.
// Nullable fields describe the actual facts, not a revalidated compiler snapshot.
export interface TextEffectFacts {
  opacity?: number;
  gradient?: {
    angle: number;
    reverse: boolean;
    mode: string | null;
    opacity: number | null;
    stops: { color: number[] | null; position: number | null }[];
  };
  shadow?: { dx: number; dy: number; blur: number; color: number[] | null; opacity: number };
  glowBlocked?: true;
  glow?: { blur: number; color: number[] | null; opacity: number };
  frame?: { position: string; size: number; color: number[] | null };
}
// Index containers carry the raw four-sided source bounds plus the facts above.
// These are read views over the mixed wire, not validated IR records.
export interface EffectBoundsView {
  left?: unknown;
  top?: unknown;
  right?: unknown;
  bottom?: unknown;
}
export type FrameEffectFacts = NonNullable<ReturnType<typeof compileFrameEffect>>;
export interface TextEffectFactRecord extends TextEffectFacts {
  bounds: EffectBoundsView;
  layerBounds?: PsSourceBounds;
  text: unknown;
}
export interface FrameEffectFactRecord extends FrameEffectFacts {
  bounds: EffectBoundsView;
}
const axes = ['horizontal', 'vertical'] as const;
const textTypes: readonly unknown[] = ['text', 'textLayer'];

export const readEffectColor = (color: EffectColor | null | undefined) => {
  if (!color) return null;
  const channels = ['red', 'green', 'blue'].some((key) => key in color)
    ? [color.red, color.green, color.blue]
    : [color.r, color.g, color.b];
  if (!channels.every((channel): channel is number => isFiniteNumber(channel) && channel >= 0 && channel <= 255))
    return null;
  return channels.map(Math.round);
};

export const normalizeSourceText = (value: unknown) =>
  typeof value === 'string'
    ? value
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/\s+/g, '')
    : '';

const readLayerOpacity = (layer: EffectLayer): number | null => {
  const options = layer.blendOptions;
  if (!options || typeof options !== 'object' || Array.isArray(options)) return null;
  const opacity = options.opacity;
  if (!opacity || typeof opacity !== 'object' || Array.isArray(opacity)) return null;
  const { value, units } = opacity;
  if (!isFiniteNumber(value) || value <= 0 || value >= 100) return null;
  if (units !== undefined && units !== 'percentUnit') return null;
  return roundCssLength(value / 100);
};

export const compileTextEffects = (value: unknown) => {
  const layer = value as EffectLayer | null | undefined;
  if (!layer || !textTypes.includes(layer.type)) return null;
  const effects = layer.layerEffects;
  if (!effects) {
    const opacity = readLayerOpacity(layer);
    return opacity === null ? null : { opacity };
  }
  const result: TextEffectFacts = {};
  const fill = effects.gradientFill;
  const gradient = fill?.gradient;
  if (
    fill?.enabled === true &&
    fill.type === 'linear' &&
    fill.align === true &&
    isFiniteNumber(fill.angle?.value) &&
    typeof fill.reverse === 'boolean' &&
    (fill.scale?.value ?? 100) === 100 &&
    axes.every((key) => (fill.offset?.[key]?.value ?? 0) === 0) &&
    Array.isArray(gradient?.colors) &&
    gradient.colors.length >= 2 &&
    (gradient.transparency ?? []).every((stop) => (stop?.opacity?.value ?? 100) === 100)
  ) {
    const stops = gradient.colors.map((stop) => ({
      color: readEffectColor(stop?.color),
      position:
        isFiniteNumber(stop?.location) && stop.location >= 0 && stop.location <= 4096 ? stop.location / 4096 : null,
    }));
    if (stops.every((stop) => stop.color && stop.position !== null)) {
      result.gradient = {
        angle: fill.angle.value,
        reverse: fill.reverse,
        mode: typeof fill.mode === 'string' ? fill.mode : null,
        opacity:
          isFiniteNumber(fill.opacity?.value) && fill.opacity.value > 0 && fill.opacity.value <= 100
            ? roundCssLength(fill.opacity.value / 100)
            : null,
        stops: stops.sort((a, b) => (a.position as number) - (b.position as number)),
      };
    }
  }
  const drop = effects.dropShadow;
  if (
    drop?.enabled === true &&
    isFiniteNumber(drop.distance) &&
    drop.distance >= 0 &&
    isFiniteNumber(drop.blur) &&
    drop.blur >= 0 &&
    drop.chokeMatte === 0 &&
    isFiniteNumber(drop.opacity?.value) &&
    drop.opacity.value > 0 &&
    drop.opacity.value <= 100 &&
    isFiniteNumber(drop.localLightingAngle?.value) &&
    readEffectColor(drop.color)
  ) {
    const radians = (drop.localLightingAngle.value * Math.PI) / 180;
    result.shadow = {
      dx: roundCssLength(drop.distance * Math.cos(radians)),
      dy: roundCssLength(drop.distance * Math.sin(radians)),
      blur: drop.blur,
      color: readEffectColor(drop.color),
      opacity: drop.opacity.value / 100,
    };
  }
  const glow = effects.outerGlow;
  if (glow?.enabled === true) {
    if (
      !isFiniteNumber(glow.blur) ||
      glow.blur < 0 ||
      glow.chokeMatte !== 0 ||
      !isFiniteNumber(glow.opacity?.value) ||
      glow.opacity.value <= 0 ||
      glow.opacity.value > 100 ||
      !readEffectColor(glow.color)
    )
      result.glowBlocked = true;
    else result.glow = { blur: glow.blur, color: readEffectColor(glow.color), opacity: glow.opacity.value / 100 };
  }
  const frame = effects.frameFX;
  if (
    frame?.enabled === true &&
    frame.present !== false &&
    frame.style === 'outsetFrame' &&
    isFiniteNumber(frame.size) &&
    frame.size > 0 &&
    (frame.opacity?.value ?? 100) === 100 &&
    readEffectColor(frame.color)
  ) {
    result.frame = { position: frame.style, size: roundCssLength(frame.size), color: readEffectColor(frame.color) };
  }
  const opacity = readLayerOpacity(layer);
  if (opacity !== null) result.opacity = opacity;
  return Object.keys(result).length ? result : null;
};

export const compileFrameEffect = (value: unknown) => {
  const layer = value as EffectLayer | null | undefined;
  const frame = layer?.layerEffects?.frameFX;
  const gradient = frame?.gradient;
  if (
    !layer ||
    frame?.enabled !== true ||
    frame.present === false ||
    frame.style !== 'insetFrame' ||
    frame.paintType !== 'gradientFill' ||
    !isFiniteNumber(frame.size) ||
    frame.size <= 0 ||
    (frame.opacity?.value ?? 100) !== 100 ||
    layer.strokeStyle?.strokeEnabled === true ||
    !Array.isArray(gradient?.colors) ||
    gradient.colors.length < 2 ||
    !(gradient.transparency ?? []).every((stop) => (stop?.opacity?.value ?? 100) === 100) ||
    !readEffectColor(frame.color)
  )
    return null;
  const stops = gradient.colors.map((stop) => readEffectColor(stop?.color));
  if (!stops.every(Boolean)) return null;
  return {
    size: roundCssLength(frame.size),
    color: readEffectColor(frame.color),
    average: [0, 1, 2].map((i) =>
      Math.round(stops.reduce((sum, color) => sum + (color as number[])[i], 0) / stops.length)
    ),
  };
};
