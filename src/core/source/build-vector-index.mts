import { isFiniteNumber as finite } from '../style/css-values.mts';
import type { Frame, VectorChildren, VectorLayer } from './adapters/vector-document.mts';
import { adaptVectorDocument } from './adapters/vector-document.mts';
import { compileAdjustedMaps } from './adjusted-map.mts';
import type { compileInlineBox, compileSourceBox } from './box-evidence.mts';
import { compileCenteredTextOverflows } from './centered-text-overflow.mts';
import type { compileClippedCardRow } from './clipped-card-row.mts';
import { compileClippedGroupExports } from './clipped-group-export.mts';
import type { ClippedPeerEvidence } from './clipped-peer.mts';
import { compilePsDashedBorders } from './dashed-border.mts';
import type { compilePaddedImage } from './dds/padded-image.mts';
import type { compileExportedSlice, compileUnpaintedSource } from './export-evidence.mts';
import type { compileExportedArtwork, compileExportedMaskGroup } from './export-groups.mts';
import type { compileFlippedRadius } from './flipped-radius.mts';
import {
  collectGroupOpacityFacts,
  GROUP_OPACITY_FACTS,
  GROUP_OPACITY_TEXT_FACTS,
  type GroupOpacityFacts,
} from './group-opacity.mts';
import { compileIconSvg } from './icon-svg.mts';
import { compileInlineTextGaps } from './inline-gap.mts';
import { compileInnerGlow } from './inner-glow.mts';
import type { LabelLayerEvidence } from './label-layer.mts';
import type { RawLayerIndex } from './layer-index.mts';
import { compileLoopItemLayouts } from './loop-item-layout.mts';
import { compileLoopRow } from './loop-row.mts';
import { compileMaskedImage } from './masked-image.mts';
import type { createOmittedDividersResolver } from './omitted-dividers.mts';
import { compileOmittedLine } from './omitted-line.mts';
import type { compilePageBand } from './page-band.mts';
import { indexCanonicalPsBoard } from './ps/canonical-board.mts';
import type { compilePsInnerGlowSvg } from './ps/inner-glow-svg.mts';
import type {
  compileFrameEffect,
  compileTextEffects,
  FrameEffectFactRecord,
  normalizeSourceText,
  TextEffectFactRecord,
} from './ps/layer-effects.mts';
import type { compileNotchCard } from './ps/notch-card.mts';
import type { compilePlacedImage } from './ps/placed-image.mts';
import type { compilePsShapeGroupSvg, compilePsShapeLayerPaint } from './ps/shape-group-svg.mts';
import type { compilePsGradientStroke, compilePsPointText } from './ps/text-and-stroke.mts';
import type { compileRoundedShape } from './rounded-shape.mts';
import type { validSourceFrame } from './shape-facts.mts';
import type { compileSourceBackground } from './source-background.mts';
import { compileSourceShadow } from './source-shadow.mts';
import { compileSvgSliceFrames } from './svg-slice-frame.mts';
import type { compileThinLine } from './thin-line.mts';
import { CENTERED_BOXES, type CenteredBoxes, claimVectorAliases, VECTOR_CONFLICTS } from './vector-aliases.mts';
import type { createPaintGroupAnalyzers } from './vector-groups.mts';
import type {
  CoveredTextEvidence,
  TextRotationEvidence,
  VectorFactIndex,
  VectorIndex as VectorIndexFacts,
} from './vector-index.mts';
import { type createMergeGroupAnalyzers, resolveMergedRectangles } from './vector-merge-groups.mts';
import { compileWrapperShadow } from './wrapper-shadow.mts';

type VectorIndex = VectorIndexFacts &
  GroupOpacityFacts & {
    [VECTOR_CONFLICTS]?: Map<string, unknown[]>;
    [CENTERED_BOXES]?: CenteredBoxes;
  };
type Children = VectorChildren;
type Counts = RawLayerIndex['idCounts'];
// Wire record for a full-size bitmap leaf proof. The producer stores this object
// by reference; consumers read it through the same type (type-only import).
export interface BitmapLeafEvidence {
  frame: Frame;
  image: unknown;
  cropped?: true;
}
// Wire record for a proven leading artboard band. `node` stays the producer's
// canonical copy (or null when the band proof failed); height/layerIds are read
// by the placement rule without re-deriving them.
export interface PageBandEvidence {
  frame: Frame;
  candidates: {
    node: ReturnType<typeof compilePageBand>;
    height: number;
    layerIds: unknown[];
  }[];
}
type PaintAnalyzers = ReturnType<typeof createPaintGroupAnalyzers>;
type MergeAnalyzers = ReturnType<typeof createMergeGroupAnalyzers>;
// Group replacements are not raw layers: they need not retain flat PS fields.
type PaintCandidate =
  | VectorLayer
  | NonNullable<ReturnType<PaintAnalyzers[keyof PaintAnalyzers]>>
  | NonNullable<ReturnType<MergeAnalyzers['resolveLayerPaintGroup']>>;
