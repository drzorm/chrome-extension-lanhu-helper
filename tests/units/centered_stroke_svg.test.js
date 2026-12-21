const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const URL = 'https://assets.test/centered-button.png';
const frame = { x: 279, y: 156, width: 64, height: 28 };
const layer = (over = {}) => ({
  id: 'button', type: 'shape', ddsType: 'rectangle', isClosed: true,
  layerOriginFrame: { ...frame },
  ddsOriginFrame: { x: frame.x - 1, y: frame.y - 1, width: frame.width + 2, height: frame.height + 2 },
  ddsImage: { imageUrl: URL, size: { width: frame.width + 2, height: frame.height + 2 } },
  points: [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({
    point: { x, y }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius: 14,
  })),
  fills: [{ type: 'color', opacity: 1, color: { r: 255, g: 255, b: 255, a: 1 } }],
  borders: [{ type: 'color', position: '中心边框', thickness: 1, opacity: 1,
    color: { r: 0, g: 107, b: 255, a: 1 } }],
  ...over,
});
const style = (over = {}) => ({
  width: 64, height: 28, boxSizing: 'border-box', borderRadius: '14px',
  backgroundColor: 'rgba(255,255,255,1)', border: '1px solid rgba(0,107,255,1)',
  padding: '2px 17px 2px 17px', display: 'flex', flexDirection: 'column',
  margin: '0 0 0 177px', zIndex: 22, ...over,
});
const schema = (over = {}) => {
  const propsStyle = style(over);
  return {
    type: 'lanhublock',
    layerId: 'button',
    rowDims: {
      left: propsStyle.left ?? frame.x,
      top: propsStyle.top ?? frame.y,
      width: propsStyle.width,
      height: propsStyle.height,
    },
    props: { style: propsStyle },
    children: [],
  };
};
const render = (layerOver = {}, styleOver = {}, options = {}) => buildTreeData(
  schema(styleOver), null,
  { layerDataIndex: buildLayerDataIndex({ info: [layer(layerOver)] }), ...options }
)[0];

test('a proven centered 1px stroke becomes a transparent border with a vector SVG decoration', () => {
  const node = render();
  assert.equal(node.style.border, '1px solid transparent');
  assert.equal(node.style.boxShadow, undefined);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.isolation, 'isolate');
  assert.equal(node.style.width, 64);
  assert.equal(node.style.height, 28);
  assert.equal(node.style.borderRadius, '14px');
  assert.equal(node.children.length, 1);
  const decoration = node.children[0];
  assert.equal(decoration.type, 'block');
  assert.equal(decoration.children.length, 0);
  assert.equal(decoration.style.position, 'absolute');
  assert.equal(decoration.style.left, -2);
  assert.equal(decoration.style.top, -2);
  assert.equal(decoration.style.width, 66);
  assert.equal(decoration.style.height, 30);
  assert.equal(decoration.style.zIndex, -1);
  assert.equal(decoration.style.pointerEvents, 'none');
  assert.equal(decoration.style.backgroundSize, '100% 100%');
  assert.match(decoration.style.background, /^url\("data:image\/svg\+xml;charset=utf-8,/);
  const dataUrl = /^url\("([^"]+)"/.exec(decoration.style.background)[1];
  assert.doesNotMatch(dataUrl, /[()]/, 'data URL must not contain raw parentheses that break url() extraction in the fixed renderer');
  const svg = decodeURIComponent(/charset=utf-8,([^"]+)"/.exec(decoration.style.background)[1]);
  assert.match(svg, /width="66" height="30" viewBox="0 0 66 30"/);
  assert.match(svg, /<rect x="1" y="1" width="64" height="28" rx="14" fill="none" stroke="rgb\(0,107,255\)" stroke-width="1"\/>/);
});

test('a transparent centered stroke keeps its box unpainted and uses the same vector SVG decoration', () => {
  const node = render({ fills: [] }, { backgroundColor: undefined });
  assert.equal(node.style.border, '1px solid transparent');
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.style.boxShadow, undefined);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.isolation, 'isolate');
  assert.equal(node.children.length, 1);
  const decoration = node.children[0];
  assert.equal(decoration.style.position, 'absolute');
  assert.equal(decoration.style.left, -2);
  assert.equal(decoration.style.top, -2);
  assert.equal(decoration.style.width, 66);
  assert.equal(decoration.style.height, 30);
  assert.equal(decoration.style.zIndex, -1);
  const svg = decodeURIComponent(/charset=utf-8,([^"]+)"/.exec(decoration.style.background)[1]);
  assert.match(svg, /<rect x="1" y="1" width="64" height="28" rx="14" fill="none" stroke="rgb\(0,107,255\)" stroke-width="1"\/>/);
});

test('decorative SVG geometry follows other sizes, colors, square corners and existing positioning', () => {
  const node = render({
    layerOriginFrame: { x: 10, y: 20, width: 80, height: 40 },
    ddsOriginFrame: { x: 9, y: 19, width: 82, height: 42 },
    ddsImage: { imageUrl: URL, size: { width: 82, height: 42 } },
    points: [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({
      point: { x, y }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius: 0,
    })),
    borders: [{ type: 'color', position: 'center', thickness: 1, opacity: 1, color: { r: 8, g: 112, b: 255, a: 1 } }],
  }, {
    width: 80, height: 40, left: 10, top: 20, borderRadius: '0px', position: 'absolute',
    backgroundColor: 'rgb(255,255,255)', border: '1px solid rgba(8,112,255,1)',
  });
  assert.equal(node.style.position, 'absolute');
  assert.equal(node.children[0].style.left, -2);
  assert.equal(node.children[0].style.width, 82);
  assert.equal(node.children[0].style.height, 42);
  const svg = decodeURIComponent(/charset=utf-8,([^"]+)"/.exec(node.children[0].style.background)[1]);
  assert.match(svg, /width="82" height="42" viewBox="0 0 82 42"/);
  assert.match(svg, /<rect x="1" y="1" width="80" height="40" fill="none" stroke="rgb\(8,112,255\)" stroke-width="1"\/>/);
});

test('centered stroke without export image-size proof, clipping, shadow or uniform radius keeps the legacy CSS split', () => {
  const cases = [
    [render({ ddsImage: { imageUrl: URL } }), '1px solid rgba(0, 107, 255, 0.5)', '0 0 0 1px rgba(0, 107, 255, 0.5)'],
    [render({}, { boxShadow: '0 0 0 1px rgba(0,0,0,0.2)' }), '1px solid rgba(0, 107, 255, 0.5)', '0 0 0 1px rgba(0,0,0,0.2), 0 0 0 1px rgba(0, 107, 255, 0.5)'],
    [render({}, { overflow: 'hidden' }), '1px solid rgba(0, 107, 255, 0.5)', '0 0 0 1px rgba(0, 107, 255, 0.5)'],
    [render({}, { borderRadius: '14px 0px 0px 14px' }), '1px solid rgba(0, 107, 255, 0.5)', '0 0 0 1px rgba(0, 107, 255, 0.5)'],
    [render({ hasClippingMask: true, radius: [14] }), '1px solid rgba(0, 107, 255, 0.5)', '0 0 0 1px rgba(0, 107, 255, 0.5)'],
  ];
  for (const [node, border, boxShadow] of cases) {
    assert.equal(node.style.border, border);
    assert.equal(node.style.boxShadow, boxShadow);
    assert.equal(node.children.length, 0);
    assert.equal(node.style.isolation, undefined);
  }
});
