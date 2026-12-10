const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const identity = () => ({ xx: 1, xy: 0, yx: 0, yy: 1, tx: 0, ty: 0 });
const points = () => [[0, 0], [152, 0], [152, 85], [0, 85]].map(([x, y]) => ({ anchor: { x, y } }));

const layer = () => ({
  id: 42, type: 'shapeLayer', name: '矩形 2722', visible: true, layers: [],
  left: 45.2, top: 173.4, width: 152, height: 85,
  _orgBounds: { left: 45.2, top: 173.4, right: 197.2, bottom: 258.4 },
  fill: { class: 'gradientLayer', gradient: { type: 'linear', angle: { value: 90, units: 'angleUnit' } } },
  strokeStyle: { strokeStyleVersion: 2, strokeEnabled: true, fillEnabled: false, strokeStyleLineWidth: 1,
    strokeStyleLineAlignment: 'strokeStyleAlignInside',
    strokeStyleOpacity: { value: 100, units: 'percentUnit' },
    strokeStyleContent: { type: 'linear', angle: { value: 90, units: 'angleUnit' }, gradient: {
      type: 'linear', angle: { value: 90, units: 'angleUnit' },
      colors: [
        { color: { red: 1.00388, green: 211.997, blue: 253 }, type: 'userStop', location: 0, midpoint: 50 },
        { color: { red: 39.0033, green: 175.001, blue: 177.001 }, type: 'userStop', location: 4096, midpoint: 50 }
      ],
      transparency: [{ opacity: { value: 100, units: 'percentUnit' }, location: 0, midpoint: 50 },
        { opacity: { value: 100, units: 'percentUnit' }, location: 4096, midpoint: 50 }] } } },
  path: { pathComponents: [{ shapeOperation: 'add', origin: { type: 'rect' },
    subpathListKey: [{ closedSubpath: true, points: points() }] }] }
});

const fixture = () => {
  const card = layer();
  const board = { id: -777777, type: 'artboardSection', isPage: true, left: 0, top: 0, width: 1920, height: 1080,
    layers: [card] };
  const node = { type: 'lanhublock', layerId: 42, rowDims: { left: 45, top: 173, width: 152, height: 85 },
    props: { style: { width: 152, height: 85, border: '1px solid rgba(0,0,0,1)',
      display: 'flex', flexDirection: 'column', boxSizing: 'border-box' } }, children: [] };
  return { card, board, data: { board, info: [board] },
    schema: { type: 'lanhupage', layerId: -777777, children: [node] } };
};
const parse = (f) => buildTreeData(f.schema, null, { layerDataIndex: buildLayerDataIndex(f.data) })[0].children[0];

test('a stroke-only PS rectangle restores its gradient stroke as a border image', () => {
  const f = fixture(), before = JSON.stringify(f);
  const node = parse(f);
  assert.equal(node.style.border, '1px solid rgba(0,0,0,1)'); // spacing rules still see the width
  assert.equal(node.style.borderImage,
    'linear-gradient(0deg, rgba(1,212,253,1) 0%, rgba(39,175,177,1) 100%) 1');
  assert.equal(JSON.stringify(f), before);
});

test('gradient stroke recovery rejects unpainted, misaligned and non-rectangle sources', () => {
  const broken = [
    f => { f.card.strokeStyle.fillEnabled = true; },
    f => { f.card.strokeStyle.strokeEnabled = false; },
    f => { f.card.strokeStyle.strokeStyleLineAlignment = 'strokeStyleAlignCenter'; },
    f => { f.card.strokeStyle.strokeStyleLineAlignment = 'strokeStyleAlignOutside'; },
    f => { f.card.strokeStyle.strokeStyleLineWidth = 2; },
    f => { f.card.strokeStyle.strokeStyleOpacity = { value: 50, units: 'percentUnit' }; },
    f => { f.card.strokeStyle.strokeStyleContent.type = 'radial'; },
    f => { f.card.strokeStyle.strokeStyleContent.angle = { value: 90, units: 'percentUnit' }; },
    f => { f.card.strokeStyle.strokeStyleContent.gradient.colors.pop(); },
    f => { f.card.strokeStyle.strokeStyleContent.gradient.colors[0].color.green = 300; },
    f => { f.card.strokeStyle.strokeStyleContent.gradient.colors[0].location = 5120; },
    f => { f.card.strokeStyle.strokeStyleContent.gradient.transparency[0].opacity.value = 50; },
    f => { f.card.path.pathComponents[0].subpathListKey[0].points.push({ anchor: { x: 1, y: 1 } }); },
    f => { f.card.path.pathComponents[0].subpathListKey[0].closedSubpath = false; },
    f => { f.card.path.pathComponents.push({ shapeOperation: 'add' }); },
    f => { f.card.visible = false; },
    f => { f.card.layers = [{ id: 43, type: 'shapeLayer' }]; },
    f => { f.card.width = 151; },
    f => { const copy = structuredClone(f.card); copy.strokeStyle.strokeStyleContent.gradient.colors[1].color.red = 200;
      f.board.layers.push(copy); },
    f => { delete f.card.strokeStyle; }
  ];
  for (const change of broken) {
    const f = fixture();
    change(f);
    assert.equal(parse(f).style.borderImage, undefined, String(change));
  }
});

test('gradient stroke recovery leaves unrelated borders and explicit border images alone', () => {
  const cases = [
    f => { f.schema.children[0].props.style.border = '2px solid rgba(0,0,0,1)'; },
    f => { f.schema.children[0].props.style.border = '1px dashed rgba(148,253,249,1)'; },
    f => { f.schema.children[0].props.style.border = '1px solid transparent'; f.schema.children[0].props.style.borderImage = 'none'; },
    f => { f.schema.children[0].props.style.borderRadius = 4; },
    f => { f.schema.children[0].props.style.borderBottom = '1px solid rgb(1,2,3)'; },
    f => { delete f.schema.children[0].props.style.border; },
    f => { f.schema.children[0].props.style.width = 151; },
    f => { f.schema.children[0].type = 'lanhuimage'; }
  ];
  for (const change of cases) {
    const f = fixture();
    change(f);
    const style = parse(f).style;
    assert.notEqual(style.borderImage,
      'linear-gradient(0deg, rgba(1,212,253,1) 0%, rgba(39,175,177,1) 100%) 1', String(change));
  }
});

test('identical PS aliases of the same layer keep the proof instead of cancelling it', () => {
  const f = fixture();
  f.board.layers.push(structuredClone(f.card));
  assert.equal(parse(f).style.borderImage,
    'linear-gradient(0deg, rgba(1,212,253,1) 0%, rgba(39,175,177,1) 100%) 1');
});

test('gradient stroke recovery keeps working for repeated loop copies of the same layer', () => {
  const f = fixture();
  f.schema.children = [{ type: 'lanhublock', loop: [{ id: 1 }, { id: 2 }], props: { style: { display: 'flex' } },
    children: [f.schema.children[0]] }];
  const group = buildTreeData(f.schema, null, { layerDataIndex: buildLayerDataIndex(f.data) })[0].children[0];
  const restored = JSON.stringify(group).match(/borderImage/g) || [];
  assert.ok(restored.length >= 1);
});