import { describe, expect, it } from 'vitest';
import { createPlainShapeImageResolver } from '../../src/core/conversion/rules/layout/plain-shape-image.mts';
import { createShapeSlicePaintResolver } from '../../src/core/conversion/rules/paint/slice-proof-resolvers.mts';
import { compileRoundedShape } from '../../src/core/source/rounded-shape.mts';

const url = 'https://assets.test/mask.png';
const lineUrl = 'https://assets.test/line.png';
const frame = { x: 240, y: 565, width: 832, height: 586 };
const white = { r: 255, g: 255, b: 255, a: 1 };
const grey = { r: 242, g: 243, b: 245, a: 1 };
const points = (radius: number) => [
  { point: { x: 0, y: 0 }, cornerRadius: radius },
  { point: { x: 1, y: 0 }, cornerRadius: radius },
  { point: { x: 1, y: 1 }, cornerRadius: radius },
  { point: { x: 0, y: 1 }, cornerRadius: radius },
];
const fill = (color: typeof white) => [{ type: 'color', fillType: 0, opacity: 1, isEnabled: true, color }];
const base = (overrides: Record<string, unknown> = {}) => ({
  type: 'shape',
  isClosed: true,
  booleanOperation: -1,
  exportable: false,
  isVisible: true,
  hasClippingMask: true,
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
  layerOriginFrame: frame,
  ddsOriginFrame: frame,
  ddsImage: { imageUrl: url, size: { width: 832, height: 586 } },
  points: points(4),
  ...overrides,
});
const identity = (value: string) => [value];

describe('plain shape evidence and role-specific consumers', () => {
  it('proves a white clipping-mask plate and a zero-radius divider', () => {
    const mask = compileRoundedShape(base());
    expect(mask).toMatchObject({ color: 'rgba(255,255,255,1)', radius: 4, circle: false });
    const line = compileRoundedShape(
      base({
        hasClippingMask: false,
        width: 782,
        height: 1,
        layerOriginFrame: { x: 266, y: 710, width: 782, height: 1 },
        ddsOriginFrame: { x: 266, y: 710, width: 782, height: 1 },
        ddsImage: { imageUrl: lineUrl, size: { width: 782, height: 1 } },
        fills: fill(grey),
        points: points(0),
      })
    );
    expect(line).toMatchObject({ color: 'rgba(242,243,245,1)', radius: 0, circle: false });
  });

  it('keeps borders, effects, cropped exports and unequal corners on the bitmap', () => {
    expect(compileRoundedShape(base({ borders: [{ type: 'color', isEnabled: true, color: white }] }))).toBeNull();
    expect(compileRoundedShape(base({ shadow: [{ type: 'color', isEnabled: true, color: white }] }))).toBeNull();
    expect(compileRoundedShape(base({ ddsImage: { imageUrl: url, size: { width: 831, height: 586 } } }))).toBeNull();
    expect(
      compileRoundedShape(base({ points: points(4).map((point, i) => ({ ...point, cornerRadius: i === 0 ? 3 : 4 })) }))
    ).toBeNull();
    expect(compileRoundedShape(base({ hasClippingMask: false, points: points(0) }))?.radius).toBe(0);
  });

  it('paints only an actual white mask node whose background is the mask export', () => {
    const entry = compileRoundedShape(base());
    const resolver = createShapeSlicePaintResolver({ urlKeys: identity });
    const node = {
      type: 'lanhublock',
      layerId: 'mask',
      rowDims: { left: 240, top: 565, width: 832, height: 586 },
      style: {
        width: 832,
        height: 586,
        background: `url("${url}") 100% no-repeat`,
        backgroundSize: '100% 100%',
        borderRadius: 4,
      },
    };
    expect(resolver(node, { 'shape:mask': entry }, node.style)).toEqual({
      backgroundColor: 'rgba(255,255,255,1)',
      borderRadius: '4px',
      overflow: 'hidden',
    });
    expect(resolver({ ...node, type: 'lanhuimage' }, { 'shape:mask': entry }, node.style)).toBeNull();
    const red = { ...node.style, backgroundColor: 'red' };
    expect(resolver({ ...node, style: red }, { 'shape:mask': entry }, red)).toBeNull();
    const radius = { ...node.style, borderRadius: 8 };
    expect(resolver({ ...node, style: radius }, { 'shape:mask': entry }, radius)).toBeNull();
    expect(
      resolver(
        { ...node, rowDims: { left: 1, top: 565, width: 832, height: 586 } },
        { 'shape:mask': entry },
        node.style
      )
    ).toBeNull();
  });

  it('paints a solid one-pixel shape image but not masks or larger rectangles', () => {
    const lineFrame = { x: 266, y: 710, width: 782, height: 1 };
    const lineLayer = base({
      hasClippingMask: false,
      layerOriginFrame: lineFrame,
      ddsOriginFrame: lineFrame,
      ddsImage: { imageUrl: lineUrl, size: { width: 782, height: 1 } },
      fills: fill(grey),
      points: points(0),
    });
    const entry = compileRoundedShape(lineLayer);
    const resolver = createPlainShapeImageResolver({ urlKeys: identity });
    const node = { type: 'lanhuimage', layerId: 'line', styleObj: {}, props: { styleObj: {} } };
    const style = { width: 782, height: 1 };
    expect(resolver(node, { 'shape:line': entry }, lineUrl, style)).toEqual({ backgroundColor: 'rgba(242,243,245,1)' });
    expect(resolver(node, { 'shape:line': entry }, url, style)).toBeNull();
    expect(resolver({ ...node, type: 'lanhublock' }, { 'shape:line': entry }, lineUrl, style)).toBeNull();
    expect(resolver(node, { 'shape:line': entry }, lineUrl, { ...style, border: '1px solid red' })).toBeNull();
    expect(resolver(node, { 'shape:line': entry }, lineUrl, { width: 783, height: 1 })).toBeNull();
    expect(resolver(node, { 'shape:line': entry }, lineUrl, { width: 782, height: 2 })).toBeNull();
    const maskEntry = compileRoundedShape(base());
    expect(resolver(node, { 'shape:line': maskEntry }, url, { width: 832, height: 586 })).toBeNull();
  });
});
