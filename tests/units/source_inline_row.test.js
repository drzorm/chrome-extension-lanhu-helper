const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

// A source-proven static row, not a date-name/ID special case. Generated props
// omit fixed text/paint widths even though the source and exact row equation agree.
const fixture = () => {
  const xs = [20, 71, 123, 175, 224, 284, 335];
  const widths = [20, 20, 20, 20, 36, 16, 20];
  const gaps = [0, 31, 32, 32, 29, 24, 35];
  const values = ['01', '02', '03', '04', '', '今', '07'];
  const info = [];
  const frame = (x, y, width, height) => ({ x, y, width, height });
  const bounds = f => ({ left: f.x, top: f.y, width: f.width, height: f.height });
  const row = { type: 'lanhublock', rowDims: { left: 20, top: 184, width: 335, height: 36 },
    style: { width: 335, height: 36 }, props: { style: { width: 335, display: 'flex', flexDirection: 'row' } }, children: [] };
  for (let i = 0; i < 7; i++) {
    const selected = i === 4, id = `slot-${i}`;
    const f = frame(xs[i], selected ? 184 : 192, widths[i], selected ? 36 : 16);
    const layer = { id, parentID: selected ? 'selected-group' : 'owner', type: selected ? 'shape' : 'text',
      layerOriginFrame: f, ddsOriginFrame: { ...f },
      ...(selected ? { ddsType: 'rectangle', ddsImage: { imageUrl: 'https://assets.test/selected.png' } }
        : { font: { content: values[i], styles: [{ content: values[i] }] } }) };
    info.push(layer);
    const style = selected ? { background: 'url(https://assets.test/selected.png) 100% no-repeat', backgroundSize: '100% 100%',
      display: 'flex', flexDirection: 'column', padding: '4px 8px 7px 8px', marginLeft: gaps[i] }
      : { whiteSpace: 'nowrap', fontSize: 16, lineHeight: 16, margin: `8px 0 0 ${gaps[i]}px` };
    row.children.push({ type: selected ? 'lanhublock' : 'lanhutext', layerId: id, rowDims: bounds(f),
      style: { ...style, width: f.width, height: f.height }, props: { style }, data: { value: values[i] }, children: [] });
  }
  for (const [id, type, f, text] of [
    ['selected-text', 'text', frame(232, 188, 20, 18), '05'],
    ['selected-mark', 'shape', frame(239, 211, 6, 2), '']
  ]) {
    info.push({ id, parentID: 'selected-group', type, layerOriginFrame: f, ddsOriginFrame: { ...f },
      ...(type === 'text' ? { font: { content: text, styles: [{ content: text }] } }
        : { ddsType: 'rectangle', ddsImage: { imageUrl: 'https://assets.test/mark.png' } }) });
    row.children[4].children.push({ type: type === 'text' ? 'lanhutext' : 'lanhublock', layerId: id,
      rowDims: bounds(f), style: { width: f.width, height: f.height }, data: { value: text },
      props: { style: type === 'text' ? { whiteSpace: 'nowrap', textAlign: 'center', lineHeight: 18 }
        : { width: 6, height: 2, marginTop: 5, alignSelf: 'center' } } });
  }
  info.push({ id: 'owner', type: 'layer-group' }, { id: 'selected-group', type: 'layer-group' });
  return { schema: row, data: { info }, widths };
};
const render = f => buildTreeData(f.schema, null, { layerDataIndex: buildLayerDataIndex(f.data) })[0];

test('a complete mixed inline row restores only source-proven omitted widths, independent of glyph metrics', () => {
  const f = fixture(), before = JSON.stringify(f);
  const node = render(f);
  assert.deepEqual(node.children.map(c => c.style.width), f.widths);
  assert.deepEqual(node.children.filter(c => c.type === 'text').map(c => c.text), ['01', '02', '03', '04', '今', '07']);
  assert.ok(node.children.filter(c => c.type === 'text').every(c => c.style.display === 'inline'));
  assert.equal(node.children[4].style.padding, '4px 8px 7px 8px');
  assert.equal(node.children[4].children[0].style.width, undefined);
  assert.equal(node.children[4].children[0].style.lineHeight, 18);
  assert.equal(JSON.stringify(f), before);
});

test('source inline width proof rejects dynamic, cropped, ambiguous, conflicting or non-fitting rows', () => {
  for (const change of [
    f => { f.schema.props.style.width = 336; },
    f => { f.schema.props.style.flexWrap = 'wrap'; },
    f => { f.schema.props.style.direction = 'rtl'; },
    f => { f.schema.props.style.paddingLeft = 1; },
    f => { f.schema.props.style.justifyContent = 'space-between'; },
    f => { f.schema.loopType = true; f.schema.loopData = [{}, {}]; },
    f => { f.schema.children[0].data.value = 'edited'; },
    f => { f.schema.children[0].props.styleObj = { color: 'item.color' }; },
    f => { f.schema.children[0].props.style.width = 21; },
    f => { f.schema.children[4].props.style.boxSizing = 'content-box'; },
    f => { f.schema.children[4].props.style.border = '1px solid red'; },
    f => { f.schema.children[0].props.style.alignSelf = 'center'; },
    f => { f.schema.children[1].props.style.margin = '8px 0 0 30px'; },
    f => { f.data.info[0].ddsOriginFrame.width = 19; },
    f => { f.data.info.push(structuredClone(f.data.info[0])); },
    f => { f.data.info.push({ id: 'selected-group', type: 'layer-group' }); },
    f => { f.data.info.find(n => n.id === 'selected-group').rotation = 1; },
    f => { f.data.info[0].font.content = 'different'; },
    f => { f.schema.children[4].props.style.background = 'url(https://assets.test/unproven.png)'; },
    f => { f.schema.children[4].children[0].layerId = 'foreign'; },
    f => { f.schema.children[4].children[0].condition = 'item.active'; },
    f => { f.schema.children[4].children = {}; }
  ]) {
    const f = fixture(); change(f);
    const node = render(f);
    assert.ok(node.children.every(c => c.style.width === undefined || c.style.width === 21), change.toString());
  }
});

test('text-only rows and missing source data never receive inferred fixed widths', () => {
  const f = fixture();
  f.schema.children.splice(4, 1);
  assert.ok(render(f).children.every(c => c.style.width === undefined));
  const plain = fixture();
  assert.ok(buildTreeData(plain.schema)[0].children.every(c => c.style.width === undefined));
});
