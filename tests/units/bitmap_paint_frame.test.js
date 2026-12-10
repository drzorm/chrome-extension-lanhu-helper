const test = require('node:test');
const assert = require('node:assert/strict');

const { alignBitmapPaintFrame } = require('../../src/core/conversion/rules/layout/bitmap-paint-frame.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const image = 'https://example.test/icon.png';
const frame = { x: 269, y: 365, width: 34, height: 28 };
const fact = () => ({ [`bitmapLeaf:icon`]: { frame: { ...frame }, image } });
const node = (overrides = {}) => ({ layerId: 'icon', children: [], ...overrides });
const converted = () => ({
  style: { position: 'absolute', left: 30, top: 84, width: 33, height: 33, zIndex: 166, boxSizing: 'border-box' },
  bounds: { left: 270, top: 360, width: 33, height: 33 },
});

test('bitmap paint frame aligns a 33×33 layer box to the verified 34×28 export frame', () => {
  const input = converted();
  const result = alignBitmapPaintFrame(node(), fact(), input, image);
  assert.deepEqual(result, {
    style: { left: 29, top: 89, width: 34, height: 28 },
    bounds: { left: 269, top: 365, width: 34, height: 28 },
  });
  // The rule returns a patch; the caller owns the node mutation.
  assert.deepEqual(input.style, {
    position: 'absolute', left: 30, top: 84, width: 33, height: 33, zIndex: 166, boxSizing: 'border-box',
  });
  assert.deepEqual(input.bounds, { left: 270, top: 360, width: 33, height: 33 });
});

test('bitmap paint frame stays inert for every unproven or already-normalized source shape', () => {
  const cases = [
    ['missing fact', node(), undefined],
    ['missing entry', node(), {}],
    ['different src', node(), fact()],
    ['children', node({ children: [{}] }), fact()],
    ['loop type', node({ loopType: 'array' }), fact()],
    ['loop', node({ loop: [] }), fact()],
    ['condition', node({ condition: true }), fact()],
    ['inline style object', node({ styleObj: { left: 1 } }), fact()],
    ['inline props style object', node({ props: { styleObj: { left: 1 } } }), fact()],
  ];
  for (const [label, current, index] of cases) {
    const src = label === 'different src' ? 'https://example.test/other.png' : image;
    if (label === 'missing entry') index['bitmapLeaf:icon'] = undefined;
    assert.equal(alignBitmapPaintFrame(current, index, converted(), src), null, label);
  }

  for (const [label, changed] of [
    ['static position', { style: { ...converted().style, position: 'static' } }],
    ['extra paint style', { style: { ...converted().style, borderRadius: '4px' } }],
    ['missing bounds', { bounds: undefined }],
    ['size differs from bounds', { style: { ...converted().style, width: 32 } }],
    ['no left/top', { style: { ...converted().style, left: undefined, top: undefined } }],
  ]) {
    assert.equal(alignBitmapPaintFrame(node(), fact(), { ...converted(), ...changed }, image), null, label);
  }

  const equal = { [`bitmapLeaf:icon`]: { frame: { x: 270, y: 360, width: 33, height: 33 }, image } };
  assert.equal(alignBitmapPaintFrame(node(), equal, converted(), image), null, 'already aligned box');

  const tooFar = { [`bitmapLeaf:icon`]: { frame: { x: 278, y: 368, width: 42, height: 36 }, image } };
  assert.equal(alignBitmapPaintFrame(node(), tooFar, converted(), image), null, 'larger than the correction window');
});

test('tree conversion consumes the bitmap leaf fact for an out-of-flow image', () => {
  const raw = {
    info: [{
      id: 'iconLayer', layerId: 'iconLayer', type: 'bitmap', parentID: 'page', layers: [],
      layerOriginFrame: { x: 270, y: 360, width: 33, height: 33 },
      ddsOriginFrame: { ...frame }, ddsImage: { imageUrl: image, size: { width: 34, height: 28 } },
    }],
  };
  const schema = {
    style: { position: 'relative', width: 300, height: 300, display: 'flex', flexDirection: 'column' },
    rowDims: { left: 0, top: 0, width: 300, height: 300 },
    eleName: 'page', id: 'page', layerId: 'page', type: 'lanhupage', data: { value: '' },
    children: [{
      style: { position: 'absolute', left: 30, top: 84, width: 33, height: 33, zIndex: 166 },
      rowDims: { left: 270, top: 360, width: 33, height: 33 },
      eleName: 'icon', id: 'Icon', layerId: 'iconLayer', type: 'lanhuimage', data: { value: image },
      children: [],
      props: { className: 'icon', src: image, style: { position: 'absolute', left: 30, top: 84, width: 33, height: 33 } },
    }],
  };
  const tree = buildTreeData(schema, normalizeImageData(raw), {
    imageScale: 2, imageFormat: 'webp', layerDataIndex: buildLayerDataIndex(raw),
  });
  const icon = tree[0].children[0];
  assert.equal(icon.id, 'Icon');
  assert.deepEqual(icon.style, {
    position: 'absolute', left: 29, top: 89, width: 34, height: 28, zIndex: 166, boxSizing: 'border-box',
  });
  assert.deepEqual(icon.bounds, { left: 269, top: 365, width: 34, height: 28 });
});

test('bitmap paint frame does not read the layer id when the index is absent', () => {
  const failure = new Error('layerId must not be read without an index');
  const current = {
    get layerId() {
      throw failure;
    },
    children: [],
  };
  assert.equal(alignBitmapPaintFrame(current, null, converted(), image), null);
  assert.equal(alignBitmapPaintFrame(current, undefined, converted(), image), null);
});

test('bitmap paint frame propagates fact and gate getter failures without a fallback', () => {
  const same = (expected) => (error) => error === expected;

  const slotFailure = new Error('slot failure');
  let childrenReads = 0;
  const slotIndex = Object.defineProperty({}, 'bitmapLeaf:icon', {
    get() {
      throw slotFailure;
    },
  });
  const slotNode = {
    layerId: 'icon',
    get children() {
      childrenReads++;
      return [];
    },
  };
  assert.throws(() => alignBitmapPaintFrame(slotNode, slotIndex, converted(), image), same(slotFailure));
  assert.equal(childrenReads, 0);

  const childrenFailure = new Error('children failure');
  let styleObjReads = 0;
  const childrenNode = {
    layerId: 'icon',
    get children() {
      throw childrenFailure;
    },
    get styleObj() {
      styleObjReads++;
      return {};
    },
  };
  assert.throws(() => alignBitmapPaintFrame(childrenNode, fact(), converted(), image), same(childrenFailure));
  assert.equal(styleObjReads, 0);

  const styleFailure = new Error('style object failure');
  let propsReads = 0;
  const styleNode = {
    layerId: 'icon',
    children: [],
    get styleObj() {
      throw styleFailure;
    },
    get props() {
      propsReads++;
      return {};
    },
  };
  assert.throws(() => alignBitmapPaintFrame(styleNode, fact(), converted(), image), same(styleFailure));
  assert.equal(propsReads, 0);

  const styleAccessFailure = new Error('style access failure');
  assert.throws(
    () => alignBitmapPaintFrame(node(), fact(), { get style() { throw styleAccessFailure; } }, image),
    same(styleAccessFailure)
  );

  const boundsFailure = new Error('bounds failure');
  assert.throws(
    () => alignBitmapPaintFrame(node(), fact(), { style: converted().style, get bounds() { throw boundsFailure; } }, image),
    same(boundsFailure)
  );

  const frameFailure = new Error('frame failure');
  const frameIndex = {
    'bitmapLeaf:icon': {
      image,
      get frame() {
        throw frameFailure;
      },
    },
  };
  assert.throws(() => alignBitmapPaintFrame(node(), frameIndex, converted(), image), same(frameFailure));
});

test('tree conversion keeps a flow image layout box when the export frame differs', () => {
  const raw = {
    info: [{
      id: 'iconLayer', layerId: 'iconLayer', type: 'bitmap', parentID: 'page', layers: [],
      layerOriginFrame: { x: 270, y: 360, width: 33, height: 33 },
      ddsOriginFrame: { ...frame }, ddsImage: { imageUrl: image, size: { width: 34, height: 28 } },
    }],
  };
  const schema = {
    style: { position: 'relative', width: 300, height: 300, display: 'flex', flexDirection: 'column' },
    rowDims: { left: 0, top: 0, width: 300, height: 300 },
    eleName: 'page', id: 'page', layerId: 'page', type: 'lanhupage', data: { value: '' },
    children: [{
      style: { width: 33, height: 33, marginTop: 84 },
      rowDims: { left: 270, top: 360, width: 33, height: 33 },
      eleName: 'icon', id: 'Icon', layerId: 'iconLayer', type: 'lanhuimage', data: { value: image },
      children: [],
      props: { className: 'icon', src: image, style: { width: 33, height: 33 } },
    }],
  };
  const tree = buildTreeData(schema, normalizeImageData(raw), {
    imageScale: 2, imageFormat: 'webp', layerDataIndex: buildLayerDataIndex(raw),
  });
  const icon = tree[0].children[0];
  assert.equal(icon.style.width, 33);
  assert.equal(icon.style.height, 33);
  assert.deepEqual(icon.bounds, { left: 270, top: 360, width: 33, height: 33 });
});