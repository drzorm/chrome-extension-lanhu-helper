import { supportsVectorEffect } from '../conversion/rules/paint/vector-fill.mts';
import { colorCss, isFiniteNumber } from '../style/css-values.mts';
import type { RawLayer } from './layer-index.mts';
import type { SourceEffectView, SourceFrame } from './shape-facts.mts';
import { enabledSourceEffects, hasNoSourceEffects, validSourceFrame } from './shape-facts.mts';

type Color = NonNullable<Parameters<typeof colorCss>[0]>;
interface FontRun {
  content?: unknown;
  size?: unknown;
  minimumLineHeight?: unknown;
  maximumLineHeight?: unknown;
}
interface FontView {
  content?: unknown;
  styles: FontRun[];
  line?: unknown;
  size?: unknown;
}
interface BoxLayer extends SourceEffectView, RawLayer {
  type?: unknown;
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: Partial<SourceFrame>;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  font?: FontView;
  fills?: unknown;
  textBehaviour?: unknown;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  borderOptions?: { dashPattern?: { length?: unknown } };
  radius?: unknown;
  points?: unknown;
  clippingMaskMode?: unknown;
}
type RectangleTest = (layer: BoxLayer) => boolean;
// Facts published under `inline:`. Frames/ids stay source references; the union
// keeps text and paint proofs distinct instead of an optional-field soup.
export interface InlineTextEvidence {
  kind: 'text';
  frame: SourceFrame;
  parentId: unknown;
  text: string;
  fixedLine?: { height: number; fontSize: unknown };
}
export interface InlinePaintEvidence {
  kind: 'paint';
  frame: SourceFrame;
  parentId: unknown;
  image: unknown;
}
export type InlineEvidence = InlineTextEvidence | InlinePaintEvidence;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const outsidePositions: readonly unknown[] = ['outside', '外边框', '外部'];
const centeredPositions: readonly unknown[] = ['center', '中心边框'];
const clipModes: readonly unknown[] = [undefined, 0];

// Analyze only the fields needed by source box and inline layout proofs.
// Rectangle path recognition remains an explicitly supplied source predicate.
export const compileInlineBox = (
  layer: BoxLayer,
  nodes: readonly BoxLayer[],
  idCounts: ReadonlyMap<unknown, number>,
  isRectangle: RectangleTest
): InlineEvidence | null => {
  const frame = layer.layerOriginFrame,
    exported = layer.ddsOriginFrame;
  const parent = nodes.find((node) => node.id === layer.parentID);
  if (
    idCounts.get(layer.parentID) !== 1 ||
    !hasNoSourceEffects(parent) ||
    (parent as BoxLayer).isFlippedHorizontal ||
    (parent as BoxLayer).isFlippedVertical ||
    !validSourceFrame(frame) ||
    !exported ||
    !hasNoSourceEffects(layer) ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    frameKeys.some(
      (key) =>
        !isFiniteNumber(exported[key]) || Math.abs((frame as SourceFrame)[key] - (exported[key] as number)) > 1e-6
    )
  )
    return null;
  if (layer.type === 'text') {
    const text = layer.font?.content;
    if (
      typeof text !== 'string' ||
      !text ||
      /[\r\n]/.test(text) ||
      !(layer.font as FontView).styles?.length ||
      !(layer.font as FontView).styles.every((run) => typeof run.content === 'string') ||
      (layer.font as FontView).styles.map((run) => run.content).join('') !== text
    )
      return null;
    const run = (layer.font as FontView).styles.length === 1 && (layer.font as FontView).styles[0];
    const fixedLine =
      layer.textBehaviour === 0 &&
      (layer.font as FontView).line === (frame as SourceFrame).height &&
      isFiniteNumber((layer.font as FontView).size) &&
      run &&
      Number(run.size) === (layer.font as FontView).size &&
      run.minimumLineHeight === (frame as SourceFrame).height &&
      run.maximumLineHeight === (frame as SourceFrame).height
        ? { height: (frame as SourceFrame).height, fontSize: (layer.font as FontView).size }
        : null;
    // validSourceFrame above already gated this captured frame; no extra read.
    return {
      kind: 'text',
      frame: frame as SourceFrame,
      parentId: layer.parentID,
      text,
      ...(fixedLine ? { fixedLine } : {}),
    };
  }
  if (layer.type === 'shape' && isRectangle(layer)) {
    return { kind: 'paint', frame: frame as SourceFrame, parentId: layer.parentID, image: layer.ddsImage?.imageUrl };
  }
  return null;
};

