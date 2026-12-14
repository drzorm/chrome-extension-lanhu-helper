const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

// Synthetic exported illustration: schema retains its front plate and badge,
// but omits the masked bitmap behind the plate. The export includes paint overflow.
const fixture = () => {
  const frame = { x: 80, y: 20, width: 100, height: 90 };
  const group = { id: 'artwork', type: 'layer-group', exportable: true,
    layerOriginFrame: frame, ddsOriginFrame: { ...frame },
    influenceLeft: 79.5, influenceTop: 19.5, influenceWidth: 119.5, influenceHeight: 99.5,
    image: { imageUrl: 'https://assets.test/complete.png', size: { width: 120, height: 100 } } };
  const plate = { id: 'plate', parentID: 'inner', type: 'shape', ddsType: 'rectangle',
    layerOriginFrame: { x: 80, y: 20, width: 60, height: 90 },
    ddsOriginFrame: { x: 79, y: 19, width: 62, height: 92 },
    ddsImage: { imageUrl: 'https://assets.test/plate.png' } };
  const inner = { id: 'inner', parentID: group.id, type: 'layer-group' };
  const bitmap = { id: 'bitmap', parentID: inner.id, type: 'bitmap' };
  const badge = { id: 'badge', parentID: group.id, type: 'shape' };
  const label = { id: 'baked-label', parentID: group.id, type: 'text' };
  const schema = { type: 'lanhublock', layerId: plate.id,
    rowDims: { left: 80, top: 20, width: 60, height: 90 },
    props: { style: { width: 60, height: 90, display: 'flex', flexDirection: 'column',
      border: '1px solid ', background: `url(${plate.ddsImage.imageUrl}) -1px -1px no-repeat`,
      backgroundSize: '62px 92px' } }, children: [
      { type: 'lanhuimage', layerId: badge.id, data: { value: 'https://assets.test/badge.png' },
        props: { style: { width: 40, height: 40, marginLeft: 45 } } }
    ] };
  return { group, plate, inner, bitmap, badge, label, schema,
    data: { info: [plate, inner, bitmap, badge, label, group] } };
};
const render = (f, options = {}) => buildTreeData(f.schema, normalizeImageData(f.data),
  { layerDataIndex: buildLayerDataIndex(f.data), ...options })[0];

test('explicit ancestor artwork export replaces incomplete plate paint without changing its layout box', () => {
  const f = fixture();
  const before = JSON.stringify(f);
  const tree = render(f, { imageScale: 2, imageFormat: 'webp' });
  assert.equal(tree.convertedFrom?.exportLayerId, 'artwork');
  assert.equal(tree.style.width, 60);
  assert.equal(tree.style.height, 90);
  assert.equal(tree.style.display, 'flex');
  assert.equal(tree.style.background, undefined);
  assert.equal(tree.style.border, undefined);
  assert.equal(tree.style.position, 'relative');
  assert.deepEqual(tree.bounds, f.schema.rowDims);
  assert.equal(tree.children.length, 1);
  const paint = tree.children[0];
  assert.equal(paint.layerId, undefined);
  assert.deepEqual(paint.style, { boxSizing: 'border-box', position: 'absolute',
    left: -1, top: -1, width: 120, height: 100, pointerEvents: 'none',
    background: 'url("https://assets.test/complete.png?x-oss-process=image/resize,w_240,h_200/format,webp") 100% no-repeat',
    backgroundSize: '100% 100%' });
  assert.equal(JSON.stringify(f), before);
});

test('ancestor artwork tolerates source floating-point noise and preserves requested export scale', () => {
  for (const scale of [1, 2, 3]) {
    const f = fixture();
    f.group.layerOriginFrame.y += 1e-13;
    f.plate.layerOriginFrame.y += 1e-13;
    const tree = render(f, { imageScale: scale });
    assert.equal(tree.convertedFrom?.exportLayerId, 'artwork');
    if (scale === 1) {
      assert.ok(tree.children[0].style.background.includes('complete.png'));
      assert.ok(!tree.children[0].style.background.includes('x-oss-process'));
    } else {
      assert.ok(tree.children[0].style.background.includes(`w_${120 * scale},h_${100 * scale}`));
    }
  }
});

