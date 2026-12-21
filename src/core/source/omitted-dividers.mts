import { colorCss as color_css } from '../style/css-values.mts';
import type { SourcePaint } from './paint-normalization.mts';
import { isRectangle as is_rectangle, type RectangleSource } from './rectangle.mts';
import {
  enabledSourceEffects as enabled,
  hasNoSourceEffects as no_source_effects,
  type SourceEffectView,
  type SourceFrame,
  validSourceFrame as valid_page_box,
} from './shape-facts.mts';

interface DividerVertex {
  point?: { x?: unknown; y?: unknown };
  hasCurveFrom?: unknown;
  hasCurveTo?: unknown;
  curveMode?: unknown;
  cornerRadius?: unknown;
}
interface DividerLayer extends RectangleSource, SourceEffectView {
  id?: unknown;
  parentID?: unknown;
  type?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  clippingMaskMode?: unknown;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  layers?: DividerLayer[];
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  fills?: SourcePaint[];
  shadow?: SourcePaint[];
}
export interface OmittedDividerLine {
  id: unknown;
  frame: SourceFrame;
  background: string;
}
export interface OmittedDividersEvidence {
  frame: SourceFrame;
  lines: OmittedDividerLine[];
  owned: Record<PropertyKey, SourceFrame | null>;
  image?: string;
}
export interface DividerPorts {
  resolveVectorStyles(
    value: string,
    index: Record<PropertyKey, DividerLayer>,
    style?: Record<string, unknown>
  ): Record<string, unknown> | null;
}
type Children = ReadonlyMap<unknown, DividerLayer[]>;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const whitePlate = 'rgba(255,255,255,1)';
const cornerTolerance = 0.01;
// Narrowing wrapper for the shared frame validator; runtime result is identical.
const isFrame = (box: SourceFrame | undefined): box is SourceFrame => Boolean(valid_page_box(box));
const nearCorner = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  (Math.abs(value) <= cornerTolerance || Math.abs(value - 1) <= cornerTolerance);
const opaqueSolidFill = (fills: readonly SourcePaint[]) =>
  fills.length === 1 &&
  fills[0].type === 'color' &&
  (fills[0].opacity === undefined || fills[0].opacity === 1) &&
  fills[0].color?.a === 1 &&
  color_css(fills[0].color, fills[0].opacity) !== null;
// A visible clipping-mask plate must still be a neutral, upright shape. Its own
// clipping flag is the only effect allowed here; children are clipped by it.
const clipPlateEffectsNeutral = (plate: DividerLayer) =>
  plate.type === 'shape' &&
  plate.hasClippingMask === true &&
  (plate.clippingMaskMode === undefined || plate.clippingMaskMode === 0) &&
  plate.shouldBreakMaskChain !== true &&
  plate.isVisible !== false &&
  !plate.rotation &&
  !plate.isFlippedHorizontal &&
  !plate.isFlippedVertical &&
  (plate.opacity === undefined || plate.opacity === 100) &&
  (plate.blendMode === undefined || plate.blendMode === 0) &&
  !plate.blur?.isEnabled &&
  !enabled(plate.borders).length &&
  !enabled(plate.shadow).length;
// Clipping-mask plates carry normalized four-point rectangles whose anchors may
// drift by a few thousandths from 0/1; require four distinct near-corner points
// and return the largest rounded-corner radius for corner-band checks.
const clipPlateRadius = (plate: DividerLayer): number | null => {
  if (
    !clipPlateEffectsNeutral(plate) ||
    plate.isClosed !== true ||
    (plate.booleanOperation !== undefined && plate.booleanOperation !== -1) ||
    !Array.isArray(plate.points) ||
    plate.points.length !== 4
  )
    return null;
  const corners = new Set<string>();
  let radius = 0;
  for (const vertex of plate.points as DividerVertex[]) {
    const x = vertex?.point?.x,
      y = vertex?.point?.y;
    if (
      !nearCorner(x) ||
      !nearCorner(y) ||
      vertex?.hasCurveFrom !== false ||
      vertex?.hasCurveTo !== false ||
      (vertex?.curveMode !== undefined && vertex.curveMode !== 1)
    )
      return null;
    const cornerRadius = vertex?.cornerRadius;
    if (
      cornerRadius !== undefined &&
      (typeof cornerRadius !== 'number' || !Number.isFinite(cornerRadius) || cornerRadius < 0)
    )
      return null;
    radius = Math.max(radius, cornerRadius || 0);
    corners.add(`${x <= 0.5 ? 0 : 1},${y <= 0.5 ? 0 : 1}`);
  }
  return corners.size === 4 ? radius : null;
};

