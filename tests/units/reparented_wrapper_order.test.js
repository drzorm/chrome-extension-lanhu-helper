const test = require('node:test');
const assert = require('node:assert/strict');
const { clearTrappedWrapperZIndex } = require('../../src/core/conversion/rules/layout/reparented-wrapper-order.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const stylePair = (overrides = {}) => {
  const source = {
    zIndex: 2,
    backgroundColor: 'rgba(255,255,255,1)',
    boxShadow: '0px 2px 4px 0px rgba(0,0,0,0.5)',
    height: 119,
    paddingTop: 41,
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    ...overrides,
  };
  const generated = { ...source };
  delete generated.zIndex;
  return { style: source, props: { style: generated } };
};
const text = (style = {}, bounds = { left: 190, top: 75, width: 56, height: 16 }) => ({
  type: 'text', layerId: 'offline', style: { zIndex: 91, ...style }, bounds, children: [], text: '离线模式',
});
const image = (style = {}, bounds = { left: 281, top: 50, width: 87, height: 32 }) => ({
  type: 'image', layerId: 'mini', style: { zIndex: 11, ...style }, bounds, children: [], src: 'https://assets.test/mini.png',
});
const fixture = () => {
  const childSource = {
    layerId: 'white-card',
    ...stylePair(),
    children: [
      {
        layerId: 'row',
        style: { display: 'flex', width: 375, height: 46 },
        props: { style: { display: 'flex', width: 375, height: 46 } },
        children: [{ layerId: 'text', ...stylePair({ zIndex: undefined }) }, { layerId: 'image', ...stylePair({ zIndex: undefined }) }],
      },
    ],
  };
  const sibling1 = { layerId: 'content', style: { zIndex: 3 }, props: { style: { zIndex: 3 } } };
  const sibling2 = {
    layerId: 'header',
    style: { zIndex: 4, position: 'absolute', background: 'url(https://assets.test/header.png) 100% no-repeat' },
    props: { style: { position: 'absolute', background: 'url(https://assets.test/header.png) 100% no-repeat' } },
  };
  const source = { style: { display: 'flex', flexDirection: 'column' }, children: [childSource, sibling1, sibling2] };
  const parent = {
    type: 'block',
    style: { display: 'flex', flexDirection: 'column' },
    children: [
      {
        type: 'block', layerId: 'white-card', style: { ...stylePair().style }, bounds: { left: 0, top: 0, width: 375, height: 119 },
        children: [{ type: 'block', style: { display: 'flex' }, children: [text(), image()] }],
      },
      { type: 'block', layerId: 'content', style: { zIndex: 3, position: 'relative', background: 'linear-gradient(180deg, white, gray)' }, bounds: { left: 0, top: 160, width: 375, height: 580 }, children: [] },
      { type: 'block', layerId: 'header', style: { zIndex: 4, position: 'absolute', background: 'url(https://assets.test/header.png) 100% no-repeat' }, bounds: { left: 0, top: 0, width: 375, height: 160 }, children: [] },
    ],
  };
  return { source, parent };
};

test('a static painted wrapper that traps higher descendants behind a later positioned sibling loses only its fallback z-index', () => {
  const { source, parent } = fixture();
  const before = JSON.stringify({ source, parent });
  clearTrappedWrapperZIndex(source, parent, 0);
  assert.equal(parent.children[0].style.zIndex, undefined);
  assert.equal(parent.children[0].style.backgroundColor, 'rgba(255,255,255,1)');
  assert.equal(parent.children[0].style.boxShadow, '0px 2px 4px 0px rgba(0,0,0,0.5)');
  assert.equal(parent.children[0].children[0].children[0].style.zIndex, 91);
  assert.equal(parent.children[0].children[0].children[1].style.zIndex, 11);
  assert.equal(parent.children[1].style.zIndex, 3);
  assert.equal(parent.children[2].style.zIndex, 4);
  // Only the converted output is edited; the raw schema stays byte-identical.
  assert.equal(JSON.stringify(parent).includes('"zIndex":2'), false);
  assert.equal(JSON.stringify(source), JSON.stringify(JSON.parse(before).source));
});

