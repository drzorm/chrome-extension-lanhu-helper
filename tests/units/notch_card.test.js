const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

// A map info card exports as one bitmap: an inside-stroked rectangle path plus a 45° square
// under its bottom edge. The slice stretches that pointer with the content, so a proven
// shape becomes CSS. These fixtures mirror the two cards of the 电气焊大屏 design.
const CARD_URL = 'https://example.test/notch-card.png';
const STROKE = 'rgba(99,160,173,1)';
const FILL = 'rgba(0,0,0,0.75)';

const anchor = (x, y) => ({ anchor: { x, y }, forward: { x, y }, backward: { x, y } });
const octagon = (left, top, width, height, chamfer = 2) => [
  [left + chamfer, top], [left + width - chamfer, top], [left + width, top + chamfer],
  [left + width, top + height - chamfer], [left + width - chamfer, top + height],
  [left + chamfer, top + height], [left, top + height - chamfer], [left, top + chamfer]
].map(([x, y]) => anchor(x, y));
// Square rotated 45°: its centre sits just above the bottom edge, so half of it points down.
const pointer = (centreX, centreY, half = 9.9) => [
  anchor(centreX - half, centreY), anchor(centreX, centreY - half),
  anchor(centreX + half, centreY), anchor(centreX, centreY + half)
];

const cardLayer = (overrides = {}) => ({
  id: 6450, type: 'shapeLayer',
  blendOptions: { fillOpacity: { value: 75, units: 'percentUnit' } },
  fill: { class: 'solidColorLayer', color: { red: 0, green: 0, blue: 0 } },
  strokeStyle: {
    strokeEnabled: true, fillEnabled: true, strokeStyleLineWidth: 1,
    strokeStyleLineAlignment: 'strokeStyleAlignInside', strokeStyleBlendMode: 'normal',
    strokeStyleOpacity: { value: 100, units: 'percentUnit' },
    strokeStyleContent: { color: { red: 99.0024, green: 159.998, blue: 173.001 } }
  },
  path: { pathComponents: [
    { shapeOperation: 'add', subpathListKey: [{ closedSubpath: true, points: octagon(654, 417, 240, 102) }] },
    { shapeOperation: 'add', subpathListKey: [{ closedSubpath: true, points: pointer(774, 518.18) }] }
  ] },
  ddsImages: { orgUrl: CARD_URL, base: 'Web @1x' },
  ...overrides
});

const cardSchema = (style = {}, overrides = {}) => ({
  type: 'lanhublock', layerId: 6450,
  rowDims: { left: 654, top: 417, width: 240, height: 111 },
  props: { style: { width: 240, height: 111, display: 'flex', flexDirection: 'column',
    background: `url(${CARD_URL}) 0px 0px no-repeat`, backgroundSize: '240px 112px', ...style } },
  children: [{ type: 'lanhutext', data: { value: '可燃物告警' },
    rowDims: { left: 663, top: 426, width: 80, height: 17 },
    props: { style: { margin: '9px 0 0 9px', fontSize: 16, fontFamily: 'MicrosoftYaHei' } } }],
  ...overrides
});

const render = (schema, layers) => buildTreeData(schema, null,
  { layerDataIndex: buildLayerDataIndex({ info: layers }) })[0];

const SILHOUETTE = 'polygon(0 0, 100% 0, 100% calc(100% - 9px), calc(50% + 9px) calc(100% - 9px), '
  + '50% 100%, calc(50% - 9px) calc(100% - 9px), 0 calc(100% - 9px))';