// A card plate and its missing hairlines must be explicit siblings in one
// neutral source group. Retain only compact ownership/geometry evidence.
export const createOmittedDividersResolver = ({ resolveVectorStyles }: DividerPorts) => {
  const compileOmittedDividers = (
    plate: DividerLayer,
    childrenByParent: Children,
    idCounts: ReadonlyMap<unknown, number>,
    nodes: readonly DividerLayer[]
  ): OmittedDividersEvidence | null => {
    const isWhitePlate =
      is_rectangle(plate) && no_source_effects(plate) && !plate.isFlippedHorizontal && !plate.isFlippedVertical;
    const clipRadius = isWhitePlate ? null : clipPlateRadius(plate);
    if (!isWhitePlate && clipRadius === null) return null;
    if (!isFrame(plate.layerOriginFrame) || plate.layerOriginFrame.height <= 2) return null;
    const layerFrame = plate.layerOriginFrame;
    let frame = layerFrame;
    const fills = enabled(plate.fills);
    let image: string | undefined;
    if (isWhitePlate) {
      if (fills.length !== 1 || fills[0].type !== 'color' || color_css(fills[0].color, fills[0].opacity) !== whitePlate)
        return null;
    } else {
      if (!opaqueSolidFill(fills)) return null;
      const sourceImage = plate.ddsImage;
      const imageUrl = sourceImage?.imageUrl;
      const size = sourceImage?.size;
      const visibleFrame = plate.ddsOriginFrame;
      if (
        typeof imageUrl !== 'string' ||
        !imageUrl ||
        typeof size?.width !== 'number' ||
        !Number.isFinite(size.width) ||
        typeof size?.height !== 'number' ||
        !Number.isFinite(size.height) ||
        !isFrame(visibleFrame) ||
        Math.abs(size.width - visibleFrame.width) > 1 ||
        Math.abs(size.height - visibleFrame.height) > 1 ||
        visibleFrame.x < layerFrame.x - 0.5 ||
        visibleFrame.y < layerFrame.y - 0.5 ||
        visibleFrame.x + visibleFrame.width > layerFrame.x + layerFrame.width + 0.5 ||
        visibleFrame.y + visibleFrame.height > layerFrame.y + layerFrame.height + 0.5
      )
        return null;
      frame = visibleFrame;
      image = imageUrl;
    }
    // The guard reads the optional id first; the group reads below are only
    // reached when that id matched exactly one counted layer.
    const group = nodes.find((candidate) => candidate.id === plate.parentID) as DividerLayer;
    if (
      idCounts.get(group?.id) !== 1 ||
      group.type !== 'layer-group' ||
      !no_source_effects(group) ||
      group.isFlippedHorizontal ||
      group.isFlippedVertical ||
      enabled(group.fills).length ||
      (group.layers !== undefined && !Array.isArray(group.layers)) ||
      !isFrame(group.layerOriginFrame) ||
      frameKeys.some((key) => layerFrame[key] !== group.layerOriginFrame?.[key])
    )
      return null;
    const members = [...new Set([...(group.layers || []), ...(childrenByParent.get(group.id) || [])])];
    const lines = members
      .filter(
        (line) =>
          line !== plate &&
          idCounts.get(line.id) === 1 &&
          is_rectangle(line) &&
          no_source_effects(line) &&
          !line.isFlippedHorizontal &&
          !line.isFlippedVertical &&
          isFrame(line.layerOriginFrame) &&
          line.layerOriginFrame.height <= 1 &&
          line.layerOriginFrame.width >= 32 &&
          !enabled(line.shadow).length &&
          (line.radius === undefined ||
            (Array.isArray(line.radius) ? line.radius : [line.radius]).every((radius) => radius === 0)) &&
          (clipRadius === null ||
            (line.layerOriginFrame.x >= frame.x &&
              line.layerOriginFrame.x + line.layerOriginFrame.width <= frame.x + frame.width &&
              line.layerOriginFrame.y >= frame.y &&
              line.layerOriginFrame.y + line.layerOriginFrame.height <= frame.y + frame.height &&
              ((line.layerOriginFrame.x >= frame.x + clipRadius &&
                line.layerOriginFrame.x + line.layerOriginFrame.width <= frame.x + frame.width - clipRadius) ||
                (line.layerOriginFrame.y >= frame.y + clipRadius &&
                  line.layerOriginFrame.y + line.layerOriginFrame.height <= frame.y + frame.height - clipRadius))))
      )
      .map((line) => {
        const paint = resolveVectorStyles('url("source-divider")', { 'source-divider': line });
        return paint &&
          Object.keys(paint).every((key) => key === 'background' || key === 'borderRadius') &&
          /^rgba\(/.test(paint.background as string)
          ? { id: line.id, frame: line.layerOriginFrame as SourceFrame, background: paint.background as string }
          : null;
      })
      .filter((line): line is OmittedDividerLine => Boolean(line));
    if (!lines.length) return null;
    const owned: Record<PropertyKey, SourceFrame | null> = {};
    const visit = (layer: DividerLayer): boolean => {
      if (
        !layer.id ||
        Object.hasOwn(owned, layer.id as PropertyKey) ||
        idCounts.get(layer.id) !== 1 ||
        (layer.layers !== undefined && !Array.isArray(layer.layers))
      )
        return false;
      owned[layer.id as PropertyKey] = layer.layerOriginFrame || null;
      return [...new Set([...(layer.layers || []), ...(childrenByParent.get(layer.id) || [])])].every(visit);
    };
    if (!members.every(visit)) return null;
    // The frame was proven above; later reads keep the original property access.
    return image ? { frame, lines, owned, image } : { frame, lines, owned };
  };
  return compileOmittedDividers;
};
