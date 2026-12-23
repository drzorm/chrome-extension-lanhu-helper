const test = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('pngjs');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { verifySolidShapeGroups } = require('../../src/extension/platform/verify-vector-assets.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { compileThinLine, verifyThinLinePixels } = require('../../src/core/source/thin-line.mts');

const URL = 'https://assets.test/line.png';
const frame = (x, y, width, height) => ({ x, y, width, height });
const color = (r, g, b, a = 1) => ({ r, g, b, a });
const fill = (r, g, b, a = 1, opacity = 1) => [
  { type: 'color', fillType: 0, isEnabled: true, opacity, color: color(r, g, b, a) },
];
const border = (r, g, b, thickness = 1) => [
  { type: 'color', fillType: 0, isEnabled: true, opacity: 1, position: '中心边框', thickness, color: color(r, g, b) },
];
const straightPoints = () =>
  [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([x, y]) => ({
    point: { x, y },
    curveFrom: { x, y },
    curveTo: { x, y },
    hasCurveFrom: false,
    hasCurveTo: false,
    curveMode: 1,
    cornerRadius: 0,
  }));
const baseLayer = (overrides = {}) => ({
  id: 'line-1',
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
  fills: [],
  borders: [],
  shadow: [],
  layerOriginFrame: frame(0, 100, 214, 2),
  ddsOriginFrame: frame(0, 100, 214, 2),
  ddsImage: { imageUrl: URL, size: { width: 214, height: 2 } },
  ...overrides,
});
const pngBytes = (width, height, paint) => {
  const image = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const rgba = paint(x, y);
      const offset = (y * width + x) * 4;
      image.data[offset] = rgba[0];
      image.data[offset + 1] = rgba[1];
      image.data[offset + 2] = rgba[2];
      image.data[offset + 3] = rgba[3];
    }
  }
  return PNG.sync.write(image);
};
const fetchBytes = (bytes) => async (url) =>
  url === URL
    ? { ok: true, blob: async () => new Blob([bytes]) }
    : { ok: false };
const decodeStroke = async (blob) => {
  const png = PNG.sync.read(Buffer.from(await blob.arrayBuffer()));
  return { width: png.width, height: png.height, data: png.data };
};
const verify = async (bytes) => {
  const index = buildLayerDataIndex({ info: [bytes.layer] });
  await verifySolidShapeGroups(index, fetchBytes(bytes.bytes), { decodeStroke });
  return index;
};
const imageSchema = (layerId, rowDims, style = {}) => ({
  type: 'lanhuimage',
  layerId,
  rowDims,
  style: { width: rowDims.width, height: rowDims.height, ...style },
  data: { value: URL },
  props: { src: URL, style: { width: rowDims.width, height: rowDims.height, ...style } },
  children: [],
});
const render = (index, schema) => buildTreeData(schema, null, { layerDataIndex: index })[0];
const svgOf = (decoration) => {
  const match = /^url\("data:image\/svg\+xml,([^"]+)"\) 0 0 \/ 100% 100% no-repeat$/.exec(decoration.style.background);
  assert.ok(match, decoration.style.background);
  return decodeURIComponent(match[1]);
};

test('dashed 1px stroke fact verifies its 2px/2px pattern and paints a fractional SVG decoration', async () => {
  const layer = baseLayer({
    id: 'dash',
    isClosed: false,
    points: [0, 1].map((x) => ({
      point: { x, y: 0 },
      curveFrom: { x, y: 0 },
      curveTo: { x, y: 0 },
      hasCurveFrom: false,
      hasCurveTo: false,
      cornerRadius: 0,
    })),
    borders: border(59, 70, 87, 1),
    layerOriginFrame: frame(0, 1414, 215, 1),
    ddsOriginFrame: frame(0, 1413, 214, 2),
    ddsImage: { imageUrl: URL, size: { width: 214, height: 2 } },
  });
  const bytes = pngBytes(214, 2, (x, y) => (x % 4 < 2 ? [y ? 58 : 59, y ? 70 : 69, y ? 86 : 87, 128] : [0, 0, 0, 0]));
  const index = await verify({ layer, bytes });
  const fact = index['thinLine:dash'];
  assert.equal(fact.paint.x, 0);
  assert.equal(fact.paint.y, 1413.5);
  assert.deepEqual(fact.verified, { mode: 'dashed', pattern: [2, 2] });
  const node = render(index, imageSchema('dash', { left: 0, top: 1414, width: 215, height: 1 }));
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.equal(node.style.backgroundColor, undefined);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.children.length, 1);
  const decoration = node.children[0];
  assert.deepEqual(
    {
      position: decoration.style.position,
      left: decoration.style.left,
      top: decoration.style.top,
      width: decoration.style.width,
      height: decoration.style.height,
      pointerEvents: decoration.style.pointerEvents,
    },
    { position: 'absolute', left: 0, top: -1, width: 214, height: 2, pointerEvents: 'none' }
  );
  const svg = svgOf(decoration);
  assert.match(svg, /width="214" height="2" viewBox="0 0 214 2"/);
  assert.match(
    svg,
    /<line x1="0" y1="1" x2="214" y2="1" stroke="rgba\(59,70,87,1\)" stroke-width="1" stroke-dasharray="2 2"\/>/
  );
});