// Runtime contract for composition and persisted test callers: every port must exist. The list
// is kept in sync with the interface by the type assertions below (compile-time).
export const VECTOR_ANALYZER_KEYS = [
  'compile_clipped_card_row',
  'compile_clipped_peer',
  'compile_source_box',
  'compile_label_layer',
  'compile_inline_box',
  'valid_page_box',
  'compile_padded_image',
  'compile_flipped_radius',
  'compile_omitted_dividers',
  'compile_text_effects',
  'source_text',
  'compile_frame_effect',
  'compile_ps_gradient_stroke',
  'compile_ps_shape_group_svg',
  'compile_ps_shape_layer_paint',
  'compile_ps_inner_glow_svg',
  'compile_notch_card',
  'compile_placed_image',
  'compile_exported_slice',
  'compile_unpainted_source',
  'compile_rounded_shape',
  'compile_thin_line',
  'compile_exported_mask_group',
  'compile_exported_artwork',
  'resolve_responsive_panel',
  'resolve_merged_group',
  'resolve_mask_siblings',
  'resolve_transparent_menu',
  'resolve_mask_paint',
  'resolve_merged_plate',
  'resolve_gradient_card_group',
  'resolve_transparent_group',
  'resolve_side_bar_group',
  'resolve_painted_icon_group',
  'resolve_icon_background_group',
  'resolve_status_label_group',
  'resolve_glow_capsule_group',
  'resolve_gradient_glow_group',
  'resolve_edge_line_group',
  'resolve_rectangle_group',
  'resolve_circle_group',
  'resolve_simple_group',
  'resolve_layer_paint_group',
  'url_keys',
  'same_vector',
  'compile_ps_point_text',
  'compile_source_background',
  'compile_page_band',
] as const;
export interface VectorAnalyzers {
  // Function properties deliberately use strict parameter variance. The selected
  // producers are checked directly by the TS contract tests, not via JS declarations.
  compile_clipped_card_row: (
    node: VectorLayer,
    nodes: VectorLayer[],
    children: Children,
    counts: Counts
  ) => ReturnType<typeof compileClippedCardRow>;
  compile_clipped_peer: (node: VectorLayer, counts: Counts) => ClippedPeerEvidence | null;
  compile_source_box: (node: VectorLayer) => ReturnType<typeof compileSourceBox>;
  compile_label_layer: (node: VectorLayer, nodes: VectorLayer[]) => LabelLayerEvidence | null;
  compile_inline_box: (node: VectorLayer, nodes: VectorLayer[], counts: Counts) => ReturnType<typeof compileInlineBox>;
  valid_page_box: typeof validSourceFrame;
  compile_padded_image: (node: VectorLayer) => ReturnType<typeof compilePaddedImage>;
  compile_flipped_radius: (node: VectorLayer) => ReturnType<typeof compileFlippedRadius>;
  compile_omitted_dividers: (
    node: VectorLayer,
    children: Children,
    counts: Counts,
    nodes: VectorLayer[]
  ) => ReturnType<ReturnType<typeof createOmittedDividersResolver>>;
  compile_text_effects: typeof compileTextEffects;
  source_text: typeof normalizeSourceText;
  compile_frame_effect: typeof compileFrameEffect;
  compile_ps_gradient_stroke: (node: VectorLayer) => ReturnType<typeof compilePsGradientStroke>;
  compile_ps_shape_group_svg: (node: VectorLayer) => ReturnType<typeof compilePsShapeGroupSvg>;
  compile_ps_shape_layer_paint: (node: VectorLayer) => ReturnType<typeof compilePsShapeLayerPaint>;
  compile_ps_inner_glow_svg: (node: VectorLayer) => ReturnType<typeof compilePsInnerGlowSvg>;
  compile_notch_card: (node: VectorLayer) => ReturnType<typeof compileNotchCard>;
  compile_placed_image: (node: VectorLayer) => ReturnType<typeof compilePlacedImage>;
  compile_exported_slice: (
    node: VectorLayer,
    children: Children,
    counts: Counts
  ) => ReturnType<typeof compileExportedSlice>;
  compile_unpainted_source: (
    node: VectorLayer,
    children: Children,
    nodes: VectorLayer[]
  ) => ReturnType<typeof compileUnpaintedSource>;
  compile_rounded_shape: (
    node: VectorLayer,
    children: Children,
    artboard?: Frame | null
  ) => ReturnType<typeof compileRoundedShape>;
  compile_thin_line: (node: VectorLayer, children: Children, counts: Counts) => ReturnType<typeof compileThinLine>;
  compile_exported_mask_group: (node: VectorLayer, children: Children) => ReturnType<typeof compileExportedMaskGroup>;
  compile_exported_artwork: (
    node: VectorLayer,
    children: Children,
    counts: Counts
  ) => ReturnType<typeof compileExportedArtwork>;
  // Merge facts and layer replacements retain their distinct producer models.
  resolve_responsive_panel: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<MergeAnalyzers['resolveResponsivePanel']>;
  resolve_merged_group: (node: VectorLayer, children: Children) => ReturnType<MergeAnalyzers['resolveMergedGroup']>;
  resolve_mask_siblings: (node: VectorLayer, children: Children) => ReturnType<MergeAnalyzers['resolveMaskSiblings']>;
  resolve_transparent_menu: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<MergeAnalyzers['resolveTransparentMenu']>;
  resolve_mask_paint: (node: VectorLayer, children: Children) => ReturnType<MergeAnalyzers['resolveMaskPaint']>;
  resolve_merged_plate: (
    node: VectorLayer,
    nodes: VectorLayer[],
    children: Children,
    counts: Counts
  ) => ReturnType<MergeAnalyzers['resolveMergedPlate']>;
  resolve_gradient_card_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolveGradientCardGroup']>;
  resolve_transparent_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolveTransparentGroup']>;
  resolve_side_bar_group: (node: VectorLayer, children: Children) => ReturnType<PaintAnalyzers['resolveSideBarGroup']>;
  resolve_painted_icon_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolvePaintedIconGroup']>;
  resolve_icon_background_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolveIconBackgroundGroup']>;
  resolve_status_label_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolveStatusLabelGroup']>;
  resolve_glow_capsule_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolveGlowCapsuleGroup']>;
  resolve_gradient_glow_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolveGradientGlowGroup']>;
  resolve_edge_line_group: (
    node: VectorLayer,
    children: Children,
    counts: Counts,
    facts: RawLayerIndex
  ) => ReturnType<PaintAnalyzers['resolveEdgeLineGroup']>;
  resolve_rectangle_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<PaintAnalyzers['resolveRectangleGroup']>;
  resolve_circle_group: (node: VectorLayer, children: Children) => ReturnType<PaintAnalyzers['resolveCircleGroup']>;
  resolve_simple_group: (
    node: VectorLayer,
    children: Children,
    counts: Counts
  ) => ReturnType<PaintAnalyzers['resolveSimpleGroup']>;
  resolve_layer_paint_group: (
    node: VectorLayer,
    children: Children
  ) => ReturnType<MergeAnalyzers['resolveLayerPaintGroup']>;
  url_keys: (value: unknown) => string[];
  same_vector: (previous: unknown, layer: PaintCandidate) => boolean;
  compile_ps_point_text: (node: VectorLayer) => ReturnType<typeof compilePsPointText>;
  compile_source_background: (
    node: VectorLayer,
    nodes: VectorLayer[],
    children: Children,
    counts: Counts
  ) => ReturnType<typeof compileSourceBackground>;
  compile_page_band: (
    node: VectorLayer,
    frame: Frame,
    children: Children,
    seen: Set<unknown>
  ) => ReturnType<typeof compilePageBand>;
}
const pageEdges = ['x', 'y', 'width'] as const;

