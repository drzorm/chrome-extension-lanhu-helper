const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

// Synthetic versions of the observed logical-frame / DDS influence-frame mismatch.
const fixture = (wide = false, tight = false) => {
  const frame = { x: wide ? 100.5 : 100.7328411464405, y: 200.69921875,
    width: wide ? 11 : 9.74762754787298, height: wide ? 9 : 10.24683514960077 };
  const padding = tight ? 0 : 20;
  const influence = { x: frame.x - padding, y: frame.y - padding,
    width: frame.width + padding * 2, height: frame.height + padding * 2 };
  const paint = { x: Math.floor(influence.x), y: Math.floor(influence.y),
    width: Math.ceil(influence.x + influence.width) - Math.floor(influence.x),
    height: Math.ceil(influence.y + influence.height) - Math.floor(influence.y) };
  const url = 'https://assets.test/close.png';
  const layer = { id: 'close', type: 'layer-group', hasExportDDSImage: true,
    exportable: false, layerOriginFrame: frame, ddsOriginFrame: paint,
    influenceLeft: influence.x, influenceTop: influence.y,
    influenceWidth: influence.width, influenceHeight: influence.height,
    ddsImage: { imageUrl: url, size: { width: paint.width, height: paint.height } }, layers: [] };
  const image = { id: 'close-image', layerId: layer.id, type: 'lanhuimage',
    rowDims: { left: Math.round(frame.x), top: Math.round(frame.y),
      width: Math.round(frame.width), height: Math.round(frame.height) },
    style: { zIndex: 20 }, data: { value: url }, props: { src: url,
      style: { width: Math.round(frame.width), height: Math.round(frame.height), margin: '23px 37px 0 545px' } } };
  return { layer, image, data: { info: [layer] }, schema: { type: 'lanhublock',
    props: { style: { display: 'flex', flexDirection: 'row', width: 648, height: 56 } },
    children: [image, { type: 'lanhutext', data: { value: 'Keep' } }] } };
};
const render = (f, options = {}) => buildTreeData(f.schema, normalizeImageData(f.data),
  { layerDataIndex: buildLayerDataIndex(f.data), ...options })[0].children[0];

test('padded DDS images preserve logical flex occupancy and paint the verified export at its original offset', () => {
  for (const wide of [false, true]) {
    const f = fixture(wide);
    const before = JSON.stringify(f);
    const node = render(f);
    assert.equal(node.type, 'block');
    assert.equal(node.id, f.image.id);
    assert.equal(node.layerId, f.layer.id);
    assert.deepEqual(node.bounds, f.image.rowDims);
    assert.equal(node.style.width, f.image.props.style.width);
    assert.equal(node.style.height, f.image.props.style.height);
    assert.equal(node.style.margin, f.image.props.style.margin);
    assert.equal(node.style.zIndex, 20);
    assert.equal(node.style.position, 'relative');
    assert.equal(node.style.minWidth, node.style.width);
    assert.equal(node.src, undefined);
    assert.equal(node.convertedFrom.sourceImage, f.image.data.value);
    assert.equal(node.children.length, 1);
    const paint = node.children[0];
    assert.equal(paint.id, '');
    assert.equal(paint.layerId, undefined);
    assert.deepEqual(paint.style, { boxSizing: 'border-box', position: 'absolute',
      left: f.layer.ddsOriginFrame.x - f.image.rowDims.left,
      top: f.layer.ddsOriginFrame.y - f.image.rowDims.top,
      width: f.layer.ddsOriginFrame.width, height: f.layer.ddsOriginFrame.height,
      pointerEvents: 'none', background: `url("${f.image.data.value}") 0 0 / 100% 100% no-repeat` });
    assert.equal(JSON.stringify(f), before);
  }
});

test('padded DDS images keep the unprocessed source URL when image metadata would resize it', () => {
  const f = fixture();
  f.layer.exportable = true;
  f.layer.image = { imageUrl: f.layer.ddsImage.imageUrl, size: { ...f.layer.ddsImage.size } };
  const node = render(f);
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.equal(node.children[0].style.background, `url("${f.layer.ddsImage.imageUrl}") 0 0 / 100% 100% no-repeat`);
});

test('padded paint uses export dimensions and respects explicit asset remapping', () => {
  for (const scale of [2, 3]) {
    const f = fixture();
    f.layer.exportable = true;
    f.layer.image = structuredClone(f.layer.ddsImage);
    const options = { imageScale: scale, imageFormat: 'webp' };
    const node = render(f, options);
    const size = 51 * scale;
    assert.equal(node.children[0].style.background,
      `url("${f.image.data.value}?x-oss-process=image/resize,w_${size},h_${size}/format,webp") 0 0 / 100% 100% no-repeat`);
    const image = 'https://cdn.test/remapped.png';
    const mapped = buildTreeData(f.schema, { [f.image.data.value]: { image, width: 51, height: 51 } },
      { ...options, layerDataIndex: buildLayerDataIndex(f.data) })[0].children[0];
    assert.equal(mapped.type, 'image');
    assert.equal(mapped.src, `${image}?x-oss-process=image/resize,w_${size},h_${size}/format,webp`);
  }
});