test('quarter-turned solid fill line uses source subpixel geometry even when export expands to 2px', async () => {
  const points = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ].map((point) => ({
    point,
    curveFrom: { ...point },
    curveTo: { ...point },
    hasCurveFrom: true,
    hasCurveTo: true,
    curveMode: 4,
    cornerRadius: 0,
  }));
  const layer = baseLayer({
    id: 'vertical',
    isClosed: true,
    booleanOperation: -1,
    rotation: 90,
    points,
    fills: fill(229, 230, 235, 1),
    layerOriginFrame: frame(669.4999986290914, 426, 1.000000000000007, 60),
    ddsOriginFrame: frame(669, 426, 2, 60),
    ddsImage: { imageUrl: URL, size: { width: 2, height: 60 } },
  });
  const bytes = pngBytes(2, 60, () => [229, 229, 235, 128]);
  const index = await verify({ layer, bytes });
  const fact = index['thinLine:vertical'];
  assert.equal(fact.verified.mode, 'solid');
  assert.equal(fact.paint.width, 1.000000000000007);
  const node = render(index, imageSchema('vertical', { left: 669, top: 426, width: 1, height: 60 }));
  assert.equal(node.type, 'block');
  assert.equal(node.children.length, 1);
  const decoration = node.children[0];
  assert.equal(decoration.style.left, 0);
  assert.equal(decoration.style.top, 0);
  assert.equal(decoration.style.width, 2);
  assert.equal(decoration.style.height, 60);
  assert.match(
    svgOf(decoration),
    /<rect x="0\.499999" y="0" width="1" height="60" fill="rgba\(229,230,235,1\)"\/>/
  );
  assert.equal(node.style.backgroundColor, undefined);
});

test('single-child group 0.5px stroke exports through the normalized child geometry', async () => {
  const child = baseLayer({
    id: 'half-child',
    parentID: 'half-group',
    isClosed: false,
    points: [0, 1].map((x) => ({
      point: { x, y: 0 },
      curveFrom: { x, y: 0 },
      curveTo: { x, y: 0 },
      hasCurveFrom: false,
      hasCurveTo: false,
      cornerRadius: 0,
    })),
    borders: border(229, 230, 235, 0.5),
    layerOriginFrame: frame(22, 472, 331, 1),
    ddsOriginFrame: frame(22, 472, 331, 1),
    ddsImage: undefined,
  });
  const group = baseLayer({
    id: 'half-group',
    type: 'layer-group',
    layers: [],
    layerOriginFrame: frame(22, 472, 331, 1),
    ddsOriginFrame: frame(22, 471, 331, 2),
    ddsImage: { imageUrl: URL, size: { width: 331, height: 2 } },
  });
  const fact = compileThinLine(group, new Map([['half-group', [child]]]), new Map([['half-group', 1], ['half-child', 1]]));
  assert.equal(fact.kind, 'stroke');
  assert.deepEqual(fact.paint, {
    x: 22,
    y: 471.75,
    width: 331,
    height: 0.5,
    color: color(229, 230, 235),
  });
  const bytes = pngBytes(331, 2, () => [231, 231, 239, 63]);
  // The group child lives in the flat info list / childrenByParent map, not in group.layers.
  const rawIndex = buildLayerDataIndex({ info: [group, child] });
  await verifySolidShapeGroups(rawIndex, fetchBytes(bytes), { decodeStroke });
  assert.deepEqual(rawIndex['thinLine:half-group'].verified, { mode: 'solid' });
  const node = render(rawIndex, imageSchema('half-group', { left: 22, top: 472, width: 331, height: 1 }));
  assert.equal(node.type, 'block');
  const decoration = node.children[0];
  assert.equal(decoration.style.top, -1);
  assert.equal(decoration.style.height, 2);
  assert.match(
    svgOf(decoration),
    /<line x1="0" y1="1" x2="331" y2="1" stroke="rgba\(229,230,235,1\)" stroke-width="0\.5"\/>/
  );
});

