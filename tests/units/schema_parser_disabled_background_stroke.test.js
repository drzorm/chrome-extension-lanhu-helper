const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const fixture = () => {
  const box = { left: 0, top: 0, width: 1920, height: 1080 };
  const mask = { ...box, id: 10, type: 'shapeLayer', visible: true, isClippingMask: true,
    fill: { class: 'solidColorLayer', color: { red: 255, green: 255, blue: 255 } },
    strokeStyle: { strokeStyleVersion: 2, strokeEnabled: false, fillEnabled: true,
      strokeStyleLineWidth: 1, strokeStyleBlendMode: 'normal',
      strokeStyleContent: { color: { red: 172, green: 42, blue: 36 } } },
    path: { pathComponents: [{ shapeOperation: 'add', origin: { type: 'rect' },
      subpathListKey: [{ closedSubpath: true, points: [[0, 0], [1920, 0], [1920, 1080], [0, 1080]]
        .map(([x, y]) => ({ anchor: { x, y } })) }] }] } };
  const bitmap = { ...box, id: 11, type: 'layer', visible: true, clipped: true,
    smartObject: { type: 2 }, realFrame: { left: -1920, top: 0, width: 5760, height: 1080 },
    beforeClippedFrame: { left: -1920, top: 0, right: 3840, bottom: 1080 },
    ddsImages: { orgUrl: 'https://assets.test/dark.png', base: 'Web @1x' } };
  const group = { id: 12, type: 'layerSection', layers: [bitmap, mask] };
  const board = { ...box, id: -777777, isPage: true, layers: [group] };
  const anchor = { type: 'lanhublock', layerId: 10, rowDims: box, props: { style: {
    width: 1920, height: 1080, backgroundColor: '#fff', display: 'flex' } },
  children: [{ type: 'lanhutext', data: { value: '内容' } }] };
  return { mask, bitmap, group, anchor, data: { board, info: [board] },
    schema: { type: 'lanhupage', layerId: -777777, children: [anchor] } };
};
const parse = f => buildTreeData(f.schema, normalizeImageData(f.data),
  { layerDataIndex: buildLayerDataIndex(f.data) })[0].children[0];

test('disabled PS background stroke with dormant width and color preserves the proven clipped bitmap', () => {
  const f = fixture();
  const before = JSON.stringify(f);
  const node = parse(f);
  assert.equal(node.style.backgroundImage, 'url("https://assets.test/dark.png")');
  assert.equal(node.style.backgroundSize, '5760px 1080px');
  assert.equal(node.style.backgroundPosition, '-1920px 0px');
  assert.equal(node.style.backgroundColor, '#fff');
  assert.equal(node.children[0].text, '内容');
  assert.equal(JSON.stringify(f), before);
});

test('enabled PS background stroke with the same width and unknown stroke switches retain fallback', () => {
  for (const change of [
    f => { f.mask.strokeStyle.strokeEnabled = true; },
    f => { delete f.mask.strokeStyle.strokeEnabled; },
    f => { f.mask.strokeStyle.strokeEnabled = 'false'; },
    f => { f.mask.strokeStyle.unknownEffect = true; },
    f => { f.mask.strokeStyle.strokeStyleContent = { gradient: {} }; },
    f => { f.mask.layerEffects = { frameFX: { enabled: true } }; }
  ]) {
    const f = fixture(); change(f);
    assert.equal(parse(f).style.backgroundImage, undefined, change.toString());
  }
});

test('disabled background stroke does not relax clipping ownership, identity, dimensions or static style proof', () => {
  for (const change of [
    f => { f.group.layers.unshift({ ...f.bitmap }); },
    f => { f.group.layers.push({ ...f.mask }); },
    f => { f.bitmap.clipped = false; },
    f => { f.bitmap.realFrame.width--; },
    f => { f.bitmap.ddsImages.orgUrl = ''; },
    f => { f.anchor.rowDims = { ...f.anchor.rowDims, width: 1919 }; },
    f => { f.anchor.props.style.backgroundImage = 'url(https://assets.test/conflict.png)'; },
    f => { f.anchor.styleObj = { backgroundColor: 'item.color' }; },
    f => { f.anchor.props.styleObj = { backgroundColor: 'item.color' }; },
    f => { f.anchor.loopType = true; },
    f => { f.anchor.condition = 'item.enabled'; },
    f => { f.anchor.children.push({ type: 'lanhuimage', layerId: 11, data: { value: 'https://assets.test/dark.png' } }); }
  ]) {
    const f = fixture(); change(f);
    assert.notEqual(parse(f).style.backgroundImage, 'url("https://assets.test/dark.png")', change.toString());
  }
});
