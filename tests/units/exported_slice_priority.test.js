const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData, getImageRewriteStats } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const fixture = () => {
  const frame = { x: 20, y: 30, width: 100, height: 60 };
  const source = { id: 'export', type: 'layer-group', exportable: true,
    layerOriginFrame: frame, ddsOriginFrame: { ...frame },
    ddsImage: { imageUrl: 'https://assets.test/preview.png' },
    image: { imageUrl: 'https://assets.test/complete.png', size: { width: 100, height: 60 } } };
  const drawing = { id: 'drawing', parentID: source.id, type: 'shape', ddsType: 'rectangle',
    layerOriginFrame: { ...frame }, ddsOriginFrame: { ...frame },
    ddsImage: { imageUrl: 'https://assets.test/drawing.png' },
    fills: [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 1 } }] };
  const schema = { type: 'lanhublock', layerId: source.id,
    rowDims: { left: 20, top: 30, width: 100, height: 60 },
    props: { style: { width: 100, height: 60, display: 'flex',
      background: `url(${source.ddsImage.imageUrl}) 100% no-repeat`, backgroundSize: '100% 100%' } },
    children: [{ type: 'lanhuimage', layerId: drawing.id, data: { value: drawing.ddsImage.imageUrl },
      props: { style: { width: 100, height: 60 } } }] };
  return { source, drawing, schema, data: { info: [source, drawing] } };
};
const render = (f, options = {}) => buildTreeData(f.schema, normalizeImageData(f.data),
  { layerDataIndex: buildLayerDataIndex(f.data), ...options })[0];

// These are parser unit fixtures, not copied plugin JSON or visual validation inputs.
test('complete explicit group slices precede CSS conversion and omit split paint exactly once', () => {
  const f = fixture();
  const before = JSON.stringify(f);
  const node = render(f, { imageScale: 2, imageFormat: 'webp' });
  assert.equal(node.convertedFrom?.exportLayerId, 'export');
  assert.equal(node.style.background, 'url("https://assets.test/complete.png?x-oss-process=image/resize,w_200,h_120/format,webp") 100% no-repeat');
  assert.deepEqual(node.children, []);
  assert.equal(node.style.width, 100);
  assert.equal(node.style.height, 60);
  assert.deepEqual(node.bounds, f.schema.rowDims);
  assert.deepEqual(getImageRewriteStats(node, normalizeImageData(f.data), { imageScale: 2, imageFormat: 'webp' }),
    { total: 1, rewritten: 1 });
  assert.equal(JSON.stringify(f), before);
});

test('explicit complete image slices stay images instead of becoming CSS rectangles', () => {
  const f = fixture();
  f.source.type = 'shape';
  f.source.ddsType = 'rectangle';
  f.source.fills = [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 1 } }];
  f.data.info = [f.source];
  f.schema = { ...f.schema, type: 'lanhuimage', data: { value: f.source.ddsImage.imageUrl },
    props: { style: { width: 100, height: 60 } }, children: [] };
  const node = render(f, { imageScale: 3 });
  assert.equal(node.type, 'image');
  assert.equal(node.src, 'https://assets.test/complete.png?x-oss-process=image/resize,w_300,h_180/format,png');
  assert.equal(node.convertedFrom?.exportLayerId, 'export');
  assert.equal(node.style.background, undefined);
  assert.deepEqual(node.children, []);
});

test('svg-derived complete exports keep the declared legacy bitmap at 1x PNG', () => {
  const f = fixture();
  f.source.type = 'shape';
  f.source.ddsType = 'rectangle';
  f.source.fills = [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 1 } }];
  f.source.image.isNew = true;
  f.source.image.svgUrl = 'https://assets.test/icon.svg';
  f.data.info = [f.source];
  f.schema = { ...f.schema, type: 'lanhuimage', data: { value: f.source.ddsImage.imageUrl },
    props: { style: { width: 100, height: 60 } }, children: [] };
  const atOne = render(f);
  assert.equal(atOne.type, 'image');
  assert.equal(atOne.src, f.source.ddsImage.imageUrl);
  assert.equal(atOne.convertedFrom?.exportLayerId, 'export');
  const atTwo = render(f, { imageScale: 2, imageFormat: 'webp' });
  assert.ok(atTwo.src.startsWith(`${f.source.image.imageUrl}?x-oss-process=image/resize,w_200,h_120/format,webp`));
  const jpg = fixture();
  jpg.source.type = 'shape';
  jpg.source.ddsType = 'rectangle';
  jpg.source.fills = [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 1 } }];
  jpg.source.ddsImage.imageUrl = 'https://assets.test/preview.jpg';
  jpg.source.image.isNew = true;
  jpg.source.image.svgUrl = 'https://assets.test/icon.svg';
  jpg.data.info = [jpg.source];
  jpg.schema = { ...jpg.schema, type: 'lanhuimage', data: { value: jpg.source.ddsImage.imageUrl },
    props: { style: { width: 100, height: 60 } }, children: [] };
  assert.equal(render(jpg).src, jpg.source.image.imageUrl);
});

