const test = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('../fixtures/ps-shape-layer-paint.json');
const { compilePsShapeLayerPaint } = require('../../src/core/source/ps/shape-group-svg.mts');
const { resolveShapeLayerPaint } = require('../../src/core/conversion/rules/paint/shape-layer-paint.mts');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const clone = (value) => structuredClone(value);
const fill = () => fixture.info[0];
const line = () => fixture.info[1];
const styleOf = () => clone(fixture.schema.children[0].style);
const resolvedOf = () => clone(fixture.schema.children[0].style);
const node = () => ({
  type: 'lanhublock',
  layerId: 'ps-fill',
  props: { style: clone(fixture.schema.children[0].props.style) },
  style: clone(fixture.schema.children[0].style),
});
const indexOf = () => ({
  'shapeLayerPaint:ps-fill': compilePsShapeLayerPaint(fill()),
  'shapeLayerPaint:ps-line': compilePsShapeLayerPaint(line()),
});
const svgFrom = (background) => {
  const match = /data:image\/svg\+xml,([^"]+)/.exec(background);
  assert.ok(match, 'expected an inline svg data URI');
  return decodeURIComponent(match[1]);
};

test('standalone PS fill layer compiles to a CSS gradient and exact polygon clip path', () => {
  const source = fill();
  const before = JSON.stringify(source);
  const fact = compilePsShapeLayerPaint(source);
  assert.deepEqual(fact, {
    kind: 'fillGradientCss',
    image: 'https://assets.test/ps-fill.png',
    width: 200,
    height: 40,
    background: 'linear-gradient(to right, rgba(14,199,239,0.4) 0%, rgba(14,199,239,0) 100%)',
    clipPath: 'polygon(10px 0.009px, 200px 0.009px, 200px 39.992px, 0px 39.992px, 0px 10.079px)',
    signature:
      'https://assets.test/ps-fill.png|linear-gradient(to right, rgba(14,199,239,0.4) 0%, rgba(14,199,239,0) 100%)|polygon(10px 0.009px, 200px 0.009px, 200px 39.992px, 0px 39.992px, 0px 10.079px)|60|70|200|40',
  });
  assert.equal(JSON.stringify(source), before);
  // A direct gradientLayer fill (no gradientFill effect) uses the same parser.
  const direct = clone(source);
  direct.blendOptions = undefined;
  delete direct.layerEffects;
  direct.fill = {
    class: 'gradientLayer',
    type: 'linear',
    angle: { value: -90, units: 'angleUnit' },
    align: true,
    scale: { value: 100, units: 'percentUnit' },
    offset: {
      horizontal: { value: 0, units: 'percentUnit' },
      vertical: { value: 0, units: 'percentUnit' },
    },
    gradient: {
      colors: [
        { color: { red: 14, green: 199, blue: 239 }, location: 0, midpoint: 50 },
        { color: { red: 14, green: 199, blue: 239 }, location: 4096, midpoint: 50 },
      ],
      transparency: [
        { opacity: { value: 100, units: 'percentUnit' }, location: 0, midpoint: 50 },
        { opacity: { value: 0, units: 'percentUnit' }, location: 4096, midpoint: 50 },
      ],
    },
  };
  assert.equal(
    compilePsShapeLayerPaint(direct).background,
    'linear-gradient(to bottom, rgba(14,199,239,1) 0%, rgba(14,199,239,0) 100%)'
  );
});

test('standalone PS stroke layer compiles to an inside-stroke SVG path background', () => {
  const source = line();
  const before = JSON.stringify(source);
  const fact = compilePsShapeLayerPaint(source);
  assert.equal(fact.kind, 'insideStrokeSvg');
  assert.equal(fact.image, 'https://assets.test/ps-line.png');
  assert.equal(fact.width, 200);
  assert.equal(fact.height, 40);
  assert.match(fact.background, /^url\("data:image\/svg\+xml,/);
  assert.match(fact.background, /\) 0 0 \/ 100% 100% no-repeat$/);
  const svg = svgFrom(fact.background);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40" viewBox="0 0 200 40"'));
  assert.match(
    svg,
    /<linearGradient id="gradient0" gradientUnits="userSpaceOnUse" x1="0" y1="20\.0005" x2="200" y2="20\.0005">/
  );
  assert.match(
    svg,
    /<stop offset="0" stop-color="rgb\(11,183,224\)"\/><stop offset="1" stop-color="rgb\(214,243,250\)" stop-opacity="0"\/>/
  );
  assert.match(
    svg,
    /<clipPath id="clip0"><path d="M 10\.079 0\.009 L 200 0\.009 L 200 39\.992 L 0 39\.992 L 0 10\.061 Z"\/><\/clipPath>/
  );
  assert.match(
    svg,
    /<path d="M 10\.079 0\.009 L 200 0\.009 L 200 39\.992 L 0 39\.992 L 0 10\.061 Z" fill="none" stroke="url\(#gradient0\)" stroke-width="2" stroke-linejoin="miter" stroke-linecap="butt" stroke-miterlimit="100" clip-path="url\(#clip0\)"\/>/
  );
  assert.equal(JSON.stringify(source), before);
});

test('conversion emits the fill decoration layer and the stroke SVG while preserving children', () => {
  const data = clone(fixture);
  const schema = clone(fixture.schema);
  const before = JSON.stringify({ data, schema });
  const tree = buildTreeData(schema, normalizeImageData(data), {
    layerDataIndex: buildLayerDataIndex(data),
  });
  const outer = tree[0].children[0];
  assert.equal(outer.type, 'block');
  assert.equal(outer.style.width, 200);
  assert.equal(outer.style.height, 40);
  assert.equal(outer.style.marginLeft, 2);
  assert.equal(outer.style.zIndex, 9);
  assert.equal(outer.style.position, 'relative');
  assert.equal(outer.style.isolation, 'isolate');
  assert.equal(outer.style.background, undefined);
  assert.equal(outer.style.backgroundSize, undefined);
  assert.equal(outer.convertedFrom.sourceImage, 'https://assets.test/ps-fill.png');
  assert.equal(outer.children.length, 2);
  const decoration = outer.children[0];
  assert.equal(decoration.type, 'block');
  assert.equal(decoration.className, 'background-decoration_1');
  assert.deepEqual(decoration.style, {
    boxSizing: 'border-box',
    position: 'absolute',
    left: 0,
    top: 0,
    width: 200,
    height: 40,
    zIndex: -1,
    pointerEvents: 'none',
    background: 'linear-gradient(to right, rgba(14,199,239,0.4) 0%, rgba(14,199,239,0) 100%)',
    clipPath: 'polygon(10px 0.009px, 200px 0.009px, 200px 39.992px, 0px 39.992px, 0px 10.079px)',
  });
  const inner = outer.children[1];
  assert.equal(inner.type, 'block');
  assert.equal(inner.style.width, 200);
  assert.equal(inner.style.height, 40);
  assert.equal(inner.style.zIndex, 10);
  assert.equal(inner.style.display, 'flex');
  assert.equal(inner.style.justifyContent, 'center');
  assert.equal(inner.style.backgroundSize, undefined);
  assert.match(inner.style.background, /^url\("data:image\/svg\+xml,/);
  assert.ok(String(inner.style.background).includes('stroke-width%3D%222%22'));
  assert.equal(inner.convertedFrom.sourceImage, 'https://assets.test/ps-line.png');
  assert.equal(inner.children.length, 1);
  assert.equal(inner.children[0].text, '标题');
  assert.equal(JSON.stringify({ data, schema }), before);
  // Without the source index both bitmap backgrounds stay untouched.
  const plain = buildTreeData(clone(fixture.schema), normalizeImageData(data), { layerDataIndex: null });
  assert.equal(plain[0].children[0].style.background, 'url(https://assets.test/ps-fill.png) 100% no-repeat');
  assert.equal(plain[0].children[0].children[0].style.background, 'url(https://assets.test/ps-line.png) 100% no-repeat');
});

test('fill and stroke source gates reject unsupported geometry, effects and exports', () => {
  const kept = (base, change) => {
    const source = clone(base());
    change(source);
    assert.equal(compilePsShapeLayerPaint(source), null, String(change));
  };
  for (const base of [fill, line]) {
    kept(base, (l) => { l.type = 'layerSection'; });
    kept(base, (l) => { l.visible = false; });
    kept(base, (l) => { l.clipped = true; });
    kept(base, (l) => { l.rotation = 3; });
    kept(base, (l) => { l.isFlippedHorizontal = true; });
    kept(base, (l) => { l.opacity = 99; });
    kept(base, (l) => { l.blendMode = 1; });
    kept(base, (l) => { l.blur = { isEnabled: true }; });
    kept(base, (l) => { l.layers = [{ id: 'child' }]; });
    kept(base, (l) => { l._orgBounds = undefined; });
    kept(base, (l) => { l.left = 61; });
    kept(base, (l) => { l.realFrame = { left: 61, top: 70, width: 200, height: 40 }; });
    kept(base, (l) => { l.hasExportDDSImage = false; });
    kept(base, (l) => { l.ddsImages = { orgUrl: 'http://assets.test/x.png', base: 'Web @1x' }; });
    kept(base, (l) => { l.ddsImages = { orgUrl: 'https://assets.test/x.png', base: 'Web @2x' }; });
    kept(base, (l) => { l.path.pathComponents.push({ shapeOperation: 'add', subpathListKey: [] }); });
    kept(base, (l) => { l.path.pathComponents[0].shapeOperation = 'subtract'; });
    kept(base, (l) => { l.path.pathComponents[0].subpathListKey[0].closedSubpath = false; });
    kept(base, (l) => { l.path.pathComponents[0].subpathListKey[0].points = []; });
    kept(base, (l) => { l.path.pathComponents[0].subpathListKey[0].points[0].anchor.x = 1; });
    kept(base, (l) => { l.path.pathComponents[0].subpathListKey[0].points[0].forward = { x: 1, y: 2 }; });
  }
  // Fill-specific gates.
  kept(fill, (l) => { l.blendOptions = undefined; });
  kept(fill, (l) => { l.blendOptions.fillOpacity.value = 100; });
  kept(fill, (l) => { l.fill.class = 'gradientLayer'; });
  kept(fill, (l) => { l.layerEffects.gradientFill.enabled = false; });
  kept(fill, (l) => { l.layerEffects.gradientFill.present = false; });
  kept(fill, (l) => { l.layerEffects.gradientFill.mode = 'screen'; });
  kept(fill, (l) => { l.layerEffects.gradientFill.opacity.value = 50; });
  kept(fill, (l) => { l.layerEffects.dropShadow = { enabled: true }; });
  kept(fill, (l) => { l.layerEffects.gradientFill.gradient.colors.pop(); });
  kept(fill, (l) => { l.layerEffects.gradientFill.gradient.colors[0].color.red = 300; });
  kept(fill, (l) => { l.layerEffects.gradientFill.gradient.transparency[0].opacity.value = 101; });
  kept(fill, (l) => { l.layerEffects.gradientFill.angle.value = -45; });
  kept(fill, (l) => { l.layerEffects.gradientFill.align = false; });
  kept(fill, (l) => { l.layerEffects.gradientFill.reverse = true; });
  // Stroke-specific gates.
  kept(line, (l) => { l.strokeStyle.fillEnabled = true; });
  kept(line, (l) => { l.strokeStyle.strokeStyleLineAlignment = 'strokeStyleAlignCenter'; });
  kept(line, (l) => { l.strokeStyle.strokeStyleLineAlignment = 'strokeStyleAlignOutside'; });
  kept(line, (l) => { l.strokeStyle.strokeStyleLineCapType = 'strokeStyleRoundCap'; });
  kept(line, (l) => { l.strokeStyle.strokeStyleLineJoinType = 'strokeStyleRoundJoin'; });
  kept(line, (l) => { l.strokeStyle.strokeStyleBlendMode = 'screen'; });
  kept(line, (l) => { l.strokeStyle.strokeStyleScaleLock = true; });
  kept(line, (l) => { l.strokeStyle.strokeStyleOpacity.value = 50; });
  kept(line, (l) => { l.strokeStyle.strokeStyleLineDashSet = [2, 2]; });
  kept(line, (l) => { l.strokeStyle.strokeStyleLineDashOffset.value = 1; });
  kept(line, (l) => { l.strokeStyle.strokeStyleLineWidth = 0; });
  kept(line, (l) => { l.strokeStyle.strokeStyleMiterLimit = 0; });
  kept(line, (l) => { l.layerEffects.masterFXSwitch = true; });
  kept(line, (l) => { l.layerEffects.unknownEffect = { enabled: true }; });
  kept(line, (l) => { l.strokeStyle.strokeStyleContent.type = 'radial'; });
  kept(line, (l) => { l.strokeStyle.strokeStyleContent.gradient.colors[1].location = 0; });
});

test('standalone shape aliases keep identical proofs and reject conflicting copies', () => {
  const data = { info: [clone(fill()), clone(line())] };
  assert.equal(
    buildTreeData(clone(fixture.schema), normalizeImageData(data), {
      layerDataIndex: buildLayerDataIndex(data),
    })[0].children[0].style.background,
    undefined
  );
  const identical = { info: [clone(fill()), clone(line()), clone(fill()), clone(line())] };
  const converted = buildTreeData(clone(fixture.schema), normalizeImageData(identical), {
    layerDataIndex: buildLayerDataIndex(identical),
  })[0].children[0];
  assert.equal(converted.children[0].className, 'background-decoration_1');
  const conflictingFill = clone(fill());
  conflictingFill.path.pathComponents[0].subpathListKey[0].points[0].anchor.x = 70.5;
  const dataConflict = { info: [clone(fill()), clone(line()), conflictingFill] };
  const index = buildLayerDataIndex(dataConflict);
  assert.equal(index['shapeLayerPaint:ps-fill'], null);
  const outer = buildTreeData(clone(fixture.schema), normalizeImageData(dataConflict), {
    layerDataIndex: index,
  })[0].children[0];
  assert.equal(outer.style.background, 'url(https://assets.test/ps-fill.png) 100% no-repeat');
  assert.equal(outer.children[0].style.background.startsWith('url("data:image/svg+xml,'), true);
});

test('shape layer paint consumer proves URL, box, background placement and style conflicts', () => {
  const fillFact = compilePsShapeLayerPaint(fill());
  const lineFact = compilePsShapeLayerPaint(line());
  const fillIndex = { 'shapeLayerPaint:ps-fill': fillFact };
  const lineIndex = { 'shapeLayerPaint:ps-line': lineFact };
  const resolveFill = (style = styleOf(), resolved = resolvedOf(), nodeValue = node(), index = fillIndex) =>
    resolveShapeLayerPaint(nodeValue, index, style, resolved, 'background');
  const fillResult = resolveFill();
  assert.equal(fillResult.style.position, 'relative');
  assert.equal(fillResult.style.isolation, 'isolate');
  assert.equal(fillResult.style.background, undefined);
  assert.deepEqual(fillResult.decorations, [
    {
      position: 'absolute',
      left: 0,
      top: 0,
      width: 200,
      height: 40,
      zIndex: -1,
      pointerEvents: 'none',
      background: 'linear-gradient(to right, rgba(14,199,239,0.4) 0%, rgba(14,199,239,0) 100%)',
      clipPath: 'polygon(10px 0.009px, 200px 0.009px, 200px 39.992px, 0px 39.992px, 0px 10.079px)',
      boxSizing: 'border-box',
    },
  ]);
  assert.equal(fillResult.convertedFrom.sourceImage, 'https://assets.test/ps-fill.png');
  // Equivalent positioning/size declarations remain accepted.
  const positioned = styleOf();
  positioned.background = 'url(https://assets.test/ps-fill.png)';
  positioned.backgroundPosition = '50% 50%';
  positioned.backgroundRepeat = 'repeat';
  assert.ok(resolveFill(positioned));
  const noSize = styleOf();
  delete noSize.backgroundSize;
  assert.ok(resolveFill(noSize));
  for (const [background, size, position, repeat] of [
    ['url(https://assets.test/ps-fill.png) 0 0 / 100% 100% no-repeat', undefined, undefined, undefined],
    ['url(https://assets.test/ps-fill.png)', '100%', '50% 50%', 'repeat'],
    ['url(https://assets.test/ps-fill.png)', 'auto 40px', 'right bottom', 'repeat-x'],
    ['url(https://assets.test/ps-fill.png)', 'cover', 'left top', 'repeat-y'],
    ['url(https://assets.test/ps-fill.png) no-repeat', 'contain', '0px 0px', 'no-repeat'],
    ['url(https://assets.test/ps-fill.png)', '200px 40px', '0% 100%', 'repeat'],
    ['url(https://assets.test/ps-fill.png)', '200px', 'center', 'repeat'],
    ['url(https://assets.test/ps-fill.png)', 'auto auto', '100% 100%', 'repeat'],
  ]) {
    const style = styleOf();
    style.background = background;
    if (size === undefined) delete style.backgroundSize;
    else style.backgroundSize = size;
    if (position !== undefined) style.backgroundPosition = position;
    if (repeat !== undefined) style.backgroundRepeat = repeat;
    assert.ok(resolveFill(style), `${background} / ${size} / ${position} / ${repeat}`);
  }
  const defaults = styleOf();
  Object.assign(defaults, {
    backgroundClip: 'border-box',
    backgroundOrigin: 'padding-box',
    backgroundAttachment: 'scroll',
    backgroundBlendMode: 'normal',
    mixBlendMode: 'normal',
    isolation: 'auto',
  });
  assert.ok(resolveFill(defaults));
  const absolute = styleOf();
  absolute.position = 'absolute';
  assert.equal(resolveFill(absolute, absolute).style.position, 'absolute');
  // Stroke keeps all layout styles, removes bitmap background declarations and has no decoration.
  const lineNode = { type: 'lanhublock', layerId: 'ps-line', props: { style: {} } };
  const lineStyle = clone(fixture.schema.children[0].children[0].style);
  const lineResolved = clone(lineStyle);
  const lineResult = resolveShapeLayerPaint(lineNode, lineIndex, lineStyle, lineResolved, 'background');
  assert.equal(lineResult.style.background, lineFact.background);
  assert.equal(lineResult.style.backgroundSize, undefined);
  assert.equal(lineResult.style.zIndex, 10);
  assert.equal(lineResult.style.flexDirection, 'row');
  assert.equal(lineResult.style.justifyContent, 'center');
  assert.equal(lineResult.decorations, undefined);
  // Rejections common to both kinds.
  const rejects = [
    (s, n) => { n.layerId = 'other'; },
    (s, n) => { n.type = 'lanhuimage'; },
    (s, n) => { n.loopType = 'loop'; },
    (s, n) => { n.condition = 'x'; },
    (s, n) => { n.styleObj = { color: 'item.color' }; },
    (s, n) => { n.props = { styleObj: { color: 'item.color' } }; },
    (s) => { s.background = 'url(https://assets.test/other.png) 100% no-repeat'; },
    (s) => { s.background = 'url(https://assets.test/ps-fill.png) 5px 0 no-repeat'; },
    (s) => { s.background = 'url(https://assets.test/ps-fill.png) -5px -5px no-repeat'; },
    (s) => { s.background = 'url(https://assets.test/ps-fill.png) 0 0 / 50% 50% no-repeat'; },
    (s) => { s.background = 'url(https://assets.test/ps-fill.png) center / 50% no-repeat'; },
    (s) => { s.background = 'url(https://assets.test/ps-fill.png) fixed no-repeat'; },
    (s) => { s.backgroundImage = 'url(https://assets.test/other.png)'; },
    (s) => { s.backgroundSize = '50% 50%'; },
    (s) => { s.backgroundPosition = '5px 0'; },
    (s) => { s.backgroundRepeat = 'space'; },
    (s) => { s.backgroundRepeat = 'round'; },
    (s) => { s.width = 201; },
    (s) => { s.height = 39; },
    (s) => { s.backgroundColor = 'rgba(0,0,0,1)'; },
    (s) => { s.border = '1px solid rgba(0,0,0,1)'; },
    (s) => { s.borderRadius = '4px'; },
    (s) => { s.boxShadow = '0 0 1px rgba(0,0,0,1)'; },
    (s) => { s.transform = 'translateX(1px)'; },
    (s) => { s.filter = 'blur(1px)'; },
    (s) => { s.maskImage = 'url(#mask)'; },
    (s) => { s.clipPath = 'inset(0)'; },
    (s) => { s.outline = '1px solid rgba(0,0,0,1)'; },
    (s) => { s.opacity = 0.5; },
    (s) => { s.padding = '2px'; },
  ];
  for (const change of rejects) {
    const style = styleOf();
    const n = node();
    change(style, n);
    assert.equal(resolveFill(style, resolvedOf(), n), null, String(change));
  }
  // The same gates apply to the stroke fact.
  for (const change of [
    (s) => { s.background = 'url(https://assets.test/other.png) no-repeat'; },
    (s) => { s.backgroundSize = '100% 200%'; },
    (s) => { s.width = 201; },
    (s) => { s.backgroundColor = 'rgba(0,0,0,1)'; },
  ]) {
    const style = clone(lineStyle);
    change(style);
    assert.equal(
      resolveShapeLayerPaint(lineNode, lineIndex, style, clone(lineStyle), 'background'),
      null,
      String(change)
    );
  }
});
