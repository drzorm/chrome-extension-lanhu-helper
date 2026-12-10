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