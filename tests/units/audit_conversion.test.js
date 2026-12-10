const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex, resolveVectorStyles, resolveMergedStyles } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const fixtures = Object.fromEntries(['tab', 'pagination', 'popup', 'badge'].map((name) =>
  [name, require(`../fixtures/audit-${name}.json`)]));
const decorations = (node) => node.children.filter((child) => child.className?.startsWith('background-decoration_'));
const texts = (node) => [node.type === 'text' ? node.text : null, ...(node.children || []).flatMap(texts)].filter((value) => value !== null);

for (const [name, data] of Object.entries(fixtures)) {
  test(`audit ${name}: replaces the original image, preserving layout, content and captured data`, () => {
    const before = JSON.stringify(data);
    const index = buildLayerDataIndex(data);
    const [original] = buildTreeData(data.schema, data);
    const [node] = buildTreeData(data.schema, data, { layerDataIndex: index });
    assert.equal(node.type, 'block');
    assert.equal(node.src, undefined);
    assert.equal(node.style.backgroundImage, undefined);
    assert.deepEqual(texts(node), texts(original));
    for (const key of ['width', 'height', 'left', 'top', 'margin', 'display', 'flexDirection']) {
      assert.equal(node.style[key], original.style[key], key);
    }
    assert.equal(node.style.isolation, 'isolate');
    assert.ok(decorations(node).length > 0);
    assert.equal(JSON.stringify(data), before);
  });
}

test('tab and pagination skip paint already represented by schema children', () => {
  const tab = fixtures.tab;
  const [node] = buildTreeData(tab.schema, tab, { layerDataIndex: buildLayerDataIndex(tab) });
  assert.equal(decorations(node).length, 2);
  assert.equal(decorations(node)[0].style.background, 'rgba(242,243,245,1)');
  assert.equal(decorations(node)[0].style.width, 265);
  assert.equal(decorations(node)[1].style.width, 1);
  const pagination = fixtures.pagination;
  const [pages] = buildTreeData(pagination.schema, pagination, { layerDataIndex: buildLayerDataIndex(pagination) });
  assert.equal(decorations(pages).length, 4);
  assert.equal(decorations(pages).filter((n) => n.style.backgroundImage).length, 2);
  assert.deepEqual(decorations(pages).filter((n) => n.style.background).map((n) => n.style.left), [0, 240]);
  assert.equal(pages.children.filter((n) => n.type === 'text').length,
    buildTreeData(pagination.schema, pagination)[0].children.filter((n) => n.type === 'text').length);
});

test('popup is a CSS plate; badge retains only its independent small checkmark asset', () => {
  const popup = fixtures.popup;
  const [node] = buildTreeData(popup.schema, popup, { layerDataIndex: buildLayerDataIndex(popup) });
  assert.equal(decorations(node).length, 1);
  assert.equal(decorations(node)[0].style.background, 'rgba(255,255,255,1)');
  const badge = fixtures.badge;
  const group = badge.info.find((n) => n.id === badge.schema.layerId);
  for (const url of [group.ddsImage.imageUrl, group.image.imageUrl]) {
    const [node] = buildTreeData({ ...badge.schema, data: { value: url }, props: { ...badge.schema.props, src: url } }, badge,
      { layerDataIndex: buildLayerDataIndex(badge) });
    assert.equal(node.type, 'block');
    assert.equal(decorations(node).length, 3);
    assert.equal(decorations(node)[0].style.width, 4);
    assert.equal(decorations(node)[1].style.borderRadius, '0px 4px 0px 80px');
    assert.match(decorations(node)[2].style.backgroundImage, /SketchPng8399e82e/);
  }
});

test('radio groups skip invisible layout and empty wrappers while preserving ring and dot geometry', () => {
  const data = require('../fixtures/audit-radios.json');
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  for (const [i, schema] of data.nodes.entries()) {
    const [node] = buildTreeData(schema, data, { layerDataIndex: index });
    assert.equal(node.type, 'block');
    assert.equal(node.src, undefined);
    assert.equal(node.style.width, 16);
    assert.equal(node.style.height, 16);
    assert.equal(decorations(node).length, i === 0 ? 1 : 2);
    assert.equal(decorations(node)[0].style.borderRadius, '8px');
    if (i === 0) assert.equal(decorations(node)[0].style.border, '1px solid rgba(0,0,0,0.15)');
    else {
      assert.equal(decorations(node)[0].style.background, 'rgba(22,119,255,1)');
      assert.equal(decorations(node)[1].style.borderRadius, '50%');
      assert.equal(decorations(node)[1].style.left, 5);
      assert.equal(decorations(node)[1].style.width, 6);
    }
  }
  assert.equal(JSON.stringify(data), before);
});

