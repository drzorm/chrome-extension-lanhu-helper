const test = require('node:test');
const assert = require('node:assert/strict');
const { compileInnerGlow } = require('../../src/core/source/inner-glow.mts');
const { applyInnerGlow } = require('../../src/core/conversion/rules/layout/inner-glow.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const path = () => ({
  pathComponents: [{
    shapeOperation: 'add',
    subpathListKey: [{
      closedSubpath: true,
      points: [
        { anchor: { x: 290, y: 100 } },
        { anchor: { x: 210, y: 100 } },
        { anchor: { x: 200, y: 110 } },
        { anchor: { x: 200, y: 290 } },
        { anchor: { x: 210, y: 300 } },
        { anchor: { x: 290, y: 300 } },
        { anchor: { x: 300, y: 290 } },
        { anchor: { x: 300, y: 110 } },
        { anchor: { x: 290, y: 100 } },
      ],
    }],
  }],
});
const glow = () => ({
  enabled: true, present: true, mode: 'normal',
  color: { red: 1.00388, green: 87.0026, blue: 199.001 },
  opacity: { value: 100, units: 'percentUnit' },
  glowTechnique: 'softMatte', chokeMatte: 0, blur: 8,
  noise: { value: 0 }, shadingNoise: { value: 0 },
  inputRange: { value: 50 }, innerGlowSource: 'edgeGlow',
});
const layer = () => ({
  type: 'shapeLayer', visible: true,
  _orgBounds: { top: 100, left: 200, bottom: 300, right: 300 },
  path: path(), layerEffects: { innerGlow: glow() },
});
const fact = () => compileInnerGlow(layer());

test('PS inner glow compiles only a uniform rounded-rect edge glow with source values', () => {
  const before = JSON.stringify(layer());
  assert.deepEqual(fact(), {
    frame: { x: 200, y: 100, width: 100, height: 200 },
    color: 'rgba(1, 87, 199, 1)', blur: 8, choke: 0, radius: 10,
  });
  assert.equal(JSON.stringify(layer()), before);
});

test('PS inner glow rejects effects or paths a CSS inset shadow cannot represent', () => {
  const changes = [
    l => { l.layerEffects.innerGlow.enabled = false; },
    l => { l.layerEffects.innerGlow.present = false; },
    l => { l.layerEffects.innerGlow.mode = 'screen'; },
    l => { l.layerEffects.innerGlow.glowTechnique = 'precise'; },
    l => { l.layerEffects.innerGlow.innerGlowSource = 'centerGlow'; },
    l => { l.layerEffects.innerGlow.noise.value = 1; },
    l => { l.layerEffects.innerGlow.shadingNoise.value = 1; },
    l => { l.layerEffects.innerGlow.inputRange.value = 40; },
    l => { l.layerEffects.innerGlow.opacity.value = 101; },
    l => { l.layerEffects.innerGlow.opacity.units = 'percent'; },
    l => { l.layerEffects.innerGlow.blur = -1; },
    l => { l.layerEffects.innerGlow.chokeMatte = -1; },
    l => { l.layerEffects.innerGlow.color = undefined; },
    l => { l.visible = false; },
    l => { l.rotation = 3; },
    l => { l.isFlippedVertical = true; },
    l => { l.type = 'textLayer'; },
    l => { l._orgBounds = undefined; },
    l => { l.path.pathComponents.push({ shapeOperation: 'add', subpathListKey: [] }); },
    l => { l.path.pathComponents[0].subpathListKey[0].closedSubpath = false; },
    l => { l.path.pathComponents[0].subpathListKey[0].points[1].anchor.x = 215; },
    l => { l.path.pathComponents[0].subpathListKey[0].points = []; },
  ];
  for (const change of changes) {
    const l = layer(); change(l);
    assert.equal(compileInnerGlow(l), null, change.toString());
  }
});

test('inner glow consumer applies only to the exact source image frame without existing paint', () => {
  const node = {
    type: 'lanhuimage', layerId: 'map',
    rowDims: { left: 200, top: 100, width: 100, height: 200 },
    data: { value: 'https://assets.test/map.png' },
  };
  const index = { 'innerGlow:map': fact() };
  const style = { width: 100, height: 200, zIndex: 4 };
  assert.deepEqual(applyInnerGlow(node, index, style), {
    boxShadow: 'inset 0 0 8px 0px rgba(1, 87, 199, 1)',
    borderRadius: '10px',
  });
  assert.deepEqual(style, { width: 100, height: 200, zIndex: 4 });
});

