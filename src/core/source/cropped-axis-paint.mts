import {
  compileVectorFill as fill_css,
  supportsVectorEffect as supported_effect,
} from '../conversion/rules/paint/vector-fill.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import type { PaintLayer, SourcePaint } from './paint-normalization.mts';
import { isRectangle as is_rectangle } from './rectangle.mts';
import { enabledSourceEffects as enabled } from './shape-facts.mts';

interface Point {
  x: number;
  y: number;
}
type CompiledGradient = NonNullable<SourcePaint['gradient']> & { from: Point; to: Point };
const frameKeys = ['x', 'y', 'width', 'height'] as const;

// Reproject cropped unrounded gradients, or keep inset strokes only when the
// crop is perpendicular to their offset and cannot introduce a new painted edge.
export const normalizeCroppedAxisPaint = (layer: PaintLayer | null | undefined) => {
  const frame = layer?.layerOriginFrame;
  const exported = layer?.ddsOriginFrame;
  if (
    !layer ||
    !frame ||
    !exported ||
    !is_rectangle(layer) ||
    layer.hasClippingMask ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.blur?.isEnabled ||
    layer.shouldBreakMaskChain ||
    enabled(layer.borders).length ||
    layer.points?.some((point) => point.cornerRadius) ||
    (layer.radius !== undefined &&
      (Array.isArray(layer.radius) ? layer.radius : [layer.radius]).some((r) => r !== 0)) ||
    frameKeys.some((key) => !finite(frame[key]) || !finite(exported[key])) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    exported.width <= 0 ||
    exported.height <= 0 ||
    Math.abs(frame.x - exported.x) > 1e-6 ||
    Math.abs(frame.y - exported.y) > 1e-6 ||
    exported.width > frame.width ||
    exported.height > frame.height ||
    (exported.width === frame.width && exported.height === frame.height)
  )
    return layer;
  const fills = enabled(layer.fills);
  if (fills.length !== 1 || !fill_css(fills[0], frame)) return layer;
  const shadows = enabled(layer.shadow);
  if (
    fills[0].type === 'color' &&
    shadows.length &&
    (layer.opacity === undefined || layer.opacity === 100) &&
    shadows.every(
      (shadow) =>
        supported_effect(shadow) &&
        shadow.type === '内阴影' &&
        color_css(shadow.color, shadow.opacity) &&
        shadow.blurRadius === 0 &&
        shadow.spread === 0 &&
        finite(shadow.offsetX) &&
        finite(shadow.offsetY) &&
        (exported.width === frame.width || shadow.offsetX === 0) &&
        (exported.height === frame.height || shadow.offsetY === 0)
    )
  ) {
    return { ...layer, ddsType: 'rectangle', points: undefined, layerOriginFrame: { ...exported } };
  }
  if (fills[0].type !== 'gradient' || shadows.length) return layer;
  // Successful gradient compilation already proved both finite endpoints.
  // Retain this later source read: a changing getter must keep its native failure.
  const gradient = fills[0].gradient as CompiledGradient;
  const project = (point: Point) => ({
    x: (point.x * frame.width) / exported.width,
    y: (point.y * frame.height) / exported.height,
  });
  return {
    ...layer,
    ddsType: 'rectangle',
    points: undefined,
    layerOriginFrame: { ...exported },
    fills: [{ ...fills[0], gradient: { ...gradient, from: project(gradient.from), to: project(gradient.to) } }],
  };
};
