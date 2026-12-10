const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const identity = () => ({ xx: 1, xy: 0, yx: 0, yy: 1, tx: 0, ty: 0 });
const fixture = () => {
  const layer = { id: 17, type: 'textLayer', visible: true, clipped: false,
    left: 30, top: 40, width: 117, height: 36,
    _orgBounds: { left: 30, top: 40, right: 147, bottom: 76 },
    textInfo: { text: 'Explicit first line\rSecond line', size: 16,
      fontPostScriptName: 'Example-Regular', _orgTransform: identity(),
      textStyleRange: [{ textStyle: { fontPostScriptName: 'Example-Regular', impliedFontSize: 16 } }],
      textShape: [{ char: 'paint', orientation: 'horizontal', transform: identity() }] } };
  const text = { type: 'lanhutext', layerId: 17,
    rowDims: { left: 30, top: 40, width: 117, height: 36 },
    data: { value: 'Explicit first line<br/>Second line' }, props: { lines: 1,
      style: { width: 117, height: 36, fontSize: 16, fontFamily: 'Example-Regular',
        lineHeight: 16, overflowWrap: 'break-word' } }, children: [] };
  return { layer, data: { board: { id: 'board', isPage: true, layers: [layer] }, info: [] },
    schema: { type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'column' } }, children: [text] } };
};
const render = f => buildTreeData(f.schema, null, { layerDataIndex: buildLayerDataIndex(f.data) })[0];

test('fixed-line and point-text evidence keep their precedence and recursive occurrence count', () => {
  const { applySourceNoWrap } = require('../../src/core/conversion/rules/typography/source-nowrap.mts');
  const node = () => ({ type: 'lanhutext', layerId: 'counter', rowDims: { left: 107, top: 9, width: 22, height: 28 },
    props: { lines: 1, text: '1/6', style: { width: 22, height: 28, fontSize: 14, lineHeight: 28,
      overflowWrap: 'break-word', fontFamily: 'PingFangSC-Regular' } }, data: { value: '1/6' } });
  const inline = { kind: 'text', parentId: 'row', text: '1/6', frame: { x: 107, y: 9, width: 22, height: 28 },
    fixedLine: { height: 28, fontSize: 14 } };
  const point = { text: 'line1\nline2', frame: { x: 107, y: 9, width: 22, height: 28 },
    fontSize: 14, fontFamily: 'PingFangSC-Regular' };
  const run = (apply) => {
    const calls = [];
    const child = node();
    const schema = { type: 'lanhublock', children: [child] };
    const index = new Proxy({ 'inline:counter': inline, 'pointText:counter': point }, {
      get(target, key, receiver) { calls.push(String(key)); return Reflect.get(target, key, receiver); },
    });
    const style = { ...child.props.style };
    apply(child, style, null, { sourceSchema: schema, parentStyle: { display: 'flex', flexDirection: 'row' }, layerDataIndex: index });
    return { calls, whiteSpace: style.whiteSpace };
  };
  // Plain text: only the fixed-line branch can prove nowrap.
  assert.equal(run(applySourceNoWrap).whiteSpace, 'nowrap');
  assert.deepStrictEqual(run(applySourceNoWrap).calls, ['inline:counter', 'pointText:counter']);

  const hardBreak = (apply) => {
    const child = node();
    child.data.value = 'line1<br/>line2';
    child.props.text = child.data.value;
    const schema = { type: 'lanhublock', children: [child] };
    const style = { ...child.props.style };
    const localIndex = { 'inline:counter': inline, 'pointText:counter': point };
    apply(child, style, null, { sourceSchema: schema, parentStyle: child.props.style, layerDataIndex: localIndex });
    return style.whiteSpace;
  };
  assert.equal(hardBreak(applySourceNoWrap), 'nowrap');

  const duplicate = (apply, nested) => {
    const child = node();
    child.data.value = 'line1<br/>line2';
    child.props.text = child.data.value;
    const copy = node();
    const schema = nested
      ? { type: 'lanhublock', children: [child, { type: 'lanhublock', children: [{ type: 'lanhublock', children: [copy] }] }] }
      : { type: 'lanhublock', children: [child, copy] };
    copy.layerId = nested ? 'counter' : 'other';
    const style = { ...child.props.style };
    apply(child, style, null, { sourceSchema: schema, parentStyle: { display: 'flex', flexDirection: 'row' }, layerDataIndex: { 'pointText:counter': point } });
    return style.whiteSpace;
  };
  assert.equal(duplicate(applySourceNoWrap, false), 'nowrap');
  assert.equal(duplicate(applySourceNoWrap, true), undefined);
});

