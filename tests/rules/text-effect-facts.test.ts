import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  compileInsetGradientFrame,
  compileOutsetTextFrame,
} from '../../src/core/conversion/rules/paint/frame-effects.mts';
import {
  compileGradientText,
  type TextPaintEvidence,
} from '../../src/core/conversion/rules/typography/gradient-text.mts';
import {
  type EffectFactIndex,
  type matchFrameEffect,
  matchTextEffect,
} from '../../src/core/source/ps/effect-match.mts';
import {
  compileFrameEffect,
  compileTextEffects,
  type FrameEffectFactRecord,
  type FrameEffectFacts,
  type TextEffectFactRecord,
} from '../../src/core/source/ps/layer-effects.mts';
import type { PsSourceBounds } from '../../src/core/source/ps/placed-image.mts';
import type { VectorFacts } from '../../src/core/source/vector-index.mts';

const gradientFill = () => ({
  enabled: true,
  type: 'linear',
  align: true,
  angle: { value: 90 },
  reverse: false,
  gradient: {
    colors: [
      { color: { red: 0, green: 0, blue: 0 }, location: 0 },
      { color: { red: 255, green: 255, blue: 255 }, location: 4096 },
    ],
  },
});
const generatedStyle = () => ({
  backgroundImage:
    'linear-gradient(180deg, rgba(0,0,0,1) 0%, rgba(0,0,0,1) 0%, rgba(255,255,255,1) 100%, rgba(255,255,255,1) 100%)',
  textShadow: '0px 3px 5px rgba(0,21,26,0.7)',
});

describe('source text/frame facts are the compiler input contract', () => {
  it('shares one container view between the index producer and the matcher', () => {
    expectTypeOf<TextEffectFactRecord['bounds']>().toEqualTypeOf<PsSourceBounds>();
    expectTypeOf<FrameEffectFactRecord['bounds']>().toEqualTypeOf<PsSourceBounds>();
    expectTypeOf<ReturnType<typeof compileTextEffects>>().toEqualTypeOf<Pick<
      TextEffectFactRecord,
      'gradient' | 'shadow' | 'glow' | 'glowBlocked' | 'frame' | 'opacity'
    > | null>();
    expectTypeOf<FrameEffectFacts>().toEqualTypeOf<Omit<FrameEffectFactRecord, 'bounds'>>();
    expectTypeOf<EffectFactIndex>().toEqualTypeOf<Pick<VectorFacts, 'frameEffects' | 'textEffects'>>();
    expectTypeOf<Parameters<typeof matchTextEffect>[1]>().toEqualTypeOf<EffectFactIndex | null | undefined>();
    expectTypeOf<Parameters<typeof matchFrameEffect>[1]>().toEqualTypeOf<EffectFactIndex | null | undefined>();
  });

  it('accepts producer and matcher signatures without casting the whole evidence object', () => {
    expectTypeOf<ReturnType<typeof compileTextEffects>>().toExtend<TextPaintEvidence | null>();
    expectTypeOf<ReturnType<typeof matchTextEffect>>().toExtend<Parameters<typeof compileGradientText>[1]>();
    type MatchedText = NonNullable<ReturnType<typeof matchTextEffect>>;
    expectTypeOf<MatchedText['frame']>().toExtend<Parameters<typeof compileOutsetTextFrame>[1]>();
    expectTypeOf<ReturnType<typeof matchFrameEffect>>().toExtend<Parameters<typeof compileInsetGradientFrame>[1]>();
    expect(compileGradientText({}, compileTextEffects({})).kind).toBe('skipped');
  });

  it('keeps a source shadow color that changes after its gate nullable and preserves native failure', () => {
    let reads = 0;
    const facts = compileTextEffects({
      type: 'textLayer',
      layerEffects: {
        gradientFill: gradientFill(),
        dropShadow: {
          enabled: true,
          distance: 3,
          blur: 5,
          chokeMatte: 0,
          opacity: { value: 70 },
          localLightingAngle: { value: 90 },
          get color() {
            return ++reads === 1 ? { red: 0, green: 21, blue: 26 } : null;
          },
        },
      },
    });
    expect(reads).toBe(2);
    expect(facts?.shadow?.color).toBeNull();
    expect(() => compileGradientText(generatedStyle(), facts)).toThrow(TypeError);
    expect(compileGradientText({ ...generatedStyle(), filter: 'existing' }, facts).kind).toBe('applied');
  });

  it('keeps source outset and inset colors nullable without adding a rejection fallback', () => {
    const frame = (style: string) => {
      let reads = 0;
      return {
        enabled: true,
        style,
        paintType: 'gradientFill',
        size: 2,
        gradient: gradientFill().gradient,
        get color() {
          return ++reads === 1 ? { red: 1, green: 2, blue: 3 } : null;
        },
      };
    };
    const text = compileTextEffects({ type: 'textLayer', layerEffects: { frameFX: frame('outsetFrame') } });
    const inset = compileFrameEffect({ layerEffects: { frameFX: frame('insetFrame') } });
    expect(text?.frame?.color).toBeNull();
    expect(inset?.color).toBeNull();
    expect(() => compileOutsetTextFrame({ width: '2', color: '1,2,3,1' }, text?.frame)).toThrow(TypeError);
    expect(() => compileInsetGradientFrame({ width: '2', color: '1,2,3,1' }, inset)).toThrow(TypeError);
    expect(compileOutsetTextFrame({ width: '3', color: '1,2,3,1' }, text?.frame)).toBeNull();
    expect(compileInsetGradientFrame({ width: '3', color: '1,2,3,1' }, inset)).toBeNull();
  });

  it('carries only valid PS text layer opacity without requiring layerEffects', () => {
    expect(
      compileTextEffects({ type: 'textLayer', blendOptions: { opacity: { value: 60, units: 'percentUnit' } } })
    ).toEqual({ opacity: 0.6 });
    expect(
      compileTextEffects({
        type: 'textLayer',
        layerEffects: { gradientFill: gradientFill() },
        blendOptions: { opacity: { value: 60, units: 'percentUnit' } },
      })
    ).toMatchObject({ opacity: 0.6 });
    for (const blendOptions of [
      { opacity: { value: 100, units: 'percentUnit' } },
      { opacity: { value: 0, units: 'percentUnit' } },
      { opacity: { value: 60, units: 'ratio' } },
      { opacity: null },
      { opacity: [] },
      [],
      'invalid',
    ]) {
      expect(compileTextEffects({ type: 'textLayer', blendOptions }), JSON.stringify(blendOptions)).toBeNull();
    }
  });

  it('retains a changing stop position through the existing JSON match and null arithmetic', () => {
    let reads = 0;
    const fill = gradientFill();
    Object.defineProperty(fill.gradient.colors[0], 'location', {
      get: () => (++reads <= 3 ? 0 : Number.NaN),
    });
    const facts = compileTextEffects({ type: 'textLayer', layerEffects: { gradientFill: fill } });
    expect(reads).toBe(4);
    expect(facts?.gradient?.stops[0].position).toBeNaN();
    const matched = matchTextEffect(
      { rowDims: { left: 0, top: 0, width: 80, height: 40 }, data: { value: 'Example' } },
      { textEffects: [{ ...facts, bounds: { left: 0, top: 0, right: 80, bottom: 40 }, text: 'Example' }] }
    );
    expect(matched?.gradient?.stops[0].position).toBeNull();
    expect(compileGradientText(generatedStyle(), matched).kind).toBe('applied');
  });
});
