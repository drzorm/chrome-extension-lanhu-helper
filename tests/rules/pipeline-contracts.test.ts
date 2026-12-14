import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ConvertedNode } from '../../src/core/conversion/converted-node.mts';
import type { ConversionInput, ConversionResult, PreparedSourceTree } from '../../src/core/conversion/ir.mts';
import type { ConversionStages, TreeResolvers } from '../../src/core/conversion/pipeline.mts';
import { runConversionPipeline } from '../../src/core/conversion/pipeline.mts';
import {
  adaptDdsConversionInput,
  createDdsSourceAdapter,
  type DdsSourceAdapter,
} from '../../src/core/source/adapters/dds-conversion.mts';
import {
  type AdaptedVectorDocument,
  adaptVectorDocument,
  type VectorLayer,
} from '../../src/core/source/adapters/vector-document.mts';
import { type CanonicalPsLayer, indexCanonicalPsBoard } from '../../src/core/source/ps/canonical-board.mts';

describe('source adapter and conversion pipeline contracts', () => {
  it('adapts raw DDS input into the lightweight conversion input', () => {
    expectTypeOf(adaptDdsConversionInput({ schema: {}, imageData: {}, options: {} })).toEqualTypeOf<ConversionInput>();
    expectTypeOf(createDdsSourceAdapter(() => [])).toEqualTypeOf<DdsSourceAdapter>();
    expectTypeOf<ConversionResult>().toEqualTypeOf<ConvertedNode[]>();
    expectTypeOf<TreeResolvers>().not.toBeAny();
  });

  it('keeps vector source nodes as raw indexed views', () => {
    expectTypeOf(adaptVectorDocument({ info: [] })).toEqualTypeOf<AdaptedVectorDocument>();
    expectTypeOf(adaptVectorDocument(null).nodes).toEqualTypeOf<VectorLayer[]>();
  });

  it('retains canonical PS source types and original references without a downstream cast', () => {
    const adapted = adaptVectorDocument({ board: { isPage: true, id: 'board', layers: [{ id: 'child' }] } });
    const canonical = indexCanonicalPsBoard<VectorLayer>(adapted.document);
    expectTypeOf(canonical.psNodes).toEqualTypeOf<VectorLayer[]>();
    expectTypeOf(indexCanonicalPsBoard(null).psNodes).toEqualTypeOf<CanonicalPsLayer[]>();
    interface CustomLayer extends CanonicalPsLayer {
      custom: { retained: boolean };
      layers?: CustomLayer[];
      isPage?: boolean;
    }
    const child: CustomLayer = { id: 'child', custom: { retained: true } };
    const board: CustomLayer = { id: 'board', isPage: true, custom: { retained: false }, layers: [child] };
    const specific = indexCanonicalPsBoard<CustomLayer>({ board });
    expectTypeOf<(typeof specific.psNodes)[number]['custom']>().toEqualTypeOf<{ retained: boolean }>();
    expect(specific.psNodes).toEqual([board, child]);
    expect(specific.psNodes[0]).toBe(board);
    expect(specific.psNodes[1]).toBe(child);
    expect(canonical.psNodes[0]).toBe(adapted.document?.board);
  });

  it('requires ordered stages to consume and return the prepared source IR', () => {
    const prepared: PreparedSourceTree = {
      sourceLayoutStyles: new Map(),
      completeExports: new Map(),
      omittedArtworkNodes: new Set(),
    };
    const stages = {
      prepare: (_input: ConversionInput): PreparedSourceTree => prepared,
      parse: (_input: ConversionInput, facts: PreparedSourceTree): ConvertedNode | null => {
        expect(facts).toBe(prepared);
        return null;
      },
      insertPageBand: (_root: ConvertedNode, _index: unknown): void => {},
      insertOmittedLines: (_root: ConvertedNode, _index: unknown): void => {},
      applyWrapperShadows: (_root: ConvertedNode, _index: unknown): void => {},
      finish: (_root: ConvertedNode): void => {},
    } satisfies ConversionStages;
    expectTypeOf(runConversionPipeline(adaptDdsConversionInput({ schema: null }), stages)).toEqualTypeOf<
      ConvertedNode[]
    >();
  });
});