test('radio conversion rejects malformed ellipse curves and nonempty wrapper paint', () => {
  const data = require('../fixtures/audit-radios.json');
  const selected = data.nodes[1];
  const group = data.info.find((n) => n.id === selected.layerId);
  const dot = data.info.find((n) => n.parentID === group.id && n.ddsType === 'oval');
  const wrapper = data.info.find((n) => n.parentID === group.id && n.type === 'layer-group');
  for (const [id, patch] of [
    [dot.id, { points: dot.points.map((point, i) => i ? point : { ...point, curveFrom: { x: 0.9, y: 1 } }) }],
    [wrapper.id, { fills: [{ type: 'color', color: { r: 255, g: 0, b: 0, a: 1 } }] }]
  ]) {
    const index = buildLayerDataIndex({ info: data.info.map((n) => n.id === id ? { ...n, ...patch } : n) });
    assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index, { width: 16, height: 16 }), null);
  }
});

test('quarter-opacity panels apply alpha once to disjoint fill and inside border, not their text', () => {
  const data = require('../fixtures/audit-translucent-panels.json');
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  for (const schema of data.nodes) {
    const [node] = buildTreeData({ ...schema, children: [{ type: 'lanhutext', props: { text: '独立文字' } }] },
      data, { layerDataIndex: index });
    assert.equal(node.style.background, 'rgba(245,247,250,0.25)');
    assert.equal(node.style.border, '1px solid rgba(0,107,255,0.25)');
    assert.equal(node.style.backgroundClip, 'padding-box');
    assert.equal(node.style.opacity, undefined);
    assert.equal(node.children[0].text, '独立文字');
    assert.equal(node.children[0].style.opacity, undefined);
  }
  const layer = data.info[0];
  const url = layer.ddsImage.imageUrl;
  for (const patch of [
    { borders: [{ ...layer.borders[0], position: '外边框' }] },
    { fills: [{ ...layer.fills[0], opacity: 0.5 }] },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: layer.ddsOriginFrame.width - 1 } },
    { opacity: -1 }, { opacity: 101 }, { blur: { isEnabled: true } }
  ]) assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [{ ...layer, ...patch }] })), null);
  assert.equal(JSON.stringify(data), before);
});

test('raster-rounded translucent panels clip the fill away from their inside stroke', () => {
  const layer = structuredClone(require('../fixtures/audit-translucent-panels.json').info[0]);
  layer.layerOriginFrame = { x: 0.005, y: 0, width: 99.995, height: 100 };
  layer.ddsOriginFrame = { x: 0, y: 0, width: 100, height: 100 };
  const before = JSON.stringify(layer);
  const index = buildLayerDataIndex({ info: [layer] });
  const styles = resolveVectorStyles(`url(${layer.ddsImage.imageUrl})`, index, { width: 100, height: 100 });
  assert.deepEqual(styles, { background: 'rgba(245,247,250,0.25)',
    backgroundClip: 'padding-box', border: '1px solid rgba(0,107,255,0.25)', boxSizing: 'border-box' });
  assert.equal(JSON.stringify(layer), before);
});

test('painted mask cards retain their base color, border, content and only absent arrow decorations', () => {
  const data = require('../fixtures/audit-painted-masks.json');
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  for (const [i, schema] of data.nodes.entries()) {
    const [original] = buildTreeData(schema, data);
    const [node] = buildTreeData(schema, data, { layerDataIndex: index });
    assert.equal(node.style.background, undefined);
    assert.equal(node.style.width, 912);
    assert.equal(node.style.height, 105);
    assert.deepEqual(texts(node), texts(original));
    assert.equal(decorations(node)[0].style.background, i === 2 ? 'rgba(237,244,255,1)' : 'rgba(245,247,250,1)');
    if (i === 2) assert.equal(decorations(node)[0].style.border, '1px solid rgba(76,145,255,1)');
    assert.equal(decorations(node).filter((n) => n.style.backgroundImage).length, 2);
    const [missing] = buildTreeData({ ...schema, children: [] }, data, { layerDataIndex: index });
    assert.ok(missing.style.background?.includes('mergeImage'));
  }
  assert.equal(JSON.stringify(data), before);
});

