import { expectTypeOf, it } from 'vitest';
import type { DdsConversionPayload, DdsNode } from '../../src/core/source/adapters/dds-conversion.mts';
import type { VectorIndex } from '../../src/core/source/vector-index.mts';
import type {
  TreeConversionRequest,
  TreeConversionRequestView,
  TreeConversionSnapshot,
} from '../../src/extension/background/tree-conversion.mts';

it('names the raw source and message views without validating or copying them', () => {
  expectTypeOf<DdsConversionPayload['schema']>().toEqualTypeOf<DdsNode | null | undefined>();
  expectTypeOf<TreeConversionSnapshot['data']>().toEqualTypeOf<DdsNode | null | undefined>();
  expectTypeOf<TreeConversionSnapshot['layerDataIndex']>().toEqualTypeOf<VectorIndex | null | undefined>();
  expectTypeOf<TreeConversionRequestView['type']>().toEqualTypeOf<unknown>();
  expectTypeOf<TreeConversionRequest['type']>().toEqualTypeOf<'CONVERT_TREE'>();
  expectTypeOf<TreeConversionSnapshot['imageData']>().toEqualTypeOf<unknown>();
});
