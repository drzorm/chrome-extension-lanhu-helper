import type { TextEffectFacts } from '../../../source/ps/layer-effects.mts';
import type { NumericGradientStop, NumericTextShadow } from '../../../style/css-values.mts';
import {
  isFiniteNumber,
  parseNumericLinearGradient,
  parseOpaqueRgba,
  parseSingleTextShadow,
  roundCssLength,
  splitCssCommas,
} from '../../../style/css-values.mts';

export type GradientEvidence = NonNullable<TextEffectFacts['gradient']>;
type SourceTextShadow = NonNullable<TextEffectFacts['shadow']>;
export interface TextPaintEvidence {
  gradient?: GradientEvidence;
  shadow?: SourceTextShadow;
  glow?: TextEffectFacts['glow'];
  glowBlocked?: boolean;
}
export interface GradientTextStyle {
  backgroundImage?: unknown;
  textShadow?: unknown;
  color?: unknown;
  filter?: unknown;
}
export interface GradientTextPatch {
  style: { backgroundImage?: string; filter?: string };
  drop: 'textShadow'[];
}
export type GradientTextResult =
  | { kind: 'applied'; patch: GradientTextPatch }
  | { kind: 'skipped'; reason: 'not-a-generated-gradient' | 'already-expressed' }
  | { kind: 'rejected'; reason: 'missing-or-ambiguous-evidence' | 'stop-conflict' | 'unproven-translucent-fill' };

// Generated gradients repeat the first/last source colors at 0%/100%.
// These are this rule's evidence tolerances, not generic color equality.
const sameStops = (css: NumericGradientStop[], stops: GradientEvidence['stops']): boolean => {
  if (css.length !== stops.length + 2) return false;
  // Do not turn nullable/malformed wire colors into a rejection: the original
  // indexed read throws. These assertions describe only that native operation.
  const sameColor = (left: number[], right: number[] | null): boolean =>
    left.every((channel, index) => Math.abs(channel - (right as number[])[index]) <= 1);
  const same = (left: NumericGradientStop, right: GradientEvidence['stops'][number]): boolean =>
    Math.abs(left.position - (right.position as number) * 100) <= 0.01 && sameColor(left.color, right.color);
  if (css[0].position !== 0 || !sameColor(css[0].color, stops[0].color)) return false;
  if (!stops.every((stop, index) => same(css[index + 1], stop))) return false;
  const last = css[css.length - 1];
  return last.position === 100 && sameColor(last.color, stops[stops.length - 1].color);
};
const sourceAngle = (gradient: GradientEvidence): number => {
  const angle = 90 - gradient.angle + (gradient.reverse ? 180 : 0);
  return roundCssLength(((angle % 360) + 360) % 360);
};
const effectColor = (color: number[] | null, opacity: number): string =>
  `rgba(${(color as number[])[0]},${(color as number[])[1]},${(color as number[])[2]},${roundCssLength(opacity)})`;
const sameShadow = (generated: NumericTextShadow, source: SourceTextShadow | undefined): source is SourceTextShadow => {
  const close = (left: number, right: number, epsilon: number): boolean =>
    isFiniteNumber(left) && Math.abs(left - right) <= epsilon;
  return (
    Boolean(source) &&
    source !== undefined &&
    close(generated.dx, source.dx, 0.01) &&
    close(generated.dy, source.dy, 0.01) &&
    close(generated.blur, source.blur, 0.01) &&
    generated.color.every((channel, index) => close(channel, (source.color as number[])[index], 1)) &&
    close(generated.opacity, source.opacity, 0.005)
  );
};