test('a verified inner glow moves the image paint onto a block background so the inset shadow remains visible', () => {
  const sourceLayer = { ...layer(), id: 'map' };
  const image = {
    id: 'map-image', layerId: 'map', type: 'lanhuimage',
    rowDims: { left: 200, top: 100, width: 100, height: 200 },
    style: { zIndex: 1 },
    data: { value: 'https://assets.test/map.png' },
    props: { src: 'https://assets.test/map.png', style: { width: 100, height: 200 } },
  };
  const data = { info: [sourceLayer] };
  const schema = {
    type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'column' } },
    children: [image],
  };
  const node = buildTreeData(schema, normalizeImageData(data), {
    layerDataIndex: buildLayerDataIndex(data),
  })[0].children[0];
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.match(node.style.background, /https:\/\/assets\.test\/map\.png/);
  assert.equal(node.style.backgroundSize, '100% 100%');
  assert.equal(node.style.boxShadow, 'inset 0 0 8px 0px rgba(1, 87, 199, 1)');
  assert.equal(node.style.borderRadius, '10px');
});

test('inner glow block move keeps non-default object-fit/object-position as an image', () => {
  const sourceLayer = { ...layer(), id: 'map' };
  const image = {
    id: 'map-image', layerId: 'map', type: 'lanhuimage',
    rowDims: { left: 200, top: 100, width: 100, height: 200 },
    style: { zIndex: 1 },
    data: { value: 'https://assets.test/map.png' },
    props: { src: 'https://assets.test/map.png', style: { width: 100, height: 200, objectFit: 'contain', objectPosition: 'left top' } },
  };
  const data = { info: [sourceLayer] };
  const schema = {
    type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'column' } },
    children: [image],
  };
  const node = buildTreeData(schema, normalizeImageData(data), {
    layerDataIndex: buildLayerDataIndex(data),
  })[0].children[0];
  assert.equal(node.type, 'image');
  assert.equal(node.src, 'https://assets.test/map.png');
  assert.equal(node.style.boxShadow, 'inset 0 0 8px 0px rgba(1, 87, 199, 1)');
  assert.equal(node.style.borderRadius, '10px');
});

test('inner glow block move keeps a non-default object-position as an image', () => {
  const sourceLayer = { ...layer(), id: 'map' };
  const image = {
    id: 'map-image', layerId: 'map', type: 'lanhuimage',
    rowDims: { left: 200, top: 100, width: 100, height: 200 },
    style: { zIndex: 1 },
    data: { value: 'https://assets.test/map.png' },
    props: { src: 'https://assets.test/map.png', style: { width: 100, height: 200, objectPosition: 'left top' } },
  };
  const data = { info: [sourceLayer] };
  const schema = {
    type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'column' } },
    children: [image],
  };
  const node = buildTreeData(schema, normalizeImageData(data), {
    layerDataIndex: buildLayerDataIndex(data),
  })[0].children[0];
  assert.equal(node.type, 'image');
  assert.equal(node.src, 'https://assets.test/map.png');
  assert.equal(node.style.boxShadow, 'inset 0 0 8px 0px rgba(1, 87, 199, 1)');
  assert.equal(node.style.borderRadius, '10px');
});

test('inner glow consumer keeps unknown identity, geometry, paint and loops unchanged', () => {
  const base = () => ({
    node: {
      type: 'lanhuimage', layerId: 'map',
      rowDims: { left: 200, top: 100, width: 100, height: 200 },
      data: { value: 'https://assets.test/map.png' },
    },
    index: { 'innerGlow:map': fact() },
    style: { width: 100, height: 200 },
  });
  const changes = [
    f => { f.index = {}; },
    f => { f.node.layerId = 'other'; },
    f => { f.node.type = 'lanhublock'; },
    f => { f.node.rowDims.left = 202; },
    f => { f.node.rowDims.width = 98; },
    f => { f.style.width = 102; },
    f => { f.style.borderRadius = '4px'; },
    f => { f.style.boxShadow = 'none'; f.style.boxShadow = '0 0 1px red'; },
    f => { f.style.background = 'red'; },
    f => { f.style.filter = 'blur(1px)'; },
    f => { f.node.data.value = 'http://assets.test/map.png'; },
    f => { f.node.loopType = true; },
    f => { f.node.children = [{ type: 'lanhutext' }]; },
    f => { f.node.styleObj = { color: 'item.color' }; },
  ];
  for (const change of changes) {
    const f = base(); change(f);
    assert.equal(applyInnerGlow(f.node, f.index, f.style), null, change.toString());
  }
  const noRadius = base();
  noRadius.index['innerGlow:map'] = { ...fact(), radius: 0 };
  assert.deepEqual(applyInnerGlow(noRadius.node, noRadius.index, noRadius.style), {
    boxShadow: 'inset 0 0 8px 0px rgba(1, 87, 199, 1)',
  });
});