test('PS point text retains hard breaks without wrapping its derived bounds', () => {
  const f = fixture(), before = JSON.stringify(f);
  const node = render(f).children[0];
  assert.equal(node.style.whiteSpace, 'nowrap');
  assert.equal(node.text, 'Explicit first line<br/>Second line');
  assert.equal(node.style.width, 117);
  assert.equal(node.style.height, 36);
  assert.equal(node.style.lineHeight, 16); // No height/paragraph-count inference.
  assert.equal(JSON.stringify(f), before);
});

test('flat PS aliases do not duplicate the canonical board proof', () => {
  const f = fixture();
  f.data.info = [structuredClone(f.layer), { id: 'alias-group', layers: [structuredClone(f.layer)] }];
  assert.equal(render(f).children[0].style.whiteSpace, 'nowrap');
});

test('PS point-text restoration rejects paragraph text, ambiguous identity, geometry and content conflicts', () => {
  for (const change of [
    f => { f.layer.textInfo.textShape[0].char = 'box'; },
    f => { delete f.layer.textInfo.textShape; },
    f => { f.layer.textInfo.textShape.push(structuredClone(f.layer.textInfo.textShape[0])); },
    f => { f.layer.textInfo.textShape[0].orientation = 'vertical'; },
    f => { f.layer.textInfo.textShape[0].transform.xy = 0.1; },
    f => { f.layer.textInfo._orgTransform.xy = 0.1; },
    f => { f.layer.textInfo.text = 'Changed\rSecond line'; },
    f => { f.layer.textInfo.textStyleRange[0].textStyle.impliedFontSize = 18; },
    f => { f.layer._orgBounds.right++; },
    f => { f.layer.visible = false; },
    f => { f.data.board.layers.push(structuredClone(f.layer)); },
    f => { f.data.board.isPage = false; },
    f => { f.schema.children.push(structuredClone(f.schema.children[0])); },
    f => { f.schema.children[0].rowDims.width++; },
    f => { f.schema.children[0].props.style.width++; },
    f => { f.schema.children[0].props.style.fontFamily = 'Different'; },
    f => { f.schema.children[0].props.style.fontSize = 18; },
    f => { f.schema.children[0].data.value = 'Explicit first line<br/><b>Second line</b>'; },
    f => { f.schema.children[0].condition = 'item.enabled'; },
    f => { f.schema.children[0].props.styleObj = { width: 'item.width' }; },
    f => { f.schema.children[0].style = { whiteSpace: 'normal' }; },
    f => { f.schema.children[0].children = [{ type: 'lanhutext', data: { value: 'nested' } }]; }
  ]) {
    const f = fixture(); change(f);
    assert.equal(render(f).children[0].style.whiteSpace, undefined, change.toString());
  }
});

test('explicit whitespace is preserved, unknown sources and inherited loops do not infer point text', () => {
  for (const whiteSpace of ['normal', 'pre-wrap', 'pre', 'nowrap']) {
    const f = fixture(); f.schema.children[0].props.style.whiteSpace = whiteSpace;
    assert.equal(render(f).children[0].style.whiteSpace, whiteSpace);
  }
  const f = fixture();
  assert.equal(buildTreeData(f.schema)[0].children[0].style.whiteSpace, undefined);
  f.schema.loopType = true; f.schema.loopData = [{}, {}];
  assert.ok(render(f).children.every(n => n.style.whiteSpace === undefined));
});

test('hard-break proof accepts equivalent br syntax but does not infer raw newline or single-line layout', () => {
  for (const br of ['<br>', '<BR />']) {
    const f = fixture(); f.schema.children[0].data.value = `Explicit first line${br}Second line`;
    assert.equal(render(f).children[0].style.whiteSpace, 'nowrap');
  }
  for (const value of ['Explicit first line\nSecond line', 'Single line']) {
    const f = fixture(); f.schema.children[0].data.value = value; f.layer.textInfo.text = value;
    assert.equal(render(f).children[0].style.whiteSpace, undefined);
  }
});
