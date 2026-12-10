import { describe, expect, it } from 'vitest';
import { createProgressImageResolver } from '../../src/core/conversion/rules/layout/progress-image.mts';
import { compileRoundedShape } from '../../src/core/source/rounded-shape.mts';

const url = 'https://assets.test/progress.png';
const groupFrame = { x: 288, y: 466, width: 220, height: 8 };
const fillColor = { r: 22, g: 93, b: 255, a: 1 };
const white = { r: 255, g: 255, b: 255, a: 1 };
const points = (radius: number) => [
  { point: { x: 0, y: 0 }, cornerRadius: radius },
  { point: { x: 1, y: 0 }, cornerRadius: radius },
  { point: { x: 1, y: 1 }, cornerRadius: radius },
  { point: { x: 0, y: 1 }, cornerRadius: radius },
];
const fill = (color: typeof white) => [{ type: 'color', fillType: 0, opacity: 1, isEnabled: true, color }];
const child = (overrides: Record<string, unknown> = {}) => ({
  id: 'child',
  type: 'shape',
  isClosed: true,
  exportable: false,
  isVisible: true,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  fills: fill(white),
  borders: [],
  shadow: [],
  layers: [],
  layerOriginFrame: groupFrame,
  ddsOriginFrame: groupFrame,
  points: points(20),
  ...overrides,
});
const group = (overrides: Record<string, unknown> = {}) => ({
  id: 'group',
  type: 'layer-group',
  exportable: false,
  isVisible: true,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  fills: [],
  borders: [],
  shadow: [],
  layers: [],
  layerOriginFrame: groupFrame,
  ddsOriginFrame: groupFrame,
  ddsImage: { imageUrl: url, size: { width: 220, height: 8 } },
  ...overrides,
});
const children = (overrides: Record<string, unknown> = {}) => {
  const track = child({ id: 'track' });
  const fillLayer = child({
    id: 'fill',
    width: 95.78947368421052,
    layerOriginFrame: { ...groupFrame, width: 95.78947368421052 },
    ddsOriginFrame: { ...groupFrame, width: 95.78947368421052 },
    fills: fill(fillColor),
    ...overrides,
  });
  return new Map([['group', [track, fillLayer]]]);
};

describe('progress bar source evidence and CSS conversion', () => {
  it('proves an exact white-track + opaque-fill progress group', () => {
    const evidence = compileRoundedShape(group(), children());
    expect(evidence).toMatchObject({
      kind: 'progress',
      width: 220,
      height: 8,
      radius: 4,
      trackColor: 'rgba(255,255,255,1)',
      fillColor: 'rgba(22,93,255,1)',
      fillWidth: 95.78947368421052,
    });
  });

  it('rejects non-progress groups and unsafe children', () => {
    expect(compileRoundedShape(group({ exportable: true }), children())).toBeNull();
    expect(compileRoundedShape(group(), new Map([['group', [child({ id: 'track' })]]]))).toBeNull();
    expect(compileRoundedShape(group(), children({ fills: fill(white) }))).toBeNull();
    expect(compileRoundedShape(group(), children({ layerOriginFrame: { ...groupFrame, height: 7 } }))).toBeNull();
    expect(
      compileRoundedShape(
        group(),
        new Map([
          ['group', [child({ id: 'track' }), child({ id: 'fill', hasClippingMask: true, fills: fill(fillColor) })]],
        ])
      )
    ).toBeNull();
    expect(
      compileRoundedShape(
        group(),
        children({ points: points(3).map((p, i) => ({ ...p, cornerRadius: i === 0 ? 4 : 3 })) })
      )
    ).toBeNull();
    expect(
      compileRoundedShape(group({ ddsImage: { imageUrl: url, size: { width: 221, height: 8 } } }), children())
    ).toBeNull();
  });

  it('returns a track background and one absolute fill child', () => {
    const evidence = compileRoundedShape(group(), children());
    const resolver = createProgressImageResolver({
      urlKeys: (value) => [value],
      findLayer: (_index, value) => (value === url ? { id: 'group' } : null),
    });
    const node = { type: 'lanhuimage', layerId: 'group', styleObj: {}, props: { styleObj: {} } };
    const style = { width: 220, height: 8 };
    expect(resolver(node, { 'shape:group': evidence }, url, style)).toEqual({
      style: {
        position: 'relative',
        backgroundColor: 'rgba(255,255,255,1)',
        borderRadius: '4px',
        overflow: 'hidden',
      },
      decoration: {
        position: 'absolute',
        left: 0,
        top: 0,
        width: 95.78947368421052,
        height: 8,
        backgroundColor: 'rgba(22,93,255,1)',
        borderRadius: '4px',
        pointerEvents: 'none',
      },
    });
    expect(resolver(node, { 'shape:group': evidence }, 'https://assets.test/other.png', style)).toBeNull();
    expect(resolver({ ...node, type: 'lanhubblock' }, { 'shape:group': evidence }, url, style)).toBeNull();
    expect(resolver({ ...node, styleObj: { background: 'red' } }, { 'shape:group': evidence }, url, style)).toBeNull();
    expect(resolver(node, { 'shape:group': evidence }, url, { width: 220, height: 9 })).toBeNull();
    expect(
      resolver(node, { 'shape:group': evidence }, url, { width: 220, height: 8, border: '1px solid red' })
    ).toBeNull();
  });
});
