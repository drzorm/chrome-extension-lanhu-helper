const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { compileWrapperShadow } = require('../../src/core/source/wrapper-shadow.mts');
const { applyWrapperShadows } = require('../../src/core/conversion/passes/wrapper-shadow.mts');

const frame = { x: 396, y: 215, width: 648, height: 760 };
const shadow = [{ isEnabled: true, type: '外阴影', offsetX: 0, offsetY: 4, blurRadius: 10,
  spread: 0, opacity: 1, color: { a: 0.1, r: 0, g: 0, b: 0 } }];
const fixture = () => {
  const group = { id: 'group', type: 'layer-group', layerOriginFrame: { ...frame }, layers: [],
    shadow, opacity: 100, blendMode: 0, exportable: false };
  const plate = { id: 'terminal', parentID: 'group', type: 'shape',
    layerOriginFrame: { ...frame }, layers: [] };
  const button = { id: 'button', parentID: 'group', type: 'shape',
    layerOriginFrame: { x: 925, y: 921, width: 88, height: 32 }, layers: [] };
  return { group, plate, button,
    children: new Map([['group', [plate, button]]]),
    counts: new Map([['group', 1], ['terminal', 1], ['button', 1]]) };
};
const fact = (f) => compileWrapperShadow(f.group, f.children, f.counts);
const bounds = () => ({ left: frame.x, top: frame.y, width: frame.width, height: frame.height });
const node = (overrides = {}) => ({ treeKey: '0', id: '', type: 'block', layerId: 'terminal',
  style: { boxShadow: '0px 4px 10px 0px rgba(0,0,0,0.100000)' }, bounds: bounds(), children: [], ...overrides });

test('wrapper shadow evidence requires a neutral same-frame plate group', () => {
  const f = fixture();
  const evidence = fact(f);
  assert.equal(evidence.groupId, 'group');
  assert.equal(evidence.terminalId, 'terminal');
  assert.deepEqual(evidence.frame, frame);
  assert.match(evidence.boxShadow, /^0px 4px 10px 0px rgba\(0,0,0,0\.1\)$/);
  for (const change of [
    (x) => { x.group.shadow = []; },
    (x) => { x.group.exportable = true; },
    (x) => { x.group.layerOriginFrame.width++; },
    (x) => { x.group.layers = [x.plate, x.button, { ...x.plate, id: 'second' }]; x.counts.set('second', 1); },
    (x) => { x.plate.layerOriginFrame.x++; },
    (x) => { x.plate.id = 'other'; },
  ]) {
    const changed = fixture();
    change(changed);
    assert.equal(compileWrapperShadow(changed.group, changed.children, changed.counts), null);
  }
});

test('wrapper shadow appends to the terminal shape shadow only once', () => {
  const root = node();
  const evidence = fact(fixture());
  assert.equal(applyWrapperShadows(root, { 'wrapperShadow:terminal': evidence }), 1);
  assert.equal(root.style.boxShadow,
    '0px 4px 10px 0px rgba(0,0,0,0.100000), 0px 4px 10px 0px rgba(0,0,0,0.1)');
  assert.equal(applyWrapperShadows(root, { 'wrapperShadow:terminal': evidence }), 0);

  const groupNode = node({ layerId: 'group' });
  assert.equal(applyWrapperShadows(groupNode, { 'wrapperShadow:terminal': evidence }), 0);
  const noShadow = node({ layerId: 'terminal', style: {} });
  assert.equal(applyWrapperShadows(noShadow, { 'wrapperShadow:terminal': evidence }), 0);
  const wrongFrame = node({ bounds: { ...bounds(), width: 647 } });
  assert.equal(applyWrapperShadows(wrongFrame, { 'wrapperShadow:terminal': evidence }), 0);
  const duplicate = node({ children: [node()] });
  assert.equal(applyWrapperShadows(duplicate, { 'wrapperShadow:terminal': evidence }), 0);
});

test('identical plate and wrapper shadows are independent of numeric formatting', () => {
  const evidence = fact(fixture());
  const index = { 'wrapperShadow:terminal': evidence };
  const root = node({ style: { boxShadow: evidence.boxShadow } });
  assert.equal(applyWrapperShadows(root, index), 1);
  assert.equal(root.style.boxShadow, `${evidence.boxShadow}, ${evidence.boxShadow}`);
  assert.equal(applyWrapperShadows(root, index), 0);
  assert.equal(applyWrapperShadows(node({ style: { boxShadow: 'none' } }), index), 0);
});

test('wrapper shadow is applied through the conversion pipeline', () => {
  const f = fixture();
  const schema = { type: 'lanhublock', layerId: 'terminal', rowDims: { left: 396, top: 215, width: 648, height: 760 },
    props: { style: { width: 648, height: 760, boxShadow: '0px 4px 10px 0px rgba(0,0,0,0.100000)' } }, children: [] };
  const tree = buildTreeData(schema, normalizeImageData({ info: [] }), {
    layerDataIndex: { 'wrapperShadow:terminal': fact(f) },
  })[0];
  assert.equal(tree.style.boxShadow.split(', ').length, 2);
});