// Only the proven PS overlay placeholder is composited. This does not generalize
// to other blend modes, inherited colors, or nonuniform stop opacity.
const overlayFill = (
  style: GradientTextStyle,
  stops: NumericGradientStop[],
  gradient: GradientEvidence
): string | null => {
  const alpha = stops[0].alpha;
  if (gradient.mode !== 'overlay' || !isFiniteNumber(gradient.opacity) || Math.abs(gradient.opacity - alpha) > 0.005)
    return null;
  const base = parseOpaqueRgba(style.color);
  if (!base) return null;
  const tokens = splitCssCommas(
    String(style.backgroundImage)
      .trim()
      .replace(/^linear-gradient\(\s*/, '')
      .replace(/\)\s*$/, '')
  );
  const offset = /^-?\d+(?:\.\d+)?deg$/.test(tokens[0].trim()) ? 1 : 0;
  if (tokens.length !== stops.length + offset) return null;
  const paint = stops.map((stop) => {
    const channels = stop.color.map((target, index) => {
      const channel = base[index] / 255;
      const blend = target / 255;
      const blended = channel <= 0.5 ? 2 * channel * blend : 1 - 2 * (1 - channel) * (1 - blend);
      return Math.round((1 - alpha) * base[index] + alpha * 255 * blended);
    });
    return effectColor(channels, 1);
  });
  const body = tokens
    .slice(offset)
    .map((token, index) => token.replace(/rgba?\([^)]*\)/, paint[index]))
    .join(',');
  return `linear-gradient(${sourceAngle(gradient)}deg,${body})`;
};

// Source identity/text/geometry matching occurs before this compiler. It sees
// only those facts, including nullable source colors, not the raw index. No new
// validation/normalization is inserted; native malformed-fact failures remain.
// The result never mutates the node.
export const compileGradientText = (
  style: GradientTextStyle,
  effects: TextPaintEvidence | null
): GradientTextResult => {
  const nextStyle: GradientTextPatch['style'] = {};
  const drop: GradientTextPatch['drop'] = [];
  if (typeof style.backgroundImage !== 'string') return { kind: 'skipped', reason: 'not-a-generated-gradient' };
  const generated = parseNumericLinearGradient(style.backgroundImage, true);
  const gradient = effects?.gradient;
  if (!generated) return { kind: 'skipped', reason: 'not-a-generated-gradient' };
  if (!gradient) return { kind: 'rejected', reason: 'missing-or-ambiguous-evidence' };
  const uniform = generated.stops.every((stop) => stop.alpha === generated.stops[0].alpha);
  if (!uniform || !sameStops(generated.stops, gradient.stops)) return { kind: 'rejected', reason: 'stop-conflict' };
  const filled = generated.stops[0].alpha !== 1 ? overlayFill(style, generated.stops, gradient) : null;
  if (generated.stops[0].alpha !== 1 && !filled) return { kind: 'rejected', reason: 'unproven-translucent-fill' };
  if (filled) nextStyle.backgroundImage = filled;
  else {
    const angle = sourceAngle(gradient);
    if (Math.abs(angle - generated.angle) > 1e-6)
      nextStyle.backgroundImage = style.backgroundImage.replace(
        /^linear-gradient\(\s*(?:-?\d+(?:\.\d+)?deg\s*,\s*)?/,
        `linear-gradient(${angle}deg, `
      );
  }
  // PS effects are behind the fill; text-shadow would cover a clipped gradient.
  // Keep the existing glow-first, shadow-second filter ordering.
  const shadows = typeof style.textShadow === 'string' ? splitCssCommas(style.textShadow) : [];
  const existing = shadows.length === 1 ? parseSingleTextShadow(shadows[0]) : null;
  if (effects && !effects.glowBlocked && !style.filter && existing && sameShadow(existing, effects.shadow)) {
    const filters: string[] = [];
    if (effects.glow)
      filters.push(
        `drop-shadow(0px 0px ${effects.glow.blur}px ${effectColor(effects.glow.color, effects.glow.opacity)})`
      );
    filters.push(
      `drop-shadow(${effects.shadow.dx}px ${effects.shadow.dy}px ${effects.shadow.blur}px ${effectColor(effects.shadow.color, effects.shadow.opacity)})`
    );
    nextStyle.filter = filters.join(' ');
    drop.push('textShadow');
  }
  return Object.keys(nextStyle).length
    ? { kind: 'applied', patch: { style: nextStyle, drop } }
    : { kind: 'skipped', reason: 'already-expressed' };
};
