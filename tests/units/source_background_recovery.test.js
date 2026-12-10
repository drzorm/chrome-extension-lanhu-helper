const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const header = () => {
  const frame = { x: 0, y: 0, width: 376, height: 268 };
  const group = { id: 'export', type: 'layer-group', exportable: true, layerOriginFrame: frame,
    ddsOriginFrame: { ...frame }, image: { imageUrl: 'https://assets.test/complete.png', size: { width: 376, height: 268 } } };
  const wrapper = { id: 'wrapper', parentID: 'export', type: 'layer-group', layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame } };
  const mask = { id: 'mask', parentID: 'wrapper', type: 'shape', ddsType: 'rectangle', hasClippingMask: true,
    clippingMaskMode: 1, layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame } };
  delete mask.ddsType;
  mask.isClosed = true;
  mask.points = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => ({
    point: { x, y }, curveFrom: { x, y }, curveTo: { x, y }, curveMode: 4, hasCurveFrom: true, hasCurveTo: true
  }));
  const bitmap = { id: 'bitmap', parentID: 'wrapper', type: 'bitmap', opacity: 19 };
  const data = { info: [group, wrapper, mask, bitmap] };
  const schema = { type: 'lanhublock', layerId: 'mask', rowDims: { left: 0, top: 0, width: 376, height: 268 },
    style: { width: 376, height: 268, background: 'url(https://assets.test/merge.png) 100% no-repeat', backgroundSize: '100% 100%' },
    props: { style: { background: 'url(https://assets.test/merge.png) 100% no-repeat', backgroundSize: '100% 100%',
      display: 'flex', flexDirection: 'column', padding: '0 1px 107px 0', margin: '0 -1px 76px 0' } },
    children: [{ type: 'lanhutext', layerId: 'independent-ui', data: { value: '今日工作' } }] };
  return { data, schema, group, wrapper, mask, bitmap };
};
const render = (f) => buildTreeData(f.schema, normalizeImageData(f.data), { layerDataIndex: buildLayerDataIndex(f.data), imageScale: 2 })[0];

test('same-frame neutral ancestor export replaces only the mask background, preserving independent UI and layout', () => {
  const f = header();
  const before = JSON.stringify(f);
  const node = render(f);
  assert.match(node.style.background, /complete\.png\?x-oss-process=image\/resize,w_752,h_536\/format,png/);
  assert.equal(node.children[0].text, '今日工作');
  assert.equal(node.style.padding, f.schema.props.style.padding);
  assert.equal(node.style.margin, f.schema.props.style.margin);
  assert.equal(node.style.width, undefined);
  assert.equal(node.convertedFrom.exportLayerId, 'export');
  assert.equal(JSON.stringify(f), before);
});

test('background-only export recovery rejects ambiguous, shifted, painted or dynamic ancestry', () => {
  for (const change of [
    f => { f.group.exportable = false; },
    f => { f.group.image.size.width--; },
    f => { f.wrapper.layerOriginFrame = { ...f.wrapper.layerOriginFrame, x: 1 }; },
    f => { f.wrapper.opacity = 50; },
    f => { f.mask.points[0].curveTo.x = 0.5; },
    f => { f.wrapper.fills = [{ type: 'color' }]; },
    f => { f.data.info.push({ ...f.mask }); },
    f => { f.data.info.push({ id: 'text', type: 'text', parentID: 'wrapper' }); },
    f => { f.schema.props.style.background += ', linear-gradient(red, blue)'; },
    f => { f.schema.props.styleObj = { background: 'item.background' }; },
    f => { f.schema.children.push({ type: 'lanhuimage', layerId: 'bitmap', data: { value: 'https://assets.test/bitmap.png' } }); },
    f => { f.schema.loopType = true; f.schema.loopData = [{}, {}]; }
  ]) {
    const f = header(); change(f);
    assert.doesNotMatch(render(f).style.background || '', /complete\.png/, change.toString());
  }
});

const ps = () => {
  const box = { top: 0, left: 0, width: 1920, height: 1080 };
  const mask = { ...box, id: 10, type: 'shapeLayer', visible: true, isClippingMask: true,
    fill: { class: 'solidColorLayer', color: { red: 255, green: 255, blue: 255 } },
    path: { pathComponents: [{ shapeOperation: 'add', subpathListKey: [{ closedSubpath: true, points: [
      { anchor: { x: 0, y: 0 } }, { anchor: { x: 1920, y: 0 } },
      { anchor: { x: 1920, y: 1080 } }, { anchor: { x: 0, y: 1080 } }
    ] }], origin: { type: 'rect' } }] } };
  const bitmap = { ...box, id: 11, type: 'layer', visible: true, clipped: true,
    smartObject: { type: 2 }, realFrame: { left: -1920, top: 0, width: 5760, height: 1080 },
    beforeClippedFrame: { left: -1920, top: 0, right: 3840, bottom: 1080 },
    ddsImages: { orgUrl: 'https://assets.test/dark.png', base: 'Web @1x' } };
  const board = { ...box, id: -777777, isPage: true, layers: [{ id: 12, type: 'layerSection', layers: [bitmap, mask] }] };
  return { data: { board, info: [board] }, mask, bitmap,
    schema: { type: 'lanhupage', layerId: -777777, children: [{ type: 'lanhublock', layerId: 10,
      rowDims: { left: 0, top: 0, width: 1920, height: 1080 }, props: { style: {
        backgroundColor: 'rgba(255,255,255,1)', width: 1920, height: 1080, display: 'flex', flexDirection: 'column'
      } }, children: [{ type: 'lanhutext', data: { value: '内容' } }] }] } };
};

test('PS rectangular clipping base restores an omitted bitmap at its verified crop, not a guessed page color', () => {
  const f = ps();
  const before = JSON.stringify(f);
  // Real PS documents repeat the board and its layers in the flat info list.
  f.data.info.push(structuredClone(f.bitmap), structuredClone(f.mask));
  const withAliases = JSON.stringify(f);
  const node = render(f).children[0];
  assert.equal(node.style.backgroundImage, 'url("https://assets.test/dark.png")');
  assert.equal(node.style.backgroundPosition, '-1920px 0px');
  assert.equal(node.style.backgroundSize, '5760px 1080px');
  assert.equal(node.style.backgroundColor, 'rgba(255,255,255,1)');
  assert.equal(node.children[0].text, '内容');
  assert.equal(node.style.width, 1920);
  assert.notEqual(withAliases, before);
  assert.equal(JSON.stringify(f), withAliases);
});

test('PS bitmap recovery rejects uncertain clipping, transforms, effects, duplicate identity and already represented images', () => {
  for (const change of [
    f => { f.bitmap.clipped = false; },
    f => { delete f.bitmap.beforeClippedFrame; },
    f => { f.bitmap.realFrame.width--; },
    f => { f.bitmap.opacity = 50; },
    f => { f.bitmap.layerEffects = { dropShadow: { enabled: true } }; },
    f => { f.mask.path.pathComponents[0].subpathListKey[0].points[0].anchor.x = 1; },
    f => { f.data.board.layers[0].layers.push({ ...f.bitmap }); },
    f => { f.schema.children[0].props.style.backgroundImage = 'url(https://assets.test/other.png)'; },
    f => { f.schema.children[0].children.push({ type: 'lanhuimage', layerId: 11, data: { value: 'https://assets.test/dark.png' } }); }
  ]) {
    const f = ps(); change(f);
    assert.notEqual(render(f).children[0].style.backgroundImage, 'url("https://assets.test/dark.png")', change.toString());
  }
});
