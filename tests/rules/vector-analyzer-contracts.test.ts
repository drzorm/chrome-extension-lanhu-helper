import { describe, expect, expectTypeOf, it } from 'vitest';
import { createVectorPaintEquivalence } from '../../src/core/assets/vector-equivalence.mts';
import { createVectorPaintResolver } from '../../src/core/conversion/rules/paint/vector-paint.mts';
import { compileInlineBox, compileSourceBox } from '../../src/core/source/box-evidence.mts';
import type { buildVectorIndex, VectorAnalyzers } from '../../src/core/source/build-vector-index.mts';
import { compileClippedCardRow } from '../../src/core/source/clipped-card-row.mts';
import { compileClippedPeer } from '../../src/core/source/clipped-peer.mts';
import { compilePaddedImage } from '../../src/core/source/dds/padded-image.mts';
import { compileExportedSlice, compileUnpaintedSource } from '../../src/core/source/export-evidence.mts';
import { compileExportedArtwork, compileExportedMaskGroup } from '../../src/core/source/export-groups.mts';
import { compileFlippedRadius } from '../../src/core/source/flipped-radius.mts';
import { compileLabelLayer } from '../../src/core/source/label-layer.mts';
import { createOmittedDividersResolver } from '../../src/core/source/omitted-dividers.mts';
import { compilePageBand } from '../../src/core/source/page-band.mts';
import { compilePsInnerGlowSvg } from '../../src/core/source/ps/inner-glow-svg.mts';
import {
  compileFrameEffect,
  compileTextEffects,
  normalizeSourceText,
} from '../../src/core/source/ps/layer-effects.mts';
import { compileNotchCard } from '../../src/core/source/ps/notch-card.mts';
import { compilePlacedImage } from '../../src/core/source/ps/placed-image.mts';
import { compilePsShapeGroupSvg, compilePsShapeLayerPaint } from '../../src/core/source/ps/shape-group-svg.mts';
import { compilePsGradientStroke, compilePsPointText } from '../../src/core/source/ps/text-and-stroke.mts';
import { isRectangle } from '../../src/core/source/rectangle.mts';
import { compileRoundedShape } from '../../src/core/source/rounded-shape.mts';
import { validSourceFrame } from '../../src/core/source/shape-facts.mts';
import { compileSourceBackground } from '../../src/core/source/source-background.mts';
import { compileThinLine } from '../../src/core/source/thin-line.mts';
import { createPaintGroupAnalyzers } from '../../src/core/source/vector-groups.mts';
import {
  createMergeGroupAnalyzers,
  type MergedEvidence,
  type MergedLayerPaintEvidence,
  type MergedPlateEvidence,
  type MergedRectanglesEvidence,
  type MergedStyleEvidence,
} from '../../src/core/source/vector-merge-groups.mts';
import { createVectorUrlKeys } from '../../src/core/source/vector-url-keys.mts';
import * as composition from '../../src/extension/vector-composition.mts';

const urlKeys = createVectorUrlKeys((value) => new URL(value));
const resolveVectorStyles = createVectorPaintResolver({ urlKeys });
const paintGroups = createPaintGroupAnalyzers({ resolveVectorStyles });
const mergeGroups = createMergeGroupAnalyzers({ resolveVectorStyles });

// Match production composition bindings, but check actual producer signatures.
// In particular nodes and children must accept the same recursive source view,
// and function-property ports must not use method parameter bivariance.
const analyzers = {
  compile_clipped_card_row: compileClippedCardRow,
  compile_clipped_peer: compileClippedPeer,
  compile_label_layer: compileLabelLayer,
  compile_source_box: (layer: Parameters<typeof compileSourceBox>[0]) => compileSourceBox(layer, isRectangle),
  compile_inline_box: (
    layer: Parameters<typeof compileInlineBox>[0],
    nodes: Parameters<typeof compileInlineBox>[1],
    counts: Parameters<typeof compileInlineBox>[2]
  ) => compileInlineBox(layer, nodes, counts, isRectangle),
  valid_page_box: validSourceFrame,
  compile_padded_image: compilePaddedImage,
  compile_exported_slice: compileExportedSlice,
  compile_unpainted_source: compileUnpaintedSource,
  compile_exported_mask_group: compileExportedMaskGroup,
  compile_exported_artwork: compileExportedArtwork,
  compile_source_background: compileSourceBackground,
  compile_page_band: compilePageBand,
  compile_flipped_radius: (layer: Parameters<typeof compileFlippedRadius>[0]) =>
    compileFlippedRadius(layer, isRectangle),
  compile_omitted_dividers: createOmittedDividersResolver({ resolveVectorStyles }),
  compile_text_effects: compileTextEffects,
  source_text: normalizeSourceText,
  compile_frame_effect: compileFrameEffect,
  compile_ps_gradient_stroke: compilePsGradientStroke,
  compile_ps_shape_group_svg: compilePsShapeGroupSvg,
  compile_ps_shape_layer_paint: compilePsShapeLayerPaint,
  compile_ps_inner_glow_svg: compilePsInnerGlowSvg,
  compile_notch_card: compileNotchCard,
  compile_placed_image: compilePlacedImage,
  compile_ps_point_text: compilePsPointText,
  compile_rounded_shape: compileRoundedShape,
  compile_thin_line: compileThinLine,
  url_keys: urlKeys,
  same_vector: createVectorPaintEquivalence(resolveVectorStyles),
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
} satisfies VectorAnalyzers;