test('cropped translucent gradient dividers reproject stops into export bounds without changing layout', () => {
  const data = require('../fixtures/audit-cropped-gradient-banner.json');
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  for (const schema of data.nodes.slice(1)) {
    const [node] = buildTreeData(schema, data, { layerDataIndex: index });
    assert.equal(node.style.width, 379);
    assert.equal(node.style.height, 2);
    assert.equal(node.style.backgroundSize, undefined);
    assert.match(node.style.background, /^linear-gradient\(-90deg,/);
    assert.match(node.style.background, /rgba\(153,174,229,0\.2\) 19\.847233%/);
    assert.match(node.style.background, /-0\.263852%/);
    assert.equal(node.style.opacity, undefined);
  }
  const layer = data.info.find((n) => n.id === data.nodes[1].layerId);
  const url = layer.ddsImage.imageUrl;
  for (const patch of [
    { rotation: 1 }, { hasClippingMask: true }, { isFlippedHorizontal: true },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, x: layer.ddsOriginFrame.x + 1 } },
    { fills: [{ ...layer.fills[0], gradient: { ...layer.fills[0].gradient, type: 'radial', gradientType: 1 } }] }
  ]) assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [{ ...layer, ...patch }] })), null);
  assert.equal(JSON.stringify(data), before);
});

test('gradient banner separates both clipped bitmap assets without reapplying baked opacity', () => {
  const data = require('../fixtures/audit-cropped-gradient-banner.json');
  const before = JSON.stringify(data);
  const schema = data.nodes[0];
  const index = buildLayerDataIndex(data);
  const [original] = buildTreeData(schema, data);
  const [node] = buildTreeData(schema, data, { layerDataIndex: index });
  assert.equal(node.style.background, undefined);
  assert.deepEqual(texts(node), texts(original));
  assert.equal(node.style.width, 1682);
  assert.equal(decorations(node).length, 3);
  assert.match(decorations(node)[0].style.background, /^linear-gradient\(/);
  const images = decorations(node).slice(1);
  assert.deepEqual(images.map((n) => [n.style.left, n.style.top, n.style.width, n.style.height]),
    [[1384, 0, 296, 114], [0, 0, 600, 114]]);
  assert.ok(images.every((n) => n.style.opacity === undefined));
  assert.match(images[0].style.backgroundImage, /SketchPng6c282e66/);
  assert.match(images[1].style.backgroundImage, /SketchPngcbc1533f/);
  const bitmap = data.info.find((n) => n.type === 'bitmap');
  for (const patch of [{ blendMode: 1 }, { blur: { isEnabled: true } }, { ddsImage: undefined },
    { ddsOriginFrame: { ...bitmap.ddsOriginFrame, width: 2000 } }]) {
    const ix = buildLayerDataIndex({ info: data.info.map((n) => n.id === bitmap.id ? { ...n, ...patch } : n) });
    const [result] = buildTreeData(schema, data, { layerDataIndex: ix });
    assert.ok(result.style.background?.includes('mergeImage'));
  }
  assert.equal(JSON.stringify(data), before);
});

test('bottom-cropped translucent sidebar keeps side inset shadow and top corner only', () => {
  const data = require('../fixtures/audit-cropped-sidebar.json');
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  const layer = data.info.find((n) => n.type === 'shape');
  const expected = { background: 'rgba(255,255,255,0.600000023841858)',
    borderRadius: '45px 0px 0px 0px', boxShadow: 'inset -1px 0px 0px 0px rgba(245,245,245,1)' };
  assert.deepEqual(resolveVectorStyles(`url(${layer.ddsImage.imageUrl})`, index, { width: 216, height: 771 }), expected);
  const [original] = buildTreeData(data.schema, data);
  const [node] = buildTreeData(data.schema, data, { layerDataIndex: index });
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.equal(node.style.background, expected.background);
  assert.equal(node.style.boxShadow, expected.boxShadow);
  assert.equal(node.style.height, 771);
  assert.equal(node.children.length, original.children.length + 0);
  assert.deepEqual(texts(node), texts(original));
  for (const style of [{ width: 216, height: 1092 }, { width: 215, height: 771 },
    { width: 216, height: 771, boxShadow: '0 0 2px red' }]) {
    assert.equal(resolveVectorStyles(`url(${layer.ddsImage.imageUrl})`, index, style), null);
  }
  const blurred = { ...layer, blur: { isEnabled: true } };
  assert.equal(resolveVectorStyles(`url(${layer.ddsImage.imageUrl})`, buildLayerDataIndex({ info: [blurred] }),
    { width: 216, height: 771 }), null);
  assert.equal(JSON.stringify(data), before);
});

test('center-point dividers cropped along their stroke keep the visible length exact', () => {
  const lineUrl = 'https://dds.example.com/a/divider.png';
  const layer = { type: 'shape', isClosed: false, booleanOperation: -1, rotation: 0,
    ddsImage: { imageUrl: lineUrl }, borderOptions: { dashPattern: [] },
    points: [0, 1].map((x) => ({ point: { x, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0 })),
    borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 239, g: 239, b: 239, a: 1 } }],
    layerOriginFrame: { x: 272, y: 187, width: 216, height: 1 },
    ddsOriginFrame: { x: 272, y: 186, width: 214, height: 2 } };
  const styles = resolveVectorStyles(`url(${lineUrl})`, buildLayerDataIndex({ info: [layer] }), { width: 216, height: 1 });
  assert.deepEqual(styles, { backgroundImage: 'linear-gradient(rgba(239,239,239,1), rgba(239,239,239,1))',
    backgroundPosition: '0 0', backgroundRepeat: 'no-repeat', backgroundSize: '214px 100%' });
  for (const patch of [{ rotation: 5 }, { borderOptions: { dashPattern: [2, 2] } },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, x: 273 } },
    { layerOriginFrame: { ...layer.layerOriginFrame, height: 3 } }]) {
    assert.equal(resolveVectorStyles(`url(${lineUrl})`, buildLayerDataIndex({ info: [{ ...layer, ...patch }] }),
      { width: 216, height: 1 }), null);
  }
});

