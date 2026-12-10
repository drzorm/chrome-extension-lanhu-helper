const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const frame = (x, y, width, height) => ({ x, y, width, height });
const bounds = (f) => ({ left: f.x, top: f.y, width: f.width, height: f.height });
const solid = (id, f, color = [255, 255, 255]) => ({ id, type: 'shape', ddsType: 'rectangle',
  layerOriginFrame: f, ddsOriginFrame: f, radius: [0],
  fills: [{ type: 'color', color: { r: color[0], g: color[1], b: color[2], a: 1 } }], layers: [] });
const render = (schema, layers) => buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

test('source rectangle flips reorder only its background corners, not the text', () => {
  for (const [horizontal, vertical, expected] of [[true, false, '0px 3px 0px 7px'],
    [false, true, '0px 7px 0px 3px'], [true, true, '7px 0px 3px 0px']]) {
    const layer = { ...solid('tag', frame(302, 637, 48, 15), [255, 178, 0]),
      radius: [3, 0, 7, 0], isFlippedHorizontal: horizontal, isFlippedVertical: vertical };
    const schema = { type: 'lanhublock', layerId: 'tag', rowDims: bounds(layer.layerOriginFrame),
      props: { style: { backgroundColor: 'rgba(255,178,0,1.000000)', borderRadius: '3px 0px 7px 0px', padding: '2px 7px 1px 7px' } },
      children: [{ type: 'lanhutext', value: '+20分' }] };
    const before = JSON.stringify({ layer, schema });
    const node = render(schema, [layer]);
    assert.equal(node.style.borderRadius, expected);
    assert.equal(node.style.transform, undefined);
    assert.equal(node.children[0].text, '+20分');
    assert.equal(JSON.stringify({ layer, schema }), before);
    for (const mutate of [l => { l.rotation = 10; }, l => { l.fills[0].type = 'gradient'; },
      l => { l.hasClippingMask = true; }, l => { l.shadow = [{ isEnabled: true }]; }]) {
      const changed = structuredClone(layer); mutate(changed);
      assert.equal(render(schema, [changed]).style.borderRadius, '3px 0px 7px 0px');
    }
    const changed = structuredClone(schema); changed.props.style.borderRadius = '2px';
    assert.equal(render(changed, [layer]).style.borderRadius, '2px');
    assert.equal(render(schema, [layer, structuredClone(layer)]).style.borderRadius, '3px 0px 7px 0px');
  }
});

const loopCards = () => ({ type: 'lanhublock', loopType: true, loopData: [{ bg: '#def' }, { bg: '#fed' }],
  props: { style: { display: 'flex', flexDirection: 'column' } }, children: [{ type: 'lanhublock',
    rowDims: { left: 48, top: 369, width: 1352, height: 162 },
    props: { style: { width: 1352, height: 162, display: 'flex', flexDirection: 'column', border: '1px solid #eee' } },
    children: [{ type: 'lanhublock', rowDims: { left: 49, top: 370, width: 1350, height: 38 },
      props: { style: { width: 1350, height: 38, margin: '1px 0 0 1px' }, styleObj: { background: 'item.bg' } } }] }] });

test('static loop-local card geometry removes duplicated border spacing for each instance', () => {
  const schema = loopCards();
  const before = JSON.stringify(schema);
  const node = render(schema, []);
  for (const card of node.children) {
    assert.equal(card.children[0].style.marginTop, 0);
    assert.equal(card.children[0].style.marginLeft, 0);
    assert.equal(card.children[0].style.height, 38);
  }
  assert.equal(JSON.stringify(schema), before);
  const conditional = loopCards();
  conditional.children[0].children.push({ type: 'lanhublock', condition: 'this.item.slot === 1',
    props: { style: { marginTop: 12 } } });
  assert.equal(render(conditional, []).children[0].children[0].style.marginTop, 0);
  schema.children[0].children[0].props.styleObj.marginTop = 'item.top';
  assert.equal(render(schema, []).children[0].children[0].style.marginLeft, undefined);
});

const dividerFixture = () => {
  const f = frame(16, 458, 343, 138.5);
  const plate = { ...solid('plate', f), parentID: 'group' };
  const line = { ...solid('line', frame(28, 546, 319, 0.5), [216, 216, 216]), parentID: 'group' };
  const title = { id: 'title', parentID: 'group', type: 'text', layerOriginFrame: frame(28, 510, 176, 24) };
  const footer = { id: 'footer', parentID: 'group', type: 'text', layerOriginFrame: frame(28, 558, 59, 22) };
  const group = { id: 'group', type: 'layer-group', layerOriginFrame: f, layers: [] };
  const schema = { type: 'lanhublock', layerId: 'plate', rowDims: { left: 16, top: 458, width: 343, height: 138 },
    props: { style: { width: 343, backgroundColor: 'rgba(255,255,255,1)', display: 'flex', flexDirection: 'column' } },
    children: [title, footer].map(l => ({ type: 'lanhutext', layerId: l.id, rowDims: bounds(l.layerOriginFrame), value: l.id })) };
  return { schema, layers: [group, plate, title, line, footer] };
};

test('omitted same-group hairlines return as non-layout decorations without invented IDs', () => {
  const f = dividerFixture(); const before = JSON.stringify(f);
  const node = render(f.schema, f.layers);
  assert.equal(node.style.position, 'relative');
  const decoration = node.children.find(n => n.style.position === 'absolute');
  assert.ok(decoration);
  assert.equal(decoration.id, '');
  assert.equal(decoration.layerId, undefined);
  assert.equal(decoration.style.left, 12);
  assert.equal(decoration.style.top, 88);
  assert.equal(decoration.style.width, 319);
  assert.equal(decoration.style.height, 0.5);
  assert.equal(decoration.style.background,
    'linear-gradient(180deg, rgba(216,216,216,1) 0.5px, transparent 0.5px)');
  // Background box rasterization can snap subpixel heights to a whole CSS pixel.
  // The explicit paint stop must still preserve the source half-pixel thickness.
  assert.deepEqual(node.children.filter(n => n.type === 'text').map(n => n.text), ['title', 'footer']);
  assert.equal(JSON.stringify(f), before);
});

test('omitted divider recovery rejects uncertain ownership, paint, layout and already represented layers', () => {
  for (const mutate of [
    f => { f.layers[3].rotation = 1; },
    f => { f.layers[3].isVisible = false; },
    f => { f.layers[3].hasClippingMask = true; },
    f => { f.layers[3].shadow = [{ isEnabled: true }]; },
    f => { f.layers[0].opacity = 50; },
    f => { f.layers[0].layers = {}; },
    f => { f.layers[3].isFlippedHorizontal = true; },
    f => { f.layers.push(structuredClone(f.layers[3])); },
    f => { f.schema.children[0].layerId = 'unknown'; },
    f => { f.schema.children[0].props = { styleObj: { color: 'item.color' } }; },
    f => { f.schema.loopType = true; },
    f => { f.schema.props.style.transform = 'translateX(1px)'; },
    f => { f.schema.props.style.width = 344; },
    f => { f.schema.children.push({ type: 'lanhublock', layerId: 'line', rowDims: bounds(f.layers[3].layerOriginFrame) }); }
  ]) {
    const f = dividerFixture(); mutate(f);
    assert.ok(render(f.schema, f.layers).children.every(n => n.style.position !== 'absolute'), mutate.toString());
  }
});
