import { describe, expect, it } from 'vitest';
import type {
  GradientTextStyle,
  TextPaintEvidence,
} from '../../src/core/conversion/rules/typography/gradient-text.mts';
import { compileGradientText } from '../../src/core/conversion/rules/typography/gradient-text.mts';

const source = (): TextPaintEvidence => ({
  gradient: {
    angle: 90,
    reverse: false,
    mode: 'overlay',
    opacity: 0.29,
    stops: [
      { color: [0, 0, 0], position: 0 },
      { color: [255, 255, 255], position: 1 },
    ],
  },
});
const paint = (alpha = 1): GradientTextStyle => ({
  color: 'rgba(250,177,11,1)',
  backgroundImage: `linear-gradient(180deg,rgba(0,0,0,${alpha}) 0%,rgba(0,0,0,${alpha}) 0%,rgba(255,255,255,${alpha}) 100%,rgba(255,255,255,${alpha}) 100%)`,
});

describe('gradient text evidence boundaries', () => {
  it('compiles only an evidence-backed angle without changing its input', () => {
    const input = paint();
    const before = structuredClone(input);
    const result = compileGradientText(input, source());
    expect(result.kind).toBe('applied');
    if (result.kind === 'applied') {
      expect(result.patch.style.backgroundImage).toMatch(/^linear-gradient\(0deg, /);
      expect(result.patch.drop).toEqual([]);
    }
    expect(input).toEqual(before);
  });

  it('retains the local one-channel tolerance without widening it', () => {
    const within = source();
    const outside = source();
    if (!within.gradient || !outside.gradient) throw new Error('invalid test evidence');
    within.gradient.stops[0].color = [1, 0, 0];
    outside.gradient.stops[0].color = [1.00001, 0, 0];
    expect(compileGradientText(paint(), within).kind).toBe('applied');
    expect(compileGradientText(paint(), outside)).toEqual({ kind: 'rejected', reason: 'stop-conflict' });
  });

  it('rejects absent evidence and non-overlay translucent placeholders', () => {
    expect(compileGradientText(paint(), null)).toEqual({ kind: 'rejected', reason: 'missing-or-ambiguous-evidence' });
    const unsupported = source();
    if (!unsupported.gradient) throw new Error('invalid test evidence');
    unsupported.gradient.mode = 'multiply';
    expect(compileGradientText(paint(0.29), unsupported)).toEqual({
      kind: 'rejected',
      reason: 'unproven-translucent-fill',
    });
  });
});