test('cropped centred dividers keep axis and endpoint reversal independent of visible-length proof', () => {
  const url = 'https://dds.example.com/cropped-cardinal-divider.png';
  for (const vertical of [false, true]) for (const reverse of [false, true]) {
    const points = [0, 1].map((value) => ({
      point: vertical ? { x: 0.5, y: value } : { x: value, y: 0.5 },
      hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0
    }));
    const layer = { type: 'shape', isClosed: false, booleanOperation: -1, rotation: 0,
      ddsImage: { imageUrl: url }, borderOptions: { dashPattern: [] },
      points: reverse ? [...points].reverse() : points,
      borders: [{ type: 'color', position: '中心边框', thickness: 1,
        color: { r: 239, g: 239, b: 239, a: 1 } }],
      layerOriginFrame: vertical ? { x: 187, y: 272, width: 1, height: 216 } : { x: 272, y: 187, width: 216, height: 1 },
      ddsOriginFrame: vertical ? { x: 186, y: 272, width: 2, height: 214 } : { x: 272, y: 186, width: 214, height: 2 }
    };
    const before = JSON.stringify(layer);
    const style = vertical ? { width: 1, height: 216 } : { width: 216, height: 1 };
    assert.deepEqual(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [layer] }), style), {
      backgroundImage: 'linear-gradient(rgba(239,239,239,1), rgba(239,239,239,1))',
      backgroundPosition: '0 0', backgroundRepeat: 'no-repeat', backgroundSize: vertical ? '100% 214px' : '214px 100%'
    });
    assert.equal(JSON.stringify(layer), before);
    const shifted = { ...layer, ddsOriginFrame: { ...layer.ddsOriginFrame,
      ...(vertical ? { y: layer.ddsOriginFrame.y + 1 } : { x: layer.ddsOriginFrame.x + 1 }) } };
    assert.equal(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [shifted] }), style), null);
  }
});

