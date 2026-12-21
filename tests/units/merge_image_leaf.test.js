const test = require('node:test');
const assert = require('node:assert/strict');
const { applyMergeImageLeaf } = require('../../src/core/conversion/rules/paint/merge-image-leaf.mts');

const block = (overrides = {}) => ({
  type: 'block',
  bounds: { left: 1054, top: 391, width: 140, height: 140 },
  style: { backgroundImage: 'url("https://x/merge_image/imgs/a_mergeImage.png")' },
  children: [],
  ...overrides,
});
const fact = (frame = {}) => ({
  frame: { x: 1066, y: 403, width: 116, height: 116, ...frame },
  image: 'https://x/qr.png',
});

test('a childless merge_image card gets its source bitmap leaf overlaid at the relative frame', () => {
  const next = block();
  applyMergeImageLeaf(next, { 'bitmapLeaf:qr': fact() }, '0/1');
  assert.equal(next.style.position, 'relative');
  assert.equal(next.children.length, 1);
  assert.deepEqual(next.children[0].style, {
    position: 'absolute',
    left: 12,
    top: 12,
    width: 116,
    height: 116,
    backgroundImage: 'url("https://x/qr.png")',
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    pointerEvents: 'none',
    zIndex: 1,
  });
});

test('non-merge, multiple/outside leaves, or existing children are unchanged', () => {
  const none = block({ style: { backgroundImage: 'url("https://x/card.png")' } });
  applyMergeImageLeaf(none, { 'bitmapLeaf:qr': fact() }, '0/1');
  assert.equal(none.children.length, 0);
  const multiple = block();
  applyMergeImageLeaf(multiple, { 'bitmapLeaf:a': fact(), 'bitmapLeaf:b': fact({ x: 1055 }) }, '0/1');
  assert.equal(multiple.children.length, 0);
  const outside = block();
  applyMergeImageLeaf(outside, { 'bitmapLeaf:qr': fact({ x: 1200, y: 403 }) }, '0/1');
  assert.equal(outside.children.length, 0);
  const child = block({ children: [{ type: 'text', style: {}, children: [] }] });
  applyMergeImageLeaf(child, { 'bitmapLeaf:qr': fact() }, '0/1');
  assert.equal(child.children.length, 1);
  const cropped = block();
  applyMergeImageLeaf(cropped, { 'bitmapLeaf:logo': { ...fact(), cropped: true } }, '0/1');
  assert.equal(cropped.children.length, 0);
  assert.equal(cropped.style.position, undefined);
});
