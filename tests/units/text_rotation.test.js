const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const rotation = { xx: 0.87233, xy: -0.87233, yx: 0.87233, yy: 0.87233, tx: 0, ty: 0 };
const pointShape = (char = 'paint', orientation = 'horizontal') => ({
  char,
  orientation,
  transform: { xx: 1, xy: 0, yx: 0, yy: 1, tx: 0, ty: 0 },
});
const textInfo = (text, overrides = {}) => ({
  text,
  size: 14,
  fontPostScriptName: 'MicrosoftYaHei',
  _orgTransform: rotation,
  textShape: [pointShape()],
  textStyleRange: [
    { from: 0, to: text.length, textStyle: { fontPostScriptName: 'MicrosoftYaHei', size: 11.3483, impliedFontSize: 14 } },
  ],
  ...overrides,
});
const textLayer = (transform = rotation, text = '示例示例', info = {}) => ({
  id: 15327,
  parentID: 'board',
  name: text,
  type: 'textLayer',
  visible: true,
  clipped: false,
  left: 1430,
  top: 775,
  width: 50,
  height: 51,
  textInfo: { ...textInfo(text), _orgTransform: transform, ...info },
});
const baseStyle = { width: 50, height: 51, fontSize: 14, fontFamily: 'Microsoft YaHei', color: 'rgba(99,160,173,1)' };
const textNode = (text = '示例示例', extra = {}) => ({
  type: 'lanhutext',
  layerId: 15327,
  props: { text, style: { ...baseStyle } },
  style: { ...baseStyle },
  ...extra,
});
const schema = (text = '示例示例', extra = {}) => ({
  type: 'lanhupage',
  layerId: 'board',
  props: { style: { width: 1920, height: 1080, position: 'relative', display: 'flex', flexDirection: 'column' } },
  children: [textNode(text, extra)],
});
const loopSchema = () => ({
  type: 'lanhupage',
  layerId: 'board',
  props: { style: { width: 1920, height: 1080, display: 'flex', flexDirection: 'column' } },
  children: [
    {
      type: 'lanhublock',
      layerId: 'loop',
      loopType: true,
      loop: [{ value: 1 }, { value: 2 }],
      props: { style: { display: 'flex' } },
      children: [textNode()],
    },
  ],
});
const imageData = (layer) => ({
  ArtboardID: 'board',
  board: { id: 'board', isPage: true, layers: [layer] },
  info: [layer],
});
const convert = (data, text, extra) => {
  const [page] = buildTreeData(schema(text, extra), data, { layerDataIndex: buildLayerDataIndex(data) });
  return page.children.find((node) => node.type === 'text');
};

test('rotated source text keeps its -45 degree transform and axis-aligned frame', () => {
  const node = convert(imageData(textLayer()));
  assert.equal(node.style.width, 50);
  assert.equal(node.style.height, 51);
  assert.equal(node.style.transform, 'rotate(-45deg)');
  assert.equal(node.style.transformOrigin, 'center center');
  assert.equal(node.style.whiteSpace, 'nowrap');
  assert.equal(node.style.display, 'flex');
  assert.equal(node.style.alignItems, 'center');
  assert.equal(node.style.justifyContent, 'center');
});

test('unrotated, translated or text-mismatched source does not receive a transform', () => {
  const unrotated = convert(imageData(textLayer({ ...rotation, xy: 0, yx: 0 })));
  assert.equal(unrotated.style.transform, undefined);
  const translated = convert(imageData(textLayer({ ...rotation, tx: 4 })));
  assert.equal(translated.style.transform, undefined);
  const mismatched = convert(imageData(textLayer(rotation, '不同文本')));
  assert.equal(mismatched.style.transform, undefined);
});

test('explicit alignment or transformOrigin forbids the rotation patch', () => {
  const node = convert(imageData(textLayer()), undefined, {
    styleObj: { alignItems: 'flex-start', justifyContent: 'flex-end', transformOrigin: 'left top' },
  });
  assert.equal(node.style.transform, undefined);
  assert.equal(node.style.whiteSpace, undefined);
  assert.equal(node.style.transformOrigin, 'left top');
  // The existing flex-prefix rule normalizes these declarations; the rotation
  // patch must not overwrite them with center.
  assert.equal(node.style.alignItems, 'start');
  assert.equal(node.style.justifyContent, 'end');
});

