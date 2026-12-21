const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex, resolveSourceOverflowOffset } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const box = (left, top, width, height) => ({ left, top, width, height });

const parent = (style, childRowDims, childStyle = {}) => ({
  type: 'lanhublock', rowDims: box(599, 288, 787, 597),
  props: { style: { width: 787, height: 597, display: 'flex', ...style } },
  children: [{ type: 'lanhublock', rowDims: childRowDims, props: {
    style: { width: 787, height: 597, background: 'url(https://dds.example.com/a.png) 100% no-repeat', ...childStyle } },
    children: [] }]
});

const render = (node) => buildTreeData(node, null, { layerDataIndex: buildLayerDataIndex({ info: [] }) })[0];

test('first flow child overflowing before a column container keeps its source offset', () => {
  const centered = render(parent({ flexDirection: 'column', justifyContent: 'center' }, box(599, 278, 787, 597)));
  // Centering splits the negative free space, so the margin carries the offset twice.
  assert.equal(centered.children[0].style.marginTop, -20);
  assert.equal(centered.children[0].bounds.top, 278);
  const start = render(parent({ flexDirection: 'column' }, box(599, 278, 787, 597)));
  assert.equal(start.children[0].style.marginTop, -10);
  assert.equal(start.children[0].bounds.top, 278);
});

test('first flow child overflowing after a column container keeps its source offset', () => {
  const centered = render(parent({ flexDirection: 'column', justifyContent: 'center' }, box(599, 298, 787, 597)));
  // Centering splits the negative free space, so margin carries +10 twice.
  assert.equal(centered.children[0].style.marginTop, 20);
  assert.equal(centered.children[0].bounds.top, 298);
  const start = render(parent({ flexDirection: 'column' }, box(599, 298, 787, 597)));
  assert.equal(start.children[0].style.marginTop, 10);
  assert.equal(start.children[0].bounds.top, 298);
  assert.equal(resolveSourceOverflowOffset(parent({ flexDirection: 'column' }, box(599, 360, 787, 597))), null);
  const row = render(parent({ flexDirection: 'row', justifyContent: 'center' }, box(599, 298, 787, 597)));
  assert.equal(row.children[0].style.marginTop, undefined);
});

test('row containers are left to flex item sizing instead of guessing', () => {
  const node = render(parent({ flexDirection: 'row', width: 787, height: 597 }, box(591, 288, 787, 597)));
  assert.equal(node.children[0].style.marginLeft, undefined);
  assert.equal(node.children[0].style.marginTop, undefined);
});

test('default row direction and multiple flow items do not receive column offsets', () => {
  const implicitRow = parent({ justifyContent: 'center' }, box(599, 278, 787, 597));
  assert.equal(resolveSourceOverflowOffset(implicitRow), null);
  assert.equal(render(implicitRow).children[0].style.marginTop, undefined);
  const centered = parent({ flexDirection: 'column', justifyContent: 'center' },
    box(599, 278, 787, 597), { flexShrink: 0 });
  centered.children.push({ type: 'lanhublock',
    props: { style: { width: 787, height: 20, flexShrink: 0 } }, children: [] });
  assert.equal(resolveSourceOverflowOffset(centered), null);
  assert.equal(render(centered).children[0].style.marginTop, undefined);
});

test('only an isolated non-wrapping flow child can receive an offset', () => {
  const node = parent({ flexDirection: 'column', justifyContent: 'center' }, box(599, 278, 787, 597));
  node.children.push({ type: 'lanhublock', props: { style: { position: 'absolute' } }, children: [] });
  assert.equal(render(node).children[0].style.marginTop, -20);
  node.props.style.flexWrap = 'wrap';
  assert.equal(resolveSourceOverflowOffset(node), null);
});

test('existing margins, padding or other alignments are never overwritten', () => {
  const cases = [
    [parent({ flexDirection: 'column' }, box(599, 278, 787, 597), { marginTop: 4 }), 4],
    [parent({ flexDirection: 'column', paddingTop: 6 }, box(599, 278, 787, 597)), undefined],
    [parent({ flexDirection: 'column', justifyContent: 'flex-end' }, box(599, 278, 787, 597)), undefined],
    [parent({ flexDirection: 'column', justifyContent: 'space-between' }, box(599, 278, 787, 597)), undefined],
    [parent({ flexDirection: 'column' }, box(599, 278, 787, 500)), undefined],
    [parent({ flexDirection: 'column' }, box(599, 360, 787, 597)), undefined],
    [parent({ flexDirection: 'column' }, box(599, 278, 787, 597), { position: 'absolute' }), undefined]
  ];
  for (const [node, expectedMarginTop] of cases) {
    const [child] = render(node).children;
    assert.equal(child.style.marginTop, expectedMarginTop);
    assert.equal(child.style.marginLeft, undefined);
  }
});

test('overflow-offset enforces strict delta and parent-height boundaries', () => {
  const resolve = (style, top, height = 597) => resolveSourceOverflowOffset(parent(style, box(599, top, 787, height)));
  assert.equal(resolve({ flexDirection: 'column' }, 288.5), null);
  assert.equal(resolve({ flexDirection: 'column' }, 287.5), null);
  assert.equal(resolve({ flexDirection: 'column' }, 288.6)[0][1].marginTop, 0.6);
  assert.equal(resolve({ flexDirection: 'column' }, 287.4)[0][1].marginTop, -0.6);
  assert.equal(resolve({ flexDirection: 'column' }, 352), null);
  for (const justifyContent of ['normal', 'flex-start', 'start']) {
    assert.equal(resolve({ flexDirection: 'column', justifyContent }, 298)[0][1].marginTop, 10);
  }
  const short = parent({ flexDirection: 'column' }, box(599, 298, 787, 10));
  short.rowDims.height = 10;
  short.props.style.height = 10;
  short.children[0].props.style.height = 10;
  assert.equal(resolveSourceOverflowOffset(short), null);
  const tooTall = parent({ flexDirection: 'column' }, box(599, 298, 787, 596.4));
  assert.equal(resolveSourceOverflowOffset(tooTall), null);
  const absoluteFirst = parent({ flexDirection: 'column' }, box(599, 298, 787, 597));
  absoluteFirst.children.unshift({ type: 'lanhublock', props: { style: { position: 'absolute' } }, children: [] });
  assert.equal(resolveSourceOverflowOffset(absoluteFirst), null);
});

test('resolver rejects boxes it cannot explain', () => {
  assert.deepEqual(resolveSourceOverflowOffset(parent({}, box(599, 298, 787, 597))), null);
  assert.deepEqual(resolveSourceOverflowOffset(parent({}, box(599, 100, 787, 597))), null);
  assert.deepEqual(resolveSourceOverflowOffset(null), null);
  const [correction] = resolveSourceOverflowOffset(parent({ flexDirection: 'column' }, box(599, 278, 787, 597)));
  assert.deepEqual(correction[1], { marginTop: -10 });
});