// Every caller must provide every port; a typo would otherwise surface only
// when that rule is first reached (or never). Fail fast with the missing key name.
type MissingAnalyzerKeys = Exclude<keyof VectorAnalyzers, (typeof VECTOR_ANALYZER_KEYS)[number]>;
type ExtraAnalyzerKeys = Exclude<(typeof VECTOR_ANALYZER_KEYS)[number], keyof VectorAnalyzers>;
const assertAnalyzerKeys: MissingAnalyzerKeys extends never ? true : never = true;
const assertNoExtraAnalyzerKeys: ExtraAnalyzerKeys extends never ? true : never = true;
void assertAnalyzerKeys;
void assertNoExtraAnalyzerKeys;

// Only a pure rotation with uniform scale is represented. Translation, shear,
// non-uniform scale and ambiguous source text stay unconverted. The source
// x-axis is (xx, xy); CSS rotation uses screen-down coordinates, so the visual
// angle is atan2(xy, xx).
interface RotationTextInfo {
  text?: unknown;
  size?: unknown;
  _orgTransform?: Record<string, unknown>;
  textShape?: {
    length: number;
    [index: number]: { char?: unknown; orientation?: unknown; transform?: Record<string, unknown> };
  };
  textStyleRange?: {
    length: number;
    [index: number]: { textStyle?: { size?: unknown; impliedFontSize?: unknown } };
  };
}
interface DdsRotationTextFont {
  content?: unknown;
  size?: unknown;
  line?: unknown;
}
const shapeTransformKeys = ['xx', 'xy', 'yx', 'yy', 'tx', 'ty'] as const;
const isIdentityShapeTransform = (value: Record<string, unknown> | undefined): boolean => {
  if (!value) return false;
  return shapeTransformKeys.every((key) => value[key] === (key === 'xx' || key === 'yy' ? 1 : 0));
};

// Only a pure rotation of one horizontal point-text run is represented, and its
// uniform scale must already be reflected in the effective font size (the run's
// local size times scale equals the implied size). Translation, shear,
// non-uniform scale, vertical/paragraph shapes, ambiguous source text and
// unproven scaling stay unconverted. The source x-axis is (xx, xy); CSS
// rotation uses screen-down coordinates, so the visual angle is atan2(xy, xx).
const containsFrame = (outer: VectorLayer, inner: VectorLayer): boolean =>
  outer.left <= inner.left &&
  outer.top <= inner.top &&
  outer.left + outer.width >= inner.left + inner.width &&
  outer.top + outer.height >= inner.top + inner.height;

const sameFrame = (left: VectorLayer, right: VectorLayer): boolean =>
  Math.abs(left.left - right.left) <= 0.5 &&
  Math.abs(left.top - right.top) <= 0.5 &&
  Math.abs(left.width - right.width) <= 0.5 &&
  Math.abs(left.height - right.height) <= 0.5;

// PS image exports carry ddsImages (plural) and SVG slice assets separately from
// the Sketch image fields. Only the two verification candidates are aliased so
// the background pass can find them; the conversion still consumes typed facts.
const psImageUrls = (layer: unknown): string[] => {
  const candidate = layer as {
    type?: unknown;
    isSlice?: unknown;
    images?: { svg?: unknown } | null;
    ddsImages?: { orgUrl?: unknown } | null;
  };
  const dds = candidate.ddsImages?.orgUrl;
  if (candidate.type === 'backgroundLayer') return typeof dds === 'string' ? [dds] : [];
  const svg = candidate.images?.svg;
  return candidate.type === 'layerSection' &&
    candidate.isSlice === true &&
    typeof svg === 'string' &&
    typeof dds === 'string'
    ? [dds, svg]
    : [];
};

