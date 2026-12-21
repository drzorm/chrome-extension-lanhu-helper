const test = require('node:test');
const assert = require('node:assert/strict');
const { compileSimpleSvgIcon } = require('../../src/core/source/image-facts.mts');
const { compileSvgSliceFrames } = require('../../src/core/source/svg-slice-frame.mts');
const { resolveSvgSliceImage } = require('../../src/core/conversion/rules/layout/svg-slice-image.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { verifySolidShapeGroups } = require('../../src/extension/platform/verify-vector-assets.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const LEFT_SVG = `<svg  xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="24px" height="27px">
<path fill-rule="evenodd"  fill="rgb(33, 252, 218)" d="M7.974,13.1 L11.557,19.141 C11.904,19.737 11.698,20.498 11.96,20.842 C10.495,21.186 9.725,20.982 9.378,20.386 L5.603,13.917 C5.434,13.628 5.398,13.301 5.472,13.1 C5.398,12.701 5.434,12.374 5.603,12.86 L9.378,5.616 C9.725,5.21 10.495,4.817 11.96,5.161 C11.698,5.505 11.904,6.266 11.557,6.861 L7.974,13.1 Z"/>
<path fill-rule="evenodd" opacity="0.502" fill="rgb(11, 183, 224)" d="M14.266,13.1 L17.848,19.141 C18.195,19.737 17.989,20.498 17.387,20.842 C16.786,21.186 16.16,20.982 15.669,20.386 L11.894,13.917 C11.726,13.628 11.690,13.301 11.763,13.1 C11.690,12.701 11.726,12.374 11.894,12.86 L15.669,5.616 C16.16,5.21 16.786,4.817 17.387,5.161 C17.989,5.505 18.195,6.266 17.848,6.861 L14.266,13.1 Z"/>
</svg>`;
const frame = (width, height) => ({ width, height, encode: (text) => btoa(text) });

test('multi-path SVG icon keeps its 1:1 viewport and sanitized solid paths', () => {
  const result = compileSimpleSvgIcon(LEFT_SVG, frame(24, 24));
  assert.ok(result);
  assert.equal(result.width, 24);
  assert.equal(result.height, 24);
  assert.equal(result.viewBox, '0 0 24 24');
  assert.match(result.background, /^url\("data:image\/svg\+xml;base64,/);
  const markup = Buffer.from(
    result.background.slice(result.background.indexOf(',') + 1, result.background.indexOf('")')),
    'base64'
  ).toString('utf8');
  assert.equal(
    markup,
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" preserveAspectRatio="none"><path d="M7.974,13.1 L11.557,19.141 C11.904,19.737 11.698,20.498 11.96,20.842 C10.495,21.186 9.725,20.982 9.378,20.386 L5.603,13.917 C5.434,13.628 5.398,13.301 5.472,13.1 C5.398,12.701 5.434,12.374 5.603,12.86 L9.378,5.616 C9.725,5.21 10.495,4.817 11.96,5.161 C11.698,5.505 11.904,6.266 11.557,6.861 L7.974,13.1 Z" fill="rgb(33, 252, 218)" fill-rule="evenodd"/><path d="M14.266,13.1 L17.848,19.141 C18.195,19.737 17.989,20.498 17.387,20.842 C16.786,21.186 16.16,20.982 15.669,20.386 L11.894,13.917 C11.726,13.628 11.690,13.301 11.763,13.1 C11.690,12.701 11.726,12.374 11.894,12.86 L15.669,5.616 C16.16,5.21 16.786,4.817 17.387,5.161 C17.989,5.505 18.195,6.266 17.848,6.861 L14.266,13.1 Z" fill="rgb(11, 183, 224)" fill-rule="evenodd" opacity="0.502"/></svg>'
  );
});

test('multi-path SVG icon rejects unsupported structure, paint and out-of-frame paths', () => {
  const at = (body, attrs = 'xmlns="http://www.w3.org/2000/svg" width="24px" height="27px"') =>
    `<svg ${attrs}>${body}</svg>`;
  const path = '<path fill="rgb(1,2,3)" d="M0,0 L10,0 L10,10 Z"/>';
  assert.equal(compileSimpleSvgIcon(at(path, 'xmlns="http://www.w3.org/2000/svg" width="24px"'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at(path, 'xmlns="http://www.w3.org/2000/svg" width="24px" height="27px" class="x"'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at(`${path}${path}${path}${path}${path}`), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at(`<g>${path}</g>`), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="rgb(1,2,3)" transform="scale(2)" d="M0,0 L10,0 Z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="url(#a)" d="M0,0 L10,0 Z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="rgb(1,2,3)" d="M0,0 A5,5 0 0 0 10,10 Z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="rgb(1,2,3)" d="m0,0 l10,0 z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="rgb(1,2,3)" opacity="2" d="M0,0 L10,0 Z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="rgb(1,2,3)" fill-rule="bad" d="M0,0 L10,0 Z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="none" d="M0,0 L10,0 Z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at('<path fill="rgb(1,2,3)" d="M0,0 L30,0 Z"/>'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at(path, 'width="24px" height="27px"'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at(path, 'xmlns="http://www.w3.org/2000/svg" width="24px" height="27px" viewBox="0 0 24 24"'), frame(24, 24)), null);
  assert.equal(compileSimpleSvgIcon(at(path), frame(0, 24)), null);
});

const leftUrl = 'https://example.test/left.svg';
const leftImage = 'https://example.test/left.png';
const rightUrl = 'https://example.test/right.svg';
const rightImage = 'https://example.test/right.png';
const makeBoard = (over = {}) => {
  const group = {
    id: 6182,
    type: 'layerSection',
    visible: true,
    clipped: false,
    blendOptions: { mode: 'passThrough' },
    left: 1769,
    top: 169,
    width: 104,
    height: 27,
    layers: [],
    ...over.group,
  };
  const slice = {
    id: 6170,
    type: 'layerSection',
    visible: true,
    clipped: false,
    blendOptions: { mode: 'passThrough' },
    isSlice: true,
    layers: [],
    left: 1681,
    top: 170,
    width: 24,
    height: 24,
    images: { svg: leftUrl },
    ddsImages: { orgUrl: leftImage },
    ...over.slice,
  };
  const text = { id: 6181, type: 'textLayer', visible: true, left: 1806, top: 176, width: 32, height: 12, ...over.text };
  const right = {
    id: 6179,
    type: 'layerSection',
    visible: true,
    isSlice: true,
    layers: [],
    left: 1849,
    top: 170,
    width: 24,
    height: 24,
    images: { svg: rightUrl },
    ddsImages: { orgUrl: rightImage },
    ...over.right,
  };
  group.layers = over.layers ?? [text, { id: 6180, type: 'shapeLayer', visible: false, left: 1721, top: 166, width: 144, height: 32 }, right, slice];
  return { board: { id: 3, type: 'artboardSection', left: 0, top: 0, width: 1920, height: 1080, layers: [group] }, group, slice, text, right };
};

test('displaced slice frame publishes parent-slot placement only for the outside slice', () => {
  const { board } = makeBoard();
  const sources = compileSvgSliceFrames({ board });
  assert.equal(sources.length, 1);
  assert.equal(sources[0].layerId, 6170);
  assert.deepEqual(sources[0].evidence, {
    svgUrl: leftUrl,
    image: leftImage,
    width: 24,
    height: 24,
    offset: { x: 88, y: -1 },
    sourceFrame: { x: 1681, y: 170, width: 24, height: 24 },
    parentFrame: { x: 1769, y: 169, width: 104, height: 27 },
  });
  assert.deepEqual(compileSvgSliceFrames(null), []);
  assert.deepEqual(compileSvgSliceFrames({ board: { layers: [board.layers[0]] } }).length, 1);
  assert.deepEqual(compileSvgSliceFrames({ board: { layers: [] } }), []);
});

test('displaced slice placement rejects inside, clipped, missing-sibling, overlap and conflicting sources', () => {
  const cases = [
    { slice: { left: 1769, top: 169 } },
    { slice: { left: 1758, top: 170 } },
    { group: { visible: false } },
    { group: { clipped: true } },
    { group: { type: 'shapeLayer' } },
    { layers: [] },
    { text: { visible: false }, right: { visible: false } },
    { text: { left: 1770, top: 170, width: 20, height: 12 } },
    { slice: { images: {} } },
    { slice: { ddsImages: {} } },
    { slice: { left: 1700, top: 170, width: 40 } },
    { slice: { isSlice: false } },
  ];
  for (const over of cases) {
    const { board } = makeBoard(over);
    assert.deepEqual(compileSvgSliceFrames({ board }), [], JSON.stringify(over));
  }
  const { board } = makeBoard();
  board.layers[0].layers.push({
    id: 6170,
    type: 'layerSection',
    visible: true,
    isSlice: true,
    layers: [],
    left: 1650,
    top: 170,
    width: 24,
    height: 24,
    images: { svg: 'https://example.test/other.svg' },
    ddsImages: { orgUrl: 'https://example.test/other.png' },
  });
  assert.deepEqual(compileSvgSliceFrames({ board }), []);
});

const iconFact = (over = {}) => ({
  image: leftImage,
  svgUrl: leftUrl,
  background: 'url("data:image/svg+xml;base64,PHN2Zy8+") 0 0 / 100% 100% no-repeat',
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  offset: { x: 88, y: -1 },
  ...over,
});
const imageNode = (over = {}) => ({ type: 'lanhuimage', layerId: 6170, ...over });
const imageStyle = (over = {}) => ({ width: 24, height: 24, margin: '4px 0 0 141px', zIndex: 320, ...over });
const imageIndex = (fact = iconFact()) => ({ 'svgSlice:6170': fact });

test('svg slice image restores the arrow with a relative source-slot offset and keeps layout styles', () => {
  assert.deepEqual(resolveSvgSliceImage(imageNode(), imageIndex(), imageStyle(), leftImage), {
    position: 'relative',
    left: '88px',
    top: '-1px',
    background: iconFact().background,
    backgroundSize: '100% 100%',
  });
  assert.deepEqual(
    resolveSvgSliceImage(imageNode(), imageIndex(iconFact({ offset: { x: 0, y: 2 } })), imageStyle({ position: 'static' }), leftImage),
    { position: 'relative', top: '2px', background: iconFact().background, backgroundSize: '100% 100%' }
  );
  const rejected = [
    [imageNode(), {}, imageStyle(), leftImage],
    [imageNode(), imageIndex(iconFact({ offset: undefined })), imageStyle(), leftImage],
    [imageNode(), imageIndex(iconFact({ width: 25 })), imageStyle(), leftImage],
    [imageNode({ type: 'lanhublock' }), imageIndex(), imageStyle(), leftImage],
    [imageNode({ layerId: undefined }), imageIndex(), imageStyle(), leftImage],
    [imageNode({ loopType: true }), imageIndex(), imageStyle(), leftImage],
    [imageNode({ condition: 'x' }), imageIndex(), imageStyle(), leftImage],
    [imageNode({ styleObj: { width: 'item.w' } }), imageIndex(), imageStyle(), leftImage],
    [imageNode({ props: { styleObj: { width: 'item.w' } } }), imageIndex(), imageStyle(), leftImage],
    [imageNode(), imageIndex(), imageStyle(), ''],
    [imageNode(), imageIndex(), imageStyle({ width: 25 }), leftImage],
    [imageNode(), imageIndex(), imageStyle({ position: 'relative' }), leftImage],
    [imageNode(), imageIndex(), imageStyle({ left: '3px' }), leftImage],
    [imageNode(), imageIndex(), imageStyle({ background: 'red' }), leftImage],
    [imageNode(), imageIndex(), imageStyle({ border: '1px solid red' }), leftImage],
    [imageNode(), imageIndex(iconFact({ background: 'url(https://example.test/x)' })), imageStyle(), leftImage],
  ];
  for (const [node, index, style, src] of rejected) {
    assert.equal(resolveSvgSliceImage(node, index, style, src), null, JSON.stringify({ node, style }));
  }
});

test('verified displaced SVG slice fact converts the image node while sibling arrows stay images', async () => {
  const { board, slice, right } = makeBoard();
  const index = buildLayerDataIndex({ board, info: [board] });
  assert.ok(index['svgSliceFrame:6170']);
  const fetchAsset = async (url) => {
    if (url === leftUrl) return { ok: true, text: async () => LEFT_SVG };
    if (url === rightUrl) return { ok: true, text: async () => LEFT_SVG };
    return { ok: false };
  };
  await verifySolidShapeGroups(index, fetchAsset);
  const fact = index['svgSlice:6170'];
  assert.equal(fact?.offset?.x, 88);
  assert.equal(fact?.offset?.y, -1);
  assert.match(fact.background, /^url\("data:image\/svg\+xml;base64,/);
  assert.equal(index[`svgSlice:${right.id}`], undefined);
  const [node] = buildTreeData(
    { type: 'lanhuimage', layerId: slice.id, props: { src: leftImage, style: { width: 24, height: 24, marginTop: 4, marginLeft: 141, zIndex: 320 } } },
    null,
    { layerDataIndex: index }
  );
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.equal(node.style.width, 24);
  assert.equal(node.style.height, 24);
  assert.equal(node.style.marginLeft, 141);
  assert.equal(node.style.marginTop, 4);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.left, '88px');
  assert.equal(node.style.top, '-1px');
  assert.match(node.style.background, /^url\("data:image\/svg\+xml;base64,/);
  assert.equal(node.style.backgroundSize, '100% 100%');
  const [rightNode] = buildTreeData(
    { type: 'lanhuimage', layerId: right.id, props: { src: rightImage, style: { width: 24, height: 24 } } },
    null,
    { layerDataIndex: index }
  );
  assert.equal(rightNode.type, 'image');
  assert.equal(rightNode.src, rightImage);
});