test('padded DDS images require the source image size to prove the same export', () => {
  const f = fixture();
  f.layer.image = { imageUrl: 'https://assets.test/source.png', size: { ...f.layer.ddsImage.size } };
  f.image.data.value = 'https://assets.test/source.png';
  f.image.props.src = 'https://assets.test/source.png';
  const node = render(f);
  assert.equal(node.type, 'block');
  assert.equal(node.children[0].style.background, 'url("https://assets.test/source.png") 0 0 / 100% 100% no-repeat');

  const mismatch = fixture();
  mismatch.layer.image = { imageUrl: 'https://assets.test/source.png', size: { ...mismatch.layer.ddsImage.size } };
  mismatch.layer.image.size.width++;
  assert.equal(render(mismatch).type, 'image');
});

test('padded image paint retains rasterized source children without inventing schema children', () => {
  const f = fixture();
  f.data.info.push({ id: 'source-child', parentID: f.layer.id, type: 'layer-group' });
  const node = render(f);
  assert.equal(node.type, 'block');
  assert.equal(node.children.length, 1);
});

test('tight DDS images remain images, including the normal close-button control', () => {
  const f = fixture(false, true);
  const node = render(f);
  assert.equal(node.type, 'image');
  assert.equal(node.src, f.image.data.value);
  assert.equal(node.style.minWidth, undefined);
  assert.equal(node.convertedFrom, undefined);
  assert.deepEqual(node.children, []);
});

test('padded DDS correction is independent of selected scale and preserves flex column minimums', () => {
  for (const scale of [1, 2, 3]) {
    const f = fixture();
    f.schema.props.style.flexDirection = 'column';
    const node = render(f, { imageScale: scale, imageFormat: 'webp' });
    assert.equal(node.type, 'block');
    assert.equal(node.style.minHeight, node.style.height);
    assert.equal(node.style.minWidth, undefined);
    assert.ok(node.children[0].style.background.includes(f.image.data.value));
    assert.ok(node.children[0].style.background.includes(`resize,w_${51 * scale},h_${51 * scale}/format,webp`));
    assert.equal(node.children[0].style.width, 51);
  }
});

test('padded DDS correction never guesses unknown identities, crops, geometry or dynamic image styles', () => {
  const changes = [
    f => { delete f.image.layerId; },
    f => { f.image.layerId = 'foreign'; },
    f => { f.data.info.push({ ...f.layer }); },
    f => { f.layer.ddsImage.imageUrl += '?different'; },
    f => { f.layer.ddsImage.size.width++; },
    f => { f.layer.ddsOriginFrame.x++; },
    f => { delete f.layer.influenceWidth; },
    f => { f.layer.influenceWidth = Infinity; },
    f => { f.layer.rotation = 5; },
    f => { f.layer.isFlippedHorizontal = true; },
    f => { f.layer.hasClippingMask = true; },
    f => { f.layer.isVisible = false; },
    f => { f.image.rowDims.left++; },
    f => { f.image.props.style.width++; },
    f => { f.image.props.style.width = '50%'; },
    f => { f.image.styleObj = { opacity: 1 }; },
    f => { f.image.props.styleObj = { width: 10 }; },
    f => { f.image.loopType = true; f.image.loop = [{}]; },
    f => { f.image.condition = 'item.show'; },
    f => { f.image.children = [{ type: 'lanhutext', value: 'Editable' }]; },
    f => { f.image.props.style.objectFit = 'contain'; },
    f => { f.image.props.style.objectPosition = 'left top'; },
    f => { f.image.props.style.padding = '1px'; },
    f => { f.image.props.style.border = '1px solid red'; },
    f => { f.image.props.style.backgroundColor = 'red'; },
    f => { f.image.props.style.transform = 'scale(2)'; },
    f => { f.image.props.style.overflow = 'hidden'; },
    f => { f.image.props.style.maxWidth = 5; },
    f => { f.image.props.style.flexBasis = 0; },
    f => { f.schema.props.style.display = 'block'; },
    f => { f.schema.props.style.alignItems = 'baseline'; }
  ];
  for (const change of changes) {
    const f = fixture(); change(f);
    const node = render(f);
    // A false condition may legitimately omit this image altogether.
    assert.equal(node?.children?.some(child => child.style?.background?.includes(f.image.data.value)) || false,
      false, change.toString());
  }
});