test('uniform non-rectangular line export falls back only to its decoded RGBA color on a 1:1 box', async () => {
  const layer = baseLayer({
    id: 'uniform',
    isClosed: true,
    booleanOperation: -1,
    ddsType: 'rectangle',
    rotation: 90,
    points: [
      [0, 0.19628098607063293],
      [1, 0.19628098607063293],
      [1, 0.8037189841270447],
      [0, 0.8037189841270447],
    ].map(([x, y]) => ({
      point: { x, y },
      curveFrom: { x, y },
      curveTo: { x, y },
      hasCurveFrom: false,
      hasCurveTo: false,
      curveMode: 1,
      cornerRadius: 0,
    })),
    fills: fill(167, 201, 255, 1),
    layerOriginFrame: frame(391, 283, 1, 147),
    ddsOriginFrame: frame(391, 283, 1, 147),
    ddsImage: { imageUrl: URL, size: { width: 1, height: 147 } },
  });
  const bytes = pngBytes(1, 147, () => [168, 202, 255, 155]);
  const index = await verify({ layer, bytes });
  assert.equal(index['thinLine:uniform'].paint, null);
  assert.deepEqual(index['thinLine:uniform'].verified, {
    mode: 'uniform',
    uniform: { r: 168, g: 202, b: 255, a: 155 / 255 },
  });
  const node = render(index, imageSchema('uniform', { left: 391, top: 283, width: 1, height: 147 }, { position: 'absolute', left: 73, top: 0 }));
  assert.equal(node.type, 'block');
  assert.equal(node.style.backgroundColor, `rgba(168,202,255,${155 / 255})`);
  assert.equal(node.children.length, 0);
  assert.equal(node.style.position, 'absolute');
  assert.equal(node.style.left, 73);
});

test('line source and consumer gates reject irregular dashes, wrong pixels, missing verification and style conflicts', async () => {
  const layer = baseLayer({
    id: 'gate',
    isClosed: false,
    points: [0, 1].map((x) => ({
      point: { x, y: 0 },
      curveFrom: { x, y: 0 },
      curveTo: { x, y: 0 },
      hasCurveFrom: false,
      hasCurveTo: false,
      cornerRadius: 0,
    })),
    borders: border(59, 70, 87, 1),
    layerOriginFrame: frame(0, 1414, 215, 1),
    ddsOriginFrame: frame(0, 1413, 214, 2),
    ddsImage: { imageUrl: URL, size: { width: 214, height: 2 } },
  });
  const index = buildLayerDataIndex({ info: [layer] });
  const fact = index['thinLine:gate'];
  const irregular = pngBytes(214, 2, (x, y) => {
    const index = x % 8;
    return index < 3 || (index >= 4 && index < 6) ? [59, 69, 87, 128] : [0, 0, 0, 0];
  });
  const png = PNG.sync.read(irregular);
  assert.equal(verifyThinLinePixels(fact, png.width, png.height, png.data), null);
  assert.equal(render(index, imageSchema('gate', { left: 0, top: 1414, width: 215, height: 1 })).type, 'image');
  const wrongColor = pngBytes(214, 2, (x) => (x % 4 < 2 ? [80, 69, 87, 128] : [0, 0, 0, 0]));
  const wrong = PNG.sync.read(wrongColor);
  assert.equal(verifyThinLinePixels(fact, wrong.width, wrong.height, wrong.data), null);
  const bytes = pngBytes(214, 2, (x) => (x % 4 < 2 ? [59, 69, 87, 128] : [0, 0, 0, 0]));
  await verifySolidShapeGroups(index, fetchBytes(bytes), { decodeStroke });
  assert.equal(render(index, imageSchema('gate', { left: 0, top: 1414, width: 215, height: 1 })).type, 'block');
  assert.equal(
    render(index, imageSchema('gate', { left: 0, top: 1414, width: 215, height: 1 }, { border: '1px solid red' })).type,
    'image'
  );
  assert.equal(
    render(index, imageSchema('gate', { left: 0, top: 1414, width: 214, height: 1 }, { transform: 'scaleX(2)' })).type,
    'image'
  );
  const oversized = buildLayerDataIndex({ info: [{ ...layer, borders: border(59, 70, 87, 2) }] });
  assert.equal(oversized['thinLine:gate'], undefined);
  const extraChild = { ...layer, id: 'extra', type: 'shape' };
  const group = baseLayer({ id: 'multi', type: 'layer-group' });
  assert.equal(
    compileThinLine(group, new Map([['multi', [layer, extraChild]]]), new Map([['multi', 1], ['gate', 1]])),
    null
  );
});
