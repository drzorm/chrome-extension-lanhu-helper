import { expect, expectTypeOf, it } from 'vitest';
import { resolveStyleImageReferences } from '../../src/core/assets/image-references.mts';
import type { ImageResolvers } from '../../src/core/conversion/convert-node-image.mts';
import type {
  CompiledDecoration,
  CompiledDecorationIR,
  CompiledDecorationStyles,
  DecorationIR,
  NodeImageResult,
  NodeStyleEvidence,
} from '../../src/core/conversion/ir.mts';
import { compiledDecorations, wireDecorations } from '../../src/core/conversion/ir.mts';
import type { resolveExpandedExportBackground } from '../../src/core/conversion/rules/layout/expanded-export-background.mts';
import type { resolvePaddedImage } from '../../src/core/conversion/rules/layout/image-consumption.mts';
import type { LoopPaddedDecoration } from '../../src/core/conversion/rules/layout/loop-inline-gap.mts';
import type { resolveOmittedDividers } from '../../src/core/conversion/rules/layout/omitted-dividers.mts';
import type { createProgressImageResolver } from '../../src/core/conversion/rules/layout/progress-image.mts';
import type { separateReparentedBitmapPaint } from '../../src/core/conversion/rules/paint/reparented-bitmap.mts';
import type { resolveShapeLayerPaint } from '../../src/core/conversion/rules/paint/shape-layer-paint.mts';
import type { restoreNotchCard } from '../../src/core/conversion/rules/paint/source-decoration.mts';
import type { renderLayerPaint } from '../../src/core/conversion/rules/paint/vector-paint.mts';
import { createAssetIndex } from '../../src/core/source/asset-index.mts';
import type { resolveSideBarGroup, resolveStatusLabelGroup } from '../../src/core/source/vector-groups.mts';

it('couples compiled decoration styles to the rules that actually produce them', () => {
  expectTypeOf<NonNullable<ReturnType<typeof resolvePaddedImage>>['decorationNodes'][number]>().toEqualTypeOf<
    CompiledDecorationStyles['paddedImage']
  >();
  expectTypeOf<NonNullable<ReturnType<ReturnType<typeof createProgressImageResolver>>>['decoration']>().toEqualTypeOf<
    CompiledDecorationStyles['progress']
  >();
  expectTypeOf<ReturnType<ImageResolvers['resolveProgressImage']>>().toEqualTypeOf<
    ReturnType<ReturnType<typeof createProgressImageResolver>>
  >();
  expectTypeOf<NonNullable<ReturnType<typeof restoreNotchCard>>['decorations'][number]>().toExtend<
    CompiledDecorationStyles['notch']
  >();
  expectTypeOf<NonNullable<ReturnType<typeof separateReparentedBitmapPaint>>['decorations'][number]>().toExtend<
    CompiledDecorationStyles['reparentedBitmap']
  >();
  expectTypeOf<
    NonNullable<NonNullable<ReturnType<typeof resolveShapeLayerPaint>>['decorations']>[number]
  >().toEqualTypeOf<CompiledDecorationStyles['shapeLayerPaint']>();
  expectTypeOf<NonNullable<ReturnType<typeof resolveExpandedExportBackground>>['decoration']>().toEqualTypeOf<
    CompiledDecorationStyles['expandedExportBackground']
  >();
  expectTypeOf<CompiledDecorationStyles['exportPaint']['backgroundSize']>().toEqualTypeOf<'100% 100%'>();
  expectTypeOf<CompiledDecorationStyles['reparentedBitmap']['width']>().toBeUnknown();
});

it('models divider and loop padding placement while retaining raw layer-paint overrides', () => {
  expectTypeOf<ReturnType<typeof resolveOmittedDividers>[number]>().toEqualTypeOf<
    CompiledDecorationStyles['omittedDivider']
  >();
  expectTypeOf<LoopPaddedDecoration>().toEqualTypeOf<CompiledDecorationStyles['loopPadded']>();
  expectTypeOf<NonNullable<ReturnType<typeof renderLayerPaint>>['decorationNodes'][number]>().toEqualTypeOf<
    CompiledDecorationStyles['layerPaint']
  >();
  expectTypeOf<CompiledDecorationStyles['layerPaint']['left']>().toBeUnknown();
  expectTypeOf<CompiledDecorationStyles['layerPaint']['position']>().toBeUnknown();
  expectTypeOf<CompiledDecorationStyles['omittedDivider']['position']>().toEqualTypeOf<'absolute'>();
});

it('keeps status-label and sidebar producer models separate from unvalidated alias values', () => {
  expectTypeOf<NonNullable<ReturnType<typeof resolveSideBarGroup>>['cssSideBar']>().toExtend<
    CompiledDecorationStyles['sideBar']
  >();
  expectTypeOf<NonNullable<ReturnType<typeof resolveStatusLabelGroup>>['statusLabel'][number]>().toExtend<
    CompiledDecorationStyles['statusLabel']
  >();
  expectTypeOf<CompiledDecorationStyles['sideBar']['background']>().toEqualTypeOf<string | null>();
});

it('tags compiled decorations without mutating their styles or accepting them as wire proof', () => {
  const style = {
    position: 'absolute' as const,
    left: 0,
    top: 1,
    width: 2,
    height: 3,
    pointerEvents: 'none' as const,
    background: 'red',
  };
  const styles = [style];
  const ir = compiledDecorations('loopPadded', styles);
  expect(ir.kind).toBe('compiled');
  expect(ir.rule).toBe('loopPadded');
  expect(ir.values).toBe(styles);
  expect(ir.values[0]).toBe(style);
  expect(style).not.toHaveProperty('rule');
  expect(style).not.toHaveProperty('kind');
});

it('does not misclassify raw vector decorations as compiled styles or discard primitives', () => {
  expectTypeOf<NodeStyleEvidence['decorations']>().toEqualTypeOf<DecorationIR | undefined>();
  expectTypeOf<NodeImageResult['imageDecorations']>().toEqualTypeOf<DecorationIR>();
  expectTypeOf<CompiledDecorationIR['rule']>().toEqualTypeOf<keyof CompiledDecorationStyles>();
  expectTypeOf<Extract<CompiledDecorationIR, { rule: 'statusLabel' }>['values'][number]>().toEqualTypeOf<
    CompiledDecorationStyles['statusLabel']
  >();
  expectTypeOf<CompiledDecoration>().toEqualTypeOf<CompiledDecorationStyles[keyof CompiledDecorationStyles]>();
  expectTypeOf<ReturnType<typeof resolveStyleImageReferences>>().toBeUnknown();
  const raw = [null, undefined, 'xy', 7, false];
  const image: NodeImageResult = { imageDecorations: wireDecorations(raw), emptyPaint: false };
  expect(image.imageDecorations.kind).toBe('wire');
  expect(image.imageDecorations.values).toBe(raw);
  const index = createAssetIndex(() => []);
  for (const value of image.imageDecorations.values) {
    expect(resolveStyleImageReferences(value, index, 1, 'png')).toBe(value);
  }
  const style = resolveStyleImageReferences({ width: 0, custom: false }, index, 1, 'png');
  expectTypeOf(style).toEqualTypeOf<Record<string, unknown>>();
  expect(style).toEqual({ width: 0, custom: false });
});