test('a proven stroked card with a centre pointer is painted as CSS instead of its slice', () => {
  const layer = cardLayer();
  const schema = cardSchema();
  const before = JSON.stringify({ layer, schema });
  const node = render(schema, [layer]);
  assert.equal(node.type, 'block');
  assert.equal(node.style.width, 240);
  assert.equal(node.style.height, 111);
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.backgroundColor, FILL);
  assert.equal(node.style.clipPath, SILHOUETTE);
  // Three inset shadows paint the ring; the bottom edge is its own gapped line.
  assert.equal(node.style.boxShadow,
    `inset 0 1px 0 0 ${STROKE}, inset 1px 0 0 0 ${STROKE}, inset -1px 0 0 0 ${STROKE}`);
  assert.equal(node.style.backgroundImage, `linear-gradient(to right, ${STROKE} 0 calc(50% - 9px), `
    + `transparent calc(50% - 9px) calc(50% + 9px), ${STROKE} calc(50% + 9px) 100%)`);
  assert.equal(node.style.backgroundSize, '100% 1px');
  assert.equal(node.style.backgroundPosition, 'left calc(100% - 9px)');
  assert.equal(node.style.backgroundRepeat, 'no-repeat');
  assert.equal(node.style.background, undefined);
  assert.equal(node.style.boxSizing, 'border-box');
  // No layout value changes: the pointer is an absolute decoration outside the flow.
  assert.equal(node.children[0].className, 'background-decoration_1');
  const tail = node.children[0].style;
  assert.equal(tail.position, 'absolute');
  assert.equal(tail.left, '50%');
  assert.equal(tail.bottom, 9);
  assert.equal(tail.width, 12.727922);
  assert.equal(tail.height, 12.727922);
  assert.equal(tail.transform, 'translate(-50%, 50%) rotate(45deg)');
  assert.equal(tail.clipPath, 'polygon(100% 0, 100% 100%, 0 100%)');
  assert.equal(tail.borderRight, `1px solid ${STROKE}`);
  assert.equal(tail.borderBottom, `1px solid ${STROKE}`);
  assert.equal(tail.pointerEvents, 'none');
  assert.equal(node.children[1].text, '可燃物告警');
  assert.equal(node.children[1].style.margin, '9px 0 0 9px');
  assert.equal(JSON.stringify({ layer, schema }), before);
  // PS repeats the layer through aliases; an identical copy republishes the same proof.
  assert.equal(render(schema, [layer, structuredClone(layer)]).style.clipPath, SILHOUETTE);
});

test('an unproven pointer or stroke keeps the fixed-size slice', () => {
  const kept = (layer, schema = cardSchema()) => {
    const node = render(schema, [layer]);
    assert.equal(node.style.clipPath, undefined);
    assert.equal(node.style.background, schema.props.style.background);
  };
  const mutate = (change) => { const layer = structuredClone(cardLayer()); change(layer); return layer; };
  // The pointer must be a centred 45° square that actually protrudes below the body.
  kept(mutate((l) => { l.path.pathComponents[1].subpathListKey[0].points = pointer(770, 518.18); }));
  kept(mutate((l) => { l.path.pathComponents[1].subpathListKey[0].points = pointer(774, 510); }));
  kept(mutate((l) => { l.path.pathComponents[1].subpathListKey[0].points = pointer(774, 518.18, 6); }));
  kept(mutate((l) => { l.path.pathComponents[1].subpathListKey[0].closedSubpath = false; }));
  kept(mutate((l) => { l.path.pathComponents.pop(); }));
  kept(mutate((l) => { l.path.pathComponents[1].shapeOperation = 'subtract'; }));
  // The body must stay an axis-aligned octagon with straight or 45° sides.
  kept(mutate((l) => { l.path.pathComponents[0].subpathListKey[0].points.pop(); }));
  // Incomplete or unproven paint.
  kept(mutate((l) => { l.strokeStyle.strokeStyleLineAlignment = 'strokeStyleAlignCenter'; }));
  kept(mutate((l) => { l.strokeStyle.strokeEnabled = false; }));
  kept(mutate((l) => { l.strokeStyle.strokeStyleLineWidth = 0; }));
  kept(mutate((l) => { l.fill.class = 'gradientFill'; }));
  kept(mutate((l) => { l.layerEffects = { outerGlow: { enabled: true } }; }));
  kept(mutate((l) => { l.blur = { isEnabled: true }; }));
  kept(mutate((l) => { l.ddsImages = undefined; }));
  // Conflicting duplicates of one layer id reject the proof.
  const conflicting = mutate((l) => {
    l.path.pathComponents[1].subpathListKey[0].points = pointer(774, 516);
  });
  assert.equal(render(cardSchema(), [cardLayer()]).style.clipPath, SILHOUETTE);
  assert.equal(render(cardSchema(), [cardLayer(), conflicting]).style.clipPath, undefined);
  // The schema node must be the same box and carry no independent paint of its own.
  kept(cardLayer(), cardSchema({ width: 241 }));
  kept(cardLayer(), cardSchema({ height: 120 }));
  kept(cardLayer(), cardSchema({ backgroundColor: 'rgba(0,0,0,0.2)' }));
  kept(cardLayer(), cardSchema({ border: '1px solid rgba(1,2,3,1)' }));
  kept(cardLayer(), cardSchema({ boxShadow: '0 0 4px rgba(0,0,0,1)' }));
  kept(cardLayer(), cardSchema({ overflow: 'hidden' }));
  kept(cardLayer(), cardSchema({ background: 'url(https://example.test/other.png) 0px 0px no-repeat' }));
  // Another node type or a different layer keeps the generated paint.
  kept(cardLayer(), cardSchema({}, { type: 'lanhuimage' }));
  const other = structuredClone(cardLayer());
  other.id = 7200;
  kept(other);
});