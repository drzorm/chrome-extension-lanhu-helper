const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { verifySolidShapeGroups } = require('../../src/extension/platform/verify-vector-assets.mts');
const {
  resolveSolidBackgroundImage,
} = require('../../src/core/conversion/rules/layout/solid-background-image.mts');

const url = 'https://assets.test/plain-shape.png';
const size = { width: 50, height: 32 };

const png = (width, height, paint) => {
  const image = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      image.data.set(paint(x, y), offset);
    }
  }
  return PNG.sync.write(image);
};
const opaque = [242, 243, 245, 255];
const solid = png(size.width, size.height, () => opaque);
const uniformCornerPixels = png(size.width, size.height, (x, y) =>
  (x === 0 && y === 0) || (x === 0 && y === size.height - 1) ? [242, 243, 245, 0] : opaque
);
const twoColors = png(size.width, size.height, (x) => (x === 0 ? [255, 255, 255, 255] : opaque));

const layer = (overrides = {}) => ({
  id: 'shape-a',
  type: 'shape',
  isVisible: true,
  exportable: false,
  hasClippingMask: false,
  opacity: 100,
  blendMode: 0,
  fills: [{ type: 'color', fillType: 0, opacity: 1, isEnabled: true, color: { r: 242, g: 243, b: 245, a: 1 } }],
  borders: [],
  shadow: [],
  layers: [],
  layerOriginFrame: { x: 0, y: 0, ...size },
  ddsOriginFrame: { x: 0, y: 0, ...size },
  ddsImage: { imageUrl: url, size: { ...size } },
  ...overrides,
});

const fetchBytes = (bytes) => async () => ({ ok: true, blob: async () => new Blob([bytes]) });
const decodeStroke = async (blob) => {
  const decoded = PNG.sync.read(Buffer.from(await blob.arrayBuffer()));
  return { width: decoded.width, height: decoded.height, data: decoded.data };
};
const verify = async (entry, bytes) => {
  const index = { [url]: entry };
  await verifySolidShapeGroups(index, fetchBytes(bytes), { decodeStroke });
  return index;
};
const style = { width: size.width, height: size.height, background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%' };
const node = { type: 'lanhublock', layerId: 'shape-a' };

test('a fully opaque uniform shape export publishes one plain color fact', async () => {
  const index = await verify(layer(), solid);
  assert.deepEqual(index['plainColor:shape-a'], { image: url, color: '#f2f3f5', width: 50, height: 32 });
  assert.deepEqual(resolveSolidBackgroundImage(node, index, style, 'background'), { backgroundColor: '#f2f3f5' });
});

test('transparent corners, non-uniform pixels and painted extras keep the bitmap fact unpublished', async () => {
  assert.equal((await verify(layer(), uniformCornerPixels))['plainColor:shape-a'], undefined);
  assert.equal((await verify(layer(), twoColors))['plainColor:shape-a'], undefined);
  for (const overrides of [
    { borders: [{ type: 'color', isEnabled: true, color: { r: 0, g: 0, b: 0, a: 1 } }] },
    { shadow: [{ type: 'color', isEnabled: true, color: { r: 0, g: 0, b: 0, a: 1 } }] },
    { layers: [{ id: 'child' }] },
    { hasClippingMask: true },
    { exportable: true },
    { opacity: 50 },
    { fills: [{ type: 'color', fillType: 0, opacity: 0.5, isEnabled: true, color: { r: 242, g: 243, b: 245, a: 1 } }] },
    { ddsOriginFrame: { x: 0, y: 0, width: 52, height: 32 } },
  ])
    assert.equal((await verify(layer(overrides), solid))['plainColor:shape-a'], undefined);
});

test('the plain color consumer still requires the exact URL, box and a radius-free style', async () => {
  const index = await verify(layer(), solid);
  const facts = { ...index };
  assert.equal(
    resolveSolidBackgroundImage(node, facts, { ...style, background: 'url(https://other.test/x.png) 100% no-repeat' }, 'background'),
    null
  );
  assert.equal(resolveSolidBackgroundImage(node, facts, { ...style, width: 51 }, 'background'), null);
  assert.equal(resolveSolidBackgroundImage(node, facts, { ...style, backgroundSize: '50px 32px' }, 'background'), null);
  assert.equal(resolveSolidBackgroundImage(node, facts, { ...style, borderRadius: '2px' }, 'background'), null);
  assert.equal(resolveSolidBackgroundImage(node, facts, { ...style, border: '1px solid red' }, 'background'), null);
  assert.equal(resolveSolidBackgroundImage({ ...node, loopType: true }, facts, style, 'background'), null);
  assert.equal(resolveSolidBackgroundImage({ ...node, type: 'lanhuimage' }, facts, style, 'background'), null);
});