test('padded DDS correction leaves explicit image remapping and loop instances alone', () => {
  const f = fixture();
  f.layer.image = { imageUrl: 'https://assets.test/export.png', width: 51, height: 51 };
  assert.equal(render(f).type, 'image');
  const loop = fixture();
  loop.schema.loopType = true;
  loop.schema.loop = [{}, {}];
  assert.equal(render(loop).type, 'image');
});

// PS shape layers keep the logical _orgBounds in the schema but export realFrame
// with effects baked in. The source has no DDS influence rectangle; the same
// logical-box + larger-export proof must come from the PS fields directly.
const psFixture = () => {
  const url = 'https://assets.test/ps-glow.png';
  const layer = {
    id: 'ps-energy', type: 'shapeLayer', hasExportDDSImage: true, visible: true,
    _orgBounds: { top: 100.2, left: 200.7, bottom: 110.5, right: 300.6 },
    realFrame: { left: 190, top: 90, width: 120, height: 30 },
    ddsImages: { orgUrl: url },
    mask: { bounds: { top: 0, left: 0, bottom: 200, right: 400 } },
    layerEffects: { outerGlow: { enabled: true } },
  };
  const image = {
    id: 'ps-energy-image', layerId: layer.id, type: 'lanhuimage',
    rowDims: { left: 201, top: 100, width: 100, height: 10 },
    style: { zIndex: 340 },
    data: { value: url }, props: { src: url, style: { width: 100, height: 10 } },
  };
  return {
    layer, image,
    data: { info: [layer] },
    schema: { type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'column' } }, children: [image] },
  };
};
const renderPs = (f) => buildTreeData(f.schema, normalizeImageData(f.data),
  { layerDataIndex: buildLayerDataIndex(f.data) })[0].children[0];

test('PS shape-layer effect exports become padded blocks over the logical box', () => {
  const f = psFixture();
  const before = JSON.stringify(f);
  const node = renderPs(f);
  assert.equal(node.type, 'block');
  assert.equal(node.id, f.image.id);
  assert.deepEqual(node.bounds, f.image.rowDims);
  assert.equal(node.style.width, 100);
  assert.equal(node.style.height, 10);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.minHeight, 10);
  assert.equal(node.children.length, 1);
  assert.deepEqual(node.children[0].style, {
    boxSizing: 'border-box', position: 'absolute', left: -11, top: -10,
    width: 120, height: 30, pointerEvents: 'none',
    background: `url("${f.image.data.value}") 0 0 / 100% 100% no-repeat`,
  });
  assert.equal(JSON.stringify(f), before);
});

test('PS padded export carries a verified source outer glow as a drop-shadow', () => {
  const f = psFixture();
  f.layer.layerEffects.outerGlow = {
    enabled: true, mode: 'screen', glowTechnique: 'softMatte',
    color: { red: 0, green: 87.0026, blue: 189.997 },
    opacity: { value: 39, units: 'percentUnit' },
    blur: 14, chokeMatte: 2, noise: { value: 0 }, inputRange: { value: 50 },
  };
  const node = renderPs(f);
  assert.equal(node.type, 'block');
  assert.equal(node.children[0].style.filter, 'drop-shadow(0 0 7px rgba(0, 87, 190, 0.39))');
});

test('PS padded export proof rejects clipping masks, tight exports, foreign geometry and unsafe styles', () => {
  for (const change of [
    f => { f.layer.isClippingMask = true; },
    f => { f.layer.realFrame.width = 101; f.layer.realFrame.height = 11; },
    f => { f.layer._orgBounds.left += 1; },
    f => { f.layer.realFrame.left = 250; },
    f => { f.layer.ddsImages.orgUrl = 'http://assets.test/insecure.png'; },
    f => { f.layer.hasExportDDSImage = false; },
    f => { f.layer.visible = false; },
    f => { f.layer.rotation = 5; },
    f => { f.layer.isFlippedHorizontal = true; },
    f => { f.layer.layers = [{ id: 'child' }]; },
    f => { f.image.rowDims.left += 1; },
    f => { f.image.data.value = 'https://assets.test/other.png'; },
    f => { f.image.props.style.width = 101; },
    f => { f.image.props.style.border = '1px solid red'; },
    f => { f.image.props.style.boxShadow = 'inset 0 0 1px red'; },
    f => { f.image.loopType = true; },
    f => { f.schema.props.style.display = 'block'; },
  ]) {
    const f = psFixture(); change(f);
    assert.equal(renderPs(f).type, 'image', change.toString());
  }
});

