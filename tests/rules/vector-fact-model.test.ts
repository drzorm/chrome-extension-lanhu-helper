import { expect, expectTypeOf, it } from 'vitest';
import type { VectorAnalyzers } from '../../src/core/source/build-vector-index.mts';
import type {
  VectorFactPrefix,
  VectorFactRecords,
  VectorFacts,
  VectorIndex,
} from '../../src/core/source/vector-index.mts';

it('models every fixed fact prefix with producer-owned records', () => {
  expectTypeOf<keyof VectorFactRecords>().toEqualTypeOf<VectorFactPrefix>();
  expectTypeOf<VectorFacts['gradientStroke:layer']>().toEqualTypeOf<
    NonNullable<ReturnType<VectorAnalyzers['compile_ps_gradient_stroke']>> | null | undefined
  >();
  expectTypeOf<VectorFacts['artwork:layer']>().toEqualTypeOf<
    ReturnType<VectorAnalyzers['compile_exported_artwork']>[number] | null | undefined
  >();
  expectTypeOf<VectorFacts['merge:layer']>().toEqualTypeOf<VectorFactRecords['merge'] | null | undefined>();
  expectTypeOf<VectorIndex['https://example.test/image.png']>().toEqualTypeOf<unknown>();
});

it('retains mixed wire shape, missing facts and conflict tombstones without projections', () => {
  const index: VectorIndex = Object.create(null);
  index['merge:duplicate'] = null;
  const alias = { id: 'original', extra: { preserved: true } };
  index['https://example.test/image.png'] = alias;
  expect(index['box:missing']).toBeUndefined();
  expect(index['merge:duplicate']).toBeNull();
  expect(index['https://example.test/image.png']).toBe(alias);
  expect(JSON.stringify(index)).toBe(
    '{"merge:duplicate":null,"https://example.test/image.png":{"id":"original","extra":{"preserved":true}}}'
  );
});
