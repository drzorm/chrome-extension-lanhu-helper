import { supportsVectorEffect } from '../conversion/rules/paint/vector-fill.mts';
import { colorCss, isFiniteNumber } from '../style/css-values.mts';
import type { SourceEffectView, SourceFrame } from './shape-facts.mts';
import { enabledSourceEffects, hasNoSourceEffects, validSourceFrame } from './shape-facts.mts';

interface RadiusLayer extends SourceEffectView {
  radius?: unknown;
  fills?: unknown;
  layerOriginFrame?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
}

export const compileFlippedRadius = (layer: RadiusLayer, isRectangle: (layer: RadiusLayer) => boolean) => {
  if (
    !isRectangle(layer) ||
    !hasNoSourceEffects(layer) ||
    !(layer.isFlippedHorizontal || layer.isFlippedVertical) ||
    !validSourceFrame(layer.layerOriginFrame)
  )
    return null;
  const fills = enabledSourceEffects(layer.fills);
  const radii: unknown[] = Array.isArray(layer.radius) ? layer.radius : [layer.radius];
  if (
    fills.length !== 1 ||
    fills[0].type !== 'color' ||
    !supportsVectorEffect(fills[0]) ||
    !radii.length ||
    radii.length > 4 ||
    !radii.every((r): r is number => isFiniteNumber(r) && r >= 0)
  )
    return null;
  const [a, b = a, c = a, d = b] = radii;
  let flipped = [a, b, c, d];
  if (layer.isFlippedHorizontal) flipped = [flipped[1], flipped[0], flipped[3], flipped[2]];
  if (layer.isFlippedVertical) flipped = [flipped[3], flipped[2], flipped[1], flipped[0]];
  return {
    frame: layer.layerOriginFrame as SourceFrame,
    radii: [a, b, c, d],
    flipped,
    color: colorCss(fills[0].color, fills[0].opacity as number | undefined),
  };
};