test('the fallback z-index is kept for every unproven stacking configuration', () => {
  const run = (mutate) => {
    const { source, parent } = fixture();
    mutate(source, parent);
    clearTrappedWrapperZIndex(source, parent, 0);
    return parent.children[0].style.zIndex;
  };
  const cases = [
    ['relative child', (s, p) => { p.children[0].style.position = 'relative'; }],
    ['transform on child', (s, p) => { p.children[0].style.transform = 'translateX(1px)'; }],
    ['opacity on child', (s, p) => { p.children[0].style.opacity = 0.5; }],
    ['explicit generated zIndex', (s, p) => { s.children[0].props.style.zIndex = 2; p.children[0].style.zIndex = 2; }],
    ['dynamic style binding', (s) => { s.children[0].styleObj = { backgroundColor: 'item.bg' }; }],
    ['child has no paint', (s, p) => { delete p.children[0].style.backgroundColor; delete p.children[0].style.boxShadow; }],
    ['descendant without paint order', (s, p) => { p.children[0].children[0].children[0].style.zIndex = undefined; }],
    ['descendant order not above wrapper', (s, p) => { p.children[0].children[0].children[0].style.zIndex = 2; }],
    ['earlier sibling not above wrapper', (s, p) => { p.children[1].style.zIndex = 1; s.children[1].style.zIndex = 1; }],
    ['sibling z-index too high to trap', (s, p) => { p.children[2].style.zIndex = 100; s.children[2].style.zIndex = 100; }],
    ['trap sibling not positioned', (s, p) => { p.children[2].style.position = 'static'; delete p.children[2].style.position; }],
    ['trap sibling has no paint', (s, p) => { delete p.children[2].style.background; }],
    ['trap sibling does not overlap descendants', (s, p) => { p.children[2].bounds = { left: 0, top: 500, width: 375, height: 160 }; }],
    ['parent is not flex/grid', (s, p) => { p.style.display = 'block'; }],
    ['converted child count mismatch', (s, p) => { p.children.pop(); }],
    ['condition on wrapper', (s) => { s.children[0].condition = 'item.mode === 1'; }],
    ['loop type on wrapper', (s) => { s.children[0].loopType = true; }],
    ['loop expanded marker on wrapper', (s) => { s.children[0].loopExpandedFrom = 'template'; }],
    ['loop template marker on wrapper', (s) => { s.children[0].loopTemplate = true; }],
    ['layer id mismatch', (s, p) => { s.children[0].layerId = 'other-layer'; p.children[0].layerId = 'white-card'; }],
    ['source z-index differs from output', (s, p) => { s.children[0].style.zIndex = 1; p.children[0].style.zIndex = 2; }],
    ['dynamic props styleObj', (s) => { s.children[0].props.styleObj = { backgroundColor: 'item.bg' }; }],
    ['intermediate stacking context', (s, p) => { p.children[0].children[0].style.transform = 'translateZ(0)'; }],
  ];
  for (const [name, mutate] of cases) {
    assert.equal(run(mutate), 2, name);
  }
});

test('grid parents and leading decoration nodes keep the source/converted child mapping aligned', () => {
  const { source, parent } = fixture();
  parent.style.display = 'grid';
  parent.children.unshift({ type: 'block', className: 'background-decoration_1', style: { background: 'red' }, children: [] });
  clearTrappedWrapperZIndex(source, parent, 1);
  assert.equal(parent.children[1].style.zIndex, undefined);
  assert.equal(parent.children[2].style.zIndex, 3);
  assert.equal(parent.children[3].style.zIndex, 4);
  const shifted = fixture();
  shifted.parent.style.display = 'grid';
  shifted.parent.children.unshift({ type: 'block', style: { background: 'red' }, children: [] });
  clearTrappedWrapperZIndex(shifted.source, shifted.parent, 0);
  assert.equal(shifted.parent.children[0].style.zIndex, undefined);
  assert.equal(shifted.parent.children[1].style.zIndex, 2);
});

test('buildTreeData removes the trapped wrapper z-index while preserving source schema and children', () => {
  const style = stylePair();
  const source = {
    type: 'lanhupage', layerId: 'page', style: { display: 'flex', flexDirection: 'column', width: 375, height: 740 },
    props: { style: { display: 'flex', flexDirection: 'column', width: 375, height: 740 } },
    children: [
      {
        type: 'lanhublock', layerId: 'white-card', rowDims: { left: 0, top: 0, width: 375, height: 119 },
        style: { ...style.style, position: 'static', width: 375, height: 119 },
        props: { style: { ...style.props.style, position: 'static', width: 375, height: 119 } },
        children: [{
          type: 'lanhublock', layerId: 'synthetic-row', rowDims: { left: 0, top: 41, width: 375, height: 46 },
          style: { display: 'flex', width: 375, height: 46 }, props: { style: { display: 'flex', width: 375, height: 46 } },
          children: [
            { type: 'lanhutext', layerId: 'offline', data: { value: '离线模式' }, rowDims: { left: 190, top: 75, width: 56, height: 16 },
              style: { zIndex: 91, fontSize: 14, lineHeight: 16 }, props: { style: { fontSize: 14, lineHeight: 16 } }, children: [] },
            { type: 'lanhuimage', layerId: 'mini', data: { value: 'https://assets.test/mini.png' }, rowDims: { left: 281, top: 50, width: 87, height: 32 },
              style: { zIndex: 11, width: 87, height: 32 }, props: { style: { width: 87, height: 32 } }, children: [] },
          ],
        }],
      },
      {
        type: 'lanhublock', layerId: 'content', rowDims: { left: 0, top: 160, width: 375, height: 580 },
        style: { zIndex: 3, position: 'relative', background: 'linear-gradient(180deg, white, gray)' },
        props: { style: { zIndex: 3, position: 'relative', background: 'linear-gradient(180deg, white, gray)' } }, children: [],
      },
      {
        type: 'lanhublock', layerId: 'header', rowDims: { left: 0, top: 0, width: 375, height: 160 },
        style: { zIndex: 4, position: 'absolute', background: 'url(https://assets.test/header.png) 100% no-repeat' },
        props: { style: { zIndex: 4, position: 'absolute', background: 'url(https://assets.test/header.png) 100% no-repeat' } }, children: [],
      },
    ],
  };
  const before = JSON.stringify(source);
  const [root] = buildTreeData(source, null, { imageScale: 2, imageFormat: 'png' });
  assert.equal(root.children[0].style.zIndex, undefined);
  assert.equal(root.children[0].children[0].children[0].style.zIndex, 91);
  assert.equal(root.children[0].children[0].children[1].style.zIndex, 11);
  assert.equal(root.children[1].style.zIndex, 3);
  assert.equal(root.children[2].style.zIndex, 4);
  assert.equal(JSON.stringify(source), before);
});
