import { describe, expect, expectTypeOf, it } from 'vitest';
import { resolveSourceBox } from '../../src/core/conversion/rules/layout/match-source-box.mts';
import { compileSourceBox, type SourceBoxEvidence } from '../../src/core/source/box-evidence.mts';
import { isRectangle } from '../../src/core/source/rectangle.mts';
import type { VectorFactIndex } from '../../src/core/source/vector-index.mts';

type BoxIndex = NonNullable<Parameters<typeof resolveSourceBox>[1]>;

const frame = () => ({ x: 10, y: 20, width: 80, height: 40 });
const shape = (overrides: Record<string, unknown> = {}) => ({
  type: 'shape',
  ddsType: 'rectangle',
  layerOriginFrame: frame(),
  ...overrides,
});
const node = (style: Record<string, unknown>) => ({
  layerId: 'box',
  type: 'block',
  style: { boxSizing: 'border-box', width: 80, height: 40, ...style },
  bounds: { left: 10, top: 20, width: 80, height: 40 },
});
const square = (cornerRadius: number) => ({
  isClosed: true,
  points: [
    { point: { x: 1, y: 0 }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius },
    { point: { x: 1, y: 1 }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius },
    { point: { x: 0, y: 1 }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius },
    { point: { x: 0, y: 0 }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius },
  ],
});

