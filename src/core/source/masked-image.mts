import { colorCss } from '../style/css-values.mts';
import { isRectangle, type RectangleSource } from './rectangle.mts';
import {
  enabledSourceEffects as enabled,
  hasNoSourceEffects as no_source_effects,
  type SourceFrame,
  validSourceFrame,
} from './shape-facts.mts';

// A DDS clipping-mask shape with its clipped bitmap sibling is flattened into a
// merge_image background node. The mask's own border is not painted by Sketch;
// preserving it on the schema node would also make the default padding-box
// background origin shift and crop the photo. Record the source mask only when
// the group proves one upright mask and one same-frame bitmap export.
interface MaskedLayer extends RectangleSource {
  id?: unknown;
  parentID?: unknown;
  type?: unknown;
  hasClippingMask?: unknown;
  clippingMaskMode?: unknown;
  isVisible?: unknown;
  exportable?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  shouldBreakMaskChain?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  borderOptions?: { dashPattern?: unknown };
  layers?: unknown;
  fills?: unknown;
  borders?: unknown;
  shadow?: unknown;
  ddsImage?: { size?: { width?: unknown; height?: unknown } };
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
}
interface MaskedGroup extends MaskedLayer {
  layers?: MaskedLayer[];
  parentID?: unknown;
}
type Children = ReadonlyMap<unknown, MaskedLayer[]>;
export interface MaskedImageEvidence {
  maskId: unknown;
  frame: SourceFrame;
  border: { thickness: number; color: string };
  radii: [number, number, number, number];
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isFrame = (frame: SourceFrame | undefined): frame is SourceFrame => Boolean(validSourceFrame(frame));
const sameFrame = (a: SourceFrame, b: SourceFrame) => frameKeys.every((key) => Math.abs(a[key] - b[key]) <= 1e-6);
const legalRadii = (value: unknown): [number, number, number, number] | null => {
  const list = Array.isArray(value) ? value : value === undefined ? [] : [value];
  if (!list.length || list.length > 4 || !list.every((radius) => finite(radius) && radius >= 0)) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = list as number[];
  return [topLeft, topRight ?? topLeft, bottomRight ?? topLeft, bottomLeft ?? topRight ?? topLeft];
};
const imageMatches = (size: { width?: unknown; height?: unknown } | undefined, frame: SourceFrame) =>
  Boolean(
    size &&
      finite(size.width) &&
      finite(size.height) &&
      Math.abs(size.width - frame.width) <= 1 &&
      Math.abs(size.height - frame.height) <= 1
  );

export const compileMaskedImage = (
  group: MaskedGroup | null | undefined,
  childrenByParent: Children,
  idCounts: ReadonlyMap<unknown, number>
): MaskedImageEvidence | null => {
  const groupFrame = group?.layerOriginFrame;
  if (
    !group ||
    group.type !== 'layer-group' ||
    !group.id ||
    idCounts.get(group.id) !== 1 ||
    group.exportable === true ||
    !no_source_effects(group) ||
    !isFrame(groupFrame) ||
    (group.layers !== undefined && !Array.isArray(group.layers))
  )
    return null;
  const members = [...new Set([...(group.layers || []), ...(childrenByParent.get(group.id) || [])])];
  if (members.length !== 2) return null;
  const masks = members.filter((member) => member.type === 'shape' && member.hasClippingMask === true);
  const bitmaps = members.filter((member) => member.type === 'bitmap' && member.hasClippingMask !== true);
  if (masks.length !== 1 || bitmaps.length !== 1) return null;
  const mask = masks[0];
  const bitmap = bitmaps[0];
  if (members.indexOf(mask) > members.indexOf(bitmap)) return null;
  const frame = mask.layerOriginFrame;
  const exported = mask.ddsOriginFrame;
  const bitmapExport = bitmap.ddsOriginFrame;
  if (
    !mask.id ||
    idCounts.get(mask.id) !== 1 ||
    mask.exportable === true ||
    mask.isVisible === false ||
    (mask.clippingMaskMode !== undefined && mask.clippingMaskMode !== 0) ||
    mask.shouldBreakMaskChain ||
    mask.blur?.isEnabled ||
    !opacityValues.includes(mask.opacity) ||
    !blendValues.includes(mask.blendMode) ||
    mask.rotation ||
    mask.isFlippedHorizontal ||
    mask.isFlippedVertical ||
    (mask.borderOptions?.dashPattern !== undefined &&
      (!Array.isArray(mask.borderOptions.dashPattern) || mask.borderOptions.dashPattern.length)) ||
    (mask.layers !== undefined && (!Array.isArray(mask.layers) || mask.layers.length)) ||
    !isFrame(frame) ||
    !isFrame(exported) ||
    !sameFrame(frame, exported) ||
    !sameFrame(frame, groupFrame) ||
    !isRectangle(mask)
  )
    return null;
  const radii = legalRadii(mask.radius);
  if (!radii) return null;
  if (
    radii[0] + radii[1] > frame.width ||
    radii[3] + radii[2] > frame.width ||
    radii[0] + radii[3] > frame.height ||
    radii[1] + radii[2] > frame.height ||
    bitmap.hasClippingMask === true ||
    bitmap.isVisible === false ||
    !isFrame(bitmap.layerOriginFrame) ||
    !isFrame(bitmapExport) ||
    !sameFrame(frame, bitmapExport) ||
    !imageMatches(bitmap.ddsImage?.size, frame)
  )
    return null;
  const fills = enabled(mask.fills);
  const borders = enabled(mask.borders);
  if (
    fills.length !== 1 ||
    (fills[0].type !== 'color' && fills[0].type !== undefined) ||
    (fills[0].opacity !== undefined && fills[0].opacity !== 1) ||
    fills[0].color?.a !== 1 ||
    !colorCss(fills[0].color) ||
    enabled(mask.shadow).length !== 0 ||
    borders.length !== 1 ||
    borders[0].type !== 'color' ||
    !insidePositions.includes(borders[0].position) ||
    !finite(borders[0].thickness) ||
    borders[0].thickness <= 0 ||
    borders[0].thickness * 2 >= Math.min(frame.width, frame.height) ||
    (borders[0].opacity !== undefined && borders[0].opacity !== 1)
  )
    return null;
  const color = colorCss(borders[0].color, borders[0].opacity as number | undefined);
  if (!color) return null;
  return {
    maskId: mask.id,
    frame,
    border: { thickness: borders[0].thickness as number, color },
    radii,
  };
};
