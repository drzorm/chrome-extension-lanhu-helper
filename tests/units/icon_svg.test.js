const test = require('node:test');
const assert = require('node:assert/strict');
const { compileIconSvg } = require('../../src/core/source/icon-svg.mts');
const { resolveIconSvgImage } = require('../../src/core/conversion/rules/layout/icon-svg-image.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const color = (r, g, b, a = 1) => ({ r, g, b, a });
const fill = (c, opacity = 1) => [{ type: 'color', fillType: 0, isEnabled: true, opacity, color: c }];
const border = (overrides = {}) => ({
  type: 'color',
  fillType: 0,
  isEnabled: true,
  opacity: 1,
  position: '内边框',
  thickness: 1,
  color: color(255, 255, 255),
  ...overrides,
});
const vertex = (x, y, radius = 0) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  hasCurveFrom: false,
  hasCurveTo: false,
  curveMode: 1,
  cornerRadius: radius,
});
const corners = (radii = [0, 0, 0, 0]) => [
  vertex(0, 0, radii[0]),
  vertex(1, 0, radii[1]),
  vertex(1, 1, radii[2]),
  vertex(0, 1, radii[3]),
];
const shape = (id, overrides = {}) => ({
  id,
  type: 'shape',
  isVisible: true,
  isClosed: true,
  booleanOperation: -1,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  shadow: [],
  borders: [],
  fills: [],
  points: corners(),
  layerOriginFrame: { x: 10, y: 20, width: 16, height: 16 },
  ...overrides,
});
const group = (id, overrides = {}) => ({
  id,
  type: 'layer-group',
  isVisible: true,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  opacity: 100,
  blendMode: 0,
  hasClippingMask: false,
  shouldBreakMaskChain: false,
  shadow: [],
  fills: [],
  borders: [],
  layerOriginFrame: { x: 10, y: 20, width: 16, height: 16 },
  ddsOriginFrame: { x: 10, y: 20, width: 16, height: 16 },
  ddsImage: { imageUrl: 'https://assets.test/icon.png', size: { width: 16, height: 16 } },
  ...overrides,
});
const decodeSvg = (css) => decodeURIComponent(/data:image\/svg\+xml,([^"]+)/.exec(css)[1]);
const children = (...layers) => new Map(layers.map(([parentId, list]) => [parentId, list]));

const iconTree = () => {
  const root = group('root');
  const placeholder = shape('placeholder', {
    ddsType: 'rectangle',
    fills: fill(color(217, 217, 217, 0), 0),
  });
  const ring = shape('ring', {
    layerOriginFrame: { x: 12, y: 22, width: 7, height: 7 },
    points: corners([2, 2, 2, 1]),
    borders: [border({ thickness: 1.3 })],
  });
  const mark = shape('mark', {
    layerOriginFrame: { x: 14, y: 24, width: 6, height: 4 },
    points: [vertex(0, 0), vertex(1, 0), vertex(0.5, 1)],
    fills: fill(color(0, 107, 255)),
  });
  const map = children(['root', [placeholder, ring, mark]]);
  return { root, map };
};

test('compileIconSvg builds a closed vector icon SVG from source fills and inside strokes', () => {
  const { root, map } = iconTree();
  const fact = compileIconSvg(root, map);
  assert.ok(fact);
  assert.equal(fact.image, 'https://assets.test/icon.png');
  assert.equal(fact.width, 16);
  assert.equal(fact.height, 16);
  assert.match(fact.background, /^url\("data:image\/svg\+xml,/);
  const svg = decodeSvg(fact.background);
  assert.match(svg, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="16" height="16" viewBox="0 0 16 16"/);
  assert.match(svg, /<clipPath id="c0"><path d="M [^"]+ Z"\/><\/clipPath>/);
  assert.match(svg, /stroke="rgba\(255,255,255,1\)" stroke-width="2\.6"/);
  assert.match(svg, /A 2 2 0 0 \d /);
  assert.match(svg, /A 1 1 0 0 \d /);
  assert.match(svg, /fill="rgba\(0,107,255,1\)"/);
  assert.equal(fact.signature, `${fact.image}|${fact.background}`);
  assert.equal(JSON.stringify(root), JSON.stringify(group('root')));
});

test('compileIconSvg supports closed cubic paths and rejects curved corner radii', () => {
  const root = group('root');
  const curved = shape('curved', {
    points: [
      { point: { x: 0.5, y: 0 }, curveFrom: { x: 0.8, y: 0 }, curveTo: { x: 0.2, y: 0 }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
      { point: { x: 1, y: 0.5 }, curveFrom: { x: 1, y: 0.8 }, curveTo: { x: 1, y: 0.2 }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
      { point: { x: 0.5, y: 1 }, curveFrom: { x: 0.2, y: 1 }, curveTo: { x: 0.8, y: 1 }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
      { point: { x: 0, y: 0.5 }, curveFrom: { x: 0, y: 0.2 }, curveTo: { x: 0, y: 0.8 }, hasCurveFrom: true, hasCurveTo: true, cornerRadius: 0 },
    ],
    fills: fill(color(0, 0, 0)),
  });
  const fact = compileIconSvg(root, children(['root', [curved]]));
  assert.ok(fact);
  assert.match(decodeSvg(fact.background), / C [^"]+ Z"/);
  curved.points[0].cornerRadius = 1;
  assert.equal(compileIconSvg(root, children(['root', [curved]])), null);
});

test('compileIconSvg rejects incomplete geometry, masks, transforms, mixed paint and unsupported paths', () => {
  const cases = [];
  {
    const { root, map } = iconTree();
    map.get('root')[2].fills = fill(color(0, 0, 0), 1);
    map.get('root')[2].borders = [border({ position: '中心边框' })];
    cases.push(['mixed fill and border', compileIconSvg(root, map)]);
  }
  {
    const root = group('root');
    const oval = shape('oval', { fills: fill(color(246, 246, 246)), points: corners(), ddsType: 'oval' });
    const blank = shape('blank', { ddsType: 'rectangle', radius: [4] });
    cases.push(['blank paint-free shape hides bitmap content', compileIconSvg(root, children(['root', [oval, blank]]))]);
  }
  {
    const root = group('root');
    const masked = shape('masked', { hasClippingMask: true });
    cases.push(['root groups reject clipping masks', compileIconSvg(root, children(['root', [masked]]))]);
  }
  {
    const outer = group('outer');
    delete outer.ddsImage;
    const inner = group('inner');
    delete inner.ddsImage;
    const mask = shape('mask', { hasClippingMask: true });
    const leaf = shape('leaf', {
      ddsImage: { imageUrl: 'https://assets.test/check.png', size: { width: 16, height: 16 } },
      ddsOriginFrame: { x: 10, y: 20, width: 16, height: 16 },
      fills: fill(color(255, 255, 255)),
    });
    const map = children(['outer', [inner]], ['inner', [mask, leaf]]);
    cases.push(['shape inside masked group is not standalone', compileIconSvg(leaf, map)]);
  }
  {
    const root = group('root');
    const rotated = shape('rotated', { rotation: 45, fills: fill(color(0, 0, 0)) });
    cases.push(['rotation changes geometry', compileIconSvg(root, children(['root', [rotated]]))]);
  }
  {
    const root = group('root');
    const flipped = shape('flipped', { isFlippedVertical: true, fills: fill(color(0, 0, 0)) });
    cases.push(['flip changes geometry', compileIconSvg(root, children(['root', [flipped]]))]);
  }
  {
    const root = group('root');
    const gradient = shape('gradient', { fills: fill(color(0, 0, 0)) });
    gradient.fills[0] = { type: 'gradient', fillType: 1, isEnabled: true, opacity: 1, color: color(0, 0, 0) };
    cases.push(['gradient fill', compileIconSvg(root, children(['root', [gradient]]))]);
  }
  {
    const root = group('root');
    const open = shape('open', { isClosed: false, fills: fill(color(0, 0, 0)) });
    cases.push(['open path', compileIconSvg(root, children(['root', [open]]))]);
  }
  {
    const root = group('root');
    const dashed = shape('dashed', {
      borderOptions: { dashPattern: [2], lineCapStyle: 0, lineJoinStyle: 0 },
      borders: [border({ position: '中心边框' })],
    });
    cases.push(['dashed stroke', compileIconSvg(root, children(['root', [dashed]]))]);
  }
  {
    const root = group('root');
    const outside = shape('outside', { borders: [border({ position: '外边框' })] });
    cases.push(['outside stroke', compileIconSvg(root, children(['root', [outside]]))]);
  }
  {
    const root = group('root');
    const text = { id: 'text', type: 'text', isVisible: true };
    cases.push(['non-vector child', compileIconSvg(root, children(['root', [text]]))]);
  }
  {
    const root = group('root');
    const outOfRange = shape('range', { points: [vertex(0, 0), vertex(1.2, 0), vertex(0, 1)], fills: fill(color(0, 0, 0)) });
    cases.push(['normalized point range', compileIconSvg(root, children(['root', [outOfRange]]))]);
  }
  {
    const root = group('root', { ddsImage: { imageUrl: 'https://assets.test/icon.png', size: { width: 15, height: 16 } } });
    cases.push(['bitmap size mismatch', compileIconSvg(root, children(['root', [shape('mark', { fills: fill(color(0, 0, 0)) })]]))]);
  }
  for (const [name, result] of cases) assert.equal(result, null, name);
});

test('resolveIconSvgImage replaces only an owned, conflict-free lanhuimage node', () => {
  const fact = {
    image: 'https://assets.test/icon.png',
    background: 'url("data:image/svg+xml,%3Csvg%2F%3E")',
    width: 16,
    height: 16,
    signature: 'sig',
  };
  const index = { 'iconSvg:icon': fact };
  const node = { type: 'lanhuimage', layerId: 'icon' };
  const style = { width: 16, height: 16, margin: '1px 0', zIndex: 2, position: 'static' };
  assert.deepEqual(resolveIconSvgImage(node, index, style, 'https://assets.test/icon.png'), {
    backgroundImage: fact.background,
    backgroundSize: '100% 100%',
    backgroundPosition: '0 0',
    backgroundRepeat: 'no-repeat',
  });
  const rejected = [
    [node, index, { ...style, width: 17 }, 'https://assets.test/icon.png'],
    [{ ...node, type: 'lanhublock' }, index, style, 'https://assets.test/icon.png'],
    [{ ...node, loopType: 'loop' }, index, style, 'https://assets.test/icon.png'],
    [{ ...node, condition: true }, index, style, 'https://assets.test/icon.png'],
    [{ ...node, styleObj: { background: 'x' } }, index, style, 'https://assets.test/icon.png'],
    [{ ...node, props: { styleObj: { color: 'x' } } }, index, style, 'https://assets.test/icon.png'],
    [node, index, { ...style, background: 'red' }, 'https://assets.test/icon.png'],
    [node, index, { ...style, border: '1px solid red' }, 'https://assets.test/icon.png'],
    [node, index, { ...style, boxShadow: '0 0 1px red' }, 'https://assets.test/icon.png'],
    [node, index, { ...style, opacity: 0.5 }, 'https://assets.test/icon.png'],
    [node, index, { ...style, objectFit: 'cover' }, 'https://assets.test/icon.png'],
    [node, index, { ...style, padding: 2 }, 'https://assets.test/icon.png'],
    [node, index, { ...style, transform: 'scale(2)' }, 'https://assets.test/icon.png'],
    [node, {}, style, 'https://assets.test/icon.png'],
    [node, index, style, ''],
    [node, { 'iconSvg:icon': { ...fact, background: 'red' } }, style, 'https://assets.test/icon.png'],
  ];
  for (const [n, i, s, src] of rejected) assert.equal(resolveIconSvgImage(n, i, s, src), null);
});

test('direct image conversion uses iconSvg and keeps the original image when the source is unproven', () => {
  const { root, map } = iconTree();
  const childrenList = map.get('root').map((child) => ({ ...child, parentID: 'root' }));
  const schema = {
    type: 'lanhuimage',
    layerId: 'root',
    style: { width: 16, height: 16 },
    props: { src: root.ddsImage.imageUrl, style: { width: 16, height: 16 } },
  };
  const data = { schema, info: [root, ...childrenList] };
  const [node] = buildTreeData(schema, data, { layerDataIndex: buildLayerDataIndex(data) });
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.equal(node.style.width, 16);
  assert.equal(node.style.height, 16);
  assert.equal(node.style.backgroundSize, '100% 100%');
  assert.equal(node.style.backgroundPosition, '0 0');
  assert.equal(node.style.backgroundRepeat, 'no-repeat');
  assert.match(node.style.backgroundImage, /^url\("data:image\/svg\+xml,/);
  const rotated = JSON.parse(JSON.stringify(data));
  rotated.info.find((layer) => layer.id === 'mark').rotation = 45;
  const [kept] = buildTreeData(rotated.schema, rotated, { layerDataIndex: buildLayerDataIndex(rotated) });
  assert.equal(kept.type, 'image');
  assert.equal(kept.src, root.ddsImage.imageUrl);
});

test('buildLayerDataIndex publishes iconSvg for unique vector icons and tombstones conflicts', () => {
  const { root, map } = iconTree();
  const childrenList = map.get('root').map((child) => ({ ...child, parentID: 'root' }));
  const data = { info: [root, ...childrenList] };
  const index = buildLayerDataIndex(data);
  assert.ok(index['iconSvg:root']);
  assert.equal(index['iconSvg:root'].width, 16);
  const duplicate = { ...root };
  const duplicateIndex = buildLayerDataIndex({ info: [root, duplicate, ...childrenList] });
  assert.equal(duplicateIndex['iconSvg:root'], undefined);
});
