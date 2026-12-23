const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { compileMaskedImage } = require('../../src/core/source/masked-image.mts');
const { applyMaskedImageBorder } = require('../../src/core/conversion/rules/paint/masked-image-border.mts');

const frame = { x: 666, y: 689, width: 352, height: 161 };
const point = (x, y, cornerRadius) => ({
  point: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius,
});
const fixture = () => {
  const group = {
    id: 'group',
    type: 'layer-group',
    exportable: false,
    isVisible: true,
    rotation: 0,
    hasClippingMask: false,
    shouldBreakMaskChain: false,
    opacity: 100,
    blendMode: 0,
    fills: [],
    borders: [],
    shadow: [],
    layers: [],
    layerOriginFrame: { ...frame },
    ddsOriginFrame: { ...frame },
  };
  const mask = {
    id: 'mask',
    parentID: 'group',
    type: 'shape',
    ddsType: 'rectangle',
    isClosed: true,
    booleanOperation: -1,
    points: [point(0, 0, 8), point(1, 0, 0), point(1, 1, 0), point(0, 1, 8)],
    radius: [8, 0, 0, 8],
    hasClippingMask: true,
    clippingMaskMode: 0,
    isVisible: true,
    exportable: false,
    rotation: 0,
    isFlippedHorizontal: false,
    isFlippedVertical: false,
    shouldBreakMaskChain: false,
    opacity: 100,
    blendMode: 0,
    layers: [],
    layerOriginFrame: { ...frame },
    ddsOriginFrame: { ...frame },
    fills: [
      {
        isEnabled: true,
        type: 'color',
        fillType: 0,
        opacity: 1,
        blendMode: 0,
        color: { r: 252, g: 253, b: 254, a: 1 },
      },
    ],
    borders: [
      {
        isEnabled: true,
        type: 'color',
        fillType: 0,
        position: '内边框',
        thickness: 1,
        opacity: 1,
        color: { r: 210, g: 227, b: 255, a: 1 },
      },
    ],
    shadow: [],
  };
  const bitmap = {
    id: 'bitmap',
    parentID: 'group',
    type: 'bitmap',
    hasClippingMask: false,
    isVisible: true,
    layerOriginFrame: { x: 647, y: 688.5, width: 371.55, height: 209 },
    ddsOriginFrame: { ...frame },
    ddsImage: { size: { width: 352, height: 161 } },
  };
  const children = new Map([['group', [mask, bitmap]]]);
  const counts = new Map([
    ['group', 1],
    ['mask', 1],
    ['bitmap', 1],
  ]);
  return { group, mask, bitmap, children, counts };
};
const fact = () => {
  const f = fixture();
  return compileMaskedImage(f.group, f.children, f.counts);
};
const node = (overrides = {}) => ({
  type: 'lanhublock',
  layerId: 'mask',
  rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
  ...overrides,
});
const style = () => ({
  borderRadius: '8px 0px 0px 8px',
  backgroundImage:
    'url(https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/merge_image/imgs/abc_mergeImage.png)',
  width: 352,
  height: 161,
  border: '1px solid rgba(210,227,255,1)',
  boxSizing: 'border-box',
});

test('masked image evidence proves the clipping mask and same-frame bitmap', () => {
  const evidence = fact();
  assert.equal(evidence.maskId, 'mask');
  assert.deepEqual(evidence.frame, frame);
  assert.deepEqual(evidence.border, { thickness: 1, color: 'rgba(210,227,255,1)' });
  assert.deepEqual(evidence.radii, [8, 0, 0, 8]);

  for (const change of [
    (x) => { x.mask.hasClippingMask = false; },
    (x) => { x.mask.borders = []; },
    (x) => { x.mask.borders[0].thickness = 0; },
    (x) => { x.mask.borders[0].position = '外边框'; },
    (x) => { x.mask.radius = [8, 8, 8, 8]; },
    (x) => { x.bitmap.ddsOriginFrame.width = 351; },
    (x) => { x.bitmap.ddsImage.size.width = 350; },
    (x) => { x.children.set('group', [x.bitmap, x.mask]); },
    (x) => { x.children.set('group', [x.mask]); },
    (x) => { x.children.set('group', [x.mask, x.bitmap, { id: 'extra' }]); },
    (x) => { x.counts.set('mask', 2); },
  ]) {
    const changed = fixture();
    change(changed);
    assert.equal(compileMaskedImage(changed.group, changed.children, changed.counts), null);
  }
});

test('masked image border is removed only for the matching merge image node', () => {
  const evidence = fact();
  const index = { 'maskedImage:mask': evidence };
  const current = style();
  assert.equal(applyMaskedImageBorder(node(), current, index), true);
  assert.equal(current.border, undefined);
  assert.equal(current.borderRadius, '8px 0px 0px 8px');
  assert.match(current.backgroundImage, /merge_image/);

  const reject = (target = {}, mutate = (value) => value, stored = evidence) => {
    const next = style();
    mutate(next);
    assert.equal(applyMaskedImageBorder(node(target), next, { 'maskedImage:mask': stored }), false);
  };
  reject({ rowDims: { left: frame.x, top: frame.y, width: frame.width + 1, height: frame.height } });
  reject({ layerId: 'other' });
  reject({}, (value) => { value.border = '1px solid rgba(210,227,255,0.5)'; });
  reject({}, (value) => { value.border = '2px solid rgba(210,227,255,1)'; });
  reject({}, (value) => { value.borderRadius = '8px'; });
  reject({}, (value) => { value.backgroundImage = 'url(https://example.test/photo.png)'; });
  reject({}, (value) => { value.backgroundColor = 'rgba(255,255,255,1)'; });
  reject({}, (value) => { value.backgroundSize = '100% 100%'; });
  reject({}, (value) => { value.opacity = 0.5; });
});

test('masked image border removal keeps layout through the conversion pipeline', () => {
  const evidence = fact();
  const schema = {
    type: 'lanhublock',
    layerId: 'mask',
    rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
    props: {
      style: {
        width: frame.width,
        height: frame.height,
        borderRadius: '8px 0px 0px 8px',
        backgroundImage:
          'url(https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/merge_image/imgs/abc_mergeImage.png)',
        border: '1px solid rgba(210,227,255,1)',
      },
    },
    children: [],
  };
  const tree = buildTreeData(schema, normalizeImageData({ info: [] }), {
    layerDataIndex: { 'maskedImage:mask': evidence },
  })[0];
  assert.equal(tree.style.border, undefined);
  assert.equal(tree.style.borderRadius, '8px 0px 0px 8px');
  assert.match(tree.style.backgroundImage, /merge_image/);
});
