import { describe, expect, expectTypeOf, it } from 'vitest';
import type { resolvePaddedImage } from '../../src/core/conversion/rules/layout/image-consumption.mts';
import type { createPlainShapeImageResolver } from '../../src/core/conversion/rules/layout/plain-shape-image.mts';
import type { createProgressImageResolver } from '../../src/core/conversion/rules/layout/progress-image.mts';
import type { resolveInnerGlowSvg } from '../../src/core/conversion/rules/paint/inner-glow-svg.mts';
import type { restoreGradientStroke } from '../../src/core/conversion/rules/paint/source-decoration.mts';
import type {
  VectorAliasIndex,
  VectorFactIndex,
  VectorFactRecords,
  VectorFactValue,
  VectorIndex,
} from '../../src/core/source/vector-index.mts';
import { readVectorAlias, readVectorFact, scanVectorFacts } from '../../src/core/source/vector-index.mts';

const shapeFact = { color: 'rgba(1,2,3,1)', radius: 4, circle: false } as unknown as VectorFactRecords['shape'];

describe('mixed index readers separate typed facts from alias values', () => {
  it('returns the exact fact record and keeps the null tombstone', () => {
    const index = {
      'shape:alpha': shapeFact,
      'shape:conflict': null,
      'https://cdn.test/a.png': shapeFact,
    } as VectorIndex;
    expect(readVectorFact(index, 'shape', 'alpha')).toBe(shapeFact);
    expect(readVectorFact(index, 'shape', 'conflict')).toBeNull();
    expect(readVectorFact(index, 'shape', 'missing')).toBeUndefined();
    expectTypeOf(readVectorFact(index, 'shape', 'alpha')).toEqualTypeOf<VectorFactValue<'shape'>>();
  });

  it('scans only own enumerable slots for the prefix in key order', () => {
    const inline = {
      kind: 'text',
      text: 'x',
      frame: { x: 0, y: 0, width: 1, height: 1 },
      parentId: 'p',
    } as VectorFactRecords['inline'];
    const index = {
      'shape:first': shapeFact,
      'inline:b': inline,
      'inline:a': null,
    } as VectorIndex;
    const seen: [string, unknown][] = [];
    scanVectorFacts(index, 'inline', (key, value) => seen.push([key, value]));
    expect(seen).toEqual([
      ['inline:b', inline],
      ['inline:a', null],
    ]);
    const inherited = Object.assign(Object.create({ 'inline:proto': inline }), { 'inline:own': inline });
    const own: string[] = [];
    scanVectorFacts(inherited, 'inline', (key) => own.push(key));
    expect(own).toEqual(['inline:own']);
    scanVectorFacts(null, 'inline', () => {
      throw new Error('null index must not visit');
    });
  });

  it('reads an undefined identity without touching the index and keeps one read otherwise', () => {
    const reads: string[] = [];
    const index = new Proxy(
      { 'shape:alpha': shapeFact },
      {
        get(target, key, receiver) {
          reads.push(String(key));
          return Reflect.get(target, key, receiver);
        },
      }
    );
    expect(readVectorFact(index, 'shape', undefined)).toBeUndefined();
    expect(reads).toEqual([]);
    expect(readVectorFact(index, 'shape', 'alpha')).toBe(shapeFact);
    expect(reads).toEqual(['shape:alpha']);
  });

  it('keeps the existing key coercion, including the Symbol failure', () => {
    const numeric = { 'shape:17': shapeFact } as VectorIndex;
    expect(readVectorFact(numeric, 'shape', 17)).toBe(shapeFact);
    expect(() => readVectorFact(numeric, 'shape', Symbol('id'))).toThrow(TypeError);
    expect(readVectorFact(null, 'shape', 'alpha')).toBeUndefined();
    expect(readVectorFact(undefined, 'shape', 'alpha')).toBeUndefined();
  });

  it('shares producer-owned minimal fact views with the image and decoration consumers', () => {
    expectTypeOf<VectorFactIndex<'image'>[`image:${string}`]>().toEqualTypeOf<VectorFactValue<'image'>>();
    expectTypeOf<VectorFactIndex<'shape'>[`shape:${string}`]>().toEqualTypeOf<VectorFactValue<'shape'>>();
    expectTypeOf<NonNullable<Parameters<typeof resolvePaddedImage>[1]>>().toEqualTypeOf<
      VectorAliasIndex & VectorFactIndex<'image'>
    >();
    expectTypeOf<NonNullable<Parameters<ReturnType<typeof createPlainShapeImageResolver>>[1]>>().toEqualTypeOf<
      VectorAliasIndex & VectorFactIndex<'shape'>
    >();
    expectTypeOf<NonNullable<Parameters<ReturnType<typeof createProgressImageResolver>>[1]>>().toEqualTypeOf<
      VectorAliasIndex & VectorFactIndex<'shape'>
    >();
    expectTypeOf<NonNullable<Parameters<typeof restoreGradientStroke>[2]['layerDataIndex']>>().toEqualTypeOf<
      VectorFactIndex<'gradientStroke' | 'shapeGroupSvg' | 'notch'>
    >();
    expectTypeOf<NonNullable<Parameters<typeof resolveInnerGlowSvg>[1]>>().toEqualTypeOf<
      VectorFactIndex<'innerGlowSvg'>
    >();
    expectTypeOf<keyof VectorFactIndex<'image'>>().toEqualTypeOf<`image:${string}`>();
  });

  it('keeps inherited slot reads rather than introducing an own-property gate', () => {
    const reads: string[] = [];
    const prototype = {
      get 'shape:alpha'() {
        reads.push('fact');
        return shapeFact;
      },
      get alias() {
        reads.push('alias');
        return shapeFact;
      },
    };
    const index = Object.create(prototype);
    expect(readVectorFact(index, 'shape', 'alpha')).toBe(shapeFact);
    expect(readVectorAlias(index, 'alias')).toBe(shapeFact);
    expect(reads).toEqual(['fact', 'alias']);
    Object.defineProperty(index, 'shape:alpha', { value: null });
    expect(readVectorFact(index, 'shape', 'alpha')).toBeNull();
    expect(reads).toEqual(['fact', 'alias']);
  });

  it('keeps alias lookups as untyped values, never as compiled evidence', () => {
    const index = { 'https://cdn.test/a.png': { arbitrary: true }, 'shape:alpha': shapeFact } as VectorIndex;
    expect(readVectorAlias(index, 'https://cdn.test/a.png')).toEqual({ arbitrary: true });
    expect(readVectorAlias(index, 'missing')).toBeUndefined();
    expect(readVectorAlias(null, 'https://cdn.test/a.png')).toBeUndefined();
    expectTypeOf(readVectorAlias(index, 'x')).toBeUnknown();
  });
});
