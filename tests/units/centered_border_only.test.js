const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex, resolveVectorStyles } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const url = 'https://dds.example.com/centered-border.png';
const color = { r: 134, g: 144, b: 156, a: 1 };
const rectangle = () => ({
  id: 'border-only', type: 'shape', isClosed: true, booleanOperation: -1,
  opacity: 100, blendMode: 0, layers: [], fills: [],
  ddsImage: { imageUrl: url },
  layerOriginFrame: { x: 120, y: 112, width: 64, height: 20 },
  ddsOriginFrame: { x: 119, y: 111, width: 66, height: 22 },
  points: [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({
    point: { x, y }, cornerRadius: 2, hasCurveFrom: false, hasCurveTo: false, curveMode: 1
  })),
  borders: [{ type: 'color', position: '中心边框', thickness: 0.5,
    color, opacity: 1, blendMode: 0, isEnabled: true }]
});
const style = {
  width: 64, height: 20, display: 'flex', padding: '4px 8px', marginRight: 11,
  background: `url(${url}) -1px -1px no-repeat`, backgroundSize: '66px 22px'
};
const convert = (layer, original = style) => resolveVectorStyles(original.background,
  buildLayerDataIndex({ info: [layer] }), original);
const paint = (half) => ({
  background: 'rgba(0,0,0,0)', borderRadius: '2px 2px 2px 2px',
  boxShadow: `0 0 0 ${half}px rgba(134,144,156,1), inset 0 0 0 ${half}px rgba(134,144,156,1)`
});

test('border-only centered strokes split source thickness into non-layout outer and inset shadows', () => {
  for (const thickness of [0.5, 1, 2]) {
    for (const position of ['中心边框', 'center']) {
      const layer = rectangle();
      layer.borders[0] = { ...layer.borders[0], thickness, position };
      const before = JSON.stringify(layer);
      assert.deepEqual(convert(layer), paint(thickness / 2));
      assert.equal(JSON.stringify(layer), before);
    }
  }
});

test('centered border conversion removes the PNG without changing layout, text or source inputs', () => {
  const layer = rectangle();
  const index = buildLayerDataIndex({ info: [layer] });
  for (const fixed of [true, false]) {
    const original = { ...style };
    if (!fixed) { delete original.width; delete original.height; }
    const schema = { type: 'lanhublock', props: { style: original }, children: [
      { type: 'lanhutext', data: { value: '返回' }, props: {
        style: { fontSize: 12, lineHeight: '12px', fontWeight: 500, whiteSpace: 'nowrap' }
      } }
    ] };
    const before = JSON.stringify(schema);
    const [node] = buildTreeData(schema, null, { layerDataIndex: index });
    const { backgroundSize, ...layout } = original;
    assert.deepEqual(node.style, { boxSizing: 'border-box', ...layout, ...paint(0.25) });
    assert.equal(node.children[0].text, '返回');
    assert.equal(node.children[0].style.fontSize, 12);
    assert.equal(node.children[0].style.lineHeight, '12px');
    assert.equal(node.children[0].style.fontWeight, 500);
    assert.equal(node.convertedFrom.sourceImage, url);
    assert.equal(JSON.stringify(schema), before);
  }
});

test('border-only centered strokes retain images for unproven bounds, effects and CSS overrides', () => {
  const base = rectangle();
  for (const patch of [
    { ddsOriginFrame: undefined }, { layerOriginFrame: undefined },
    { ddsOriginFrame: { ...base.ddsOriginFrame, width: 65 } },
    { layerOriginFrame: { ...base.layerOriginFrame, x: 120.5 } },
    { layerOriginFrame: { ...base.layerOriginFrame, width: 0 } },
    { fills: [{ type: 'image' }] }, { layers: [{}] }, { hasClippingMask: true },
    { blur: { isEnabled: true } }, { shadow: [{ type: '外阴影' }] },
    { opacity: 50 }, { rotation: 10 }, { blendMode: 1 },
    { borders: [{ ...base.borders[0], position: 'outside' }] },
    { borders: [{ ...base.borders[0], thickness: -1 }] },
    { borders: [{ ...base.borders[0], blendMode: 1 }] },
    { borders: [...base.borders, ...base.borders] },
    { borderOptions: { dashPattern: [2, 2] } }
  ]) assert.equal(convert({ ...base, ...patch }), null, JSON.stringify(patch));
  for (const patch of [
    { width: 66 }, { height: 22 }, { backgroundSize: '100% 100%' },
    { background: `url(${url}) 0 0 no-repeat` }, { boxShadow: '0 1px 2px black' },
    { border: '1px solid red' }, { borderTopWidth: 1 }, { boxSizing: 'content-box' }
  ]) assert.equal(convert(base, { ...style, ...patch }), null, JSON.stringify(patch));
  const conflicting = { ...rectangle(), id: 'conflict', borders: [{ ...base.borders[0], color: { ...color, r: 0 } }] };
  assert.equal(resolveVectorStyles(style.background,
    buildLayerDataIndex({ info: [base, conflicting] }), style), null);
});