describe('source box evidence view', () => {
  it('accepts the producer record in the consumer index', () => {
    expectTypeOf<BoxIndex>().toEqualTypeOf<VectorFactIndex<'box'>>();
    const proof = compileSourceBox(
      shape({ borders: [{ type: 'color', position: 'outside', thickness: 2, color: { r: 1, g: 2, b: 3, a: 1 } }] }),
      isRectangle
    );
    expectTypeOf(proof).toEqualTypeOf<SourceBoxEvidence | null>();
    const index: BoxIndex = { 'box:box': proof };
    expect(index['box:box']).toBe(proof);
  });

  it('proves a centered 1px stroke only from its expanded export frame', () => {
    const layer = shape({
      ddsOriginFrame: { x: 9, y: 19, width: 82, height: 42 },
      fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
      borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 8, g: 112, b: 255, a: 1 } }],
    });
    const proof = compileSourceBox(layer, isRectangle);
    expect(proof?.centered).toEqual({ width: 1, color: [8, 112, 255, 1] });
    expect(
      resolveSourceBox(node({ border: '1px solid rgba(8,112,255,1)', backgroundColor: 'rgba(255,255,255,1)' }), {
        'box:box': proof,
      })
    ).toEqual({
      centeredBorder: '1px solid rgba(8, 112, 255, 0.5)',
      centeredOuterShadow: '0 0 0 1px rgba(8, 112, 255, 0.5)',
    });
    expect(
      resolveSourceBox(
        node({
          border: '1px solid rgba(8,112,255,1)',
          backgroundColor: 'rgba(255,255,255,1)',
          borderTop: '1px solid rgba(8,112,255,1)',
        }),
        { 'box:box': proof }
      )
    ).toBeNull();
    expect(
      resolveSourceBox(node({ border: '1px solid rgba(8,112,255,1)', backgroundColor: 'transparent' }), {
        'box:box': proof,
      })
    ).toBeNull();
    expect(
      compileSourceBox(
        shape({
          ddsOriginFrame: { x: 9, y: 19, width: 83, height: 42 },
          fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
          borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 8, g: 112, b: 255, a: 1 } }],
        }),
        isRectangle
      )
    ).toBeNull();
  });

  it('proves a centered stroke around an unpainted transparent box and keeps fill mismatches unproven', () => {
    const layer = shape({
      ddsOriginFrame: { x: 9, y: 19, width: 82, height: 42 },
      borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 8, g: 112, b: 255, a: 1 } }],
    });
    const proof = compileSourceBox(layer, isRectangle);
    expect(proof?.centered).toEqual({ width: 1, color: [8, 112, 255, 1], transparent: true });
    expect(resolveSourceBox(node({ border: '1px solid rgba(8,112,255,1)' }), { 'box:box': proof })).toEqual({
      centeredBorder: '1px solid rgba(8, 112, 255, 0.5)',
      centeredOuterShadow: '0 0 0 1px rgba(8, 112, 255, 0.5)',
    });
    expect(
      resolveSourceBox(node({ border: '1px solid rgba(8,112,255,1)', backgroundColor: 'transparent' }), {
        'box:box': proof,
      })
    ).toEqual({
      centeredBorder: '1px solid rgba(8, 112, 255, 0.5)',
      centeredOuterShadow: '0 0 0 1px rgba(8, 112, 255, 0.5)',
    });
    expect(
      resolveSourceBox(node({ border: '1px solid rgba(8,112,255,1)', backgroundColor: 'rgba(255,255,255,1)' }), {
        'box:box': proof,
      })
    ).toBeNull();
    expect(
      resolveSourceBox(
        node({ border: '1px solid rgba(8,112,255,1)', background: 'url(https://example.invalid/a.png)' }),
        {
          'box:box': proof,
        }
      )
    ).toBeNull();
    for (const fills of [
      [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 }, opacity: 0.5 }],
      [{ type: 'image' }],
      [{ type: 'gradient', gradient: { colors: [] } }],
      { type: 'color' },
      'fills',
    ]) {
      expect(compileSourceBox({ ...layer, fills }, isRectangle)).toBeNull();
    }
    const disabled = compileSourceBox(
      {
        ...layer,
        fills: [{ type: 'color', isEnabled: false, color: { r: 255, g: 255, b: 255, a: 1 } }],
      },
      isRectangle
    );
    expect(disabled?.centered).toEqual({ width: 1, color: [8, 112, 255, 1], transparent: true });
  });

  it('reads fills once for a centered proof and not at all when border gates fail', () => {
    let reads = 0;
    const layer = {
      ...shape({
        ddsOriginFrame: { x: 9, y: 19, width: 82, height: 42 },
        borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 8, g: 112, b: 255, a: 1 } }],
      }),
      get fills() {
        reads++;
        return undefined;
      },
    };
    expect(compileSourceBox(layer, isRectangle)?.centered).toEqual({
      width: 1,
      color: [8, 112, 255, 1],
      transparent: true,
    });
    expect(reads).toBe(1);
    reads = 0;
    const outside = {
      ...shape({
        borders: [{ type: 'color', position: 'outside', thickness: 2, color: { r: 1, g: 2, b: 3, a: 1 } }],
      }),
      get fills() {
        reads++;
        return undefined;
      },
    };
    expect(compileSourceBox(outside, isRectangle)?.outside).toEqual({ width: 2, color: [1, 2, 3, 1] });
    expect(reads).toBe(0);
  });

  it('proves an outside stroke from the producer record without copying it', () => {
    const layer = shape({
      borders: [{ type: 'color', position: 'outside', thickness: 2, color: { r: 1, g: 2, b: 3, a: 1 } }],
    });
    const proof = compileSourceBox(layer, isRectangle);
    // The published frame is a copy; the consumer must read values, not identity.
    expect(proof?.frame).toEqual(frame());
    expect(proof?.frame).not.toBe(layer.layerOriginFrame);
    expect(proof?.outside).toEqual({ width: 2, color: [1, 2, 3, 1] });
    const result = resolveSourceBox(node({ border: '2px solid rgba(1,2,3,1)' }), { 'box:box': proof });
    expect(result).toEqual({ outline: '2px solid rgba(1,2,3,1)' });
  });

  it('proves a clipped radius from the producer record', () => {
    const proof = compileSourceBox(shape({ hasClippingMask: true, radius: 4 }), isRectangle);
    expect(proof?.clip).toBe(4);
    expect(proof?.outside).toBeNull();
    expect(resolveSourceBox(node({ borderRadius: '4px' }), { 'box:box': proof })).toEqual({ clip: true });
    // A different declared radius keeps the original style.
    expect(resolveSourceBox(node({ borderRadius: '5px' }), { 'box:box': proof })).toBeNull();
  });

  it('reads a uniform mask radius from the rectangle points', () => {
    const proof = compileSourceBox(shape({ hasClippingMask: true, ...square(4) }), isRectangle);
    expect(proof?.clip).toBe(4);
    // Square masks stay unclipped rather than gaining a zero-radius proof.
    expect(compileSourceBox(shape({ hasClippingMask: true, ...square(0) }), isRectangle)).toBeNull();
  });

  it('adds the proven mask radius only when a covering image supplies the paint', () => {
    const proof = compileSourceBox(shape({ hasClippingMask: true, ...square(4) }), isRectangle);
    const overflowing = { bounds: { left: 12, top: 22, width: 78, height: 44 } };
    const covering = {
      ...node({
        background: 'url(https://example.invalid/mask.png) 100% no-repeat',
        backgroundSize: '100% 100%',
      }),
      children: [overflowing],
    };
    expect(resolveSourceBox(covering, { 'box:box': proof })).toEqual({ clip: true, radius: 4 });
    // A plate whose children stay inside gains no visible clip and keeps its style.
    expect(
      resolveSourceBox(
        { ...covering, children: [{ bounds: { left: 20, top: 25, width: 10, height: 10 } }] },
        {
          'box:box': proof,
        }
      )
    ).toBeNull();
    // A declared radius must still match the source; no implicit fallback.
    expect(
      resolveSourceBox({ ...covering, ...node({ ...covering.style, borderRadius: '5px' }) }, { 'box:box': proof })
    ).toBeNull();
    expect(
      resolveSourceBox(
        {
          ...node({ background: 'url(https://example.invalid/mask.png) 100% no-repeat', backgroundSize: '50% 50%' }),
          children: [overflowing],
        },
        { 'box:box': proof }
      )
    ).toBeNull();
  });
});
