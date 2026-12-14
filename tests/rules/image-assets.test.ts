import { describe, expect, it } from 'vitest';
import { resolveImageReference, resolveStyleImageReferences } from '../../src/core/assets/image-references.mts';
import { appendImageProcess, createImageLookupKeys, removeImageProcess } from '../../src/core/assets/image-url.mts';
import { appendExportProcess } from '../../src/core/conversion/export-image.mts';
import { isAssetIndex, matchImageReference } from '../../src/core/source/asset-index.mts';
import { createDdsImageReaders } from '../../src/core/source/dds/image-assets.mts';

const keys = createImageLookupKeys(URL);
const readers = createDdsImageReaders(keys);

describe('image URL query and fragment rewriting', () => {
  it('removes only processing parameters without changing other query bytes', () => {
    const base = 'https://img.lanhuapp.com/a.png';
    for (const [query, expected] of [
      ['?x-oss-process=old&token=a%2Bb&v=2', '?token=a%2Bb&v=2'],
      ['?token=a%2Bb&x-oss-process=old&v=2', '?token=a%2Bb&v=2'],
      ['?token=a%2Bb&v=2&x-oss-process=old', '?token=a%2Bb&v=2'],
      ['?x-oss-process=one&x-oss-process=two&v=2', '?v=2'],
      ['?x-oss-process=old', ''],
      ['?token=a%2Bb&token=c+d&empty=', '?token=a%2Bb&token=c+d&empty='],
    ]) {
      expect(removeImageProcess(`${base}${query}`)).toBe(`${base}${expected}`);
      expect(removeImageProcess(`${base}${query}#preview?x-oss-process=keep`)).toBe(
        `${base}${expected}#preview?x-oss-process=keep`
      );
    }
  });

  it('adds processing parameters before fragments for absolute and relative URLs', () => {
    const process = 'x-oss-process=image/resize,w_20,h_40/format,webp';
    for (const base of ['https://img.lanhuapp.com/a.png', '//img.lanhuapp.com/a.png', '../a.png']) {
      expect(appendImageProcess(`${base}#preview`, { width: 10, height: 20 }, 2, 'webp')).toBe(
        `${base}?${process}#preview`
      );
      expect(
        appendImageProcess(`${base}?token=abc&x-oss-process=old&v=2#preview`, { width: 10, height: 20 }, 2, 'webp')
      ).toBe(`${base}?token=abc&v=2&${process}#preview`);
      expect(appendImageProcess(`${base}#`, { width: 10, height: 20 }, 2, 'webp')).toBe(`${base}?${process}#`);
      expect(appendImageProcess(`${base}#preview`, {}, 2, 'webp')).toBe(`${base}#preview`);
    }
  });

  it('rewrites mapped image and CSS references with intact query parameters and fragments', () => {
    const source = 'https://img.lanhuapp.com/a.png?token=abc&x-oss-process=old&v=2#preview';
    const index = readers.readImageMappings({ 'dds.png': { image: source, width: 10, height: 20 } });
    const expected =
      'https://img.lanhuapp.com/a.png?token=abc&v=2&x-oss-process=image/resize,w_20,h_40/format,webp#preview';
    expect(resolveImageReference('dds.png', index, 2, 'webp')).toBe(expected);
    expect(resolveStyleImageReferences({ backgroundImage: 'url("dds.png")' }, index, 2, 'webp')).toEqual({
      backgroundImage: `url("${expected}")`,
    });
    expect(keys(source)).toContain('https://img.lanhuapp.com/a.png?token=abc&v=2#preview');
  });

  it('keeps a complete source export at 1x PNG instead of re-encoding the same pixels', () => {
    const source = 'https://img.lanhuapp.com/a.png?token=abc&v=2#preview';
    expect(appendExportProcess(source, { width: 10, height: 20 }, 1, 'png')).toBe(
      'https://img.lanhuapp.com/a.png?token=abc&v=2#preview'
    );
    expect(
      appendExportProcess(
        'https://img.lanhuapp.com/a.png?x-oss-process=image/crop,x_1',
        { width: 10, height: 20 },
        1,
        'png'
      )
    ).toContain('x-oss-process=image/resize,w_10,h_20');
    expect(appendExportProcess(source, { width: 10, height: 20 }, 2, 'png')).toContain(
      'x-oss-process=image/resize,w_20,h_40'
    );
    expect(appendExportProcess('https://img.lanhuapp.com/a.jpg', { width: 10, height: 20 }, 1, 'png')).toBe(
      'https://img.lanhuapp.com/a.jpg?x-oss-process=image/resize,w_10,h_20/format,png'
    );
  });
});

describe('asset facts and ranked aliases', () => {
  it('reports unique, missing and ambiguous without falling through a conflict', () => {
    const index = readers.readImageMappings({
      'https://dds.test/icon.png?x-oss-process=a': { image: 'https://origin.test/a.png', width: 10, height: 20 },
      'https://dds.test/icon.png?x-oss-process=b': { image: 'https://origin.test/b.png', width: 10, height: 20 },
      'icon.png': { image: 'https://origin.test/filename.png', width: 10, height: 20 },
    });
    expect(matchImageReference(index, 'missing.png')).toEqual({ kind: 'missing' });
    expect(matchImageReference(index, 'https://dds.test/icon.png?x-oss-process=a').kind).toBe('unique');
    expect(matchImageReference(index, 'https://dds.test/icon.png?other=1')).toEqual({
      kind: 'ambiguous',
      key: 'https://dds.test/icon.png',
      rank: 2,
    });
    expect(resolveImageReference('https://dds.test/icon.png?other=1', index, 2, 'png')).toBe(
      'https://dds.test/icon.png?other=1'
    );
  });

  it('reuses an authentic runtime index and does not trust a similar external shape', () => {
    const index = readers.normalizeImageData({ info: [] });
    expect(readers.readImageMappings(index)).toBe(index);
    expect(isAssetIndex(index)).toBe(true);
    expect(isAssetIndex({ entries: new Map(), lookupKeys: keys })).toBe(false);
  });

  it('allows a strong exact filename claim to replace weak alias conflicts', () => {
    const index = readers.readImageMappings({
      'https://a.test/x.png': { image: 'https://a.test/original.png', width: 1, height: 2 },
      'https://b.test/x.png': { image: 'https://b.test/original.png', width: 1, height: 2 },
      'x.png': { image: 'https://exact.test/x.png', width: 3, height: 4 },
    });
    expect(resolveImageReference('x.png', index, 2, 'webp')).toBe(
      'https://exact.test/x.png?x-oss-process=image/resize,w_6,h_8/format,webp'
    );
  });
});
