import { describe, expect, it } from 'vitest';
import { restoreGradientStroke, restoreNotchCard } from '../../src/core/conversion/rules/paint/source-decoration.mts';
import { compileNotchCard } from '../../src/core/source/ps/notch-card.mts';
import { compilePsGradientStroke } from '../../src/core/source/ps/text-and-stroke.mts';

const identity = () => ({ xx: 1, xy: 0, yy: 1, tx: 0, ty: 0 });
const gradientStrokeLayer = () => ({
  id: 42,
  type: 'shapeLayer',
  left: 45.2,
  top: 173.4,
  width: 152,
  height: 85,
  strokeStyle: {
    strokeEnabled: true,
    fillEnabled: false,
    strokeStyleLineWidth: 1,
    strokeStyleLineAlignment: 'strokeStyleAlignInside',
    strokeStyleOpacity: { value: 100 },
    strokeStyleContent: {
      type: 'linear',
      angle: { value: 90, units: 'angleUnit' },
      gradient: {
        colors: [
          { color: { red: 1, green: 212, blue: 253 }, location: 0 },
          { color: { red: 39, green: 175, blue: 177 }, location: 4096 },
        ],
        transparency: [
          { opacity: { value: 100 }, location: 0 },
          { opacity: { value: 100 }, location: 4096 },
        ],
      },
    },
  },
  path: {
    pathComponents: [
      {
        subpathListKey: [
          {
            closedSubpath: true,
            points: [
              [0, 0],
              [152, 0],
              [152, 85],
              [0, 85],
            ].map(([x, y]) => ({ anchor: { x, y }, transform: identity() })),
          },
        ],
      },
    ],
  },
});

const cardImage = 'https://fixture.test/notch.png';
const notchLayer = () => ({
  type: 'shapeLayer',
  fill: { class: 'solidColorLayer', color: { red: 0, green: 0, blue: 0 } },
  blendOptions: { fillOpacity: { value: 75 } },
  strokeStyle: {
    strokeEnabled: true,
    fillEnabled: true,
    strokeStyleLineWidth: 1,
    strokeStyleLineAlignment: 'strokeStyleAlignInside',
    strokeStyleBlendMode: 'normal',
    strokeStyleOpacity: { value: 100 },
    strokeStyleContent: { color: { red: 99, green: 160, blue: 173 } },
  },
  ddsImages: { orgUrl: cardImage },
  path: {
    pathComponents: [
      {
        shapeOperation: 'add',
        subpathListKey: [
          {
            closedSubpath: true,
            points: [
              [2, 0],
              [238, 0],
              [240, 2],
              [240, 98],
              [238, 100],
              [2, 100],
              [0, 98],
              [0, 2],
            ].map(([x, y]) => ({ anchor: { x, y } })),
          },
        ],
      },
      {
        shapeOperation: 'add',
        subpathListKey: [
          {
            closedSubpath: true,
            points: [
              [110, 99],
              [120, 89],
              [130, 99],
              [120, 109],
            ].map(([x, y]) => ({ anchor: { x, y } })),
          },
        ],
      },
    ],
  },
});

describe('source decoration consumes the PS producer facts', () => {
  it('accepts producer return values as index entries without a cast', () => {
    type StrokeIndex = NonNullable<Parameters<typeof restoreGradientStroke>[2]['layerDataIndex']>;
    type NotchIndex = NonNullable<Parameters<typeof restoreNotchCard>[2]['layerDataIndex']>;
    const strokeIndex: StrokeIndex = { 'gradientStroke:42': compilePsGradientStroke(gradientStrokeLayer()) };
    const notchIndex: NotchIndex = { 'notch:card': compileNotchCard(notchLayer()) };
    const node = { type: 'lanhublock', layerId: 42 };
    const stroke = restoreGradientStroke(
      node,
      { border: '1px solid #fff', width: 152, height: 85 },
      {
        layerDataIndex: strokeIndex,
      }
    );
    expect(stroke?.borderImage).toBe('linear-gradient(0deg, rgba(1,212,253,1) 0%, rgba(39,175,177,1) 100%) 1');
    const card = { type: 'lanhublock', layerId: 'card' };
    // The proven slice box is the body plus the pointer depth, not an arbitrary box.
    const style = { background: `url("${cardImage}")`, width: 240, height: 109 };
    const notch = restoreNotchCard(card, style, style, { layerDataIndex: notchIndex });
    expect(notch?.decorations).toHaveLength(1);
    expect(notch?.style.clipPath).toContain('polygon(');
  });

  it('keeps the producer dedupe signature in the index value instead of re-deriving it', () => {
    const fact = compilePsGradientStroke(gradientStrokeLayer());
    expect(fact).not.toBeNull();
    const index: NonNullable<Parameters<typeof restoreGradientStroke>[2]['layerDataIndex']> = {
      'gradientStroke:42': fact,
    };
    expect(index['gradientStroke:42']).toBe(fact);
    expect(fact?.signature).toContain('|');
  });
});
