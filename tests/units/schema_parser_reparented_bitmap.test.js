const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const url = 'https://example.test/bitmap.png';
const frame = { x: 20, y: 30, width: 160, height: 80 };
const fixture = () => {
  const layer = { id: 'bitmap', type: 'bitmap', parentID: 'source-card', layers: [],
    ddsOriginFrame: frame, ddsImage: { imageUrl: url, size: { width: 160, height: 80 } } };
  const schema = { type: 'lanhublock', props: { style: { position: 'relative', display: 'flex' } }, children: [
    { type: 'lanhuimage', style: { zIndex: 236 }, props: { src: 'https://example.test/plate.png',
      style: { width: 160, height: 80 } } },
    { type: 'lanhublock', layerId: 'bitmap', style: { zIndex: 223 }, rowDims: { left: 20, top: 30, width: 160, height: 80 },
      props: { style: { position: 'absolute', left: 20, top: 30, width: 160, height: 80,
        background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%', display: 'flex' } }, children: [
        { type: 'lanhublock', props: { style: { display: 'flex' } }, children: [
          { type: 'lanhutext', layerId: 'independent-label', style: { zIndex: 301 },
            data: { value: '组织建设' }, props: { style: { width: 64, height: 22 } } }
        ] }
      ] }
  ] };
  return { layer, schema };
};
const parse = ({ layer, schema, extra = [] }) => {
  const data = { info: [layer, ...extra] };
  return buildTreeData(schema, normalizeImageData(data), { layerDataIndex: buildLayerDataIndex(data) })[0].children[1];
};

test('reparented leaf bitmap keeps its paint index without trapping independent higher content', () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const node = parse(input);
  assert.equal(node.style.zIndex, undefined);
  assert.equal(node.style.background, undefined);
  assert.equal(node.style.backgroundSize, undefined);
  assert.equal(node.style.position, 'absolute');
  assert.equal(node.style.left, 20);
  assert.equal(node.style.width, 160);
  assert.equal(node.children[0].style.zIndex, 223);
  assert.match(node.children[0].style.background, /bitmap\.png/);
  assert.deepEqual([node.children[0].style.left, node.children[0].style.top], [0, 0]);
  assert.equal(node.children[1].children[0].text, '组织建设');
  assert.equal(node.children[1].children[0].style.zIndex, 301);
  assert.equal(JSON.stringify(input), before);
});

test('reparented bitmap proof rejects source groups, ownership, duplicate identity and mismatched exports', () => {
  for (const change of [
    f => { f.layer.type = 'layer-group'; },
    f => { f.layer.layers = [{ id: 'source-child', type: 'text' }]; },
    f => { f.extra = [{ id: 'independent-label', type: 'text', parentID: 'bitmap' }]; },
    f => { f.extra = [{ ...f.layer }]; },
    f => { f.layer.ddsOriginFrame = { ...frame, width: 159 }; },
    f => { f.layer.ddsImage.imageUrl = 'https://example.test/other.png'; },
    f => { f.schema.children.push(structuredClone(f.schema.children[1])); }
  ]) {
    const input = fixture(); change(input);
    assert.equal(parse(input).children.length, 1);
  }
});

test('reparented bitmap proof preserves explicit indices, dynamic styles and isolation', () => {
  for (const patch of [
    { zIndex: 7 }, { opacity: 0.5 }, { transform: 'translateX(1px)' }, { isolation: 'isolate' },
    { overflow: 'hidden' }, { filter: 'blur(1px)' }, { backgroundColor: '#fff' },
    { border: '1px solid #fff' }, { borderRadius: '4px' }, { backgroundSize: 'cover' },
    { position: 'relative' }
  ]) {
    const input = fixture(); Object.assign(input.schema.children[1].props.style, patch);
    assert.equal(parse(input).style.zIndex, patch.zIndex ?? 223, JSON.stringify(patch));
  }
  for (const change of [
    n => { n.loopType = true; }, n => { n.condition = 'item.enabled'; },
    n => { n.styleObj = { color: '#fff' }; }, n => { n.props.styleObj = { color: '#fff' }; },
    n => { n.children[0].style = { zIndex: 200 }; },
    n => { n.children[0].props.style.opacity = 0.5; },
    n => { n.children[0].children[0].props.style.zIndex = 4; },
    n => { delete n.children[0].children[0].style.zIndex; },
    n => { n.children[0].children[0].data.value = 'item.label'; }
  ]) {
    const input = fixture(); change(input.schema.children[1]);
    assert.equal(parse(input)?.style.zIndex, 223);
  }
});

test('reparented bitmap matcher reads the bitmap slot and preserves exact slot failures', () => {
  const { separateReparentedBitmapPaint } = require('../../src/core/conversion/rules/paint/reparented-bitmap.mts');
  const { layer, schema } = fixture();
  const calls = [];
  const wrap = (value, path) => value && typeof value === 'object' && !(value instanceof Map)
    ? new Proxy(value, { get(target, key, receiver) {
      calls.push(`${path}.${String(key)}`);
      return wrap(Reflect.get(target, key, receiver), `${path}.${String(key)}`);
    } })
    : value;
  const node = schema.children[1];
  const style = { ...node.props.style, zIndex: 223 };
  const index = wrap(buildLayerDataIndex({ info: [layer] }), 'index');
  const result = separateReparentedBitmapPaint(wrap(node, 'node'), wrap(style, 'style'),
    { sourceSchema: wrap(schema, 'schema'), layerDataIndex: index });
  assert.ok(result);
  assert.ok(calls.includes('index.bitmapLeaf:bitmap'));
  assert.ok(calls.includes('style.position'));

  const failure = new Error('slot');
  const failing = new Proxy({}, { get(target, key) {
    if (String(key).startsWith('bitmapLeaf:')) throw failure;
    return target[key];
  } });
  let error;
  try { separateReparentedBitmapPaint(node, { ...node.props.style, zIndex: 223 }, { sourceSchema: schema, layerDataIndex: failing }); }
  catch (caught) { error = caught === failure ? 'exact' : caught.name; }
  assert.equal(error, 'exact');
});
