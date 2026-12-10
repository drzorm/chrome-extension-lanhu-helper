import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import { readUniformCornerRadii as uniform_corner_radii } from './curve-shapes.mts';
import type { PaintLayer } from './paint-normalization.mts';
import { enabledSourceEffects as enabled, type SourceFrame, validSourceFrame } from './shape-facts.mts';

const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['borders', 'shadow'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];

type Children = ReadonlyMap<unknown, readonly PaintLayer[]>;
type ProgressLayer = PaintLayer & { layerOriginFrame: SourceFrame };
export interface ProgressBarEvidence {
  layer: ProgressLayer;
  kind: 'progress';
  width: number;
  height: number;
  radius: number;
  trackColor: string;
  fillColor: string;
  fillWidth: number;
}
const frame = (layer: PaintLayer): SourceFrame | null => {
  const value = layer.layerOriginFrame;
  return value && validSourceFrame(value) ? value : null;
};
const oneSolid = (layer: PaintLayer): { color: string; opacity: number } | null => {
  const fills = enabled(layer.fills);
  if (fills.length !== 1) return null;
  const paint = fills[0];
  if (paint?.type !== 'color' || paint.color?.a !== 1 || (paint.opacity ?? 1) !== 1) return null;
  const color = color_css(paint.color);
  return color ? { color, opacity: 1 } : null;
};
const neutral = (layer: PaintLayer) =>
  layer.isVisible !== false &&
  !layer.rotation &&
  !layer.isFlippedHorizontal &&
  !layer.isFlippedVertical &&
  !layer.hasClippingMask &&
  !layer.shouldBreakMaskChain &&
  !layer.blur?.isEnabled &&
  opacityValues.includes(layer.opacity) &&
  blendValues.includes(layer.blendMode) &&
  effectKeys.every((key) => !enabled(layer[key]).length) &&
  !(Array.isArray(layer.layers) && layer.layers.length);

// A two-shape progress group (opaque white track + opaque fill at the left) is
// runtime CSS: the track is the container background and the fill is one absolute
// child. Only an exact group/child frame relation and opaque flat paint pass; the
// group image must be the group's own export and the node style must not paint.
export const compileProgressBar = (
  layer: PaintLayer | null | undefined,
  childrenByParent: Children | null | undefined
): ProgressBarEvidence | null => {
  if (!layer || layer.type !== 'layer-group' || layer.exportable === true || !neutral(layer)) return null;
  if (enabled(layer.fills).length) return null;
  const groupFrame = frame(layer);
  const exported = layer.ddsOriginFrame;
  const image = layer.ddsImage?.size;
  if (
    !groupFrame ||
    !exported ||
    !image ||
    !finite(image.width) ||
    !finite(image.height) ||
    frameKeys.some((key) => Math.abs(groupFrame[key] - exported[key]) > 1e-6) ||
    Math.abs(groupFrame.width - image.width) > 0.5 ||
    Math.abs(groupFrame.height - image.height) > 0.5 ||
    groupFrame.width <= 0 ||
    groupFrame.height <= 0
  )
    return null;
  const children = childrenByParent?.get(layer.id) || [];
  if (children.length !== 2) return null;
  const [track, fill] = children;
  if (!track || !fill || !neutral(track) || !neutral(fill) || track.type !== 'shape' || fill.type !== 'shape')
    return null;
  if (track.isClosed !== true || fill.isClosed !== true) return null;
  const trackFrame = frame(track);
  const fillFrame = frame(fill);
  if (!trackFrame || !fillFrame) return null;
  const same = (a: SourceFrame, b: SourceFrame) => frameKeys.every((key) => Math.abs(a[key] - b[key]) <= 1e-6);
  if (!same(trackFrame, groupFrame)) return null;
  if (
    Math.abs(fillFrame.x - groupFrame.x) > 1e-6 ||
    Math.abs(fillFrame.y - groupFrame.y) > 1e-6 ||
    Math.abs(fillFrame.height - groupFrame.height) > 1e-6 ||
    fillFrame.width <= 0 ||
    fillFrame.width >= groupFrame.width
  )
    return null;
  const trackPaint = oneSolid(track);
  const fillPaint = oneSolid(fill);
  if (!trackPaint || !fillPaint || trackPaint.color !== 'rgba(255,255,255,1)' || fillPaint.color === trackPaint.color)
    return null;
  const fillRadii = uniform_corner_radii(fill);
  if (!fillRadii || !fillRadii.every((radius) => radius === fillRadii[0]) || fillRadii[0] <= 0) return null;
  const radius = Math.min(4, groupFrame.height / 2);
  return {
    layer: layer as ProgressLayer,
    kind: 'progress',
    width: groupFrame.width,
    height: groupFrame.height,
    radius,
    trackColor: trackPaint.color,
    fillColor: fillPaint.color,
    fillWidth: fillFrame.width,
  };
};
