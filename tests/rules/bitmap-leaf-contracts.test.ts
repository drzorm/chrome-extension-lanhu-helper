import { describe, expect, expectTypeOf, it } from 'vitest';
import { separateReparentedBitmapPaint } from '../../src/core/conversion/rules/paint/reparented-bitmap.mts';
import type { BitmapLeafEvidence } from '../../src/core/source/build-vector-index.mts';
import { buildLayerDataIndex } from '../../src/extension/vector-composition.mts';

type BitmapOptions = NonNullable<Parameters<typeof separateReparentedBitmapPaint>[2]>;
type BitmapIndex = NonNullable<BitmapOptions['layerDataIndex']>;

const bitmapLayer = () => ({
  id: 'bitmap',
  type: 'bitmap',
  parentID: 'source-card',
  layers: [],
  ddsOriginFrame: { x: 20, y: 30, width: 160, height: 80 },
  ddsImage: { imageUrl: 'https://example.test/bitmap.png', size: { width: 160, height: 80 } },
});

describe('bitmap leaf evidence view', () => {
  it('shares the producer record with the reparented-bitmap consumer', () => {
    const frame = { x: 0, y: 0, width: 4, height: 4 };
    const produced: BitmapLeafEvidence = { frame, image: 'https://example.test/leaf.png' };
    const index: BitmapIndex = { 'bitmapLeaf:leaf': produced };
    expect(index['bitmapLeaf:leaf']).toBe(produced);
    expectTypeOf<NonNullable<BitmapOptions['layerDataIndex']>[`bitmapLeaf:${string}`]>().toEqualTypeOf<
      BitmapLeafEvidence | null | undefined
    >();
  });

  it('publishes the leaf frame and image without copying the wire record', () => {
    const source = bitmapLayer();
    const index = buildLayerDataIndex({ info: [source] });
    // Identity is asserted on the Node side; here the serialized fact must match
    // exactly the source frame/image the producer read.
    expect(JSON.stringify(index?.['bitmapLeaf:bitmap'])).toBe(
      JSON.stringify({ frame: source.ddsOriginFrame, image: source.ddsImage.imageUrl })
    );
    // The consumer still refuses a node whose box does not match the proof.
    const options: BitmapOptions = {
      layerDataIndex: index as BitmapIndex,
      sourceSchema: { children: [] },
    };
    expect(separateReparentedBitmapPaint({ type: 'lanhublock', layerId: 'bitmap' }, {}, options)).toBeNull();
  });

  it('keeps refusing a bitmap whose export is not full size', () => {
    const source = bitmapLayer();
    source.ddsImage.size.width = 159;
    expect(buildLayerDataIndex({ info: [source] })?.['bitmapLeaf:bitmap']).toBeUndefined();
  });

  it('marks a leaf cropped when its source layer frame differs from the export frame', () => {
    const source = {
      ...bitmapLayer(),
      layerOriginFrame: { x: 10, y: 20, width: 200, height: 120 },
    };
    const index = buildLayerDataIndex({ info: [source] });
    expect(index?.['bitmapLeaf:bitmap']).toMatchObject({
      frame: source.ddsOriginFrame,
      image: source.ddsImage.imageUrl,
      cropped: true,
    });
    const fullFrame = { ...source, layerOriginFrame: { ...source.ddsOriginFrame } };
    expect(buildLayerDataIndex({ info: [fullFrame] })?.['bitmapLeaf:bitmap']).not.toHaveProperty('cropped');
  });
});
