import { describe, expect, it } from 'vitest';
import { createProgressImageResolver } from '../../src/core/conversion/rules/layout/progress-image.mts';

const src = 'https://assets.test/progress.png';
const entry = {
  kind: 'progress' as const,
  width: 80,
  height: 8,
  radius: 4,
  trackColor: 'rgba(255,255,255,1)',
  fillColor: 'rgba(0,0,0,1)',
  fillWidth: 40,
  layer: { ddsImage: { imageUrl: src } },
};
const ports = {
  urlKeys: (value: string) => [value],
  findLayer: () => ({ id: 'group' }),
};
const resolve = createProgressImageResolver(ports);
const index = { 'shape:group': entry } as unknown as Parameters<typeof resolve>[1];
const node = { type: 'lanhuimage', layerId: 'img' };
const style = { width: 80, height: 8 };

describe('progress image source gate', () => {
  it('adds a containing block only for static images and preserves existing positioning', () => {
    for (const position of [undefined, 'static', 'relative', 'absolute', 'fixed', 'sticky']) {
      const input = { ...style, position, left: 10, top: 20 };
      const before = { ...input };
      const result = resolve(node, index, src, input);
      expect(result?.style.position).toBe(position === undefined || position === 'static' ? 'relative' : position);
      expect(input).toEqual(before);
    }
  });

  it('progress image rule rejects loop and condition nodes before reading paint evidence', () => {
    expect(resolve(node, index, src, style)).not.toBeNull();
    expect(resolve({ ...node, loopType: true }, index, src, style)).toBeNull();
    expect(resolve({ ...node, condition: true }, index, src, style)).toBeNull();
    expect(resolve({ ...node, type: 'lanhublock' }, index, src, style)).toBeNull();
  });
});
