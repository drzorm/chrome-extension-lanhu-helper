import { supportsVectorEffect as supported_effect } from '../conversion/rules/paint/vector-fill.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import {
  isStandardEllipse as is_standard_ellipse,
  readUniformCornerRadii as uniform_corner_radii,
} from './curve-shapes.mts';
import type { PaintLayer } from './paint-normalization.mts';
import { compileProgressBar, type ProgressBarEvidence } from './progress-bar.mts';
import { enabledSourceEffects as enabled, type SourceFrame, validSourceFrame } from './shape-facts.mts';

const valid_page_box = (box: SourceFrame | undefined): box is SourceFrame => Boolean(validSourceFrame(box));
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const solidTypes: readonly unknown[] = ['color', undefined];
const fillTypes: readonly unknown[] = [0, undefined];

// Sketch stores a rounded rectangle as a four-vertex unit square whose corners all carry
// the same `cornerRadius`; with curveMode 4 the Bezier handles still sit on their anchors.
// Only a uniform radius is expressible as one CSS radius, so unequal corners, capsules
// and polygons stay bitmaps.

// The transparent corners of one uniform rounded rectangle (or a circle) are fully
// explained by the source radius, so that slice may be painted instead of stretched.
// A clipping mask or a zero-radius rectangle is also a flat plate only when every
// other source effect is absent; consumers must opt in by role (mask plate /
// divider line) because the same evidence is not a generic complete export.
// Anything that could paint outside that silhouette — strokes, effects, extra
// fills, children, a cropped or effect-expanded export — keeps the bitmap.
export type RoundedShapeEvidence =
  | { layer: PaintLayer & { layerOriginFrame: SourceFrame }; color: string; radius: null; circle: true }
  | { layer: PaintLayer & { layerOriginFrame: SourceFrame }; color: string; radius: number; circle: false };
export type ShapeEvidence = RoundedShapeEvidence | ProgressBarEvidence;

// The two proof branches are discriminated, so consumers can narrow on `circle`
// instead of re-deriving which radius form applies.
export const compileRoundedShape = (
  layer: PaintLayer | null | undefined,
  childrenByParent?: ReadonlyMap<unknown, readonly PaintLayer[]>
): ShapeEvidence | null => {
  const frame = layer?.layerOriginFrame;
  const exported = layer?.ddsOriginFrame;
  const image = layer?.ddsImage?.size;
  if (!layer) return null;
  const type = layer.type;
  if (type !== 'shape') return type === 'layer-group' ? compileProgressBar(layer, childrenByParent) : null;
  if (
    layer.isClosed !== true ||
    (layer.booleanOperation !== undefined && layer.booleanOperation !== -1) ||
    layer.exportable === true ||
    layer.isVisible === false
  )
    return null;
  // Preserve the original getter observation even though a clipping mask is now
  // admissible as role-specific plain-plate evidence.
  const clippingMask = layer.hasClippingMask;
  void clippingMask;
  if (
    layer.shouldBreakMaskChain ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.blur?.isEnabled ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    effectKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    enabled(layer.borders).length ||
    enabled(layer.shadow).length ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) ||
    !valid_page_box(frame) ||
    !valid_page_box(exported) ||
    !image ||
    !finite(image.width) ||
    !finite(image.height) ||
    // An effect-expanded or cropped export no longer is the shape itself.
    frameKeys.some((key) => Math.abs(frame[key] - exported[key]) > 0.5) ||
    Math.abs(image.width - frame.width) > 0.5 ||
    Math.abs(image.height - frame.height) > 0.5
  )
    return null;
  const fills = enabled(layer.fills);
  if (
    fills.length !== 1 ||
    !supported_effect(fills[0]) ||
    !solidTypes.includes(fills[0].type) ||
    !fillTypes.includes(fills[0].fillType) ||
    (fills[0].opacity ?? 1) !== 1 ||
    fills[0].color?.a !== 1
  )
    return null;
  const color = color_css(fills[0].color);
  if (!color) return null;
  if (is_standard_ellipse(layer)) {
    // `50%` reproduces only a circle; an elliptical box would need elliptical radii.
    if (Math.abs(frame.width - frame.height) > 0.5) return null;
    // valid_page_box above gated this captured frame; the read is unchanged.
    return { layer: layer as RoundedShapeEvidence['layer'], color, radius: null, circle: true };
  }
  const radii = uniform_corner_radii(layer);
  if (!radii || !radii.every((radius) => radius === radii[0]) || radii[0] < 0) return null;
  const radius = radii[0];
  if (layer.radius !== undefined) {
    const declared = Array.isArray(layer.radius) ? layer.radius : [layer.radius];
    if (!declared.length || !declared.every((value) => finite(value) && Math.abs(value - radius) <= 1e-6)) return null;
  }
  // A capsule (one edge exactly 2x the radius) would need an elliptical CSS radius.
  if (!(frame.width > 2 * radius) || !(frame.height > 2 * radius)) return null;
  return { layer: layer as RoundedShapeEvidence['layer'], color, radius, circle: false };
};