// Wire record for `box:`. Values are post-gate: the frame was validated and the
// outside stroke/radius passed their own finite checks before being published.
export interface SourceBoxEvidence {
  frame: SourceFrame;
  outside: { width: number; color: unknown[] } | null;
  clip: number | null;
  centered: { width: number; color: unknown[]; imageSize?: true; transparent?: true } | null;
}
// Sketch stores uniform rectangle rounding on the four path points, not on a
// `radius` field. Publish only an equal, positive radius set; squares stay null.
const pointCornerRadius = (points: unknown): number | null => {
  if (!Array.isArray(points) || points.length !== 4) return null;
  const radii = points.map((point) =>
    point && typeof point === 'object' ? (point as { cornerRadius?: unknown }).cornerRadius : undefined
  );
  return radii.every((radius) => isFiniteNumber(radius) && radius > 0 && radius === radii[0])
    ? (radii[0] as number)
    : null;
};

const centeredFillState = (layer: BoxLayer): 'opaque' | 'transparent' | null => {
  // Preserve the original single observable read of layer.fills for centered candidates.
  const rawFills = layer.fills;
  if (rawFills === undefined || rawFills === null) return 'transparent';
  if (!Array.isArray(rawFills)) return null;
  const fills = enabledSourceEffects(rawFills);
  if (fills.length === 0) return 'transparent';
  const fill = fills[0];
  return fills.length === 1 &&
    fill?.type === 'color' &&
    supportsVectorEffect(fill) &&
    (fill.opacity ?? 1) === 1 &&
    fill.color?.a === 1 &&
    Boolean(colorCss(fill.color))
    ? 'opaque'
    : null;
};

export const compileSourceBox = (layer: BoxLayer, isRectangle: RectangleTest): SourceBoxEvidence | null => {
  if (
    !isRectangle(layer) ||
    !validSourceFrame(layer.layerOriginFrame) ||
    layer.isVisible === false ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.shouldBreakMaskChain ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0) ||
    layer.blur?.isEnabled ||
    layer.borderOptions?.dashPattern?.length ||
    (layer.borders !== undefined && !Array.isArray(layer.borders))
  )
    return null;
  const borders = enabledSourceEffects(layer.borders);
  const border = borders.length === 1 ? borders[0] : undefined;
  const outside =
    border &&
    outsidePositions.includes(border.position) &&
    border.type === 'color' &&
    supportsVectorEffect(border) &&
    (border.opacity ?? 1) === 1 &&
    isFiniteNumber(border.thickness) &&
    border.thickness > 0 &&
    colorCss(border.color)
      ? {
          width: border.thickness as number,
          color: [
            (border.color as Color).r,
            (border.color as Color).g,
            (border.color as Color).b,
            (border.color as Color).a,
          ],
        }
      : null;
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  const imageSize = layer.ddsImage?.size;
  const centeredImageSize = Boolean(
    imageSize &&
      isFiniteNumber(imageSize.width) &&
      isFiniteNumber(imageSize.height) &&
      exported &&
      isFiniteNumber(exported.width) &&
      isFiniteNumber(exported.height) &&
      Math.abs(imageSize.width - exported.width) <= 0.5 &&
      Math.abs(imageSize.height - exported.height) <= 0.5
  );
  // A centered stroke can frame an unpainted transparent box as well as an
  // opaque solid fill. Preserve the original short-circuit read order: fills are
  // only observed after all border/color gates pass. Missing/null/empty or
  // disabled-only fills prove transparency; malformed non-arrays and non-empty
  // translucent, gradient or image fills stay unproven.
  const centeredBorder =
    border &&
    centeredPositions.includes(border.position) &&
    border.type === 'color' &&
    supportsVectorEffect(border) &&
    (border.opacity ?? 1) === 1 &&
    border.thickness === 1 &&
    colorCss(border.color) &&
    (border.color as Color).a === 1;
  let centered: SourceBoxEvidence['centered'] = null;
  if (centeredBorder) {
    const centeredFill = centeredFillState(layer);
    if (
      centeredFill !== null &&
      frame &&
      exported &&
      frameKeys.every((key, i) => {
        const expected = [frame.x - 1, frame.y - 1, frame.width + 2, frame.height + 2][i];
        return isFiniteNumber(exported[key]) && Math.abs((exported[key] as number) - expected) <= 1e-6;
      })
    ) {
      centered = {
        width: 1,
        color: [
          (border.color as Color).r,
          (border.color as Color).g,
          (border.color as Color).b,
          (border.color as Color).a,
        ],
        ...(centeredImageSize ? { imageSize: true as const } : {}),
        ...(centeredFill === 'transparent' ? { transparent: true as const } : {}),
      };
    }
  }
  const radii = Array.isArray(layer.radius)
    ? layer.radius
    : layer.radius !== undefined
      ? [layer.radius]
      : [pointCornerRadius(layer.points)];
  const clip =
    layer.hasClippingMask === true &&
    clipModes.includes(layer.clippingMaskMode) &&
    radii.length > 0 &&
    radii.length <= 4 &&
    radii.every((r) => isFiniteNumber(r) && r > 0 && r === radii[0])
      ? (radii[0] as number)
      : null;
  // The copy stays a copy; validSourceFrame above gated this captured frame.
  return outside || clip || centered
    ? { frame: { ...layer.layerOriginFrame } as SourceFrame, outside, centered, clip }
    : null;
};