test('inherited loop context forbids the rotation patch', () => {
  const data = imageData(textLayer());
  const [page] = buildTreeData(loopSchema(), data, { layerDataIndex: buildLayerDataIndex(data) });
  const block = page.children.find((node) => node.type === 'block');
  const instances = block.children.filter((node) => node.type === 'text');
  assert.equal(instances.length, 2);
  for (const instance of instances) {
    assert.equal(instance.style.transform, undefined);
    assert.equal(instance.style.whiteSpace, undefined);
  }
});

test('vertical point text and paragraph frames are not horizontal point text', () => {
  const vertical = convert(imageData(textLayer(rotation, '示例示例', { textShape: [pointShape('paint', 'vertical')] })));
  assert.equal(vertical.style.transform, undefined);
  const paragraph = convert(imageData(textLayer(rotation, '示例示例', { textShape: [pointShape('box', 'horizontal')] })));
  assert.equal(paragraph.style.transform, undefined);
});

test('rotation scale must be explained by the effective font size', () => {
  assert.equal(convert(imageData(textLayer())).style.transform, 'rotate(-45deg)');

  const unit = { xx: Math.SQRT1_2, xy: -Math.SQRT1_2, yx: Math.SQRT1_2, yy: Math.SQRT1_2, tx: 0, ty: 0 };
  const matchingUnitScale = imageData(
    textLayer(unit, '示例示例', {
      textStyleRange: [{ from: 0, to: 4, textStyle: { fontPostScriptName: 'MicrosoftYaHei', size: 14, impliedFontSize: 14 } }],
    })
  );
  assert.equal(convert(matchingUnitScale).style.transform, 'rotate(-45deg)');

  const unexplainedScale = convert(imageData(textLayer({ ...rotation, xx: 2, xy: -2, yx: 2, yy: 2 })));
  assert.equal(unexplainedScale.style.transform, undefined);

  const unitScaleWithScaledRun = convert(imageData(textLayer(unit)));
  assert.equal(unitScaleWithScaledRun.style.transform, undefined);
});

const ddsLayer = (over = {}) => {
  const {
    width = 79,
    height = 23,
    rotation = 26.09268357013845,
    cx = 1329.1807271391153,
    cy = 255.5759894102809,
    fontSize = 15.64855480194092,
    content = '挂 牌 督 办',
    ...rest
  } = over;
  const radians = (rotation * Math.PI) / 180;
  const aabbWidth = width * Math.abs(Math.cos(radians)) + height * Math.abs(Math.sin(radians));
  const aabbHeight = width * Math.abs(Math.sin(radians)) + height * Math.abs(Math.cos(radians));
  return {
    id: 'dds-text',
    parentID: 'stamp',
    type: 'text',
    visible: true,
    isVisible: true,
    clipped: false,
    isFlippedHorizontal: false,
    isFlippedVertical: false,
    hasClippingMask: false,
    textBehaviour: 0,
    rotation,
    left: cx - aabbWidth / 2,
    top: cy - aabbHeight / 2,
    width: aabbWidth,
    height: aabbHeight,
    layerOriginFrame: { x: cx - aabbWidth / 2, y: cy - aabbHeight / 2, width: aabbWidth, height: aabbHeight },
    ddsOriginFrame: { x: cx - width / 2, y: cy - height / 2, width, height },
    font: { content, size: fontSize, line: height },
    ...rest,
  };
};
const ddsSchemaNode = (layer, text = '挂&nbsp;牌&nbsp;督&nbsp;办', styleOver = {}) => {
  const frame = layer.layerOriginFrame;
  const style = {
    width: frame.width,
    height: frame.height,
    color: 'rgba(245,63,63,1)',
    fontSize: layer.font.size,
    fontFamily: 'PingFangSC-Medium',
    lineHeight: layer.font.line,
    ...styleOver,
  };
  return {
    type: 'lanhupage',
    layerId: 'board',
    props: { style: { width: 1440, height: 899, position: 'relative', display: 'flex', flexDirection: 'column' } },
    children: [
      {
        type: 'lanhutext',
        layerId: layer.id,
        props: { text, style: { ...style } },
        data: { value: text },
        style: { ...style },
        children: [],
      },
    ],
  };
};
const convertDds = (layer, text, styleOver = {}) => {
  const data = { info: [layer] };
  const index = buildLayerDataIndex(data);
  const [page] = buildTreeData(ddsSchemaNode(layer, text, styleOver), data, { layerDataIndex: index });
  return { index, node: page.children.find((child) => child.type === 'text') };
};

