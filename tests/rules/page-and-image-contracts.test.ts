import { describe, expect, expectTypeOf, it } from 'vitest';
import { appendImageProcess } from '../../src/core/assets/image-url.mts';
import { resolvePaddedImage } from '../../src/core/conversion/rules/layout/image-consumption.mts';
import { resolvePageBand } from '../../src/core/conversion/rules/layout/page-band.mts';
import type { PageBandEvidence } from '../../src/core/source/build-vector-index.mts';
import { compilePaddedImage } from '../../src/core/source/dds/padded-image.mts';

const frame = () => ({ x: 20, y: 30, width: 10, height: 8 });
const paddedLayer = () => ({
  type: 'layer-group',
  hasExportDDSImage: true,
  layerOriginFrame: frame(),
  ddsOriginFrame: { x: 0, y: 10, width: 51, height: 49 },
  influenceLeft: 0.25,
  influenceTop: 10.25,
  influenceWidth: 50,
  influenceHeight: 48,
  ddsImage: { imageUrl: 'https://assets.test/padded.png', size: { width: 51, height: 49 } },
});

describe('page band and padded image evidence views', () => {
  it('accepts the producer records in the consumers', () => {
    const padded = compilePaddedImage(paddedLayer());
    const imageIndex: NonNullable<Parameters<typeof resolvePaddedImage>[1]> = { 'image:img': padded };
    expect(imageIndex['image:img']).toBe(padded);
    expectTypeOf<NonNullable<Parameters<typeof resolvePaddedImage>[1]>[`image:${string}`]>().toEqualTypeOf<
      NonNullable<ReturnType<typeof compilePaddedImage>> | null | undefined
    >();
    const band: PageBandEvidence = { frame: { x: 10, y: 20, width: 80, height: 100 }, candidates: [] };
    const pageIndex: NonNullable<Parameters<typeof resolvePageBand>[1]> = { 'page:board': band };
    expect(pageIndex['page:board']).toBe(band);
    expectTypeOf<NonNullable<Parameters<typeof resolvePageBand>[1]>[`page:${string}`]>().toEqualTypeOf<
      PageBandEvidence | null | undefined
    >();
  });

  it('retains a source image only when its size proves the same export', () => {
    const image = { imageUrl: 'https://assets.test/padded-source.png', size: { width: 51, height: 49 } };
    const proof = compilePaddedImage({ ...paddedLayer(), image });
    expect(proof?.sourceImage).toBe(image.imageUrl);
    const mismatch = compilePaddedImage({
      ...paddedLayer(),
      image: { ...image, size: { width: 52, height: 49 } },
    });
    expect(mismatch).toBeNull();
  });

  it('consumes the padded proof with its original frames and decoration math', () => {
    const source = paddedLayer();
    const proof = compilePaddedImage(source);
    expect(proof?.frame).toBe(source.layerOriginFrame);
    expect(proof?.paint).toBe(source.ddsOriginFrame);
    const node = {
      type: 'lanhuimage',
      layerId: 'img',
      rowDims: { left: 20, top: 30, width: 10, height: 8 },
      children: [],
    };
    const result = resolvePaddedImage(
      node,
      { 'image:img': proof },
      { width: 10, height: 8 },
      source.ddsImage.imageUrl,
      { display: 'flex', flexDirection: 'row' }
    );
    expect(result?.style).toEqual({ position: 'relative', minWidth: 10 });
    // The decoration keeps the proven paint origin relative to the node box.
    expect(result?.decorationNodes[0].left).toBe(-20);
    expect(result?.decorationNodes[0].top).toBe(-20);
  });

  it('accepts canonicalized same-size image/ddsImage URLs only', () => {
    const source = paddedLayer();
    const newImage = { imageUrl: 'https://assets.test/padded-new.png', size: { width: 51, height: 49 } };
    const proof = compilePaddedImage({ ...source, image: newImage });
    expect(proof?.image).toBe(source.ddsImage.imageUrl);
    expect(proof?.sourceImage).toBe(newImage.imageUrl);
    const node = {
      type: 'lanhuimage',
      layerId: 'img',
      rowDims: { left: 20, top: 30, width: 10, height: 8 },
      children: [],
    };
    const style = { width: 10, height: 8 };
    const parent = { display: 'flex', flexDirection: 'row' };
    const mapped = resolvePaddedImage(node, { 'image:img': proof }, style, source.ddsImage.imageUrl, parent, {
      resolvedSrc: appendImageProcess(newImage.imageUrl, source.ddsOriginFrame, 2, 'png'),
      scale: 2,
      format: 'png',
    });
    expect(mapped?.decorationNodes[0].background).toContain(newImage.imageUrl);
    expect(mapped?.decorationNodes[0].background).toContain('w_102,h_98');
    expect(mapped?.decorationNodes[0].width).toBe(51);
    expect(mapped?.decorationNodes[0].height).toBe(49);
    // 1x PNG keeps the original bitmap URL, not a same-size service rewrite.
    const oneX = resolvePaddedImage(node, { 'image:img': proof }, style, source.ddsImage.imageUrl, parent, {
      resolvedSrc: appendImageProcess(newImage.imageUrl, source.ddsOriginFrame, 1, 'png'),
      scale: 1,
      format: 'png',
    });
    expect(oneX?.decorationNodes[0].background).toBe(
      `url(${JSON.stringify(newImage.imageUrl)}) 0 0 / 100% 100% no-repeat`
    );
    for (const resolvedSrc of [
      'https://assets.test/foreign.png?x-oss-process=image/resize,w_102,h_98/format,png',
      appendImageProcess('https://assets.test/other.png', source.ddsOriginFrame, 2, 'png'),
    ]) {
      expect(
        resolvePaddedImage(node, { 'image:img': proof }, style, source.ddsImage.imageUrl, parent, {
          resolvedSrc,
          scale: 2,
          format: 'png',
        })
      ).toBeNull();
    }
  });

  it('keeps the page-band null-candidate refusal for a producer-shaped record', () => {
    const band: PageBandEvidence = {
      frame: { x: 10, y: 20, width: 80, height: 100 },
      candidates: [{ node: null, height: 10, layerIds: [] }],
    };
    const page = {
      type: 'page',
      layerId: 'board',
      treeKey: '0',
      bounds: { left: 10, top: 20, width: 80, height: 100 },
      style: { display: 'flex', flexDirection: 'column', width: 80, height: 100 },
      children: [],
    };
    expect(resolvePageBand(page, { 'page:board': band })).toBeNull();
  });
});