test('cropped union dividers retain their raster source instead of filling the layout box', () => {
  const url = 'https://dds.example.com/union-divider.png';
  const horizontal = { type: 'shape', isClosed: false, booleanOperation: 0, rotation: 0,
    ddsImage: { imageUrl: url }, borderOptions: { dashPattern: [] },
    points: [0, 1].map((x) => ({ point: { x, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0 })),
    borders: [{ type: 'color', position: '中心边框', thickness: 1, color: { r: 239, g: 239, b: 239, a: 1 } }],
    layerOriginFrame: { x: 272, y: 187, width: 216, height: 1 },
    ddsOriginFrame: { x: 272, y: 186, width: 214, height: 2 } };
  const swap = ({ x, y, width, height }) => ({ x: y, y: x, width: height, height: width });
  const vertical = { ...horizontal, layerOriginFrame: swap(horizontal.layerOriginFrame),
    ddsOriginFrame: swap(horizontal.ddsOriginFrame),
    points: horizontal.points.map((p) => ({ ...p, point: { x: p.point.y, y: p.point.x } })) };
  for (const layer of [horizontal, vertical]) {
    const style = { width: layer.layerOriginFrame.width, height: layer.layerOriginFrame.height };
    const index = buildLayerDataIndex({ info: [layer] });
    assert.equal(resolveVectorStyles(`url(${url})`, index, style), null);
    const [node] = buildTreeData({ type: 'lanhuimage', data: { value: url }, props: { style } }, {},
      { layerDataIndex: index });
    assert.equal(node.type, 'image');
    assert.equal(node.src, url);
    const uncropped = { ...layer, ddsOriginFrame: { ...layer.ddsOriginFrame,
      ...(layer === horizontal ? { width: 216 } : { height: 216 }) } };
    assert.deepEqual(resolveVectorStyles(`url(${url})`, buildLayerDataIndex({ info: [uncropped] }), style),
      { background: 'rgba(239,239,239,1)' });
  }
});

test('reused 360-degree rotated arrows compile to identical relative decorations', () => {
  const data = require('../fixtures/audit-rotated-arrows.json');
  const before = JSON.stringify(data);
  const index = buildLayerDataIndex(data);
  const group = data.info.find((n) => n.id === data.nodes[0].layerId);
  assert.equal(group.rotation, 360);
  const styles = data.nodes.map((node) => resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, index,
    { width: 12, height: 12 }));
  for (const paint of styles) {
    assert.equal(paint.position, 'relative');
    assert.equal(paint.isolation, 'isolate');
    assert.equal(paint.decorationNodes.length, 1);
    const [decoration] = paint.decorationNodes;
    assert.deepEqual([decoration.left, decoration.top, decoration.width, decoration.height], [2, 3, 8, 6]);
    assert.match(decoration.backgroundImage, /SketchPngdfc3d6c3/);
  }
  assert.deepEqual(styles[0], styles[1]);
  const [node] = buildTreeData(data.nodes[0], data, { layerDataIndex: index });
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.equal(decorations(node).length, 1);
  const info180 = data.info.map((n) => n.id === group.id ? { ...n, rotation: 180 } : n);
  assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, buildLayerDataIndex({ info: info180 }),
    { width: 12, height: 12 }), null);
  assert.equal(JSON.stringify(data), before);
});