test('DDS text rotation becomes a centered CSS rotation and matches &nbsp; source text', () => {
  const layer = ddsLayer();
  const before = JSON.stringify(layer);
  const { index, node } = convertDds(layer);
  const fact = index['textRotation:dds-text'];
  assert.equal(fact.angle, -26.092684);
  assert.equal(fact.scale, 1);
  assert.equal(fact.width, layer.layerOriginFrame.width);
  assert.equal(fact.height, layer.layerOriginFrame.height);
  assert.equal(fact.text, '挂 牌 督 办');
  assert.equal(node.text, '挂&nbsp;牌&nbsp;督&nbsp;办');
  assert.equal(node.style.transform, 'rotate(-26.092684deg)');
  assert.equal(node.style.transformOrigin, 'center center');
  assert.equal(node.style.display, 'flex');
  assert.equal(node.style.alignItems, 'center');
  assert.equal(node.style.justifyContent, 'center');
  assert.equal(node.style.whiteSpace, 'nowrap');
  assert.equal(node.style.width, layer.layerOriginFrame.width);
  assert.equal(node.style.height, layer.layerOriginFrame.height);
  assert.equal(JSON.stringify(layer), before);
});

test('DDS absolute rotated text keeps parent border offset compensation', () => {
  const layer = ddsLayer();
  const borderWidth = 5.216184616088867;
  const style = {
    position: 'absolute', left: 11, top: 22, width: 81, height: 55,
    color: 'rgba(245,63,63,1)', fontSize: layer.font.size, lineHeight: layer.font.line,
  };
  const schema = {
    type: 'lanhublock', layerId: 'stamp-ring',
    rowDims: { left: 1278, top: 206, width: 100, height: 100 },
    props: { style: { width: 100, height: 100, border: `${borderWidth}px solid rgba(245,63,63,1)`,
      borderRadius: '50%', position: 'relative', display: 'flex', flexDirection: 'row' } },
    children: [{
      type: 'lanhutext', layerId: 'dds-text',
      rowDims: { left: 1289, top: 228, width: 81, height: 55 },
      props: { text: '挂&nbsp;牌&nbsp;督&nbsp;办', style: { ...style } },
      style: { ...style },
      data: { value: '挂&nbsp;牌&nbsp;督&nbsp;办' },
      children: [],
    }],
  };
  const data = { info: [layer] };
  const [root] = buildTreeData(schema, data, { layerDataIndex: buildLayerDataIndex(data) });
  const child = root.children.find((node) => node.type === 'text');
  assert.equal(child.style.transform, 'rotate(-26.092684deg)');
  assert.ok(Math.abs(child.style.left - (11 - borderWidth)) < 1e-9, String(child.style.left));
  assert.ok(Math.abs(child.style.top - (22 - borderWidth)) < 1e-9, String(child.style.top));
});

test('DDS small stamp text and other sizes/angles use the rotated AABB geometry', () => {
  const small = ddsLayer({
    id: 'small-text',
    width: 21,
    height: 14,
    fontSize: 5.216184616088867,
    content: '安监平台',
  });
  const smallResult = convertDds(small, '安监平台');
  assert.equal(smallResult.node.style.transform, 'rotate(-26.092684deg)');
  assert.equal(smallResult.node.style.whiteSpace, 'nowrap');
  assert.equal(smallResult.node.style.width, small.layerOriginFrame.width);
  assert.equal(smallResult.node.style.height, small.layerOriginFrame.height);

  const other = ddsLayer({
    id: 'other-text',
    width: 120,
    height: 30,
    rotation: -30,
    cx: 500,
    cy: 300,
    fontSize: 20,
    content: '示例文本',
  });
  const otherResult = convertDds(other, '示例文本');
  assert.equal(otherResult.node.style.transform, 'rotate(30deg)');
  assert.equal(otherResult.node.style.width, other.layerOriginFrame.width);
  assert.equal(otherResult.node.style.height, other.layerOriginFrame.height);

  const rightAngle = ddsLayer({
    id: 'right-angle',
    width: 40,
    height: 20,
    rotation: 90,
    cx: 500,
    cy: 300,
    content: '示例',
  });
  const rightResult = convertDds(rightAngle, '示例');
  assert.equal(rightResult.node.style.transform, 'rotate(-90deg)');
  assert.equal(rightResult.node.style.width, 20);
  assert.equal(rightResult.node.style.height, 40);
});

