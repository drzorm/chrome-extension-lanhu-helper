import { describe, expect, expectTypeOf, it } from 'vitest';
import type { convertNodeImage } from '../../src/core/conversion/convert-node-image.mts';
import type { ConversionProvenance, ConvertedNode } from '../../src/core/conversion/converted-node.mts';
import type {
  NodeImageResult,
  NodeParseContext,
  NodeStyleEvidence,
  NodeStyleResult,
  StyleOptions,
} from '../../src/core/conversion/ir.mts';
import { wireDecorations } from '../../src/core/conversion/ir.mts';
import type { applyNthConfig } from '../../src/core/conversion/rules/layout/loop-gutters.mts';
import type { separateReparentedBitmapPaint } from '../../src/core/conversion/rules/paint/reparented-bitmap.mts';
import type { restoreGradientStroke } from '../../src/core/conversion/rules/paint/source-decoration.mts';
import type { applySourceNoWrap } from '../../src/core/conversion/rules/typography/source-nowrap.mts';
import type { isSourceSplitText } from '../../src/core/conversion/rules/typography/split-text.mts';
import type { VectorFactRecords } from '../../src/core/source/vector-index.mts';

describe('execution IR ownership and consumer compatibility', () => {
  it('owns an explicit context satisfying every existing style consumer without parameter intersections', () => {
    expectTypeOf<StyleOptions>().toExtend<Parameters<typeof isSourceSplitText>[2]>();
    expectTypeOf<StyleOptions>().toExtend<Parameters<typeof applySourceNoWrap>[3]>();
    expectTypeOf<StyleOptions>().toExtend<Parameters<typeof separateReparentedBitmapPaint>[2]>();
    expectTypeOf<StyleOptions>().toExtend<Parameters<typeof restoreGradientStroke>[2]>();
    expectTypeOf<StyleOptions>().toExtend<Parameters<typeof applyNthConfig>[1]>();
    expectTypeOf<NodeParseContext>().toExtend<StyleOptions>();
    expectTypeOf<NodeParseContext['imageDataIndexed']>().toEqualTypeOf<true>();
    expectTypeOf<NodeParseContext['treePath']>().toEqualTypeOf<string>();
  });

  it('keeps non-inline fact reads directly coupled to the actual producer records', () => {
    type Index = NonNullable<StyleOptions['layerDataIndex']>;
    expectTypeOf<Index[`pointText:${string}`]>().toEqualTypeOf<VectorFactRecords['pointText'] | null | undefined>();
    expectTypeOf<Index[`bitmapLeaf:${string}`]>().toEqualTypeOf<VectorFactRecords['bitmapLeaf'] | null | undefined>();
    expectTypeOf<Index[`gradientStroke:${string}`]>().toEqualTypeOf<
      VectorFactRecords['gradientStroke'] | null | undefined
    >();
    expectTypeOf<Index[`notch:${string}`]>().toEqualTypeOf<VectorFactRecords['notch'] | null | undefined>();
  });

  it('shares provenance across the style result and converted tree without whitelisting unknown metadata', () => {
    const provenance: ConversionProvenance = {
      sourceImage: false,
      sourceBackgroundSize: null,
      sourceStyle: { customPaint: 0 },
      exportLayerId: 17,
      rasterizedText: ['original text'],
      customEvidence: { retained: true },
    };
    const styleResult: NodeStyleEvidence = {
      style: {},
      convertedFrom: provenance,
      decorations: wireDecorations([null, 'xy', 7]),
    };
    const node: ConvertedNode = {
      treeKey: '0',
      id: '',
      type: 'block',
      style: {},
      children: [],
      convertedFrom: provenance,
    };
    // A plain node-style result has no provenance slot; the union is keyed by it.
    const plainStyle: NodeStyleResult = { style: {} };
    expect('convertedFrom' in plainStyle).toBe(false);
    expect('convertedFrom' in styleResult).toBe(true);
    expect(styleResult.convertedFrom).toBe(node.convertedFrom);
    expect(node.convertedFrom?.customEvidence).toEqual({ retained: true });
    expectTypeOf<NodeStyleEvidence['convertedFrom']>().toEqualTypeOf<NonNullable<ConvertedNode['convertedFrom']>>();
  });

  it('gives the image stage its own result contract without claiming mixed decorations are validated CSS', () => {
    expectTypeOf<ReturnType<typeof convertNodeImage>>().toEqualTypeOf<NodeImageResult>();
    const result: NodeImageResult = {
      emptyPaint: false,
      imageDecorations: wireDecorations([null, undefined, 'xy', 7, false]),
    };
    expect(result.imageDecorations.kind).toBe('wire');
    expect(result.imageDecorations.values).toHaveLength(5);
  });
});
