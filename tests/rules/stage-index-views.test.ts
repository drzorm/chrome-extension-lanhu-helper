import { describe, expectTypeOf, it } from 'vitest';
import type { convertNodeImage } from '../../src/core/conversion/convert-node-image.mts';
import type { finishNodeChildren } from '../../src/core/conversion/finish-node-children.mts';
import type { StyleOptions } from '../../src/core/conversion/ir.mts';
import type { resolveMergedStyles } from '../../src/core/conversion/merged-styles.mts';
import type { ConversionStages } from '../../src/core/conversion/pipeline.mts';
import type { prepareSourceTree } from '../../src/core/conversion/prepare-source-tree.mts';
import type { resolveNodeStyle } from '../../src/core/conversion/resolve-node-style.mts';
import type { alignBitmapPaintFrame } from '../../src/core/conversion/rules/layout/bitmap-paint-frame.mts';
import type { resolveClippedCardRow } from '../../src/core/conversion/rules/layout/clipped-card-row.mts';
import type { resolvePaddedImage } from '../../src/core/conversion/rules/layout/image-consumption.mts';
import type { resolveInlineRowWidths } from '../../src/core/conversion/rules/layout/inline-row-widths.mts';
import type { resolveInlineSvgSlice } from '../../src/core/conversion/rules/layout/inline-svg-slice.mts';
import type { applyInnerGlow } from '../../src/core/conversion/rules/layout/inner-glow.mts';
import type {
  applyLoopInlineGaps,
  rememberLoopImageSource,
} from '../../src/core/conversion/rules/layout/loop-inline-gap.mts';
import type { resolveSourceBox } from '../../src/core/conversion/rules/layout/match-source-box.mts';
import type { resolveOmittedDividers } from '../../src/core/conversion/rules/layout/omitted-dividers.mts';
import type { resolvePageBand } from '../../src/core/conversion/rules/layout/page-band.mts';
import { createPlainShapeImageResolver } from '../../src/core/conversion/rules/layout/plain-shape-image.mts';
import { createProgressImageResolver } from '../../src/core/conversion/rules/layout/progress-image.mts';
import type { resolveSolidBackgroundImage } from '../../src/core/conversion/rules/layout/solid-background-image.mts';
import type { resolveExportedMaskGroup } from '../../src/core/conversion/rules/paint/export-consumption.mts';
import type { resolveFlippedRadius } from '../../src/core/conversion/rules/paint/flipped-radius.mts';
import {
  createShapeSlicePaintResolver,
  createUnpaintedBackgroundResolver,
} from '../../src/core/conversion/rules/paint/slice-proof-resolvers.mts';
import type { resolveSourceBackground } from '../../src/core/conversion/rules/paint/source-background.mts';
import type {
  resolveFrameBorder,
  resolveOutsetTextFrame,
  resolveTextEffects,
} from '../../src/core/conversion/rules/paint/text-frame-effects.mts';
import { createVectorPaintResolver } from '../../src/core/conversion/rules/paint/vector-paint.mts';
import type { InlineTextEvidence } from '../../src/core/source/box-evidence.mts';
import type { resolvePlacedImage } from '../../src/core/source/ps/placed-image.mts';
import type { VectorAliasIndex, VectorFactRecords, VectorIndex } from '../../src/core/source/vector-index.mts';
import { createVectorUrlKeys } from '../../src/core/source/vector-url-keys.mts';

// The IR owns the index view the conversion stages read. Every Core rule that a
// stage calls with `layerDataIndex` must accept that view through its real
// signature, so a new fact read cannot be wired through an untyped index again.
type StageIndex = NonNullable<StyleOptions['layerDataIndex']>;
const urlKeys = createVectorUrlKeys((value) => new URL(value));
const paintResolver = createVectorPaintResolver({ urlKeys });
const sliceResolver = createShapeSlicePaintResolver({ urlKeys });
const unpaintedResolver = createUnpaintedBackgroundResolver({ urlKeys, resolveVectorStyles: paintResolver });
const plainShapeResolver = createPlainShapeImageResolver({ urlKeys });
const progressResolver = createProgressImageResolver({ findLayer: () => null, urlKeys });