// Text painted before a later group whose clipped/exported mask covers it is
// hidden by the source paint order. The group must be a later sibling and own
// a visible clipping-mask child with a source image.
const compileCoveredText = (
  text: VectorLayer,
  position: number,
  nodes: VectorLayer[],
  children: Children,
  index: VectorFactIndex<'export' | 'slice'>
): CoveredTextEvidence | null => {
  if (
    text.type !== 'text' ||
    text.visible === false ||
    text.isVisible === false ||
    ![text.left, text.top, text.width, text.height].every(finite) ||
    text.width <= 0 ||
    text.height <= 0
  )
    return null;
  for (let cursor = position + 1; cursor < nodes.length; cursor += 1) {
    const group = nodes[cursor];
    if (
      group.type !== 'layer-group' ||
      group.visible === false ||
      group.isVisible === false ||
      group.parentID !== text.parentID ||
      ![group.left, group.top, group.width, group.height].every(finite) ||
      (group.opacity !== undefined && Number(group.opacity) !== 100) ||
      !containsFrame(group, text)
    )
      continue;
    const mask = (children.get(group.id) || []).find(
      (child) =>
        child.hasClippingMask === true &&
        child.ddsImage !== undefined &&
        child.visible !== false &&
        child.isVisible !== false &&
        [child.left, child.top, child.width, child.height].every(finite) &&
        sameFrame(child, group) &&
        containsFrame(child, text)
    );
    if (!mask || typeof group.id !== 'string' || typeof mask.id !== 'string') continue;
    // The cover must be a painted, full direct export of this same group, tied to
    // the mask slice by the same image. A bare ddsImage on a mask does not prove
    // that any cover is rendered above the text. Alpha is not decoded here, so
    // the export producer's full-frame/opacity/blend gate is the opacity proof.
    const exported = index[`export:${group.id}`];
    const slice = index[`slice:${mask.id}`];
    if (
      !exported ||
      exported.direct !== true ||
      exported.exportLayerId !== group.id ||
      !slice ||
      slice.exportLayerId !== group.id ||
      slice.image !== exported.image
    )
      continue;
    return { groupId: group.id };
  }
  return null;
};

const compileTextRotation = (layer: VectorLayer): TextRotationEvidence | null => {
  const info = layer.textInfo as RotationTextInfo | undefined;
  const transform = info?._orgTransform;
  if (
    layer.type !== 'textLayer' ||
    layer.visible === false ||
    layer.isVisible === false ||
    layer.clipped === true ||
    !finite(layer.left) ||
    !finite(layer.top) ||
    !finite(layer.width) ||
    !finite(layer.height) ||
    layer.width <= 0 ||
    layer.height <= 0 ||
    typeof info?.text !== 'string' ||
    !info.text ||
    !transform ||
    !['xx', 'xy', 'yx', 'yy', 'tx', 'ty'].every((key) => finite(transform[key]))
  )
    return null;
  const xx = transform.xx as number,
    xy = transform.xy as number,
    yx = transform.yx as number,
    yy = transform.yy as number,
    tx = transform.tx as number,
    ty = transform.ty as number;
  if (tx !== 0 || ty !== 0 || !(xx > 0) || Math.abs(xx - yy) > 1e-6 || Math.abs(xy + yx) > 1e-6 || Math.abs(xy) < 1e-6)
    return null;
  const scale = Math.hypot(xx, xy);
  if (!finite(scale) || scale <= 0) return null;
  const angle = Math.round(((Math.atan2(xy, xx) * 180) / Math.PI) * 1e6) / 1e6;
  if (!finite(angle) || Math.abs(angle) < 0.01) return null;
  const shape = info?.textShape?.length === 1 ? info.textShape[0] : undefined;
  if (
    !shape ||
    shape.char !== 'paint' ||
    shape.orientation !== 'horizontal' ||
    !isIdentityShapeTransform(shape.transform)
  )
    return null;
  const size = info?.size;
  const runs = info?.textStyleRange;
  const runCount = runs?.length ?? 0;
  if (!finite(size) || size <= 0 || runCount === 0) return null;
  for (let index = 0; index < runCount; index += 1) {
    const run = runs?.[index]?.textStyle;
    const runSize = run?.size;
    const implied = run?.impliedFontSize;
    if (!finite(runSize) || runSize <= 0 || !finite(implied) || implied !== size) return null;
    if (Math.abs(runSize * scale - implied) > 0.5) return null;
  }
  return {
    angle,
    scale: Math.round(scale * 1e6) / 1e6,
    width: layer.width,
    height: layer.height,
    text: info.text,
  };
};

// DDS text layers store the visual rotation as a degree value (positive is
// counter-clockwise in the exported screen frame), and export both the
// unrotated line box and its rotated axis-aligned bounding box. Prove that the
// AABB is exactly the unrotated box rotated around their shared centre; then
// CSS can center the single line in the AABB and apply rotate(-rotation).
const compileDdsTextRotation = (layer: VectorLayer): TextRotationEvidence | null => {
  if (
    layer.type !== 'text' ||
    layer.visible === false ||
    layer.isVisible === false ||
    layer.clipped === true ||
    layer.isFlippedHorizontal === true ||
    layer.isFlippedVertical === true ||
    layer.hasClippingMask === true ||
    layer.textBehaviour !== 0
  )
    return null;
  const rotation = layer.rotation;
  const frame = layer.layerOriginFrame;
  const unrotated = layer.ddsOriginFrame;
  const font = layer.font as DdsRotationTextFont | undefined;
  if (
    !finite(rotation) ||
    Math.abs(rotation) < 0.01 ||
    !frame ||
    !unrotated ||
    ![frame.x, frame.y, frame.width, frame.height, unrotated.x, unrotated.y, unrotated.width, unrotated.height].every(
      finite
    ) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    unrotated.width <= 0 ||
    unrotated.height <= 0 ||
    !finite(layer.left) ||
    !finite(layer.top) ||
    !finite(layer.width) ||
    !finite(layer.height) ||
    Math.abs(layer.left - frame.x) > 0.01 ||
    Math.abs(layer.top - frame.y) > 0.01 ||
    Math.abs(layer.width - frame.width) > 0.01 ||
    Math.abs(layer.height - frame.height) > 0.01 ||
    !font ||
    typeof font.content !== 'string' ||
    !font.content ||
    /[\r\n]/.test(font.content) ||
    !finite(font.size) ||
    font.size <= 0 ||
    !finite(font.line) ||
    font.line <= 0 ||
    Math.abs(font.line - unrotated.height) > 0.01
  )
    return null;
  let angle = ((((-rotation + 180) % 360) + 360) % 360) - 180;
  angle = Math.round(angle * 1e6) / 1e6;
  if (!finite(angle) || Math.abs(angle) < 0.01) return null;
  const radians = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  if (
    Math.abs(frame.width - (unrotated.width * cos + unrotated.height * sin)) > 0.01 ||
    Math.abs(frame.height - (unrotated.width * sin + unrotated.height * cos)) > 0.01 ||
    Math.abs(frame.x + frame.width / 2 - (unrotated.x + unrotated.width / 2)) > 0.01 ||
    Math.abs(frame.y + frame.height / 2 - (unrotated.y + unrotated.height / 2)) > 0.01
  )
    return null;
  return {
    angle,
    scale: 1,
    width: frame.width,
    height: frame.height,
    text: font.content,
  };
};