describe('actual vector analyzer producer contracts', () => {
  it('checks all 48 ports and the strict composition return type without a handwritten declaration', () => {
    expectTypeOf<Omit<typeof analyzers, 'same_vector'>>().not.toExtend<VectorAnalyzers>();
    expectTypeOf<typeof composition.buildLayerDataIndex>().returns.toEqualTypeOf<ReturnType<typeof buildVectorIndex>>();
    expect(composition.buildLayerDataIndex({ info: [] })).toBeNull();
    expect(analyzers.same_vector(null, { kind: 'fact' })).toBe(false);
    expect(analyzers.same_vector(7, { kind: 'fact' })).toBe(false);
  });

  it('rejects producers requiring fields the caller does not establish', () => {
    type BoxNode = Parameters<VectorAnalyzers['compile_source_box']>[0];
    type NarrowerBoxProducer = (node: BoxNode & { extraRequiredField: true }) => null;
    expectTypeOf<NarrowerBoxProducer>().not.toExtend<VectorAnalyzers['compile_source_box']>();
    type InlineNode = Parameters<VectorAnalyzers['compile_inline_box']>[0];
    type NarrowerChildrenProducer = (
      node: InlineNode,
      nodes: (InlineNode & { extraRequiredField: true })[],
      counts: Map<unknown, number>
    ) => null;
    expectTypeOf<NarrowerChildrenProducer>().not.toExtend<VectorAnalyzers['compile_inline_box']>();
  });

  it('keeps group source images, export frames and opacity unverified until their own rules', () => {
    const frame = { x: 0, y: 0, width: 40, height: 20 };
    const source = { type: 'layer-group', layerOriginFrame: frame };
    expect(analyzers.resolve_rectangle_group(source, new Map())).toBeNull();
    expect(analyzers.resolve_circle_group({ ...source, opacity: '100' }, new Map())).toBeNull();
    const url = { toString: () => 'https://assets.test/empty.png' };
    const empty = analyzers.resolve_transparent_group({ ...source, ddsImage: { imageUrl: url } }, new Map());
    expect(empty?.transparentGroup).toBe(true);
    expect(empty?.ddsImage?.imageUrl).toBe(url);
    expect(empty).not.toHaveProperty('ddsOriginFrame');
    expect(empty).not.toHaveProperty('left');
    expect(empty).not.toHaveProperty('opacity');
  });

  it('rejects group producers requiring export frames the caller does not establish', () => {
    type GroupNode = Parameters<VectorAnalyzers['resolve_rectangle_group']>[0];
    type NarrowerGroupProducer = (
      node: GroupNode & { ddsOriginFrame: { x: number; y: number; width: number; height: number } },
      children: Map<unknown, GroupNode[]>
    ) => null;
    expectTypeOf<NarrowerGroupProducer>().not.toExtend<VectorAnalyzers['resolve_rectangle_group']>();
  });

  it('retains the distinct PS point-text gate and placed-image arithmetic coercion', () => {
    const transform = { xx: 1, xy: 0, yx: 0, yy: 1, tx: 0, ty: 0 };
    const layer = {
      type: 'textLayer',
      left: 10,
      top: 20,
      width: 40,
      height: 20,
      _orgBounds: { left: 10, top: 20, right: 50, bottom: 40 },
      textInfo: {
        text: 'First\r\nSecond',
        size: 16,
        fontPostScriptName: 'Example-Regular',
        _orgTransform: transform,
        textShape: [{ char: 'paint', orientation: 'horizontal', transform }],
        textStyleRange: [{ textStyle: { fontPostScriptName: 'Example-Regular', impliedFontSize: 16 } }],
      },
    };
    expect(analyzers.compile_ps_point_text(layer)?.text).toBe('First\nSecond');
    const rawBounds = { ...layer._orgBounds, right: '50' };
    expect(analyzers.compile_ps_point_text({ ...layer, _orgBounds: rawBounds })).toBeNull();
    const placed = analyzers.compile_placed_image({
      _orgBounds: rawBounds,
      realFrame: { x: 0, y: 0, width: 400, height: 300 },
      smartObject: { transform: [10, 20, 50, 20, 50, 40, 10, 40] },
      ddsImage: { imageUrl: 'https://assets.test/canvas.png' },
    });
    expect(placed?.offset).toEqual({ x: 10, y: 20 });
  });

  it('checks the distinct merge producer output variants', () => {
    type MergeAnalyzers = ReturnType<typeof createMergeGroupAnalyzers>;
    expectTypeOf<ReturnType<MergeAnalyzers['resolveResponsivePanel']>>().toExtend<MergedStyleEvidence | null>();
    expectTypeOf<ReturnType<MergeAnalyzers['resolveMergedGroup']>>().toExtend<MergedStyleEvidence | null>();
    expectTypeOf<ReturnType<MergeAnalyzers['resolveMaskSiblings']>>().toExtend<MergedStyleEvidence | null>();
    expectTypeOf<ReturnType<MergeAnalyzers['resolveTransparentMenu']>>().toExtend<MergedStyleEvidence | null>();
    expectTypeOf<ReturnType<MergeAnalyzers['resolveMaskPaint']>>().toExtend<MergedLayerPaintEvidence | null>();
    expectTypeOf<ReturnType<MergeAnalyzers['resolveMergedPlate']>>().toExtend<MergedPlateEvidence | null>();
    expectTypeOf<MergedRectanglesEvidence>().toExtend<MergedEvidence>();
    expectTypeOf<MergedPlateEvidence['styles']>().toEqualTypeOf<undefined>();
    expectTypeOf<MergedLayerPaintEvidence['styles']>().toEqualTypeOf<undefined>();
    expectTypeOf<MergedStyleEvidence>().toExtend<MergedEvidence>();
    expectTypeOf<MergedPlateEvidence>().toExtend<MergedEvidence>();
    expectTypeOf<MergedLayerPaintEvidence>().toExtend<MergedEvidence>();
  });

  it('keeps frame validation falsy results rather than declaring a boolean type guard', () => {
    const validate: VectorAnalyzers['valid_page_box'] = analyzers.valid_page_box;
    expect(validate(undefined)).toBeUndefined();
    expect(validate(null)).toBeNull();
    expect(validate({ x: 0, y: 0, width: 0, height: 1 })).toBe(false);
    expect(validate({ x: 0, y: 0, width: 1, height: 1 })).toBe(true);
  });

  it('preserves a coerced export URL by reference, rather than declaring its payload a string', () => {
    const calls: string[] = [];
    const url = {
      toString: () => {
        calls.push('coerce');
        return 'https://assets.test/export.png';
      },
    };
    const frame = { x: 0, y: 0, width: 40, height: 20 };
    const layer = {
      id: 'export',
      type: 'shape',
      exportable: true,
      layerOriginFrame: frame,
      ddsOriginFrame: frame,
      image: { imageUrl: url, size: { width: 40, height: 20 } },
    };
    const proof = analyzers.compile_exported_slice(layer, new Map(), new Map([['export', 1]]));
    expect(proof?.image).toBe(url);
    expect(proof?.sourceImage).toBe(url);
    expect(calls).toEqual(['coerce']);
    expect(() =>
      analyzers.compile_exported_slice(
        { ...layer, image: { ...layer.image, imageUrl: Symbol('url') } },
        new Map(),
        new Map()
      )
    ).toThrow(TypeError);
  });

  it('rejects missing or nonnumeric influence dimensions without strengthening the source model', () => {
    expect(analyzers.compile_padded_image({ type: 'layer-group', hasExportDDSImage: true })).toBeNull();
    expect(
      analyzers.compile_padded_image({ type: 'layer-group', hasExportDDSImage: true, influenceWidth: '80' })
    ).toBeNull();
  });

  it('copies box frames but retains flipped-radius frame references', () => {
    const frame = { x: 0, y: 0, width: 40, height: 20 };
    const layer = { type: 'rectangle', layerOriginFrame: frame };
    const proof = analyzers.compile_source_box({ ...layer, hasClippingMask: true, radius: 4 });
    expect(proof?.frame).toEqual(frame);
    expect(proof?.frame).not.toBe(frame);
    const radius = analyzers.compile_flipped_radius({
      ...layer,
      radius: [1, 2, 3, 4],
      isFlippedHorizontal: true,
      fills: [{ type: 'color', color: { r: 0, g: 0, b: 0, a: 1 } }],
    });
    expect(radius?.frame).toBe(frame);
    expect(radius?.flipped).toEqual([2, 1, 4, 3]);
  });
});