test('complete exports tolerate floating-point frame rounding within size proof', () => {
  const f = fixture();
  f.source.layerOriginFrame.width = 99.9999995;
  f.source.layerOriginFrame.height = 59.9999995;
  const node = render(f);
  assert.equal(node.convertedFrom?.exportLayerId, 'export');
  assert.ok(node.style.background.includes('complete.png'));
  assert.ok(!node.style.background.includes('x-oss-process'));
  const image = fixture();
  image.source.type = 'shape';
  image.source.ddsType = 'rectangle';
  image.source.fills = [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 1 } }];
  image.source.layerOriginFrame.width = 99.9999995;
  image.source.layerOriginFrame.height = 59.9999995;
  image.data.info = [image.source];
  image.schema = { ...image.schema, type: 'lanhuimage', data: { value: image.source.ddsImage.imageUrl },
    props: { style: { width: 100, height: 60 } }, children: [] };
  const imageNode = render(image);
  assert.equal(imageNode.type, 'image');
  assert.equal(imageNode.src, 'https://assets.test/complete.png');
  assert.equal(imageNode.convertedFrom?.exportLayerId, 'export');
  for (const [key, value] of [['width', 99.99998], ['height', 59.99998]]) {
    const mismatch = fixture();
    mismatch.source.layerOriginFrame[key] = value;
    assert.equal(render(mismatch).convertedFrom?.exportLayerId, undefined, key);
  }
});

test('complete slice identity works for backgroundImage and already resolved image URLs', () => {
  for (const key of ['background', 'backgroundImage']) {
    const f = fixture();
    delete f.schema.props.style.background;
    f.schema.props.style[key] = key === 'background' ? `url(${f.source.image.imageUrl}) 100% no-repeat`
      : `url(${f.source.image.imageUrl})`;
    const node = render(f);
    assert.equal(node.convertedFrom?.exportLayerId, 'export');
    assert.deepEqual(node.children, []);
    assert.equal(node.style.backgroundImage, undefined);
    assert.equal(node.convertedFrom.sourceImage, f.source.image.imageUrl);
    assert.ok(node.style.background.includes('complete.png'));
    assert.ok(!node.style.background.includes('x-oss-process'));
  }
});

test('partial images, ambiguous identity, effects and dynamic or independent text never authorize flattening', () => {
  for (const change of [
    f => { f.source.exportable = false; },
    f => { delete f.source.image; },
    f => { f.source.image.size.width = 99; },
    f => { f.source.ddsOriginFrame.width = 99; },
    f => { f.source.rotation = 10; },
    f => { f.source.opacity = 50; },
    f => { f.source.isVisible = false; },
    f => { f.data.info.push({ ...f.source }); },
    f => { f.data.info.push({ ...f.drawing }); },
    f => { f.schema.rowDims.left++; },
    f => { f.schema.props.style.width = '100%'; },
    f => { f.schema.props.style.backgroundSize = 'cover'; },
    f => { f.schema.props.style.background += ', linear-gradient(red, blue)'; },
    f => { f.schema.props.style.background = `url(${f.source.ddsImage.imageUrl}?x-oss-process=image/crop,w_50,h_30) 100% no-repeat`; },
    f => { f.schema.props.style.backgroundColor = 'red'; },
    f => { f.schema.props.style.border = '1px solid red'; },
    f => { f.schema.props.style.padding = '4px'; },
    f => { f.schema.props.style.transform = 'scale(2)'; },
    f => { f.schema.props.style.filter = 'blur(2px)'; },
    f => { f.schema.children[0].layerId = 'foreign'; },
    f => { f.schema.children[0].condition = 'item.enabled'; },
    f => { f.schema.children[0].loopType = true; },
    f => { f.schema.children[0].data.value = 'this.item.picture'; },
    f => { f.schema.children[0].data.value = '  this.item.picture  '; },
    f => { f.schema.children[0].props.styleObj = { opacity: 'item.opacity' }; },
    f => { f.schema.children.push({ type: 'lanhutext', layerId: 'drawing', data: { value: 'Independent label' } }); },
    f => { f.data.info.push({ id: 'text', type: 'text', parentID: 'export' }); }
  ]) {
    const f = fixture(); change(f);
    assert.equal(render(f).convertedFrom?.exportLayerId, undefined, change.toString());
  }
});

test('complete slice priority preserves source nodes represented outside the exported subtree', () => {
  const f = fixture();
  const [root] = buildTreeData({ type: 'lanhublock', children: [f.schema,
    { type: 'lanhuimage', layerId: f.drawing.id, data: { value: f.drawing.ddsImage.imageUrl } }]
  }, normalizeImageData(f.data), { layerDataIndex: buildLayerDataIndex(f.data) });
  assert.equal(root.children[0].convertedFrom?.exportLayerId, undefined);
  assert.equal(root.children.length, 2);
});

test('without an explicit complete slice the existing safe CSS fallback still works', () => {
  const f = fixture();
  f.source.exportable = false;
  f.source.type = 'shape';
  f.source.ddsType = 'rectangle';
  f.source.fills = [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 1 } }];
  f.data.info = [f.source];
  f.schema.children = [];
  const node = render(f);
  assert.equal(node.style.background, 'rgba(10,20,30,1)');
  assert.equal(node.convertedFrom?.exportLayerId, undefined);
});
