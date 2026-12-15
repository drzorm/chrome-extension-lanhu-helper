const test = require('node:test');
const assert = require('node:assert/strict');
const { compileClippedPeer } = require('../../src/core/source/clipped-peer.mts');
const { resolveNodeStyle } = require('../../src/core/conversion/resolve-node-style.mts');
const { createDdsImageReaders } = require('../../src/core/source/dds/image-assets.mts');
const { createImageLookupKeys } = require('../../src/core/assets/image-url.mts');

const readImages = createDdsImageReaders(createImageLookupKeys(URL)).readImageMappings;
const frame = { x: 892, y: 280, width: 968, height: 544 };
const image = 'https://asset.test/poster.png';
const ports = (overrides = {}) => ({
  ...Object.fromEntries(
    ['SourceBackground', 'ExportedMaskGroup', 'VectorStyles', 'MergedStyles', 'ShapeSlicePaint', 'UnpaintedBackground']
      .map((name) => [`resolve${name}`, () => null])
  ),
  ...overrides,
});
const options = (layerDataIndex = {}) => ({
  sourceSchema: null,
  layerDataIndex,
  imageData: readImages({}),
  imageScale: 1,
  imageFormat: 'png',
});
const maskNode = (children = []) => ({
  id: 'mask',
  type: 'lanhublock',
  layerId: 118,
  rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
  children,
});

test('clipped peer evidence requires one clipped bitmap and one mask with equal, unique frames', () => {
  const peer = {
    id: 119,
    clipped: true,
    ddsImages: { orgUrl: image },
    realFrame: { left: 892, top: 280, width: 968, height: 544 },
  };
  const mask = { id: 118, isClippingMask: true, left: 892, top: 280, width: 968, height: 544 };
  const counts = new Map([[118, 1], [119, 1]]);
  assert.deepEqual(compileClippedPeer({ layers: [peer, mask] }, counts), {
    maskId: 118,
    image,
    frame,
  });
  assert.equal(compileClippedPeer({ layers: [peer, mask, mask] }, counts), null);
  assert.equal(compileClippedPeer({ layers: [peer, { ...mask, left: 900 }] }, counts), null);
  assert.deepEqual(compileClippedPeer({ layers: [peer, mask] }, new Map([[118, 2], [119, 1]])), {
    maskId: 118,
    image,
    frame,
  });
  assert.equal(compileClippedPeer({ layers: [peer, { ...mask, isClippingMask: false }] }, counts), null);
});

test('clipped peer bitmap fills a mask block whose schema draws no image below it', () => {
  const fact = { maskId: 118, image, frame };
  const node = maskNode([
    { type: 'lanhuimage', data: { value: 'https://asset.test/arrow.png' } },
  ]);
  const stage = resolveNodeStyle(node, null, options({ 'clippedPeer:118': fact }), ports());
  assert.equal(stage.style.backgroundImage, `url("${image}")`);
  assert.equal(stage.style.backgroundSize, '100% 100%');
  assert.equal(stage.style.backgroundPosition, '0 0');
  assert.equal(stage.style.backgroundRepeat, 'no-repeat');
});

test('clipped peer bitmap never duplicates an image the schema already draws', () => {
  const fact = { maskId: 118, image, frame };
  const node = maskNode([{ type: 'lanhuimage', data: { value: `${image}?x-oss-process=image/resize,w_10` } }]);
  const style = resolveNodeStyle(node, null, options({ 'clippedPeer:118': fact }), ports()).style;
  assert.equal(style.backgroundImage, undefined);
});

test('clipped peer bitmap keeps existing paint and rejects frame mismatches', () => {
  const fact = { maskId: 118, image, frame };
  const painted = maskNode();
  painted.style = { backgroundImage: 'url("https://asset.test/own.png")' };
  assert.equal(
    resolveNodeStyle(painted, null, options({ 'clippedPeer:118': fact }), ports()).style.backgroundImage,
    'url("https://asset.test/own.png")'
  );
  const shifted = maskNode();
  shifted.rowDims = { ...shifted.rowDims, left: frame.x + 1 };
  assert.equal(
    resolveNodeStyle(shifted, null, options({ 'clippedPeer:118': fact }), ports()).style.backgroundImage,
    undefined
  );
  const noFact = maskNode();
  assert.equal(resolveNodeStyle(noFact, null, options(), ports()).style.backgroundImage, undefined);
});
