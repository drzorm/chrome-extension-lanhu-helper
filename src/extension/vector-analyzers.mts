// Analyzer table for the vector index builder. This module only binds the 48 ports
// to their producers; the algorithms stay in Core. Keeping the table here (instead of
// inline in the composition module) lets tests reuse the exact production wiring; the
// table is created only inside buildLayerDataIndex, which the Background entry alone
// imports, so the Content bundle never includes it.
import { createVectorPaintEquivalence } from '../core/assets/vector-equivalence.mts';
import { compileInlineBox, compileSourceBox } from '../core/source/box-evidence.mts';
import type { VectorAnalyzers } from '../core/source/build-vector-index.mts';
import { compileClippedCardRow } from '../core/source/clipped-card-row.mts';
import { compileClippedPeer } from '../core/source/clipped-peer.mts';
import { compilePaddedImage } from '../core/source/dds/padded-image.mts';
import { compileExportedSlice, compileUnpaintedSource } from '../core/source/export-evidence.mts';
import { compileExportedArtwork, compileExportedMaskGroup } from '../core/source/export-groups.mts';
import { compileFlippedRadius } from '../core/source/flipped-radius.mts';
import { compileLabelLayer } from '../core/source/label-layer.mts';
import { createOmittedDividersResolver } from '../core/source/omitted-dividers.mts';
import { compilePageBand } from '../core/source/page-band.mts';
import { compilePsInnerGlowSvg } from '../core/source/ps/inner-glow-svg.mts';
import {
  compileFrameEffect,
  compileTextEffects,
  normalizeSourceText as source_text,
} from '../core/source/ps/layer-effects.mts';
import { compileNotchCard } from '../core/source/ps/notch-card.mts';
import { compilePlacedImage } from '../core/source/ps/placed-image.mts';
import { compilePsShapeGroupSvg, compilePsShapeLayerPaint } from '../core/source/ps/shape-group-svg.mts';
import { compilePsGradientStroke, compilePsPointText } from '../core/source/ps/text-and-stroke.mts';
import { isRectangle as is_rectangle } from '../core/source/rectangle.mts';
import { compileRoundedShape } from '../core/source/rounded-shape.mts';
import { validSourceFrame as valid_page_box } from '../core/source/shape-facts.mts';
import { compileSourceBackground } from '../core/source/source-background.mts';
import { compileThinLine } from '../core/source/thin-line.mts';
import { createPaintGroupAnalyzers } from '../core/source/vector-groups.mts';
import { createMergeGroupAnalyzers } from '../core/source/vector-merge-groups.mts';

export interface VectorAnalyzerPorts {
  urlKeys: (value: unknown) => string[];
  resolveVectorStyles: Parameters<typeof createPaintGroupAnalyzers>[0]['resolveVectorStyles'];
}

// Called once per index build. The returned table is the only place the analyzer
// ports are wired; tests wrap its entries instead of re-declaring the bindings.
export const createVectorAnalyzers = ({ urlKeys, resolveVectorStyles }: VectorAnalyzerPorts): VectorAnalyzers => {
  const paintGroups = /* @__PURE__ */ createPaintGroupAnalyzers({ resolveVectorStyles });
  const mergeGroups = /* @__PURE__ */ createMergeGroupAnalyzers({ resolveVectorStyles });
  return {
    compile_clipped_card_row: compileClippedCardRow,
    compile_clipped_peer: compileClippedPeer,
    compile_label_layer: compileLabelLayer,
    compile_source_box: (layer) => compileSourceBox(layer, is_rectangle),
    compile_inline_box: (layer, nodes, idCounts) => compileInlineBox(layer, nodes, idCounts, is_rectangle),
    valid_page_box,
    compile_padded_image: compilePaddedImage,
    compile_flipped_radius: (layer) => compileFlippedRadius(layer, is_rectangle),
    compile_omitted_dividers: /* @__PURE__ */ createOmittedDividersResolver({ resolveVectorStyles }),
    compile_text_effects: compileTextEffects,
    source_text,
    compile_frame_effect: compileFrameEffect,
    compile_ps_gradient_stroke: compilePsGradientStroke,
    compile_ps_shape_group_svg: compilePsShapeGroupSvg,
    compile_ps_shape_layer_paint: compilePsShapeLayerPaint,
    compile_ps_inner_glow_svg: compilePsInnerGlowSvg,
    compile_notch_card: compileNotchCard,
    compile_placed_image: compilePlacedImage,
    compile_exported_slice: compileExportedSlice,
    compile_unpainted_source: compileUnpaintedSource,
    compile_rounded_shape: compileRoundedShape,
    compile_thin_line: compileThinLine,
    compile_exported_mask_group: compileExportedMaskGroup,
    compile_exported_artwork: compileExportedArtwork,
    resolve_responsive_panel: mergeGroups.resolveResponsivePanel,
    resolve_merged_group: mergeGroups.resolveMergedGroup,
    resolve_mask_siblings: mergeGroups.resolveMaskSiblings,
    resolve_transparent_menu: mergeGroups.resolveTransparentMenu,
    resolve_mask_paint: mergeGroups.resolveMaskPaint,
    resolve_merged_plate: mergeGroups.resolveMergedPlate,
    resolve_gradient_card_group: paintGroups.resolveGradientCardGroup,
    resolve_transparent_group: paintGroups.resolveTransparentGroup,
    resolve_side_bar_group: paintGroups.resolveSideBarGroup,
    resolve_painted_icon_group: paintGroups.resolvePaintedIconGroup,
    resolve_icon_background_group: paintGroups.resolveIconBackgroundGroup,
    resolve_status_label_group: paintGroups.resolveStatusLabelGroup,
    resolve_glow_capsule_group: paintGroups.resolveGlowCapsuleGroup,
    resolve_gradient_glow_group: paintGroups.resolveGradientGlowGroup,
    resolve_edge_line_group: paintGroups.resolveEdgeLineGroup,
    resolve_rectangle_group: paintGroups.resolveRectangleGroup,
    resolve_circle_group: paintGroups.resolveCircleGroup,
    resolve_simple_group: paintGroups.resolveSimpleGroup,
    resolve_layer_paint_group: mergeGroups.resolveLayerPaintGroup,
    url_keys: urlKeys,
    same_vector: /* @__PURE__ */ createVectorPaintEquivalence(resolveVectorStyles),
    compile_ps_point_text: compilePsPointText,
    compile_source_background: compileSourceBackground,
    compile_page_band: compilePageBand,
  };
};