test('cropped solid mask and gradient-bordered mask merge into color plus bitmap layers', () => {
  for (const [name, expect] of [
    ['crop', { backgroundColor: 'rgba(240,243,247,1)', backgroundPosition: '0px 0px',
      backgroundSize: '1662px 852px' }],
    ['bordered', { border: '1px solid transparent' }]
  ]) {
    const data = require(`../fixtures/audit-merged-${name}-mask.json`);
    const before = JSON.stringify(data);
    const index = buildLayerDataIndex(data);
    const schema = data.nodes[0];
    const [original] = buildTreeData(schema, data);
    const [node] = buildTreeData(schema, data, { layerDataIndex: index });
    assert.equal(node.type, 'block');
    assert.ok(!JSON.stringify(node.style).includes('mergeImage'));
    for (const [key, value] of Object.entries(expect)) assert.equal(node.style[key], value, key);
    if (name === 'bordered') {
      assert.match(node.style.background, /^url\("https:\/\/lanhu-oss-2537-2\.lanhuapp\.com\/SketchPng4e46/);
      assert.match(node.style.background, /17px 17px \/ 124px 124px no-repeat, /);
    }
    assert.deepEqual(texts(node), texts(original));
    assert.equal(node.children.length, original.children.length);
    const wrong = { ...schema.props.style, width: schema.props.style.width + 1 };
    assert.equal(resolveMergedStyles(schema.props.style.backgroundImage, index, schema.layerId, wrong,
      schema.children), null);
    assert.equal(JSON.stringify(data), before);
  }
});

test('image decorations resolve original resources with the selected scale and format', () => {
  const data = fixtures.badge;
  const icon = data.info.find((node) => node.ddsImage?.imageUrl.includes('SketchPng8399e82e'));
  const imageData = { [icon.ddsImage.imageUrl]: {
    image: 'https://example.com/original-check.png', width: 13, height: 11
  } };
  const before = JSON.stringify(imageData);
  const index = buildLayerDataIndex(data);
  for (const [imageScale, imageFormat] of [[1, 'png'], [2, 'webp'], [3, 'svg']]) {
    const [node] = buildTreeData(data.schema, imageData, { layerDataIndex: index, imageScale, imageFormat });
    const images = decorations(node).filter((child) => child.style.backgroundImage);
    assert.equal(images.length, 1);
    assert.equal(images[0].style.backgroundImage,
      `url("https://example.com/original-check.png?x-oss-process=image/resize,w_${13 * imageScale},h_${11 * imageScale}/format,${imageFormat}")`);
    assert.equal(images[0].style.width, 13);
    assert.equal(images[0].style.height, 11);
  }
  const [unmapped] = buildTreeData(data.schema, {}, { layerDataIndex: index });
  assert.equal(decorations(unmapped).find((child) => child.style.backgroundImage).style.backgroundImage,
    `url("${icon.ddsImage.imageUrl}")`);
  assert.equal(JSON.stringify(imageData), before);
});

test('rounded masks retain the bitmap when full-bleed child paint needs clipping', () => {
  const data = structuredClone(fixtures.popup);
  // Keep just the transparent mask and its full-size white plate.
  data.info = data.info.slice(0, 2);
  const mask = data.info[0];
  mask.radius = [8];
  delete mask.points;
  const index = buildLayerDataIndex(data);
  const value = data.schema.props.style.backgroundImage;
  assert.equal(resolveMergedStyles(value, index, mask.id, { width: 268, height: 176 }), null);
  const [node] = buildTreeData(data.schema, data, { layerDataIndex: index });
  assert.equal(node.style.backgroundImage, value);
  assert.equal(decorations(node).length, 0);

  mask.radius = [0];
  assert.ok(resolveMergedStyles(value, buildLayerDataIndex(data), mask.id,
    { width: 268, height: 176 })?.decorationNodes.length);
});

test('compiled decorations retain images for unsupported positioning and edge styles', () => {
  const data = fixtures.badge;
  const group = data.info.find((node) => node.id === data.schema.layerId);
  const index = buildLayerDataIndex(data);
  const value = `url("${group.ddsImage.imageUrl}")`;
  for (const patch of [
    { backgroundPosition: '20px 10px' }, { backgroundRepeat: 'repeat-x' },
    { borderLeft: '4px solid red' }, { borderTopWidth: '2px' },
    { objectFit: 'contain' }, { objectPosition: 'right top' }
  ]) {
    assert.equal(resolveVectorStyles(value, index, { width: 168, height: 73, ...patch }), null);
    const schema = structuredClone(data.schema);
    Object.assign(schema.props.style, patch);
    const [node] = buildTreeData(schema, data, { layerDataIndex: index });
    assert.equal(node.type, 'image');
    assert.equal(decorations(node).length, 0);
  }
  assert.ok(resolveVectorStyles(value, index, { width: 168, height: 73,
    backgroundPosition: '0px 0px', backgroundRepeat: 'no-repeat', borderLeftWidth: 0,
    objectFit: 'fill', objectPosition: '50% 50%' })?.decorationNodes.length);
});

test('masked paint fails closed when content is missing, paint is unsafe or sizing changes', () => {
  for (const name of ['tab', 'pagination', 'popup']) {
    const data = fixtures[name];
    const ix = buildLayerDataIndex(data);
    const schema = data.schema;
    const style = schema.props.style;
    const value = style.backgroundImage;
    assert.equal(resolveMergedStyles(value, ix, schema.layerId, style, []), null, name);
    assert.equal(resolveMergedStyles(value, ix, schema.layerId, { ...style, width: 999 }, schema.children), null);
    assert.equal(resolveMergedStyles(value, ix, schema.layerId, { ...style, transform: 'scale(2)' }, schema.children), null);
    const unsafe = { info: data.info.map((n) => n.id === schema.layerId ? { ...n, opacity: 50 } : n) };
    assert.equal(resolveMergedStyles(value, buildLayerDataIndex(unsafe), schema.layerId, style, schema.children), null);
  }
  const data = fixtures.badge;
  const group = data.info.find((n) => n.id === data.schema.layerId);
  const ix = buildLayerDataIndex(data);
  assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, ix, { width: 336, height: 146 }), null);
  const unsafe = { info: data.info.map((n) => n.id === group.id ? { ...n, rotation: 90 } : n) };
  assert.equal(resolveVectorStyles(`url(${group.ddsImage.imageUrl})`, buildLayerDataIndex(unsafe)), null);
});
