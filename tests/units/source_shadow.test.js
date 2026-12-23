const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { compileSourceShadow } = require('../../src/core/source/source-shadow.mts');
const { applySourceShadow } = require('../../src/core/conversion/rules/paint/source-shadow.mts');

const frame = { x: 16, y: 489, width: 359, height: 54 };
const color = { r: 229, g: 230, b: 235, a: 1 };
const fixture = () => {
  const layer = {
    id: 'plate',
    type: 'shape',
    isVisible: true,
    exportable: false,
    rotation: 0,
    isFlippedHorizontal: false,
    isFlippedVertical: false,
    hasClippingMask: false,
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
        color: { r: 255, g: 255, b: 255, a: 1 },
      },
    ],
    borders: [],
    shadow: [
      {
        isEnabled: true,
        type: '内阴影',
        blendMode: 0,
        opacity: 1,
        offsetX: 0,
        offsetY: -0.5,
        blurRadius: 0,
        spread: 0,
        color,
      },
    ],
  };
  const counts = new Map([['plate', 1]]);
  return { layer, counts };
};
const fact = () => compileSourceShadow(fixture().layer, fixture().counts);
const node = (overrides = {}) => ({
  type: 'lanhublock',
  layerId: 'plate',
  rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
  ...overrides,
});

test('source shadow evidence keeps the fractional inner shadow of a plain shape', () => {
  const f = fixture();
  const evidence = compileSourceShadow(f.layer, f.counts);
  assert.deepEqual(evidence.frame, frame);
  assert.equal(evidence.offsetX, 0);
  assert.equal(evidence.offsetY, -0.5);
  assert.equal(evidence.boxShadow, 'inset 0px -0.5px 0px 0px rgba(229,230,235,1)');

  for (const change of [
    (x) => { x.layer.shadow[0].offsetY = -1; },
    (x) => { x.layer.shadow[0].blurRadius = 1; },
    (x) => { x.layer.shadow[0].spread = 1; },
    (x) => { x.layer.shadow[0].type = '外阴影'; },
    (x) => { x.layer.borders = [{ isEnabled: true, type: 'color' }]; },
    (x) => { x.layer.hasClippingMask = true; },
    (x) => { x.layer.ddsOriginFrame.width = 360; },
    (x) => { x.counts.set('plate', 2); },
  ]) {
    const changed = fixture();
    change(changed);
    assert.equal(compileSourceShadow(changed.layer, changed.counts), null);
  }
});

test('source shadow only replaces the matching DDS rounded inset shadow', () => {
  const evidence = fact();
  const index = { 'sourceShadow:plate': evidence };
  const style = { boxShadow: 'inset 0px 0px 0px 0px rgba(229,230,235,1.000000)' };
  assert.equal(applySourceShadow(node(), style, index), true);
  assert.equal(style.boxShadow, evidence.boxShadow);

  const reject = (target, styleOverride = style, stored = evidence) => {
    const root = node(target);
    assert.equal(applySourceShadow(root, { ...styleOverride }, { 'sourceShadow:plate': stored }), false);
  };
  reject({ rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height + 1 } });
  reject({ layerId: 'other' });
  reject({}, { boxShadow: 'inset 0px -1px 0px 0px rgba(229,230,235,1.000000)' });
  reject({}, { boxShadow: 'inset 0px 0px 1px 0px rgba(229,230,235,1.000000)' });
  reject({}, { boxShadow: 'inset 0px 0px 0px 0px rgba(229,230,236,1.000000)' });
  reject({}, { boxShadow: 'inset 0px 0px 0px 0px rgba(229,230,235,1.000000)', border: '1px solid red' });
  reject({}, { boxShadow: 'inset 0px 0px 0px 0px rgba(229,230,235,1.000000)', backgroundImage: 'url(x)' });
  assert.equal(applySourceShadow(node({ type: 'block' }), { ...style }, index), false);
});

test('source shadow is applied through the conversion pipeline', () => {
  const evidence = fact();
  const schema = {
    type: 'lanhublock',
    layerId: 'plate',
    rowDims: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
    props: {
      style: {
        width: frame.width,
        height: frame.height,
        backgroundColor: 'rgba(255,255,255,1.000000)',
        boxShadow: 'inset 0px 0px 0px 0px rgba(229,230,235,1.000000)',
      },
    },
    children: [],
  };
  const tree = buildTreeData(schema, normalizeImageData({ info: [] }), {
    layerDataIndex: { 'sourceShadow:plate': evidence },
  })[0];
  assert.equal(tree.style.boxShadow, evidence.boxShadow);
});
