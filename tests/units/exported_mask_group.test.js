const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData, getImageRewriteStats } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

// Synthetic counterpart of an explicitly exported decorative group whose schema
// uses its transparent clipping mask as the parent of the split drawing.
const fixture = () => {
  const frame = { x: 80, y: 20, width: 300, height: 90 };
  const maskUrl = 'https://assets.test/mask.png';
  const imageUrl = 'https://assets.test/illustration.png';
  const group = { id: 'export', type: 'layer-group', exportable: true, opacity: 100,
    layerOriginFrame: frame, ddsOriginFrame: { ...frame },
    image: { imageUrl, size: { width: 300, height: 90 } }, layers: [] };
  const mask = { id: 'mask', parentID: group.id, type: 'shape', ddsType: 'rectangle',
    hasClippingMask: true, layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
    ddsImage: { imageUrl: maskUrl }, layers: [] };
  const drawing = { id: 'drawing', parentID: group.id, type: 'layer-group', layers: [] };
  const arrow = { id: 'arrow', parentID: drawing.id, type: 'shape', layers: [] };
  const bitmap = { id: 'bitmap', parentID: drawing.id, type: 'bitmap', layers: [] };
  const schema = { id: 'mask-dom', layerId: mask.id, type: 'lanhublock',
    rowDims: { left: 80, top: 20, width: 300, height: 90 },
    props: { style: { width: 300, height: 90, position: 'absolute', left: 80, top: 20,
      display: 'flex', flexDirection: 'column', background: `url(${maskUrl}) 100% no-repeat`,
      backgroundSize: '100% 100%' } }, children: [
      { type: 'lanhublock', layerId: drawing.id, children: [
        { type: 'lanhuimage', layerId: arrow.id, data: { value: 'https://assets.test/arrow.png' },
          props: { style: { width: 38, height: 1 } } },
        { type: 'lanhuimage', layerId: bitmap.id, data: { value: 'https://assets.test/icon.png' } }
      ] }
    ] };
  return { group, mask, drawing, arrow, bitmap, schema, data: { info: [group, mask, drawing, arrow, bitmap] }, imageUrl };
};
const render = (f, options = {}) => buildTreeData(f.schema, normalizeImageData(f.data),
  { layerDataIndex: buildLayerDataIndex(f.data), ...options })[0];

test('explicit decorative mask group uses its complete slice once without changing layout or siblings', () => {
  const f = fixture();
  const before = JSON.stringify(f);
  const tree = render(f, { imageScale: 2, imageFormat: 'png' });
  assert.equal(tree.type, 'block');
  assert.equal(tree.id, 'mask-dom');
  assert.equal(tree.layerId, 'mask');
  assert.deepEqual(tree.children, []);
  assert.equal(tree.style.background, `url("${f.imageUrl}?x-oss-process=image/resize,w_600,h_180/format,png") 100% no-repeat`);
  for (const key of ['width', 'height', 'position', 'left', 'top', 'display', 'flexDirection']) {
    assert.equal(tree.style[key], f.schema.props.style[key]);
  }
  assert.deepEqual(tree.bounds, f.schema.rowDims);
  assert.equal(tree.convertedFrom.exportLayerId, 'export');
  assert.equal(JSON.stringify(f), before);
  assert.deepEqual(getImageRewriteStats(tree, normalizeImageData(f.data), { imageScale: 2 }), { total: 1, rewritten: 1 });
  const [root] = buildTreeData({ type: 'lanhublock', children: [f.schema,
    { type: 'lanhutext', data: { value: '分析' } }, { type: 'lanhutext', data: { value: '安全' } }]
  }, normalizeImageData(f.data), { layerDataIndex: buildLayerDataIndex(f.data) });
  assert.deepEqual(root.children.slice(1).map(n => n.text), ['分析', '安全']);
});

test('complete slices honor requested scale/format and support nested layer documents', () => {
  for (const scale of [1, 2, 3]) {
    const f = fixture();
    f.group.layers = [f.mask, f.drawing];
    f.drawing.layers = [f.arrow, f.bitmap];
    f.data.info = [f.group];
    const tree = render(f, { imageScale: scale, imageFormat: 'webp' });
    assert.equal(tree.children.length, 0);
    assert.ok(tree.style.background.includes(`w_${300 * scale},h_${90 * scale}/format,webp`));
  }
});

test('unproven, transformed, ambiguous or nondecorative source groups retain split nodes', () => {
  for (const change of [
    f => { f.group.exportable = false; },
    f => { f.group.layers = {}; },
    f => { delete f.group.image; },
    f => { f.group.image.size.width = 299; },
    f => { f.group.ddsOriginFrame.width = 299; },
    f => { f.mask.layerOriginFrame.width = 299; },
    f => { f.mask.hasClippingMask = false; },
    f => { f.group.rotation = 15; },
    f => { f.group.opacity = 50; },
    f => { f.group.isFlippedHorizontal = true; },
    f => { f.group.blendMode = 1; },
    f => { f.group.isVisible = false; },
    f => { f.data.info.push({ id: 'text', type: 'text', parentID: f.drawing.id }); },
    f => { f.data.info.push({ ...f.bitmap }); },
    f => { f.data.info.push({ ...f.mask, id: 'second-mask' }); },
    f => { f.mask.parentID = 'different-group'; }
  ]) {
    const f = fixture(); change(f);
    assert.ok(render(f).children.length > 0, change.toString());
  }
});

test('dynamic/text/foreign schema content and mismatched or composite backgrounds never flatten', () => {
  for (const change of [
    f => { f.schema.rowDims.left++; },
    f => { f.schema.props.style.width = '100%'; },
    f => { f.schema.props.style.backgroundSize = 'cover'; },
    f => { f.schema.props.style.background = 'url(https://assets.test/other.png) 100% no-repeat'; },
    f => { f.schema.props.style.background += ', linear-gradient(red, blue)'; },
    f => { f.schema.props.style.backgroundColor = 'red'; },
    f => { f.schema.props.style.padding = '4px'; },
    f => { f.schema.props.style.border = '1px solid red'; },
    f => { f.schema.props.style.transform = 'scale(2)'; },
    f => { f.schema.children[0].children[0].layerId = 'foreign'; },
    f => { f.schema.children.push({ type: 'lanhutext', layerId: 'arrow', data: { value: 'label' } }); },
    f => { f.schema.children[0].condition = 'item.enabled'; },
    f => { f.schema.children[0].loopType = true; },
    f => { f.schema.children[0].styleObj = { opacity: 'this.item.opacity' }; },
    f => { f.schema.children[0].children[0].data.value = 'this.item.image'; }
  ]) {
    const f = fixture(); change(f);
    assert.ok(render(f).children.length > 0, change.toString());
  }
  const f = fixture();
  const [root] = buildTreeData({ type: 'lanhublock', loopType: true, loopData: [{}, {}], children: [f.schema] },
    normalizeImageData(f.data), { layerDataIndex: buildLayerDataIndex(f.data) });
  assert.ok(root.children.every(n => n.children.length > 0));
});