describe('stage index view satisfies every Core rule it reaches', () => {
  it('names the style/image/child/prepare/page-band read set as producer-owned fact slots', () => {
    expectTypeOf<StageIndex>().toExtend<VectorAliasIndex>();
    // Slots closed in this pass: each is the producer record, a null tombstone or absent.
    expectTypeOf<StageIndex[`innerGlow:${string}`]>().toEqualTypeOf<
      VectorFactRecords['innerGlow'] | null | undefined
    >();
    expectTypeOf<StageIndex[`plainColor:${string}`]>().toEqualTypeOf<
      VectorFactRecords['plainColor'] | null | undefined
    >();
    expectTypeOf<StageIndex[`svgSlice:${string}`]>().toEqualTypeOf<VectorFactRecords['svgSlice'] | null | undefined>();
    expectTypeOf<StageIndex[`coveredText:${string}`]>().toEqualTypeOf<
      VectorFactRecords['coveredText'] | null | undefined
    >();
    expectTypeOf<StageIndex[`textRotation:${string}`]>().toEqualTypeOf<
      VectorFactRecords['textRotation'] | null | undefined
    >();
    expectTypeOf<StageIndex['textEffects']>().toEqualTypeOf<VectorIndex['textEffects']>();
    expectTypeOf<StageIndex['frameEffects']>().toEqualTypeOf<VectorIndex['frameEffects']>();
    // The nowrap kind-less inline view stays a deliberate cross view, not the raw union.
    expectTypeOf<StageIndex[`inline:${string}`]>().toEqualTypeOf<
      (VectorFactRecords['inline'] & Pick<InlineTextEvidence, 'text' | 'frame' | 'fixedLine'>) | null | undefined
    >();
  });

  it('is accepted by the style-stage paint resolvers through their real signatures', () => {
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveSourceBackground>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveExportedMaskGroup>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveMergedStyles>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof sliceResolver>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof unpaintedResolver>[1]>();
    expectTypeOf<Parameters<typeof paintResolver>[1]>().toEqualTypeOf<VectorAliasIndex | null | undefined>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof paintResolver>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof applyInnerGlow>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveSolidBackgroundImage>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveInlineSvgSlice>[1]>();
    // The ordered style entry, image stage, child finishing and preparation all hand
    // the same IR-owned view to those rules; no port falls back to `unknown`.
    expectTypeOf<Parameters<typeof resolveNodeStyle>[2]['layerDataIndex']>().toEqualTypeOf<
      StyleOptions['layerDataIndex']
    >();
    expectTypeOf<Parameters<typeof convertNodeImage>[4]['layerDataIndex']>().toEqualTypeOf<
      StyleOptions['layerDataIndex']
    >();
    expectTypeOf<Parameters<typeof finishNodeChildren>[4]['layerDataIndex']>().toEqualTypeOf<
      StyleOptions['layerDataIndex']
    >();
    expectTypeOf<Parameters<typeof prepareSourceTree>[1]['layerDataIndex']>().toEqualTypeOf<
      StyleOptions['layerDataIndex']
    >();
    expectTypeOf<StageIndex>().toExtend<Parameters<ConversionStages['insertPageBand']>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<ConversionStages['insertOmittedLines']>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<ConversionStages['applyWrapperShadows']>[1]>();
  });

  it('is accepted by the image, child, preparation, page-band and parser rules', () => {
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof plainShapeResolver>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof progressResolver>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolvePlacedImage>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolvePaddedImage>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof alignBitmapPaintFrame>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof rememberLoopImageSource>[2]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof applyLoopInlineGaps>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveTextEffects>[2]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveOutsetTextFrame>[2]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveFrameBorder>[2]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveSourceBox>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveOmittedDividers>[2]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveFlippedRadius>[2]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveClippedCardRow>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolveInlineRowWidths>[1]>();
    expectTypeOf<StageIndex>().toExtend<Parameters<typeof resolvePageBand>[1]>();
  });
});
