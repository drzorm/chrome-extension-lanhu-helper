const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { compileOmittedLine } = require('../../src/core/source/omitted-line.mts');
const { insertOmittedLines } = require('../../src/core/conversion/passes/omitted-lines.mts');

const frame = { x: 397, y: 900, width: 647, height: 53 };
const lineFrame = { x: 397, y: 900, width: 647, height: 0.1000000000003638 };
const paintFrame = { x: 399, y: 899, width: 643, height: 2 };
const color = { a: 1, r: 229, g: 230, b: 235, value: 'rgba(229,230,235,1)' };
const fixture = () => {
  const group = { id: 'group', type: 'layer-group', exportable: false, layerOriginFrame: { ...frame },
    ddsOriginFrame: { ...frame }, layers: [], opacity: 100, blendMode: 0, hasClippingMask: false,
    shouldBreakMaskChain: false, isFlippedHorizontal: false, isFlippedVertical: false, isVisible: true };
  const line = { id: 'line', parentID: 'group', type: 'shape', isClosed: false,
    layerOriginFrame: { ...lineFrame }, ddsOriginFrame: { ...paintFrame }, points: [
      { point: { x: 0.003, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false },
      { point: { x: 0.997, y: 0.5 }, hasCurveFrom: false, hasCurveTo: false },
    ], fills: [], shadow: [], borders: [{ isEnabled: true, position: '中心边框', type: 'color',
      thickness: 1, opacity: 1, color, fillType: 0 }], opacity: 100, blendMode: 0,
    hasClippingMask: false, shouldBreakMaskChain: false, isFlippedHorizontal: false,
    isFlippedVertical: false, isVisible: true, layers: [] };
  const buttonGroup = { id: 'button-group', parentID: 'group', type: 'layer-group',
    layerOriginFrame: { x: 925, y: 921, width: 88, height: 32 }, layers: [] };
  const button = { id: 'button', parentID: 'button-group', type: 'shape',
    layerOriginFrame: { x: 925, y: 921, width: 88, height: 32 }, layers: [] };
  return { group, line, buttonGroup, button, info: [group, line, buttonGroup, button] };
};
const facts = (x) => new Map([['group', [x.line, x.buttonGroup]], ['button-group', [x.button]]]);
const counts = new Map([['group', 1], ['line', 1], ['button-group', 1], ['button', 1]]);
const lineFact = (f) => compileOmittedLine(f.group, facts(f), counts);
const schema = (style = {}) => ({ type: 'lanhublock', layerId: 'modal',
  rowDims: { left: 396, top: 215, width: 648, height: 760 },
  props: { style: { width: 648, height: 760, display: 'flex', flexDirection: 'column', ...style } },
  children: [{ type: 'lanhublock', layerId: 'button',
    rowDims: { left: 925, top: 921, width: 88, height: 32 },
    props: { style: { width: 88, height: 32 } }, children: [] }] });

const node = (overrides = {}) => ({ treeKey: '0', id: '', type: 'block', style: {}, bounds: frame,
  children: [], ...overrides });

test('omitted line evidence requires a neutral group, one open border line and an owned sibling', () => {
  const f = fixture();
  const fact = lineFact(f);
  assert.deepEqual(fact.groupFrame, frame);
  assert.deepEqual(fact.line, { id: 'line', frame: paintFrame, thickness: 1,
    background: 'rgba(229,230,235,1)', coverage: [0.45, 0.55] });
  assert.equal(fact.owned['button'].height, 32);
  assert.equal(fact.owned.line, undefined);

  for (const change of [
    (x) => { x.line.fills = [{ isEnabled: true, type: 'color', color }]; },
    (x) => { x.line.borders[0].thickness = 2; },
    (x) => { x.line.borderOptions = { dashPattern: [4, 2] }; },
    (x) => { x.line.points[0].point.x = 0.5; },
    (x) => { x.line.points[1].point.x = 0.003; },
    (x) => { x.line.ddsOriginFrame.x--; },
    (x) => { x.line.points[0].hasCurveFrom = true; },
    (x) => { x.line.layerOriginFrame.height = 2; },
    (x) => { x.group.exportable = true; },
    (x) => { x.group.opacity = 50; },
    (x) => { x.group.layers = undefined; },
    (x) => { x.line.layers = [{}]; },
  ]) {
    const changed = fixture();
    change(changed);
    assert.equal(lineFact(changed), null);
  }
});

test('omitted line attaches to the nearest schema ancestor that covers the source group', () => {
  const f = fixture();
  const tree = buildTreeData(schema(), normalizeImageData({ info: f.info }), { layerDataIndex: { 'omittedLine:group': lineFact(f) } })[0];
  assert.equal(tree.children.length, 1);
  assert.equal(tree.style.backgroundImage, 'linear-gradient(to bottom, rgba(229, 230, 235, 0.45) 0px, rgba(229, 230, 235, 0.45) 1px, rgba(229, 230, 235, 0.55) 1px, rgba(229, 230, 235, 0.55) 2px)');
  assert.equal(tree.style.backgroundSize, '643px 2px');
  assert.equal(tree.style.backgroundPosition, '3px 684px');
  assert.equal(tree.style.backgroundRepeat, 'no-repeat');
  assert.equal(tree.children[0].style.backgroundImage, undefined);
});

test('reversed solid endpoints and a bordered owner use the export columns from the border box', () => {
  const f = fixture();
  f.line.borderOptions = { dashPattern: [] };
  f.line.layerOriginFrame.width = 200;
  f.line.ddsOriginFrame.width = 196;
  f.line.points[0].point.x = 0.99;
  f.line.points[1].point.x = 0.01;
  const tree = buildTreeData(schema({ border: '2px solid red', backgroundOrigin: 'padding-box' }), null,
    { layerDataIndex: { 'omittedLine:group': lineFact(f) } })[0];
  assert.equal(tree.style.backgroundOrigin, 'border-box');
  assert.equal(tree.style.backgroundPosition, '3px 684px');
  assert.equal(tree.style.backgroundSize, '196px 2px');
  assert.equal(tree.style.border, '2px solid red');
});

test('omitted line never crosses a represented group, a missing descendant or an overlapping child', () => {
  const f = fixture();
  const fact = lineFact(f);
  const attach = (mutate) => {
    const root = node({ children: [node({ layerId: 'button', bounds: { left: 925, top: 921, width: 88, height: 32 } })] });
    mutate(root);
    insertOmittedLines(root, { 'omittedLine:group': fact });
    return root;
  };
  // The group itself is represented: its own rule already owns the line.
  assert.equal(attach((root) => { root.layerId = 'group'; }).style.backgroundImage, undefined);
  // The line is represented: do not draw it twice.
  assert.equal(attach((root) => { root.layerId = 'line'; }).style.backgroundImage, undefined);
  // No represented descendant.
  assert.equal(attach((root) => { root.children = []; }).style.backgroundImage, undefined);
  // A child overlaps the line band.
  assert.equal(attach((root) => { root.children[0].bounds = { left: 400, top: 899, width: 100, height: 2 }; })
    .style.backgroundImage, undefined);
  // The owner already has a background image.
  assert.equal(attach((root) => { root.style.backgroundImage = 'url("other")'; }).style.backgroundImage, 'url("other")');
  // The represented layer id is ambiguous.
  assert.equal(attach((root) => { root.children = [node({ layerId: 'button' }), node({ layerId: 'button' })]; })
    .style.backgroundImage, undefined);
});

test('omitted line evidence allows a symmetric padded export and derives the line band from source geometry', () => {
  const f = fixture();
  f.line.ddsOriginFrame = { x: 395, y: 895, width: 651, height: 10 };
  const fact = lineFact(f);
  assert.deepEqual(fact.line.frame, { x: 399, y: 899, width: 643, height: 2 });
  assert.deepEqual(fact.line.coverage, [0.45, 0.55]);
  const tree = buildTreeData(schema(), normalizeImageData({ info: f.info }), {
    layerDataIndex: { 'omittedLine:group': fact },
  })[0];
  assert.equal(tree.style.backgroundSize, '643px 2px');
  assert.equal(tree.style.backgroundPosition, '3px 684px');
  assert.equal(
    tree.style.backgroundImage,
    'linear-gradient(to bottom, rgba(229, 230, 235, 0.45) 0px, rgba(229, 230, 235, 0.45) 1px, rgba(229, 230, 235, 0.55) 1px, rgba(229, 230, 235, 0.55) 2px)'
  );

  for (const change of [
    (x) => { x.line.ddsOriginFrame.x = 396; },
    (x) => { x.line.ddsOriginFrame.y = 900; },
    (x) => { x.line.ddsOriginFrame.height = 1; },
  ]) {
    const changed = fixture();
    change(changed);
    assert.equal(lineFact(changed), null);
  }
});