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
const cornerPoints = (radii: readonly [number, number, number, number]) =>
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([x, y], index) => ({
    point: { x, y },
    curveFrom: { x, y },
    curveTo: { x, y },
    hasCurveFrom: false,
    hasCurveTo: false,
    curveMode: 1,
    cornerRadius: radii[index],
  }));
const fill = (color: typeof white) => [{ type: 'color', fillType: 0, opacity: 1, isEnabled: true, color }];
const gradientFill = [
  {
    type: 'gradient',
    fillType: 1,
    opacity: 1,
    isEnabled: true,
    gradient: {
      type: 'linear',
      gradientType: 0,
      from: { x: 0.5, y: 1 },
      to: { x: 0.5, y: 0 },
      colorStops: [
        { position: 0, color: { r: 17, g: 105, b: 252, a: 1 } },
        { position: 1, color: { r: 42, g: 126, b: 254, a: 1 } },
      ],
    },
  },
];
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
  it('proves a border-only standard ellipse ring fact and rejects fill/contour conflicts', () => {
    const k = 0.2761423749153967;
    const ellipsePoints = () => [
      {
        point: { x: 0.5, y: 1 },
        curveFrom: { x: 0.5 + k, y: 1 },
        curveTo: { x: 0.5 - k, y: 1 },
        hasCurveFrom: true,
        hasCurveTo: true,
        cornerRadius: 0,
      },
      {
        point: { x: 1, y: 0.5 },
        curveFrom: { x: 1, y: 0.5 - k },
        curveTo: { x: 1, y: 0.5 + k },
        hasCurveFrom: true,
        hasCurveTo: true,
        cornerRadius: 0,
      },
      {
        point: { x: 0.5, y: 0 },
        curveFrom: { x: 0.5 - k, y: 0 },
        curveTo: { x: 0.5 + k, y: 0 },
        hasCurveFrom: true,
        hasCurveTo: true,
        cornerRadius: 0,
      },
      {
        point: { x: 0, y: 0.5 },
        curveFrom: { x: 0, y: 0.5 + k },
        curveTo: { x: 0, y: 0.5 - k },
        hasCurveFrom: true,
        hasCurveTo: true,
        cornerRadius: 0,
      },
    ];
    const ringFrame = { x: 1278, y: 206, width: 100, height: 100 };
    const stroke = {
      type: 'color',
      fillType: 0,
      isEnabled: true,
      opacity: 1,
      noiseIntensity: 0,
      noiseIndex: 0,
      position: '内边框',
      thickness: 5.216184616088867,
      color: { r: 245, g: 63, b: 63, a: 1 },
    };
    const ring = (overrides: Record<string, unknown> = {}) =>
      base({
        hasClippingMask: false,
        fills: [],
        borders: [stroke],
        points: ellipsePoints(),
        layerOriginFrame: { ...ringFrame, width: 99.97687530517578, height: 99.97687530517578 },
        ddsOriginFrame: ringFrame,
        ddsImage: { imageUrl: url, size: { width: 100, height: 100 } },
        ...overrides,
      });
    expect(compileRoundedShape(ring())).toMatchObject({
      kind: 'circleBorder',
      color: 'rgba(245,63,63,1)',
      thickness: 5.216184616088867,
    });
    expect(compileRoundedShape(ring({ rotation: 180 }))).toMatchObject({ kind: 'circleBorder' });
    for (const invalid of [
      { fills: fill(white) },
      { borders: [stroke, stroke] },
      { borders: [{ ...stroke, position: '外边框' }] },
      { borders: [{ ...stroke, thickness: 50 }] },
      { shadow: [{ type: 'color', isEnabled: true, color: white }] },
      { hasClippingMask: true },
      { opacity: 50 },
      { rotation: 30 },
      { points: cornerPoints([0, 0, 0, 0]) },
      { ddsImage: { imageUrl: url, size: { width: 90, height: 90 } } },
    ])
      expect(compileRoundedShape(ring(invalid))).toBeNull();
  });

  it('proves an outer gradient border rounded rectangle fact and rejects conflicts', () => {
    const body = { x: 811, y: 324, width: 276, height: 125 };
    const exported = { x: 809, y: 322, width: 280, height: 129 };
    const translucent = [
      {
        type: 'color',
        fillType: 0,
        isEnabled: true,
        opacity: 1,
        noiseIntensity: 0,
        noiseIndex: 0,
        color: { r: 255, g: 255, b: 255, a: 0.6 },
      },
    ];
    const outerStroke = {
      type: 'gradient',
      fillType: 1,
      isEnabled: true,
      opacity: 1,
      noiseIntensity: 0,
      noiseIndex: 0,
      position: '外边框',
      thickness: 2,
      gradient: {
        type: 'linear',
        gradientType: 0,
        from: { x: 0.5, y: -2.710505431213761e-15 },
        to: { x: 0.5, y: 1 },
        colorStops: [
          { position: 0, color: { r: 255, g: 255, b: 255, a: 1 } },
          { position: 1, color: { r: 255, g: 255, b: 255, a: 0.79 } },
        ],
      },
    };
    const card = (overrides: Record<string, unknown> = {}) =>
      base({
        hasClippingMask: false,
        layerOriginFrame: body,
        ddsOriginFrame: exported,
        ddsImage: { imageUrl: url, size: { width: exported.width, height: exported.height } },
        fills: translucent,
        borders: [outerStroke],
        points: points(4),
        radius: [4],
        ...overrides,
      });
    expect(compileRoundedShape(card())).toMatchObject({
      kind: 'outerGradientBorder',
      fill: 'rgba(255,255,255,0.6)',
      stroke: 'linear-gradient(180deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0.79) 100%)',
      thickness: 2,
      radius: 4,
    });
    for (const invalid of [
      { fills: [] },
      { fills: [...translucent, ...translucent] },
      { fills: gradientFill },
      { borders: [] },
      { borders: [outerStroke, outerStroke] },
      { borders: [{ ...outerStroke, position: '内边框' }] },
      {
        borders: [{ ...outerStroke, gradient: { ...outerStroke.gradient, from: { x: 0, y: 0 }, to: { x: 1, y: 1 } } }],
      },
      { borderOptions: { dashPattern: [4, 4] } },
      { shadow: [{ type: 'color', isEnabled: true, color: white }] },
      { hasClippingMask: true },
      { rotation: 30 },
      { isFlippedHorizontal: true },
      { radius: [5] },
      { ddsOriginFrame: { ...exported, x: 810 } },
      { ddsImage: { imageUrl: url, size: { width: 279, height: 129 } } },
      { opacity: 50 },
    ])
      expect(compileRoundedShape(card(invalid))).toBeNull();
  });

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

  it('keeps borders, effects, cropped exports and normalized corners on the bitmap', () => {
    expect(compileRoundedShape(base({ borders: [{ type: 'color', isEnabled: true, color: white }] }))).toBeNull();
    expect(compileRoundedShape(base({ shadow: [{ type: 'color', isEnabled: true, color: white }] }))).toBeNull();
    expect(compileRoundedShape(base({ ddsImage: { imageUrl: url, size: { width: 831, height: 586 } } }))).toMatchObject(
      { radius: 4 }
    );
    expect(compileRoundedShape(base({ ddsImage: { imageUrl: url, size: { width: 830, height: 586 } } }))).toBeNull();
    // Each corner is named by `border-radius`, so unequal corners stay CSS when the
    // declared radii still describe the same four corners.
    expect(compileRoundedShape(base({ points: cornerPoints([3, 4, 4, 4]) }))).toMatchObject({
      radii: [3, 4, 4, 4],
      circle: false,
    });
    expect(compileRoundedShape(base({ points: cornerPoints([3, 4, 4, 4]), radius: [3, 4, 4, 4] }))).toMatchObject({
      radii: [3, 4, 4, 4],
    });
    expect(compileRoundedShape(base({ points: cornerPoints([3, 4, 4, 4]), radius: [3, 4, 4, 5] }))).toBeNull();
    // Fewer declared values expand over the corners the same way CSS does.
    expect(compileRoundedShape(base({ points: cornerPoints([3, 4, 4, 4]), radius: [3, 4, 4] }))).toMatchObject({
      radii: [3, 4, 4, 4],
    });
    // Adjacent corners that reach the shared edge are normalized by CSS.
    expect(compileRoundedShape(base({ points: cornerPoints([500, 500, 0, 0]) }))).toBeNull();
    expect(compileRoundedShape(base({ points: cornerPoints([0, 0, 500, 500]) }))).toBeNull();
    expect(compileRoundedShape(base({ hasClippingMask: false, points: points(0) }))).toMatchObject({ radius: 0 });
  });

  it('paints a verified per-corner solid shape with CSS corner radii', () => {
    const radii = [2, 0, 0, 2] as const;
    const size = { x: 296, y: 157, width: 50, height: 32 };
    const layer = base({
      hasClippingMask: false,
      layerOriginFrame: size,
      ddsOriginFrame: size,
      ddsImage: { imageUrl: url, size: { width: 50, height: 32 } },
      fills: fill(grey),
      points: cornerPoints(radii),
      roundedCornersVerified: true,
    });
    const entry = compileRoundedShape(layer);
    expect(entry).toMatchObject({ radii: [...radii], circle: false });
    const resolver = createPlainShapeImageResolver({ urlKeys: identity });
    const node = { type: 'lanhuimage', layerId: 'corner', styleObj: {}, props: { styleObj: {} } };
    const style = { width: 50, height: 32 };
    expect(resolver(node, { 'shape:corner': entry }, url, style)).toEqual({
      backgroundColor: 'rgba(242,243,245,1)',
      borderRadius: '2px 0px 0px 2px',
    });
    const unverifiedLayer = Object.assign({}, layer, { roundedCornersVerified: false });
    const unverified = compileRoundedShape(unverifiedLayer);
    expect(resolver(node, { 'shape:corner': unverified }, url, style)).toBeNull();
  });

  it('proves a gradient clipping mask with non-uniform corner radii', () => {
    const radii = [0, 0, 10, 10] as const;
    const gradientBase = (overrides: Record<string, unknown> = {}) =>
      base({ points: cornerPoints(radii), radius: [...radii], fills: gradientFill, ...overrides });
    const mask = compileRoundedShape(gradientBase());
    expect(mask).toMatchObject({
      kind: 'gradient',
      radii: [...radii],
      background: 'linear-gradient(0deg, rgba(17,105,252,1) 0%, rgba(42,126,254,1) 100%)',
    });
    for (const invalid of [
      { clippingMaskMode: 1 },
      { fills: [{ ...gradientFill[0], noiseIntensity: 1 }] },
      {
        fills: [
          {
            ...gradientFill[0],
            gradient: {
              ...gradientFill[0].gradient,
              colorStops: [
                { position: 0, color: { r: 17, g: 105, b: 252, a: 0.5 } },
                gradientFill[0].gradient.colorStops[1],
              ],
            },
          },
        ],
      },
      { points: cornerPoints([500, 500, 0, 0]), radius: [500, 500, 0, 0] },
      { borders: [{ type: 'color', isEnabled: true, color: white }] },
      { ddsOriginFrame: { ...frame, width: frame.width + 2 } },
    ]) {
      expect(compileRoundedShape(gradientBase(invalid))).toBeNull();
    }
    expect(compileRoundedShape(gradientBase({ hasClippingMask: false }))).toMatchObject({
      kind: 'gradient',
      mask: false,
      radii: [...radii],
      background: 'linear-gradient(0deg, rgba(17,105,252,1) 0%, rgba(42,126,254,1) 100%)',
    });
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
    expect(resolver({ ...node, type: 'lanhublock' }, { 'shape:line': entry }, lineUrl, style)).toEqual({
      backgroundColor: 'rgba(242,243,245,1)',
    });
    expect(resolver(node, { 'shape:line': entry }, lineUrl, { ...style, border: '1px solid red' })).toBeNull();
    expect(resolver(node, { 'shape:line': entry }, lineUrl, { width: 783, height: 1 })).toBeNull();
    expect(resolver(node, { 'shape:line': entry }, lineUrl, { width: 782, height: 2 })).toBeNull();
    const maskEntry = compileRoundedShape(base());
    expect(resolver(node, { 'shape:line': maskEntry }, url, { width: 832, height: 586 })).toBeNull();
  });

  it('paints a non-mask rounded solid shape with an inside solid border as an inset ring', () => {
    const blue = { r: 76, g: 145, b: 255, a: 1 };
    const border = { type: 'color', position: '内边框', thickness: 1, isEnabled: true, opacity: 1, color: blue };
    const card = base({ hasClippingMask: false, points: points(8), borders: [border] });
    expect(compileRoundedShape(card)).toMatchObject({
      color: 'rgba(255,255,255,1)',
      radius: 8,
      boxShadow: 'inset 0 0 0 1px rgba(76,145,255,1)',
    });
    expect(compileRoundedShape({ ...card, hasClippingMask: true })).toBeNull();
    expect(compileRoundedShape({ ...card, borders: [{ ...border, position: 'outside' }] })).toBeNull();
    expect(compileRoundedShape({ ...card, borderOptions: { dashPattern: ['3'] } })).toBeNull();
  });
});
