const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('../fixtures/ps-inner-glow-svg.json');
const { compilePsInnerGlowSvg } = require('../../src/core/source/ps/inner-glow-svg.mts');
const { resolveInnerGlowSvg } = require('../../src/core/conversion/rules/paint/inner-glow-svg.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const clone = (value) => structuredClone(value);
const layer = () => fixture.info[0];
const fact = () => compilePsInnerGlowSvg(layer());
const svgFrom = (background) => {
  const match = /data:image\/svg\+xml,([^"]+)/.exec(background);
  assert.ok(match, 'expected an inline svg data URI');
  return decodeURIComponent(match[1]);
};
const style = () => clone(fixture.schema.children[0].style);
const node = () => ({
  type: 'lanhublock',
  layerId: 'ps-glow-card',
  props: { style: clone(fixture.schema.children[0].props.style) },
  style: clone(fixture.schema.children[0].style),
});
const index = () => ({ 'innerGlowSvg:ps-glow-card': fact() });

test('a proven PS shape with innerGlow becomes a path plus filter SVG background', () => {
  const source = layer();
  const before = JSON.stringify(source);
  const proof = compilePsInnerGlowSvg(source);
  assert.equal(proof.image, 'https://assets.test/ps-glow-card.png');
  assert.equal(proof.width, 200);
  assert.equal(proof.height, 120);
  assert.deepEqual(proof.frame, { x: 50, y: 60, width: 200, height: 120 });
  assert.deepEqual(proof.exportFrame, { x: 45, y: 55, width: 210, height: 130 });
  assert.match(proof.background, /^url\("data:image\/svg\+xml,/);
  assert.match(proof.background, /\) 0 0 \/ 100% 100% no-repeat$/);
  const svg = svgFrom(proof.background);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120"'));
  assert.match(svg, /<filter id="innerGlow" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">/);
  assert.match(svg, /<feGaussianBlur in="SourceAlpha" stdDeviation="3\.4" result="blur"\/>/);
  assert.match(svg, /<feFuncA type="linear" slope="-2" intercept="2"\/>/);
  assert.match(svg, /<feComposite in="fade" in2="SourceAlpha" operator="in" result="mask"\/>/);
  assert.match(svg, /<feFlood flood-color="rgb\(11,183,224\)" result="color"\/>/);
  assert.match(svg, /<feMerge><feMergeNode in="SourceGraphic"\/><feMergeNode in="glow"\/><\/feMerge>/);
  // The source path has a slight top-edge slope and one cubic chamfer segment.
  assert.match(
    svg,
    /<path d="M 200 0\.008 L 20\.5 0\.5 C 12\.689 8\.317 7\.812 12\.207 0 20\.023 L 0 120 L 200 120 L 200 0\.008 Z" fill="rgb\(0,21,26\)" filter="url\(#innerGlow\)"\/>/
  );
  assert.equal(JSON.stringify(source), before);
});

test('inner glow filter bakes source opacity and maps blur through the declared SVG approximation', () => {
  const source = clone(layer());
  source.layerEffects.innerGlow.opacity.value = 50;
  source.layerEffects.innerGlow.blur = 4;
  const proof = compilePsInnerGlowSvg(source);
  const svg = svgFrom(proof.background);
  assert.match(svg, /<feGaussianBlur in="SourceAlpha" stdDeviation="1\.7"/);
  assert.match(svg, /<feFlood flood-color="rgb\(11,183,224\)" flood-opacity="0\.5" result="color"\/>/);
});

test('the glowing shape node keeps its box and children while the bitmap background is replaced', () => {
  const data = clone(fixture);
  const schema = clone(fixture.schema);
  schema.children[0].children = [
    {
      type: 'lanhutext',
      rowDims: { left: 62, top: 72, width: 80, height: 20 },
      style: { width: 80, height: 20, fontSize: 16 },
      props: { style: { width: 80, height: 20, fontSize: 16 } },
      data: { value: '内容' },
    },
  ];
  const before = JSON.stringify({ data, schema });
  const tree = buildTreeData(schema, normalizeImageData(data), {
    layerDataIndex: buildLayerDataIndex(data),
  });
  const card = tree[0].children[0];
  assert.equal(card.type, 'block');
  assert.equal(card.style.width, 200);
  assert.equal(card.style.height, 120);
  assert.equal(card.style.backgroundSize, undefined);
  assert.equal(card.style.backgroundPosition, undefined);
  assert.equal(card.style.backgroundRepeat, undefined);
  assert.match(card.style.background, /^url\("data:image\/svg\+xml,/);
  assert.ok(String(card.style.background).includes('stdDeviation%3D%223.4%22'));
  assert.equal(card.convertedFrom.sourceImage, 'https://assets.test/ps-glow-card.png');
  assert.equal(card.children[0].text, '内容');
  assert.equal(JSON.stringify({ data, schema }), before);
  const plain = buildTreeData(clone(fixture.schema), normalizeImageData(data), { layerDataIndex: null });
  assert.equal(
    plain[0].children[0].style.background,
    'url(https://assets.test/ps-glow-card.png) -5px -5px no-repeat'
  );
  assert.equal(plain[0].children[0].style.backgroundSize, '210px 130px');
});

test('inner glow SVG source gates reject unsupported shapes, effects and geometry', () => {
  const kept = (change) => {
    const source = clone(layer());
    change(source);
    assert.equal(compilePsInnerGlowSvg(source), null, String(change));
  };
  kept((l) => { l.type = 'layerSection'; });
  kept((l) => { l.visible = false; });
  kept((l) => { l.clipped = true; });
  kept((l) => { l.rotation = 3; });
  kept((l) => { l.isFlippedVertical = true; });
  kept((l) => { l.opacity = 99; });
  kept((l) => { l.blendMode = 1; });
  kept((l) => { l.blendOptions = { fillOpacity: { value: 0, units: 'percentUnit' } }; });
  kept((l) => { l.blur = { isEnabled: true }; });
  kept((l) => { l.layers = [{ id: 'child' }]; });
  kept((l) => { l.fill.class = 'gradientLayer'; });
  kept((l) => { l.fill.color.red = 300; });
  kept((l) => { l.strokeStyle.strokeEnabled = true; });
  kept((l) => { l.strokeStyle.fillEnabled = false; });
  kept((l) => { l.strokeStyle.unknownStrokeField = 1; });
  kept((l) => { l.strokeStyle.strokeStyleContent = { type: 'linear' }; });
  kept((l) => { l.layerEffects.dropShadow = { enabled: true }; });
  kept((l) => { l.layerEffects.masterFXSwitch = false; });
  kept((l) => { l.layerEffects.innerGlow.enabled = false; });
  kept((l) => { l.layerEffects.innerGlow.present = false; });
  kept((l) => { l.layerEffects.innerGlow.mode = 'screen'; });
  kept((l) => { l.layerEffects.innerGlow.glowTechnique = 'precise'; });
  kept((l) => { l.layerEffects.innerGlow.innerGlowSource = 'centerGlow'; });
  kept((l) => { l.layerEffects.innerGlow.noise.value = 1; });
  kept((l) => { l.layerEffects.innerGlow.shadingNoise.value = 1; });
  kept((l) => { l.layerEffects.innerGlow.inputRange.value = 40; });
  kept((l) => { l.layerEffects.innerGlow.opacity.value = 101; });
  kept((l) => { l.layerEffects.innerGlow.opacity.units = 'percent'; });
  kept((l) => { l.layerEffects.innerGlow.blur = -1; });
  kept((l) => { l.layerEffects.innerGlow.chokeMatte = 1; });
  kept((l) => { l.layerEffects.innerGlow.chokeMatte = undefined; });
  kept((l) => { l.layerEffects.innerGlow.color.blue = -1; });
  kept((l) => { l.hasExportDDSImage = false; });
  kept((l) => { l.ddsImages = { orgUrl: 'http://assets.test/card.png', base: 'Web @1x' }; });
  kept((l) => { l.ddsImages = { orgUrl: 'https://assets.test/card.png', base: 'Web @2x' }; });
  kept((l) => { l.left = 51; });
  kept((l) => { l.width = 201; });
  kept((l) => { l._orgBounds = undefined; });
  kept((l) => { l.realFrame = { left: 51, top: 55, width: 210, height: 130 }; });
  kept((l) => { l.realFrame.width = 190; });
  kept((l) => { l.path.pathComponents.push({ shapeOperation: 'add', subpathListKey: [] }); });
  kept((l) => { l.path.pathComponents[0].shapeOperation = 'subtract'; });
  kept((l) => { l.path.pathComponents[0].subpathListKey[0].closedSubpath = false; });
  kept((l) => { l.path.pathComponents[0].subpathListKey[0].points = []; });
  kept((l) => { l.path.pathComponents[0].subpathListKey[0].points[1].forward = { x: 1, y: 2 }; });
  kept((l) => { l.path.pathComponents[0].subpathListKey[0].points[0].anchor.x = 500; });
  kept((l) => { l.path.pathComponents[0].subpathListKey[0].points = [
    { anchor: { x: 50, y: 60 } }, { anchor: { x: 250, y: 60 } }, { anchor: { x: 150, y: 60 } },
  ]; });
});

test('inner glow SVG aliases keep identical proofs and reject conflicting copies', () => {
  const data = { info: [clone(layer())] };
  assert.match(
    buildTreeData(clone(fixture.schema), normalizeImageData(data), { layerDataIndex: buildLayerDataIndex(data) })[0]
      .children[0].style.background,
    /^url\("data:image\/svg\+xml,/
  );
  const identical = { info: [clone(layer()), clone(layer())] };
  assert.match(
    buildTreeData(clone(fixture.schema), normalizeImageData(identical), {
      layerDataIndex: buildLayerDataIndex(identical),
    })[0].children[0].style.background,
    /^url\("data:image\/svg\+xml,/
  );
  const conflicting = clone(layer());
  conflicting.path.pathComponents[0].subpathListKey[0].points[0].anchor.y = 60.5;
  const dataConflict = { info: [clone(layer()), conflicting] };
  const plain = buildTreeData(clone(fixture.schema), normalizeImageData(dataConflict), {
    layerDataIndex: buildLayerDataIndex(dataConflict),
  })[0].children[0];
  assert.equal(plain.style.background, 'url(https://assets.test/ps-glow-card.png) -5px -5px no-repeat');
  assert.equal(plain.style.backgroundSize, '210px 130px');
});

test('inner glow SVG consumer proves background coverage and equivalent positions or sizes', () => {
  const base = () => ({ node: node(), style: style(), index: index() });
  const resolved = resolveInnerGlowSvg(base().node, base().index, base().style, 'background');
  assert.deepEqual(resolved, { background: fact().background });
  // Intrinsic export size needs no explicit background-size.
  const noSize = base();
  delete noSize.style.backgroundSize;
  assert.deepEqual(resolveInnerGlowSvg(noSize.node, noSize.index, noSize.style, 'background'), {
    background: fact().background,
  });
  const autoSize = base();
  autoSize.style.backgroundSize = 'auto';
  assert.deepEqual(resolveInnerGlowSvg(autoSize.node, autoSize.index, autoSize.style, 'background'), {
    background: fact().background,
  });
  // 50% 50% of the 10px overflow equals the source -5px -5px placement.
  const percentPosition = base();
  percentPosition.style.background = 'url(https://assets.test/ps-glow-card.png) no-repeat';
  percentPosition.style.backgroundPosition = '50% 50%';
  assert.deepEqual(resolveInnerGlowSvg(percentPosition.node, percentPosition.index, percentPosition.style, 'background'), {
    background: fact().background,
  });
  const shorthandFull = base();
  shorthandFull.style.background = 'url(https://assets.test/ps-glow-card.png) 50% 50% / 210px 130px no-repeat';
  delete shorthandFull.style.backgroundSize;
  assert.deepEqual(resolveInnerGlowSvg(shorthandFull.node, shorthandFull.index, shorthandFull.style, 'background'), {
    background: fact().background,
  });
  const imageKey = base();
  imageKey.style.backgroundImage = 'url(https://assets.test/ps-glow-card.png)';
  delete imageKey.style.background;
  imageKey.style.backgroundPosition = '-5px -5px';
  imageKey.style.backgroundRepeat = 'no-repeat';
  assert.deepEqual(resolveInnerGlowSvg(imageKey.node, imageKey.index, imageKey.style, 'backgroundImage'), {
    background: fact().background,
  });
  // A non-padded export frame accepts a 100% 100% background.
  const unpadded = clone(layer());
  unpadded.realFrame = { left: 50, top: 60, width: 200, height: 120 };
  const unpaddedFact = compilePsInnerGlowSvg(unpadded);
  const unpaddedStyle = {
    width: 200,
    height: 120,
    background: 'url(https://assets.test/ps-glow-card.png) 100% no-repeat',
    backgroundSize: '100% 100%',
  };
  assert.deepEqual(
    resolveInnerGlowSvg(
      { type: 'lanhublock', layerId: 'ps-glow-card', props: {} },
      { 'innerGlowSvg:ps-glow-card': unpaddedFact },
      unpaddedStyle,
      'background'
    ),
    { background: unpaddedFact.background }
  );
});

test('inner glow SVG consumer rejects mismatched placement, paint and node context', () => {
  const base = () => ({ node: node(), style: style(), index: index() });
  const rejected = [
    (f) => { f.index = {}; },
    (f) => { f.node.layerId = 'other'; },
    (f) => { f.node.type = 'lanhuimage'; },
    (f) => { f.node.loopType = 'loop'; },
    (f) => { f.node.condition = 'x'; },
    (f) => { f.node.styleObj = { color: 'item.color' }; },
    (f) => { f.node.props.styleObj = { color: 'item.color' }; },
    (f) => { f.style.background = 'url(https://assets.test/other.png) -5px -5px no-repeat'; },
    (f) => { f.style.backgroundSize = '211px 130px'; },
    (f) => { f.style.backgroundSize = '100% 100%'; },
    (f) => { f.style.backgroundSize = 'auto 120px'; },
    (f) => { f.style.background = 'url(https://assets.test/ps-glow-card.png) -4px -5px no-repeat'; },
    (f) => { f.style.background = 'url(https://assets.test/ps-glow-card.png) 0 0 no-repeat'; },
    (f) => { f.style.background = 'url(https://assets.test/ps-glow-card.png) -5px -5px / 200px 120px no-repeat'; },
    (f) => { f.style.background = 'url(https://assets.test/ps-glow-card.png) -5px -5px no-repeat red'; },
    (f) => { f.style.backgroundColor = 'rgba(0,0,0,1)'; },
    (f) => { f.style.backgroundPosition = '0 0'; },
    (f) => { f.style.backgroundRepeat = 'space'; },
    (f) => { f.style.backgroundClip = 'content-box'; },
    (f) => { f.style.width = 201; },
    (f) => { f.style.height = 119; },
    (f) => { f.style.border = '1px solid rgba(0,0,0,1)'; },
    (f) => { f.style.borderRadius = '4px'; },
    (f) => { f.style.boxShadow = '0 0 1px rgba(0,0,0,1)'; },
    (f) => { f.style.transform = 'translateX(1px)'; },
    (f) => { f.style.filter = 'blur(1px)'; },
    (f) => { f.style.maskImage = 'url(#mask)'; },
    (f) => { f.style.clipPath = 'inset(0)'; },
    (f) => { f.style.outline = '1px solid rgba(0,0,0,1)'; },
    (f) => { f.style.opacity = 0.5; },
    (f) => { f.style.padding = '2px'; },
    (f) => { f.style.backgroundPosition = '-5px -5px'; f.style.background = 'url(https://assets.test/ps-glow-card.png) 0 0 no-repeat'; },
  ];
  for (const change of rejected) {
    const f = base();
    change(f);
    assert.equal(resolveInnerGlowSvg(f.node, f.index, f.style, 'background'), null, String(change));
  }
  const extraUrl = base();
  extraUrl.style.background = 'url(https://assets.test/ps-glow-card.png), url(https://assets.test/other.png) -5px -5px no-repeat';
  assert.equal(resolveInnerGlowSvg(extraUrl.node, extraUrl.index, extraUrl.style, 'background'), null);
  const neutral = base();
  neutral.style.opacity = 1;
  neutral.style.backgroundColor = 'transparent';
  assert.deepEqual(resolveInnerGlowSvg(neutral.node, neutral.index, neutral.style, 'background'), {
    background: fact().background,
  });
});
