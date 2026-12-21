import { describe, expect, it } from 'vitest';
import { resolvePlainMaskBackground } from '../../src/core/conversion/rules/paint/plain-mask-background.mts';
import type { compileRoundedShape } from '../../src/core/source/rounded-shape.mts';

type ShapeEvidence = NonNullable<ReturnType<typeof compileRoundedShape>>;

const url = 'https://assets.test/mask.png';
const frame = { x: 10, y: 20, width: 80, height: 40 };
const evidence = (overrides: Record<string, unknown> = {}) =>
  ({
    circle: false,
    radius: 3,
    color: 'rgba(255,255,255,1)',
    layer: {
      layerOriginFrame: { ...frame },
      ddsImage: { imageUrl: url, size: { width: 80, height: 40 } },
      hasClippingMask: true,
    },
    ...overrides,
  }) as ShapeEvidence;
const node = (overrides: Record<string, unknown> = {}) => ({
  type: 'lanhublock',
  rowDims: { left: 10, top: 20, width: 80, height: 40 },
  props: { style: {} },
  ...overrides,
});
const style = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  background: `url("${url}") 100% no-repeat`,
  backgroundSize: '100% 100%',
  width: 80,
  height: 40,
  ...overrides,
});
const keys = (value: string) => [value];
const run = (n = node(), e = evidence(), s = style()) => resolvePlainMaskBackground(n, e, s, keys);

describe('plain clipping-mask background', () => {
  it('accepts only the proven white uniform-radius source mask', () => {
    expect(run()).toEqual({ backgroundColor: 'rgba(255,255,255,1)', borderRadius: '3px', overflow: 'hidden' });
    expect(run(node(), evidence({ circle: true, radius: null }))).toBeNull();
    expect(run(node(), evidence({ radius: 0 }))).toBeNull();
    // The plate proof names one uniform radius; per-corner evidence keeps the bitmap.
    const perCorner = { ...evidence(), radius: undefined, radii: [3, 3, 3, 3] } as unknown as ShapeEvidence;
    expect(run(node(), perCorner)).toBeNull();
    expect(run(node(), evidence({ color: 'rgba(254,255,255,1)' }))).toBeNull();
    expect(run(node(), evidence({ layer: { ...evidence().layer, hasClippingMask: false } }))).toBeNull();
    expect(run(node({ type: 'lanhuimage' }))).toBeNull();
    expect(run(node({ loopType: true }))).toBeNull();
    expect(run(node({ condition: 'item.x' }))).toBeNull();
    expect(run(node({ styleObj: { width: 'item.width' } }))).toBeNull();
    expect(run(node({ props: { styleObj: { width: 'item.width' } } }))).toBeNull();
    expect(run(node(), evidence({ layer: { ...evidence().layer, hasClippingMask: true }, kind: 'paint' }))).toBeNull();
  });

  it('keeps URL, border, coverage and radius gates while returning the exact CSS patch', () => {
    expect(run(node(), evidence(), style({ backgroundColor: 'white' }))).toBeNull();
    expect(run(node(), evidence(), style({ background: 'none' }))).toBeNull();
    expect(run(node(), evidence(), style({ background: 'url(other) 100% no-repeat' }))).toBeNull();
    expect(
      run(node(), evidence({ layer: { ...evidence().layer, ddsImage: { imageUrl: 'https://assets.test/other.png' } } }))
    ).toBeNull();
    expect(run(node(), evidence(), style({ transform: 'translateX(1px)' }))).toBeNull();
    expect(run(node(), evidence(), style({ transform: 'none' }))).not.toBeNull();
    expect(run(node(), evidence(), style({ borderTopWidth: 1 }))).toBeNull();
    expect(run(node(), evidence(), style({ border: '1px solid red' }))).toBeNull();
    expect(run(node(), evidence(), style({ border: 'none' }))).not.toBeNull();
    expect(run(node(), evidence(), style({ borderRadius: '3px' }))).not.toBeNull();
    expect(run(node(), evidence(), style({ borderRadius: '4px' }))).toBeNull();
    expect(run(node(), evidence(), style({ borderRadius: '3px 3px 3px 3px 3px' }))).toBeNull();
    expect(run(node({ rowDims: { left: 11, top: 20, width: 80, height: 40 } }))).toBeNull();
    expect(run(node(), evidence(), style({ width: 81 }))).toBeNull();
    expect(run(node(), evidence(), style({ backgroundSize: '80px 40px' }))).toBeNull();
    expect(run(node(), evidence(), { ...style(), background: `url("${url}?x") 100% no-repeat` })).toBeNull();
  });

  it('pins flex shrink for auto-sized masks that gain overflow clipping', () => {
    const auto: Record<string, unknown> = { ...style() };
    delete auto.width;
    delete auto.height;
    expect(run(node(), evidence(), auto)).toEqual({
      backgroundColor: 'rgba(255,255,255,1)',
      borderRadius: '3px',
      overflow: 'hidden',
      flexShrink: 0,
    });
    expect(run(node(), evidence(), style())).not.toHaveProperty('flexShrink');
  });
});