test('ancestor artwork rejects unproven exports, changed crops, dynamic content and foreign ownership', () => {
  for (const change of [
    f => { f.group.exportable = false; },
    f => { delete f.group.image; },
    f => { f.group.image.size.width--; },
    f => { delete f.group.influenceLeft; },
    f => { f.group.layerOriginFrame.x++; },
    f => { f.group.rotation = 15; },
    f => { f.group.opacity = 50; },
    f => { f.group.hasClippingMask = true; },
    f => { f.plate.hasClippingMask = true; },
    f => { f.plate.rotation = 10; },
    f => { f.plate.opacity = 50; },
    f => { f.data.info.push({ ...f.badge }); },
    f => { f.schema.props.style.backgroundSize = 'cover'; },
    f => { f.schema.props.style.backgroundPosition = 'center'; },
    f => { f.schema.props.style.clipPath = 'circle(50%)'; },
    f => { f.schema.props.style.background += ', linear-gradient(red, blue)'; },
    f => { f.schema.props.style.backgroundColor = 'red'; },
    f => { f.schema.props.style.border = '1px solid red'; },
    f => { f.schema.props.style.padding = '4px'; },
    f => { f.schema.props.style.overflow = 'hidden'; },
    f => { f.schema.props.style.transform = 'scale(2)'; },
    f => { f.schema.rowDims.left++; },
    f => { f.schema.children[0].layerId = 'foreign'; },
    f => { f.schema.children[0].condition = 'item.visible'; },
    f => { f.schema.children[0].loopType = true; },
    f => { f.schema.children[0].props.styleObj = { opacity: 'item.opacity' }; },
    f => { f.schema.children.push({ type: 'lanhutext', layerId: 'baked-label', data: { value: 'Editable' } }); }
  ]) {
    const f = fixture(); change(f);
    assert.equal(render(f).convertedFrom?.exportLayerId, undefined, change.toString());
  }
});

test('ancestor artwork includes proven static absolute labels exactly once, regardless of schema order', () => {
  for (const reverse of [false, true]) {
    const f = fixture();
    f.label.font = { styles: [{ content: 'Scan' }] };
    const label = { type: 'lanhutext', layerId: 'baked-label', data: { value: 'Scan' },
      props: { style: { position: 'absolute', left: 45, top: 20 } } };
    const children = reverse ? [label, f.schema] : [f.schema, label];
    const [root] = buildTreeData({ type: 'lanhublock', children }, normalizeImageData(f.data),
      { layerDataIndex: buildLayerDataIndex(f.data) });
    assert.equal(root.children.length, 1);
    assert.equal(root.children[0].convertedFrom?.exportLayerId, 'artwork');
    assert.deepEqual(root.children[0].convertedFrom.rasterizedText, ['Scan']);
  }
});

test('ancestor artwork preserves flow labels, changed text and peers inside dynamic ancestors', () => {
  for (const change of [
    peer => { delete peer.props.style.position; return peer; },
    peer => { peer.data.value = 'Edited'; return peer; },
    peer => ({ type: 'lanhublock', loopType: true, loop: [{}], children: [peer] }),
    peer => ({ type: 'lanhublock', condition: 'item.visible', children: [peer] })
  ]) {
    const f = fixture();
    f.label.font = { styles: [{ content: 'Scan' }] };
    const peer = change({ type: 'lanhutext', layerId: 'baked-label', data: { value: 'Scan' },
      props: { style: { position: 'absolute' } } });
    const [root] = buildTreeData({ type: 'lanhublock', children: [f.schema, peer] }, normalizeImageData(f.data),
      { layerDataIndex: buildLayerDataIndex(f.data) });
    assert.equal(root.children[0].convertedFrom?.exportLayerId, undefined, change.toString());
    assert.equal(root.children.length, 2);
  }
});

test('ancestor artwork never paints an export already represented outside the candidate subtree', () => {
  const f = fixture();
  const [root] = buildTreeData({ type: 'lanhublock', children: [f.schema,
    { type: 'lanhutext', layerId: 'baked-label', data: { value: 'Keep this text' } }]
  }, normalizeImageData(f.data), { layerDataIndex: buildLayerDataIndex(f.data) });
  assert.equal(root.children[0].convertedFrom?.exportLayerId, undefined);
  assert.equal(root.children[1].text, 'Keep this text');
});

test('review: artwork never flattens whitespace-prefixed or bracket loop bindings', () => {
  for (const value of ['  this.item.picture  ', 'item["picture"]', ' this.item["picture"] ']) {
    const f = fixture();
    f.schema.children[0].data.value = value;
    assert.equal(render(f).convertedFrom?.exportLayerId, undefined, value);
  }
});

test('review: artwork rejects source IDs duplicated outside the export subtree', () => {
  const f = fixture();
  f.data.info.push({ id: f.group.id, type: 'bitmap' });
  assert.equal(render(f).convertedFrom?.exportLayerId, undefined);
});
