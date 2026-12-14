import type { compileFrameEffect, TextEffectFacts } from '../../../source/ps/layer-effects.mts';
import { isFiniteNumber, isOpaqueSolidColor, roundCssLength } from '../../../style/css-values.mts';

export interface EffectiveTextFill {
  WebkitTextFillColor?: unknown;
  color?: unknown;
}
export type OutsetFrameEvidence = NonNullable<TextEffectFacts['frame']>;
export type InsetGradientFrameEvidence = NonNullable<ReturnType<typeof compileFrameEffect>>;
export interface GeneratedFrameStroke {
  width: string;
  color: string;
}

// A centered CSS glyph stroke can emulate the source outside stroke only when
// an opaque fill can repaint its inner half. Do not guess inherited/variable fill.
export const isOpaqueTextFill = (style: EffectiveTextFill): boolean => {
  let fill = style.WebkitTextFillColor;
  if (fill === undefined || String(fill).trim().toLowerCase() === 'currentcolor') fill = style.color;
  return isOpaqueSolidColor(fill);
};
// Retain direct native operations on nullable facts; no null-to-fallback policy.
const rgbCss = (color: number[] | null): string =>
  `rgba(${(color as number[])[0]},${(color as number[])[1]},${(color as number[])[2]},1)`;

// Identity/geometry/static-style gates belong to the source matcher. The
// compiler receives the original generated stroke tokens, preserving parse order.
export const compileOutsetTextFrame = (
  stroke: GeneratedFrameStroke,
  frame: OutsetFrameEvidence | null | undefined
): { WebkitTextStroke: string; paintOrder: 'stroke fill' } | null => {
  if (!frame || frame.position !== 'outsetFrame' || Math.abs(frame.size - Number(stroke.width)) > 1e-6) return null;
  const channels = stroke.color.split(',').map(Number);
  if (
    channels.length !== 4 ||
    !channels.every(isFiniteNumber) ||
    Math.abs(channels[3] - 1) > 1e-6 ||
    (frame.color as number[]).some((value, index) => Math.abs(value - channels[index]) > 1)
  )
    return null;
  return { WebkitTextStroke: `${roundCssLength(frame.size * 2)}px ${rgbCss(frame.color)}`, paintOrder: 'stroke fill' };
};

// This keeps the existing bounded mean-color approximation for a proven inset
// gradient frame; it is not a general reconstruction of PS layer effects.
export const compileInsetGradientFrame = (
  border: GeneratedFrameStroke,
  frame: InsetGradientFrameEvidence | null | undefined
): { border: string } | null => {
  if (!frame || Math.abs(frame.size - Number(border.width)) > 1e-6) return null;
  const channels = border.color.split(',').map(Number);
  if (
    channels.length !== 4 ||
    !channels.every(isFiniteNumber) ||
    Math.abs(channels[3] - 1) > 1e-6 ||
    (frame.color as number[]).some((value, index) => Math.abs(value - channels[index]) > 1)
  )
    return null;
  if (frame.average.every((value, index) => Math.abs(value - channels[index]) <= 1)) return null;
  return { border: `${roundCssLength(frame.size)}px solid ${rgbCss(frame.average)}` };
};