test('DDS rotation fact reads source getters without mutating the capture', () => {
  const layer = ddsLayer();
  const { layerOriginFrame, ddsOriginFrame, font, rotation, left, top, width, height } = layer;
  const reads = [];
  Object.defineProperties(layer, {
    rotation: { get() { reads.push('rotation'); return rotation; }, enumerable: true },
    layerOriginFrame: { get() { reads.push('layerOriginFrame'); return layerOriginFrame; }, enumerable: true },
    ddsOriginFrame: { get() { reads.push('ddsOriginFrame'); return ddsOriginFrame; }, enumerable: true },
    font: { get() { reads.push('font'); return font; }, enumerable: true },
    left: { get() { reads.push('left'); return left; }, enumerable: true },
    top: { get() { reads.push('top'); return top; }, enumerable: true },
    width: { get() { reads.push('width'); return width; }, enumerable: true },
    height: { get() { reads.push('height'); return height; }, enumerable: true },
  });
  const before = JSON.stringify({ ...layer, layerOriginFrame, ddsOriginFrame, font, rotation, left, top, width, height });
  reads.length = 0;
  const index = buildLayerDataIndex({ info: [layer] });
  assert.equal(index?.['textRotation:dds-text']?.angle, -26.092684);
  for (const key of ['rotation', 'layerOriginFrame', 'ddsOriginFrame', 'font', 'left', 'top', 'width', 'height']) {
    assert.ok(reads.includes(key), key);
  }
  assert.equal(JSON.stringify({ ...layer, layerOriginFrame, ddsOriginFrame, font, rotation, left, top, width, height }), before);
});

test('DDS rotation rejects full turns, flips, clipping, paragraph text and inconsistent geometry', () => {
  const cases = [
    ['zero rotation', { rotation: 0 }],
    ['full turn', { rotation: 360 }],
    ['negative full turn', { rotation: -360 }],
    ['flipped horizontal', { isFlippedHorizontal: true }],
    ['flipped vertical', { isFlippedVertical: true }],
    ['clipping mask', { hasClippingMask: true }],
    ['clipped layer', { clipped: true }],
    ['hidden layer', { isVisible: false }],
    ['paragraph behavior', { textBehaviour: 1 }],
    ['missing font content', { font: { content: '', size: 15.6, line: 23 } }],
    ['multiline content', { font: { content: '挂 牌\n督 办', size: 15.6, line: 23 } }],
    ['line height mismatch', { font: { content: '挂 牌 督 办', size: 15.6, line: 22 } }],
    ['font size missing', { font: { content: '挂 牌 督 办', line: 23 } }],
    ['frame width mismatch', { layerOriginFrame: { x: 1288.6484374825973, y: 227.87495889070408, width: 81.1, height: 55.402061039154205 } }],
    ['frame center mismatch', { ddsOriginFrame: { x: 1289.7807271391153, y: 244.0759894102809, width: 79, height: 23 } }],
    ['source box mismatch', { left: 1288.7484374825973 }],
    ['mutable source width', { width: 80 }],
  ];
  for (const [name, over] of cases) {
    const layer = name === 'mutable source width' ? { ...ddsLayer(), width: 80 } : ddsLayer(over);
    const { index, node } = convertDds(layer);
    assert.equal(index?.['textRotation:dds-text']?.angle, undefined, name);
    assert.equal(node.style.transform, undefined, name);
  }

  const mismatch = convertDds(ddsLayer(), '挂 牌');
  assert.equal(mismatch.node.style.transform, undefined);
  const explicit = convertDds(ddsLayer(), undefined, { transformOrigin: 'left top' });
  assert.equal(explicit.node.style.transform, undefined);
  assert.equal(explicit.node.style.transformOrigin, 'left top');
});