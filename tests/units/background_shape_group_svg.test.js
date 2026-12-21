const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('../fixtures/ps-shape-group-svg.json');
const { compilePsShapeGroupSvg } = require('../../src/core/source/ps/shape-group-svg.mts');
const { resolveShapeGroupSvg } = require('../../src/core/conversion/rules/paint/source-decoration.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const clone = (value) => structuredClone(value);
const group = () => fixture.info[0];
const fact = () => compilePsShapeGroupSvg(group());
const svgFrom = (background) => {
  const match = /data:image\/svg\+xml,([^"]+)/.exec(background);
  assert.ok(match, 'expected an inline svg data URI');
  return decodeURIComponent(match[1]);
};
const node = () => ({
  type: 'lanhublock',
  layerId: 'ps-titlebar',
  props: { style: clone(fixture.schema.children[0].props.style) },
  style: clone(fixture.schema.children[0].style),
});
const style = () => clone(fixture.schema.children[0].props.style);
const index = () => ({ 'shapeGroupSvg:ps-titlebar': fact() });

test('a proven PS titlebar shape group becomes an inline SVG background with source paint order', () => {
  const g = group();
  const before = JSON.stringify(g);
  const proof = compilePsShapeGroupSvg(g);
  assert.equal(proof.image, 'https://assets.test/ps-titlebar.png');
  assert.equal(proof.width, 300);
  assert.equal(proof.height, 40);
  assert.match(proof.background, /^url\("data:image\/svg\+xml,/);
  assert.match(proof.background, /\) 0 0 \/ 100% 100% no-repeat$/);
  const svg = svgFrom(proof.background);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="40" viewBox="0 0 300 40"'));
  // Source layers are top→bottom; SVG paints the fill, then the inside stroke, then the bar.
  const body = svg.slice(svg.indexOf('</defs>'));
  const fill = body.indexOf('M 11.991 0.009 L 300 0.009 L 300 39.992 L 0 39.992 L 0 12.079 Z');
  const stroke = body.indexOf('M 12.079 0.009 L 300 0.009 L 300 39.992 L 0 39.992 L 0 12.061 Z');
  const bar = body.indexOf('M 30 10.012 L 36 10.012 L 36 33.012 L 30 33.012 Z');
  assert.ok(fill >= 0 && stroke > fill && bar > stroke, 'paint order must follow the source layer stack');
  // Fill gradient: 40% alpha at left to transparent at right, source RGB.
  assert.match(svg, /<linearGradient id="gradient0" gradientUnits="userSpaceOnUse" x1="0" y1="20.0005" x2="300" y2="20.0005">/);
  assert.match(
    svg,
    /<stop offset="0" stop-color="rgb\(14,199,239\)" stop-opacity="0\.4"\/><stop offset="1" stop-color="rgb\(14,199,239\)" stop-opacity="0"\/>/
  );
  // Inside 1px stroke becomes a clipped 2px centered stroke; same-path clip removes the outer half.
  assert.match(svg, /<clipPath id="clip0"><path d="M 12\.079 0\.009/);
  assert.match(
    svg,
    /fill="none" stroke="url\(#gradient1\)" stroke-width="2" stroke-linejoin="miter" stroke-linecap="butt" stroke-miterlimit="100" clip-path="url\(#clip0\)"/
  );
  // The vertical bar gradient clamps before its first stop (1268/4096) and spans its own box.
  assert.match(svg, /x1="33" y1="10\.012" x2="33" y2="33\.012"/);
  assert.match(svg, /<stop offset="0" stop-color="rgb\(11,183,224\)"\/><stop offset="0\.30957" stop-color="rgb\(11,183,224\)"\/>/);
  assert.match(svg, /<stop offset="1" stop-color="rgb\(214,243,250\)"\/>/);
  assert.equal(JSON.stringify(g), before);
});

test('the titlebar node keeps its box and children while the bitmap background is replaced', () => {
  const data = clone(fixture);
  const schema = clone(fixture.schema);
  schema.children[0].children = [
    {
      type: 'lanhutext',
      rowDims: { left: 142, top: 60, width: 60, height: 20 },
      style: { width: 60, height: 20, fontSize: 16 },
      props: { style: { width: 60, height: 20, fontSize: 16 } },
      data: { value: '标题' },
    },
  ];
  const before = JSON.stringify({ data, schema });
  const tree = buildTreeData(schema, normalizeImageData(data), {
    layerDataIndex: buildLayerDataIndex(data),
  });
  const titlebar = tree[0].children[0];
  assert.equal(titlebar.type, 'block');
  assert.equal(titlebar.style.width, 300);
  assert.equal(titlebar.style.height, 40);
  assert.equal(titlebar.style.backgroundSize, undefined);
  assert.equal(titlebar.style.backgroundImage, undefined);
  assert.match(titlebar.style.background, /^url\("data:image\/svg\+xml,/);
  assert.ok(String(titlebar.style.background).includes('M%2011.991%200.009'));
  assert.equal(titlebar.convertedFrom.sourceImage, 'https://assets.test/ps-titlebar.png');
  assert.equal(titlebar.children[0].text, '标题');
  assert.equal(JSON.stringify({ data, schema }), before);
  // Without the source index the bitmap background stays untouched.
  const plain = buildTreeData(clone(fixture.schema), normalizeImageData(data), { layerDataIndex: null });
  assert.equal(plain[0].children[0].style.background, 'url(https://assets.test/ps-titlebar.png) 100% no-repeat');
  assert.equal(plain[0].children[0].style.backgroundSize, '100% 100%');
});

test('shape group SVG gates reject incomplete source geometry, aliases and unsupported effects', () => {
  const kept = (change) => {
    const g = clone(group());
    change(g);
    assert.equal(compilePsShapeGroupSvg(g), null, String(change));
  };
  kept((g) => { g.type = 'shapeLayer'; });
  kept((g) => { g.visible = false; });
  kept((g) => { g.clipped = true; });
  kept((g) => { g.rotation = 3; });
  kept((g) => { g.isFlippedHorizontal = true; });
  kept((g) => { g.opacity = 99; });
  kept((g) => { g.blendMode = 1; });
  kept((g) => { g.blendOptions = { mode: 'multiply' }; });
  kept((g) => { g.layerEffects = { dropShadow: { enabled: true } }; });
  kept((g) => { g.fill = { class: 'solidColorLayer' }; });
  kept((g) => { g.strokeStyle = { strokeEnabled: false }; });
  kept((g) => { g.blur = { isEnabled: true }; });
  kept((g) => { g.hasExportDDSImage = false; });
  kept((g) => { g.ddsImages = { orgUrl: 'http://assets.test/titlebar.png', base: 'Web @1x' }; });
  kept((g) => { g.ddsImages = { orgUrl: 'https://assets.test/titlebar.png', base: 'Web @2x' }; });
  kept((g) => { g.realFrame = { left: 100, top: 50, width: 301, height: 40 }; });
  kept((g) => { g._orgBounds.right = 401; });
  kept((g) => { g.left = 101; });
  kept((g) => { g.layers = []; });
  kept((g) => { g.layers[1].type = 'textLayer'; });
  kept((g) => { g.layers[0].visible = false; });
  kept((g) => { g.layers[0].clipped = true; });
  kept((g) => { g.layers[0].rotation = 2; });
  kept((g) => { g.layers[0].blendOptions = { fillOpacity: { value: 50, units: 'percentUnit' } }; });
  kept((g) => { g.layers[0].blur = { isEnabled: true }; });
  kept((g) => { g.layers[0].strokeStyle.strokeEnabled = true; });
  kept((g) => { g.layers[0].fill.gradient.colors[0].location = -1; });
  kept((g) => { g.layers[0].fill.gradient.colors[0].color.red = 300; });
  kept((g) => { g.layers[0].fill.gradient.transparency[0].opacity.value = 101; });
  kept((g) => { g.layers[0].fill.gradient.transparency[0].location = 5000; });
  kept((g) => { g.layers[0].fill.angle.value = -45; });
  kept((g) => { g.layers[0].fill.reverse = true; });
  kept((g) => { g.layers[0].fill.align = false; });
  kept((g) => { g.layers[0].fill.scale.value = 50; });
  kept((g) => { g.layers[0].fill.offset.vertical.value = 10; });
  kept((g) => { g.layers[0].fill.gradient.colors[1].location = 1268; });
  kept((g) => { g.layers[0].fill.gradient.colors[0].midpoint = 40; });
  kept((g) => { g.layers[0].path.pathComponents.push({ shapeOperation: 'add', subpathListKey: [] }); });
  kept((g) => { g.layers[0].path.pathComponents[0].shapeOperation = 'subtract'; });
  kept((g) => { g.layers[0].path.pathComponents[0].subpathListKey[0].closedSubpath = false; });
  kept((g) => { g.layers[0].path.pathComponents[0].subpathListKey[0].points = []; });
  kept((g) => { g.layers[0].path.pathComponents[0].subpathListKey[0].points[0].forward = { x: 1, y: 2 }; });
  kept((g) => { g.layers[0].path.pathComponents[0].subpathListKey[0].points[0].anchor.x = 1; });
  kept((g) => { g.layers[0].path.pathComponents[0].subpathListKey[0].points = [
    { anchor: { x: 130, y: 60 } }, { anchor: { x: 136, y: 60 } }, { anchor: { x: 142, y: 60 } },
  ]; });
  // Background solid fill is hidden only by fillOpacity:0 with the gradientFill effect.
  kept((g) => { g.layers[2].blendOptions = undefined; });
  kept((g) => { g.layers[2].blendOptions.fillOpacity.value = 100; });
  kept((g) => { g.layers[2].layerEffects.gradientFill.enabled = false; });
  kept((g) => { g.layers[2].layerEffects.gradientFill.present = false; });
  kept((g) => { g.layers[2].layerEffects.gradientFill.mode = 'screen'; });
  kept((g) => { g.layers[2].layerEffects.gradientFill.opacity.value = 50; });
  kept((g) => { g.layers[2].layerEffects.dropShadow = { enabled: true }; });
  kept((g) => { g.layers[2].fill.class = 'gradientLayer'; });
  kept((g) => { g.layers[2].strokeStyle = { strokeEnabled: true, fillEnabled: false }; });
  // Stroke layer must be an inside linear gradient stroke with exact source fields.
  kept((g) => { g.layers[1].strokeStyle.fillEnabled = true; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleLineAlignment = 'strokeStyleAlignCenter'; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleLineAlignment = 'strokeStyleAlignOutside'; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleLineCapType = 'strokeStyleRoundCap'; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleLineJoinType = 'strokeStyleRoundJoin'; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleBlendMode = 'screen'; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleScaleLock = true; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleStrokeAdjust = true; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleOpacity.value = 50; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleLineDashSet = [4, 4]; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleLineDashOffset.value = 2; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleLineWidth = -1; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleMiterLimit = 0; });
  kept((g) => { g.layers[1].layerEffects.masterFXSwitch = true; });
  kept((g) => { g.layers[1].layerEffects.unknownEffect = { enabled: true }; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleContent.type = 'radial'; });
  kept((g) => { g.layers[1].strokeStyle.strokeStyleContent.gradient.transparency.push({ opacity: { value: 0, units: 'percentUnit' }, location: 0, midpoint: 50 }); });
});

test('shape group aliases keep identical proofs and reject conflicting copies', () => {
  const data = { info: [clone(group())] };
  assert.match(
    buildTreeData(clone(fixture.schema), normalizeImageData(data), { layerDataIndex: buildLayerDataIndex(data) })[0]
      .children[0].style.background,
    /^url\("data:image\/svg\+xml,/
  );
  const identical = { info: [clone(group()), clone(group())] };
  assert.match(
    buildTreeData(clone(fixture.schema), normalizeImageData(identical), {
      layerDataIndex: buildLayerDataIndex(identical),
    })[0].children[0].style.background,
    /^url\("data:image\/svg\+xml,/
  );
  const conflicting = clone(group());
  conflicting.layers[2].path.pathComponents[0].subpathListKey[0].points[0].anchor.x = 112.5;
  const dataConflict = { info: [clone(group()), conflicting] };
  const plain = buildTreeData(clone(fixture.schema), normalizeImageData(dataConflict), {
    layerDataIndex: buildLayerDataIndex(dataConflict),
  })[0].children[0];
  assert.equal(plain.style.background, 'url(https://assets.test/ps-titlebar.png) 100% no-repeat');
  assert.equal(plain.style.backgroundSize, '100% 100%');
});

test('shape group SVG consumer only replaces a matching node with no conflicting paint', () => {
  const base = () => ({ node: node(), style: style(), index: index() });
  const resolved = resolveShapeGroupSvg(base().node, base().index, base().style, 'background');
  assert.deepEqual(resolved, { background: fact().background });
  const imageKey = base();
  imageKey.style.backgroundImage = imageKey.style.background;
  delete imageKey.style.background;
  assert.deepEqual(resolveShapeGroupSvg(imageKey.node, imageKey.index, imageKey.style, 'backgroundImage'), {
    background: fact().background,
  });
  const noSize = base();
  delete noSize.style.backgroundSize;
  assert.deepEqual(resolveShapeGroupSvg(noSize.node, noSize.index, noSize.style, 'background'), {
    background: fact().background,
  });
  const rejected = [
    (f) => { f.index = {}; },
    (f) => { f.node.layerId = 'other'; },
    (f) => { f.node.type = 'lanhuimage'; },
    (f) => { f.node.loopType = 'loop'; },
    (f) => { f.node.condition = 'x'; },
    (f) => { f.node.styleObj = { color: 'item.color' }; },
    (f) => { f.node.props.styleObj = { color: 'item.color' }; },
    (f) => { f.style.background = 'url(https://assets.test/other.png) 100% no-repeat'; },
    (f) => { f.style.backgroundPosition = '0 0'; },
    (f) => { f.style.backgroundRepeat = 'no-repeat'; },
    (f) => { f.style.backgroundSize = '50% 50%'; },
    (f) => { f.style.width = 301; },
    (f) => { f.style.height = 39; },
    (f) => { f.style.backgroundColor = 'rgba(0,0,0,1)'; },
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
  ];
  for (const change of rejected) {
    const f = base();
    change(f);
    assert.equal(resolveShapeGroupSvg(f.node, f.index, f.style, 'background'), null, String(change));
  }
  const extraUrl = base();
  extraUrl.style.backgroundImage = 'url(https://assets.test/other.png)';
  assert.equal(resolveShapeGroupSvg(extraUrl.node, extraUrl.index, extraUrl.style, 'background'), null);
  const neutralOpacity = base();
  neutralOpacity.style.opacity = 1;
  neutralOpacity.style.backgroundColor = 'transparent';
  assert.deepEqual(resolveShapeGroupSvg(neutralOpacity.node, neutralOpacity.index, neutralOpacity.style, 'background'), {
    background: fact().background,
  });
});