// PS slice assets export realFrame pixels 1:1 (48×49) while the DDS schema keeps
// the logical 48×48 box at fractional local top 218.5. The export paints at its
// own frame without reflowing the flex slot.
const sliceFixture = () => {
  const url = 'https://assets.test/close-slice.png';
  const layer = {
    id: 'close-slice', type: 'layerSection', name: '关闭', visible: true, clipped: false,
    blendOptions: { mode: 'passThrough' }, layers: [], isAsset: true, isSlice: true,
    _orgBounds: { top: 2521.53, left: 4814, bottom: 2569.53, right: 4862 },
    left: 4814, top: 218.5, width: 48, height: 48,
    images: { svg: 'https://assets.test/close-slice.svg' },
    ddsImages: { orgUrl: url, base: 'Web @1x' },
    realFrame: { left: 4814, top: 218, width: 48, height: 49 },
    hasExportDDSImage: true,
  };
  const image = {
    id: 'close-slice-image', layerId: layer.id, type: 'lanhuimage',
    rowDims: { left: 4814, top: 218, width: 48, height: 48 },
    style: { zIndex: 14 }, data: { value: url }, props: { src: url,
      style: { width: 48, height: 48, margin: '32px 56px 0 1774px' } },
  };
  return {
    layer, image,
    data: { info: [layer] },
    schema: { type: 'lanhublock',
      props: { style: { display: 'flex', flexDirection: 'row', width: 2800, height: 114 } },
      children: [image] },
  };
};
const renderSlice = (f) => buildTreeData(f.schema, normalizeImageData(f.data),
  { layerDataIndex: buildLayerDataIndex(f.data) })[0].children[0];

test('PS slice exports paint their 1:1 realFrame without changing the logical flex box', () => {
  const f = sliceFixture();
  const before = JSON.stringify(f);
  const node = renderSlice(f);
  assert.equal(node.type, 'block');
  assert.equal(node.id, f.image.id);
  assert.equal(node.layerId, f.layer.id);
  assert.deepEqual(node.bounds, f.image.rowDims);
  assert.equal(node.style.width, 48);
  assert.equal(node.style.height, 48);
  assert.equal(node.style.margin, f.image.props.style.margin);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.minWidth, 48);
  assert.equal(node.src, undefined);
  assert.equal(node.convertedFrom.sourceImage, f.image.data.value);
  assert.equal(node.children.length, 1);
  assert.deepEqual(node.children[0].style, {
    boxSizing: 'border-box', position: 'absolute', left: 0, top: 0,
    width: 48, height: 49, pointerEvents: 'none',
    background: `url("${f.image.data.value}") 0 0 / 100% 100% no-repeat`,
  });
  assert.equal(JSON.stringify(f), before);
});

test('PS slice export proof rejects non-slice, unstable, uncovered and mismatched frames', () => {
  for (const change of [
    f => { f.layer.isSlice = false; },
    f => { f.layer.isAsset = false; },
    f => { f.layer.hasExportDDSImage = false; },
    f => { f.layer.clipped = true; },
    f => { f.layer.layers = [{ id: 'child' }]; },
    f => { f.layer.blendOptions = { mode: 'multiply' }; },
    f => { f.layer.blendOptions = { mode: 'passThrough', opacity: { value: 50, units: 'percentUnit' } }; },
    f => { f.layer.rotation = 5; },
    f => { f.layer.isFlippedHorizontal = true; },
    f => { f.layer.isClippingMask = true; },
    f => { f.layer.shouldBreakMaskChain = true; },
    f => { f.layer.visible = false; },
    f => { f.layer.ddsImages.orgUrl = 'http://assets.test/insecure.png'; },
    f => { f.layer._orgBounds.right += 1; },
    f => { f.layer.realFrame.left = 4815; },
    f => { f.layer.realFrame = { left: 4814, top: 218.5, width: 48, height: 49 }; },
    f => { f.layer.realFrame = { left: 4814, top: 218.5, width: 48, height: 48 }; },
    f => { f.layer.top = 218; f.layer.realFrame = { left: 4814, top: 218, width: 48, height: 48 }; },
    f => { f.image.rowDims.top += 2; },
    f => { f.image.data.value = 'https://assets.test/other.png'; },
    f => { f.image.rowDims.width = 49; },
    f => { f.image.props.style.objectFit = 'contain'; },
    f => { f.image.props.style.border = '1px solid red'; },
    f => { f.image.loopType = true; },
    f => { f.schema.props.style.display = 'block'; },
  ]) {
    const f = sliceFixture(); change(f);
    assert.equal(renderSlice(f).type, 'image', change.toString());
  }
});

test('PS slice export proof publishes identical repeated aliases and tombstones conflicts', () => {
  const identical = sliceFixture();
  identical.data.info.push(structuredClone(identical.layer));
  assert.equal(renderSlice(identical).type, 'block');

  const conflict = sliceFixture();
  const duplicate = structuredClone(conflict.layer);
  duplicate.realFrame = { left: 4814, top: 217, width: 48, height: 50 };
  conflict.data.info.push(duplicate);
  assert.equal(renderSlice(conflict).type, 'image');
});