// Only identical, safely convertible exports may share an alias.
export const buildVectorIndex = (value: unknown, analyzers: VectorAnalyzers) => {
  for (const key of VECTOR_ANALYZER_KEYS) {
    if (typeof analyzers[key] !== 'function') {
      throw new TypeError(`vector index analyzer missing: ${key}`);
    }
  }
  const index: VectorIndex = Object.create(null);
  const {
    compile_clipped_card_row,
    compile_clipped_peer,
    compile_source_box,
    compile_label_layer,
    compile_inline_box,
    valid_page_box,
    compile_padded_image,
    compile_flipped_radius,
    compile_omitted_dividers,
    compile_text_effects,
    source_text,
    compile_frame_effect,
    compile_ps_gradient_stroke,
    compile_ps_shape_group_svg,
    compile_ps_shape_layer_paint,
    compile_ps_inner_glow_svg,
    compile_notch_card,
    compile_placed_image,
    compile_exported_slice,
    compile_unpainted_source,
    compile_rounded_shape,
    compile_thin_line,
    compile_exported_mask_group,
    compile_exported_artwork,
    resolve_responsive_panel,
    resolve_merged_group,
    resolve_mask_siblings,
    resolve_transparent_menu,
    resolve_mask_paint,
    resolve_merged_plate,
    resolve_gradient_card_group,
    resolve_transparent_group,
    resolve_side_bar_group,
    resolve_painted_icon_group,
    resolve_icon_background_group,
    resolve_status_label_group,
    resolve_glow_capsule_group,
    resolve_gradient_glow_group,
    resolve_edge_line_group,
    resolve_rectangle_group,
    resolve_circle_group,
    resolve_simple_group,
    resolve_layer_paint_group,
    url_keys,
    same_vector,
    compile_ps_point_text,
    compile_source_background,
    compile_page_band,
  } = analyzers;
  const conflicts = new Map<string, unknown[]>();
  const { document, rawIndex: sourceIndex, nodes, childrenByParent, counts: idCounts } = adaptVectorDocument(value);
  const rootNode = nodes[0];
  const artboard: Frame | null =
    rootNode && !rootNode.parentID
      ? (() => {
          const candidate = {
            x: rootNode.left,
            y: rootNode.top,
            width: rootNode.width,
            height: rootNode.height,
          };
          return valid_page_box(candidate) ? (candidate as Frame) : null;
        })()
      : null;
  for (const source of compileSvgSliceFrames(document)) {
    index[`svgSliceFrame:${source.layerId}` as const] = source.evidence;
  }
  for (const source of compileAdjustedMaps(document)) {
    index[`adjustedMap:${source.layerId}` as const] = source.evidence;
  }
  for (const source of compileClippedGroupExports(document)) {
    index[`clippedGroupExport:${source.layerId}` as const] = source.evidence;
  }
  for (const source of compileCenteredTextOverflows(document)) {
    index[`centeredTextOverflow:${source.layerId}` as const] = source.evidence;
  }
  for (const source of compilePsDashedBorders(document)) {
    index[`dashedBorder:${source.layerId}` as const] = source.evidence;
  }
  for (const source of compileInlineTextGaps(nodes, childrenByParent, idCounts)) {
    index[`inlineGap:${source.layerId}` as const] = source.evidence;
  }
  const { opacity: groupOpacity, text: groupOpacityText } = collectGroupOpacityFacts(value);
  const textEffectLayers: TextEffectFactRecord[] = [];
  const frameEffectLayers: FrameEffectFactRecord[] = [];
  const visit = (node: VectorLayer) => {
    let centeredKey: `box:${string}` | undefined;
    // PS flat info aliases repeat the same slice layer; publish only identical
    // image-frame proofs and tombstone a conflicting copy.
    if (node.type === 'layerSection' && node.id !== undefined && node.id !== null) {
      const sliceImage = compile_padded_image(node);
      if (sliceImage) {
        const key = `image:${node.id}` as const;
        if (!Object.hasOwn(index, key)) index[key] = sliceImage;
        else if (index[key] && JSON.stringify(index[key]) !== JSON.stringify(sliceImage)) index[key] = null;
      }
    }
    if (node.id && idCounts.get(node.id) === 1) {
      const crop = compile_clipped_card_row(node, nodes, childrenByParent, idCounts);
      if (crop) index[`crop:${node.id}`] = crop;
      const box = compile_source_box(node);
      if (box) {
        const key = `box:${node.id}` as const;
        index[key] = box;
        if (box.centered) centeredKey = key;
      }
      const inline = compile_inline_box(node, nodes, idCounts);
      if (inline) index[`inline:${node.id}`] = inline;
      if (
        node.type === 'bitmap' &&
        Array.isArray(node.layers) &&
        !node.layers.length &&
        !childrenByParent.get(node.id)?.length &&
        valid_page_box(node.ddsOriginFrame) &&
        node.ddsImage?.imageUrl &&
        // biome-ignore lint/style/noNonNullAssertion: preserve direct getter rereads after the truthy frame gate
        node.ddsImage.size?.width === node.ddsOriginFrame!.width &&
        // biome-ignore lint/style/noNonNullAssertion: preserve direct getter rereads after the truthy frame gate
        node.ddsImage.size?.height === node.ddsOriginFrame!.height
      ) {
        const frame = node.ddsOriginFrame as Frame;
        const image = node.ddsImage.imageUrl;
        const sourceFrame = node.layerOriginFrame;
        const leaf: BitmapLeafEvidence = {
          frame,
          image,
          ...(valid_page_box(sourceFrame) &&
          !(
            Math.abs(sourceFrame.x - frame.x) <= 1e-6 &&
            Math.abs(sourceFrame.y - frame.y) <= 1e-6 &&
            Math.abs(sourceFrame.width - frame.width) <= 1e-6 &&
            Math.abs(sourceFrame.height - frame.height) <= 1e-6
          )
            ? { cropped: true as const }
            : {}),
        };
        index[`bitmapLeaf:${node.id}`] = leaf;
      }
      const imageFrame = node.type === 'layerSection' ? null : compile_padded_image(node);
      if (imageFrame) index[`image:${node.id}`] = imageFrame;
      const innerGlow = compileInnerGlow(node);
      if (innerGlow) index[`innerGlow:${node.id}`] = innerGlow;
      const radius = node.type === 'shapeLayer' ? null : compile_flipped_radius(node);
      if (radius) index[`radius:${node.id}`] = radius;
      const loopRow = compileLoopRow(node, nodes, childrenByParent, idCounts);
      if (loopRow) index[`loopRow:${node.id}`] = loopRow;
      for (const itemLayout of compileLoopItemLayouts(node, childrenByParent, idCounts)) {
        for (const key of itemLayout.keys) {
          const slot = `loopItem:${key}` as const;
          if (!Object.hasOwn(index, slot)) index[slot] = itemLayout.evidence;
        }
      }
      const dividers = compile_omitted_dividers(node, childrenByParent, idCounts, nodes);
      if (dividers) index[`dividers:${node.id}`] = dividers;
      const omittedLine = compileOmittedLine(node, childrenByParent, idCounts);
      if (omittedLine) index[`omittedLine:${node.id}`] = omittedLine;
      const maskedImage = compileMaskedImage(node, childrenByParent, idCounts);
      if (maskedImage) index[`maskedImage:${maskedImage.maskId}`] = maskedImage;
      const sourceShadow = compileSourceShadow(node, idCounts);
      if (sourceShadow) index[`sourceShadow:${node.id}`] = sourceShadow;
      const iconSvg = compileIconSvg(node, childrenByParent);
      if (iconSvg) {
        const key = `iconSvg:${node.id}` as const;
        if (!Object.hasOwn(index, key)) index[key] = iconSvg;
        else if (index[key] && index[key].signature !== iconSvg.signature) index[key] = null;
      }
      const wrapperShadow = compileWrapperShadow(node, childrenByParent, idCounts);
      if (wrapperShadow) {
        const key = `wrapperShadow:${wrapperShadow.terminalId}` as const;
        index[key] = Object.hasOwn(index, key) ? null : wrapperShadow;
      }
    }
    // The mask's own id stays unique even when its PS group repeats as an alias;
    // publish only identical copies and tombstone a conflicting peer.
    const clippedPeer = compile_clipped_peer(node, idCounts);
    if (clippedPeer) {
      const key = `clippedPeer:${clippedPeer.maskId}` as const;
      const existing = index[key];
      if (existing === undefined) index[key] = clippedPeer;
      else if (
        existing &&
        (existing.image !== clippedPeer.image ||
          existing.frame.x !== clippedPeer.frame.x ||
          existing.frame.y !== clippedPeer.frame.y ||
          existing.frame.width !== clippedPeer.frame.width ||
          existing.frame.height !== clippedPeer.frame.height)
      )
        index[key] = null;
    }
    const labelLayer = compile_label_layer(node, nodes);
    if (labelLayer) {
      const key = `labelLayer:${labelLayer.labelId}` as const;
      const existing = index[key];
      if (existing === undefined) index[key] = labelLayer;
      else if (existing && JSON.stringify(existing) !== JSON.stringify(labelLayer)) index[key] = null;
    }
    // PS aliases repeat the same text layer with shared ids, so text effects are
    // matched by proven geometry/text instead of an id that may not be unique.
    if (['text', 'textLayer'].includes(node.type as string) && node._orgBounds) {
      const effects = compile_text_effects(node);
      if (effects) {
        const entry: TextEffectFactRecord = {
          bounds: node._orgBounds,
          text: source_text(node.textInfo?.text),
          ...effects,
        };
        if (effects.opacity !== undefined) {
          const { left, top, width, height } = node;
          if (finite(left) && finite(top) && finite(width) && finite(height))
            entry.layerBounds = { left, top, right: left + width, bottom: top + height };
        }
        textEffectLayers.push(entry);
      }
    }
    // Layer ids repeat through PS aliases, so frame effects are matched by geometry.
    if (node._orgBounds) {
      const frame = compile_frame_effect(node);
      if (frame) frameEffectLayers.push({ bounds: node._orgBounds, ...frame });
    }
    // PS repeats the same layer through nested boards and flat aliases; only an identical
    // copy republishes the stroke proof, a conflicting one rejects it.
    const gradientStroke = compile_ps_gradient_stroke(node);
    if (gradientStroke && node.id !== undefined && node.id !== null) {
      const key = `gradientStroke:${node.id}` as const;
      if (!Object.hasOwn(index, key)) index[key] = gradientStroke;
      else if (index[key] && index[key].signature !== gradientStroke.signature) index[key] = null;
    }
    // PS repeats the same shape group through aliases; only an identical copy republishes the proof.
    const shapeGroupSvg = compile_ps_shape_group_svg(node);
    if (shapeGroupSvg && node.id !== undefined && node.id !== null) {
      const key = `shapeGroupSvg:${node.id}` as const;
      if (!Object.hasOwn(index, key)) index[key] = shapeGroupSvg;
      else if (index[key] && index[key].signature !== shapeGroupSvg.signature) index[key] = null;
    }
    // PS repeats the same standalone shape paint through aliases; only an identical copy keeps the proof.
    const shapeLayerPaint = compile_ps_shape_layer_paint(node);
    if (shapeLayerPaint && node.id !== undefined && node.id !== null) {
      const key = `shapeLayerPaint:${node.id}` as const;
      if (!Object.hasOwn(index, key)) index[key] = shapeLayerPaint;
      else if (index[key] && index[key].signature !== shapeLayerPaint.signature) index[key] = null;
    }
    // PS repeats the same glowing shape through aliases; only an identical copy republishes the proof.
    const innerGlowSvg = compile_ps_inner_glow_svg(node);
    if (innerGlowSvg && node.id !== undefined && node.id !== null) {
      const key = `innerGlowSvg:${node.id}` as const;
      if (!Object.hasOwn(index, key)) index[key] = innerGlowSvg;
      else if (index[key] && index[key].signature !== innerGlowSvg.signature) index[key] = null;
    }
    // PS repeats the same card through aliases; only an identical copy republishes the proof.
    const notchCard = compile_notch_card(node);
    if (notchCard && node.id !== undefined && node.id !== null) {
      const key = `notch:${node.id}` as const;
      if (!Object.hasOwn(index, key)) index[key] = notchCard;
      else if (index[key] && index[key].signature !== notchCard.signature) index[key] = null;
    }
    const placed = compile_placed_image(node);
    if (placed) {
      const key = `placed:${node.id}` as const;
      index[key] = Object.hasOwn(index, key) && JSON.stringify(index[key]) !== JSON.stringify(placed) ? null : placed;
    }
    const complete = compile_exported_slice(node, childrenByParent, idCounts);
    if (complete) index[`export:${node.id}`] = complete;
    if (node.id && idCounts.get(node.id) === 1) {
      const unpainted = compile_unpainted_source(node, childrenByParent, nodes);
      if (unpainted) index[`unpainted:${node.id}`] = unpainted;
      const roundedShape = compile_rounded_shape(node, childrenByParent, artboard);
      if (roundedShape) index[`shape:${node.id}`] = roundedShape;
      const thinLine = compile_thin_line(node, childrenByParent, idCounts);
      if (thinLine) index[`thinLine:${node.id}`] = thinLine;
    }
    const exported = compile_exported_mask_group(node, childrenByParent);
    if (exported) {
      const key = `slice:${exported.maskId}` as const;
      index[key] = Object.hasOwn(index, key) ? null : exported;
    }
    for (const artwork of compile_exported_artwork(node, childrenByParent, idCounts)) {
      const key = `artwork:${artwork.anchorId}` as const;
      index[key] = Object.hasOwn(index, key) ? null : artwork;
    }
    const merged =
      resolve_responsive_panel(node, childrenByParent) ||
      resolve_merged_group(node, childrenByParent) ||
      resolve_mask_siblings(node, childrenByParent) ||
      resolve_transparent_menu(node, childrenByParent) ||
      resolve_mask_paint(node, childrenByParent) ||
      resolve_merged_plate(node, nodes, childrenByParent, idCounts) ||
      resolveMergedRectangles(node, nodes, childrenByParent, idCounts);
    if (merged) {
      let fact = merged;
      // Keep the existing analyzer winner. A three-paint, differently coloured
      // plate cannot satisfy its uniform-colour consumer, so retain a separately
      // re-proven rectangle alternative for that consumer's rejection path only.
      if (
        merged.plate &&
        !merged.plate.border &&
        merged.plate.radius === 0 &&
        merged.records.length === 3 &&
        merged.records.every((record) => record.color && record.box && !record.text) &&
        merged.records.some((record) => record.color !== merged.plate?.color)
      ) {
        const rectangles = resolveMergedRectangles(node, nodes, childrenByParent, idCounts);
        if (rectangles) fact = { ...merged, rectangleFallback: rectangles };
      }
      const key = `merge:${merged.layerId}` as const;
      index[key] = Object.hasOwn(index, key) ? null : fact;
    }
    const paintLayer =
      resolve_gradient_card_group(node, childrenByParent) ||
      resolve_transparent_group(node, childrenByParent) ||
      resolve_side_bar_group(node, childrenByParent) ||
      resolve_painted_icon_group(node, childrenByParent) ||
      resolve_icon_background_group(node, childrenByParent) ||
      resolve_status_label_group(node, childrenByParent) ||
      resolve_glow_capsule_group(node, childrenByParent) ||
      resolve_gradient_glow_group(node, childrenByParent) ||
      resolve_edge_line_group(node, childrenByParent, idCounts, sourceIndex) ||
      resolve_rectangle_group(node, childrenByParent) ||
      resolve_circle_group(node, childrenByParent) ||
      resolve_simple_group(node, childrenByParent, idCounts) ||
      resolve_layer_paint_group(node, childrenByParent) ||
      node;
    const urls =
      paintLayer.gradientCard || paintLayer.cssSideBar || paintLayer.cssLayerPaint
        ? [paintLayer.ddsImage?.imageUrl, paintLayer.image?.imageUrl, ...psImageUrls(paintLayer)]
        : [paintLayer.ddsImage?.imageUrl, ...psImageUrls(paintLayer)];
    if (centeredKey && typeof urls[0] === 'string' && urls[0]) {
      index[CENTERED_BOXES] ??= new Map();
      const groups = index[CENTERED_BOXES];
      const keys = groups.get(urls[0]) ?? [];
      keys.push(centeredKey);
      groups.set(urls[0], keys);
    }
    claimVectorAliases(index, conflicts, urls.flatMap(url_keys), paintLayer, same_vector);
  };
  nodes.forEach(visit);
  nodes.forEach((node, position) => {
    if (!node.id || idCounts.get(node.id) !== 1) return;
    const covered = compileCoveredText(node, position, nodes, childrenByParent, index);
    if (covered) index[`coveredText:${node.id}`] = covered;
  });
  // PS info repeats the nested board as flat aliases. Use the canonical board
  // hierarchy for clipping order; duplicate identities inside it still reject.
  for (const node of nodes) {
    if (node.type !== 'text' || !node.id || idCounts.get(node.id) !== 1) continue;
    const textRotation = compileDdsTextRotation(node);
    if (textRotation) index[`textRotation:${node.id}`] = textRotation;
  }
  const canonical = indexCanonicalPsBoard(document);
  const psNodes = canonical.psNodes;
  const psCounts = canonical.psCounts;
  for (const node of psNodes) {
    if (psCounts.get(node.id) !== 1) continue;
    const pointText = compile_ps_point_text(node);
    if (pointText) index[`pointText:${node.id}`] = pointText;
    const textRotation = compileTextRotation(node);
    if (textRotation) index[`textRotation:${node.id}`] = textRotation;
  }
  for (const node of [
    ...nodes.filter((n) => n.type !== 'shapeLayer'),
    ...psNodes.filter((n) => n.type === 'shapeLayer'),
  ]) {
    // PS shapeLayer exports are effect-expanded realFrames; flat info aliases
    // repeat ids, so only the canonical PS shape-layer pass may publish this fact.
    const imageFrame = node.type === 'shapeLayer' ? compile_padded_image(node) : null;
    if (imageFrame) index[`image:${node.id}`] = imageFrame;
    const innerGlow = node.type === 'shapeLayer' ? compileInnerGlow(node) : null;
    if (innerGlow) index[`innerGlow:${node.id}`] = innerGlow;
    if (node.type === 'shapeLayer' && psCounts.get(node.id) === 1) {
      const radius = compile_flipped_radius(node);
      if (radius) index[`radius:${node.id}`] = radius;
    }
    const background = compile_source_background(
      node,
      node.type === 'shapeLayer' ? psNodes : nodes,
      childrenByParent,
      node.type === 'shapeLayer' ? psCounts : idCounts
    );
    if (background) {
      const key = `background:${background.anchorId}` as const;
      index[key] = Object.hasOwn(index, key) ? null : background;
    }
  }
  // Keep only explicit leading artboard groups, not a second copy of the layer document.
  // A schema may omit a whole status/header band even though the source still contains it.
  for (const artboard of nodes.filter((node) => node.ddsType === 'artboard-group')) {
    const frame = { x: artboard.left, y: artboard.top, width: artboard.width, height: artboard.height };
    if ((document?.ArtboardID && document.ArtboardID !== artboard.id) || !valid_page_box(frame)) continue;
    const candidates = (childrenByParent.get(artboard.id) || [])
      .filter((layer) => {
        const box = layer.layerOriginFrame;
        return (
          layer.isVisible !== false &&
          layer.type === 'layer-group' &&
          valid_page_box(box) &&
          pageEdges.every((key) => Math.abs(box[key] - frame[key]) < 1e-6) &&
          box.height < frame.height
        );
      })
      .map((layer) => {
        const node = compile_page_band(layer, layer.layerOriginFrame, childrenByParent, new Set());
        const layerIds = new Set();
        const collectIds = (current: VectorLayer | null | undefined): void => {
          if (!current?.id || layerIds.has(current.id)) return;
          layerIds.add(current.id);
          [
            ...(Array.isArray(current.layers) ? current.layers : []),
            ...(childrenByParent.get(current.id) || []),
          ].forEach(collectIds);
        };
        collectIds(layer);
        return { node, height: layer.layerOriginFrame.height, layerIds: [...layerIds] };
      });
    if (candidates.length) {
      const band: PageBandEvidence = { frame, candidates };
      index[`page:${artboard.id}`] = band;
    }
  }
  if (conflicts.size) index[VECTOR_CONFLICTS] = conflicts;
  if (groupOpacity.size) index[GROUP_OPACITY_FACTS] = groupOpacity;
  if (groupOpacityText.size) index[GROUP_OPACITY_TEXT_FACTS] = groupOpacityText;
  if (textEffectLayers.length) {
    const unique = new Map<string, TextEffectFactRecord>();
    for (const layer of textEffectLayers) unique.set(JSON.stringify(layer), layer);
    index.textEffects = [...unique.values()];
  }
  if (frameEffectLayers.length) {
    const unique = new Map<string, FrameEffectFactRecord>();
    for (const layer of frameEffectLayers) unique.set(JSON.stringify(layer), layer);
    index.frameEffects = [...unique.values()];
  }
  return Object.keys(index).length || groupOpacity.size ? index : null;
};
