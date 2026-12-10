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

interface DividerLayer extends RectangleSource, SourceEffectView {
  id?: unknown;
  parentID?: unknown;
  type?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  layers?: DividerLayer[];
  layerOriginFrame?: SourceFrame;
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
// Narrowing wrapper for the shared frame validator; runtime result is identical.
const isFrame = (box: SourceFrame | undefined): box is SourceFrame => Boolean(valid_page_box(box));

// A card plate and its missing hairlines must be explicit siblings in one
// neutral source group. Retain only compact ownership/geometry evidence.
export const createOmittedDividersResolver = ({ resolveVectorStyles }: DividerPorts) => {
  const compileOmittedDividers = (
    plate: DividerLayer,
    childrenByParent: Children,
    idCounts: ReadonlyMap<unknown, number>,
    nodes: readonly DividerLayer[]
  ): OmittedDividersEvidence | null => {
    if (
      !is_rectangle(plate) ||
      !no_source_effects(plate) ||
      plate.isFlippedHorizontal ||
      plate.isFlippedVertical ||
      !isFrame(plate.layerOriginFrame) ||
      plate.layerOriginFrame.height <= 2
    )
      return null;
    const fills = enabled(plate.fills);
    if (fills.length !== 1 || fills[0].type !== 'color' || color_css(fills[0].color, fills[0].opacity) !== whitePlate)
      return null;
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
      !group.layerOriginFrame ||
      frameKeys.some((key) => plate.layerOriginFrame?.[key] !== group.layerOriginFrame?.[key])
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
            (Array.isArray(line.radius) ? line.radius : [line.radius]).every((radius) => radius === 0))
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
    return { frame: plate.layerOriginFrame as SourceFrame, lines, owned };
  };
  return compileOmittedDividers;
};
