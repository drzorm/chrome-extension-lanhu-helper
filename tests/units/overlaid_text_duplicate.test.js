const test = require('node:test');
const assert = require('node:assert/strict');
const { deduplicateOverlaidText } = require('../../src/core/conversion/rules/typography/overlaid-text-duplicate.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const typography = {
  overflowWrap: 'break-word',
  color: 'rgba(0,0,0,1)',
  fontSize: 30,
  letterSpacing: '-0.6px',
  fontFamily: 'PingFangSC-Medium',
  fontWeight: 'normal',
  textAlign: 'center',
  whiteSpace: 'nowrap',
  lineHeight: 42,
  display: 'inline',
  boxSizing: 'border-box',
};

const icon = (layerId, bounds, margin, child) => ({
  treeKey: `0:${layerId}`,
  id: layerId,
  type: 'block',
  layerId,
  style: { zIndex: 12, margin, display: 'flex', flexDirection: 'column', boxSizing: 'border-box' },
  bounds,
  children: [
    {
      treeKey: `0:${layerId}/img`,
      id: `${layerId}-img`,
      type: 'image',
      layerId: `${layerId}-img`,
      style: { ...child.margin ? { margin: child.margin } : {}, width: child.width, height: child.height, boxSizing: 'border-box' },
      bounds: { ...bounds, height: child.height },
      children: [],
    },
  ],
});

const fixture = () => {
  const staticText = {
    treeKey: '0:static',
    id: 'Text_Time_static',
    type: 'text',
    layerId: 'static-layer',
    text: '9:41',
    textFormat: 'html',
    style: { ...typography, zIndex: 14 },
    bounds: { left: 65, top: 29, width: 54, height: 42 },
    children: [],
  };
  const absText = {
    treeKey: '0:abs',
    id: 'Text_Time_abs',
    type: 'text',
    layerId: 'abs-layer',
    text: '9:41',
    textFormat: 'html',
    style: { ...typography, position: 'absolute', left: 0, top: 0, zIndex: 25 },
    bounds: { left: 64, top: 28, width: 54, height: 42 },
    children: [],
  };
  const icons = [
    icon('icon-1', { left: 589, top: 36, width: 34, height: 21 }, '7px 0 14px 470px', { width: 34, height: 21, margin: '-1px 0 1px 0' }),
    icon('icon-2', { left: 633, top: 35, width: 31, height: 22 }, '6px 0 14px 10px', { width: 31, height: 22, margin: '-1px 0 1px 0' }),
    icon('icon-3', { left: 674, top: 35, width: 48, height: 23 }, '6px 0 13px 10px', { width: 48, height: 23, margin: '-1px 0 1px 0' }),
  ];
  const converted = {
    treeKey: '0:row',
    id: 'row___1',
    type: 'block',
    style: {
      position: 'relative',
      width: 658,
      flexDirection: 'row',
      display: 'flex',
      justifyContent: 'end',
      margin: '0 28px 0 61px',
      padding: '1px 0 0 1px',
      boxSizing: 'border-box',
    },
    bounds: { left: 64, top: 28, width: 658, height: 43 },
    children: [staticText, ...icons, absText],
  };
  const rawChild = (layerId, type = 'lanhublock', position) => ({
    id: layerId,
    layerId,
    type,
    ...(position ? { style: { position } } : {}),
    children: [],
  });
  const raw = {
    id: 'row___1',
    layerId: 'row-layer',
    type: 'lanhublock',
    children: [
      rawChild('static-layer', 'lanhutext', 'static'),
      rawChild('icon-1'),
      rawChild('icon-2'),
      rawChild('icon-3'),
      rawChild('abs-layer', 'lanhutext', 'absolute'),
    ],
  };
  return { raw, converted };
};

const run = (mutate) => {
  const value = fixture();
  if (mutate) mutate(value);
  deduplicateOverlaidText(value.raw, value.converted, 0);
  return value;
};

test('removes only the earlier in-flow duplicate when the absolute overlay proves identity', () => {
  const value = fixture();
  const before = JSON.stringify(value.raw);
  const icons = value.converted.children.slice(1, 4);
  deduplicateOverlaidText(value.raw, value.converted, 0);
  assert.equal(value.converted.children.length, 4);
  assert.equal(value.converted.children[0].layerId, 'icon-1');
  assert.equal(value.converted.children[3].layerId, 'abs-layer');
  assert.deepEqual(value.converted.children.slice(0, 3), icons);
  assert.equal(JSON.stringify(value.raw), before);
});

test('keeps both copies when text content or typography differs', () => {
  for (const mutate of [
    ({ converted }) => { converted.children[4].text = '9:42'; },
    ({ converted }) => { converted.children[4].style.color = 'rgba(0,0,0,0.8)'; },
    ({ converted }) => { converted.children[0].style.fontSize = 31; },
    ({ converted }) => { converted.children[0].style.fontWeight = 'bold'; },
    ({ converted }) => { converted.children[4].style.textAlign = 'left'; },
    ({ converted }) => { delete converted.children[4].textFormat; },
  ]) {
    const value = run(mutate);
    assert.equal(value.converted.children.length, 5);
  }
});

test('keeps both copies when box bounds are not a parent-anchored overlay pair', () => {
  for (const mutate of [
    ({ converted }) => { converted.children[4].bounds.width = 55; },
    ({ converted }) => { converted.children[0].bounds.height = 43; },
    ({ converted }) => { converted.children[4].bounds.left = 65; },
    ({ converted }) => { converted.children[4].bounds.top = 29; },
    ({ converted }) => { converted.children[0].bounds.left = 66; },
    ({ converted }) => { converted.children[0].bounds.top = 30; },
    ({ converted }) => { converted.children[0].bounds.left = 60; },
    ({ converted }) => { converted.children[4].bounds.left = 63; },
  ]) {
    const value = run(mutate);
    assert.equal(value.converted.children.length, 5);
  }
});

test('requires the later absolute copy to be above and initially anchored at the frame origin', () => {
  for (const mutate of [
    ({ converted }) => { converted.children[4].style.zIndex = 14; },
    ({ converted }) => { converted.children[4].style.zIndex = '9'; },
    ({ converted }) => { delete converted.children[0].style.zIndex; },
    ({ converted }) => { converted.children[4].style.left = 1; },
    ({ converted }) => { converted.children[4].style.top = 1; },
    ({ converted }) => { converted.children[4].style.margin = '0 0 0 1px'; },
  ]) {
    const value = run(mutate);
    assert.equal(value.converted.children.length, 5);
  }
  const swapped = run(({ raw, converted }) => {
    const stat = raw.children.splice(0, 1)[0];
    raw.children.splice(3, 0, stat);
    const statNode = converted.children.splice(0, 1)[0];
    converted.children.splice(3, 0, statNode);
  });
  // Static is no longer the first in-flow child and absolute precedes it.
  assert.equal(swapped.converted.children.length, 5);
});

test('rejects unsafe text effects even when both copies carry the same style', () => {
  for (const mutate of [
    ({ converted }) => { converted.children[0].style.transform = 'translateX(1px)'; converted.children[4].style.transform = 'translateX(1px)'; },
    ({ converted }) => { converted.children[0].style.opacity = 0.5; converted.children[4].style.opacity = 0.5; },
    ({ converted }) => { converted.children[0].style.visibility = 'hidden'; converted.children[4].style.visibility = 'hidden'; },
    ({ converted }) => { converted.children[0].convertedFrom = { sourceStyle: {} }; converted.children[4].convertedFrom = { sourceStyle: {} }; },
  ]) {
    const value = run(mutate);
    assert.equal(value.converted.children.length, 5);
  }
});

test('requires a fixed-width flex-end row parent without gaps, borders or transforms', () => {
  for (const mutate of [
    ({ converted }) => { converted.style.justifyContent = 'start'; },
    ({ converted }) => { converted.style.justifyContent = 'center'; },
    ({ converted }) => { converted.style.flexDirection = 'column'; },
    ({ converted }) => { converted.style.flexDirection = 'row-reverse'; },
    ({ converted }) => { converted.style.flexWrap = 'wrap'; },
    ({ converted }) => { converted.style.display = 'block'; },
    ({ converted }) => { converted.style.position = 'static'; },
    ({ converted }) => { converted.style.gap = 8; },
    ({ converted }) => { converted.style.rowGap = '1px'; },
    ({ converted }) => { converted.style.border = '1px solid red'; },
    ({ converted }) => { converted.style.transform = 'translateY(1px)'; },
    ({ converted }) => { converted.style.boxSizing = 'content-box'; },
    ({ converted }) => { converted.style.width = 657; },
    ({ converted }) => { converted.style.height = 44; },
    ({ converted }) => { converted.bounds.height = 44; },
    ({ converted }) => { converted.style.direction = 'rtl'; },
    ({ converted }) => { converted.style.padding = '2px 0 0 1px'; },
  ]) {
    const value = run(mutate);
    assert.equal(value.converted.children.length, 5);
  }
});

test('rejects source dynamics, missing identity and missing rendered mapping', () => {
  for (const mutate of [
    ({ raw }) => { raw.loopType = true; },
    ({ raw }) => { raw.condition = { a: 1 }; },
    ({ raw }) => { raw.styleObj = { color: 'red' }; },
    ({ raw }) => { raw.props = { styleObj: { color: 'red' } }; },
    ({ raw }) => { raw.children[0].loopType = true; },
    ({ raw }) => { raw.children[4].condition = { a: 1 }; },
    ({ raw }) => { raw.children[0].styleObj = { color: 'red' }; },
    ({ raw }) => { raw.children[0].layerId = ''; },
    ({ raw }) => { raw.children[0].layerId = 'abs-layer'; },
    ({ raw, converted }) => { converted.children[1].layerId = 'wrong'; },
    ({ converted }) => { converted.children[4].loopTemplate = true; },
  ]) {
    const value = run(mutate);
    assert.equal(value.converted.children.length, 5);
  }
});

test('rejects multiple duplicate pairs under one parent', () => {
  const value = run(({ raw, converted }) => {
    const extraStatic = structuredClone(converted.children[0]);
    extraStatic.layerId = 'static-layer-2';
    extraStatic.id = 'Text_Time_static2';
    extraStatic.bounds = { left: 65, top: 29, width: 54, height: 42 };
    extraStatic.style.zIndex = 13;
    const extraAbs = structuredClone(converted.children[4]);
    extraAbs.layerId = 'abs-layer-2';
    extraAbs.id = 'Text_Time_abs2';
    extraAbs.bounds = { left: 64, top: 28, width: 54, height: 42 };
    extraAbs.style.zIndex = 26;
    converted.children.push(extraStatic, extraAbs);
    raw.children.push(
      { id: 'static-layer-2', layerId: 'static-layer-2', type: 'lanhutext', style: { position: 'static' }, children: [] },
      { id: 'abs-layer-2', layerId: 'abs-layer-2', type: 'lanhutext', style: { position: 'absolute' }, children: [] }
    );
  });
  assert.equal(value.converted.children.length, 7);
});

test('requires the static duplicate to be the first in-flow sibling', () => {
  const value = run(({ raw, converted }) => {
    const rawLeading = { id: 'lead', layerId: 'lead', type: 'lanhublock', children: [] };
    const leading = icon('lead', { left: 64, top: 28, width: 10, height: 10 }, '0', { width: 10, height: 10, margin: '0' });
    raw.children.unshift(rawLeading);
    converted.children.unshift(leading);
  });
  assert.equal(value.converted.children.length, 6);
});

test('requires remaining in-flow siblings to have fixed sizes, no flex growth and no auto margins', () => {
  for (const mutate of [
    ({ converted }) => { converted.children[1].style.flexGrow = 1; },
    ({ converted }) => { converted.children[1].style.flex = '1 1 auto'; },
    ({ converted }) => { converted.children[1].style.order = 1; },
    ({ converted }) => { converted.children[1].style.margin = '7px auto 14px 470px'; },
    ({ converted }) => { converted.children[1].style.margin = '7px 0 14px auto'; },
    ({ converted }) => { converted.children[1].children = []; },
    ({ converted }) => { converted.children[1].children[0].style.width = 30; },
    ({ converted }) => { converted.children[1].children[0].style.height = 20; },
    ({ converted }) => { converted.children[1].style.margin = '7px 0 13px 470px'; },
    ({ converted }) => { converted.children[1].style.margin = '7px 0 14px 640px'; },
    ({ converted }) => { converted.children[1].style.position = 'fixed'; },
  ]) {
    const value = run(mutate);
    assert.equal(value.converted.children.length, 5);
  }
});

test('keeps decoration children intact when removing a duplicate after them', () => {
  const { raw, converted } = fixture();
  const decoration = { treeKey: '0:d0', id: '', type: 'block', className: 'background-decoration_1', style: {}, children: [] };
  converted.children.unshift(decoration);
  deduplicateOverlaidText(raw, converted, 1);
  assert.equal(converted.children[0], decoration);
  assert.equal(converted.children.length, 5);
  assert.equal(converted.children[4].layerId, 'abs-layer');
});

test('buildTreeData wiring removes the in-flow duplicate from a schema fixture without mutating input', () => {
  const rawStyle = {
    zIndex: 'auto',
    position: 'relative',
    left: 64,
    top: 28,
    width: 658,
    height: 43,
    paddingTop: 1,
    paddingBottom: 0,
    paddingLeft: 1,
    paddingRight: 0,
  };
  const rawTextBase = (id, layerId, rowDims, position) => ({
    style: {
      position,
      left: rowDims.left,
      top: rowDims.top,
      width: rowDims.width,
      height: rowDims.height,
      zIndex: position === 'absolute' ? 25 : 14,
      ...(position === 'static' ? { marginTop: 0 } : {}),
      color: 'rgba(0,0,0,1)',
      fontSize: 30,
      letterSpacing: '-0.6px',
      fontFamily: 'PingFangSC-Regular',
      fontWeight: 'normal',
      textAlign: 'center',
      whiteSpace: 'nowrap',
      lineHeight: 42,
    },
    rowDims,
    id,
    layerId,
    type: 'lanhutext',
    data: { value: '9:41' },
    children: [],
    props: {
      text: '9:41',
      style: {
        ...(position === 'absolute' ? { position: 'absolute', left: 0, top: 0 } : {}),
        overflowWrap: 'break-word',
        color: 'rgba(0,0,0,1)',
        fontSize: 30,
        letterSpacing: '-0.6px',
        fontFamily: 'PingFangSC-Regular',
        fontWeight: 'normal',
        textAlign: 'center',
        whiteSpace: 'nowrap',
        lineHeight: 42,
      },
    },
  });
  const iconRaw = (layerId, box, margins, inner) => ({
    style: {
      zIndex: 12,
      position: 'static',
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      marginTop: margins[0],
      marginRight: margins[1],
      marginBottom: margins[2],
      marginLeft: margins[3],
      display: 'flex',
      flexDirection: 'row',
    },
    rowDims: box,
    id: layerId,
    layerId,
    type: 'lanhublock',
    children: [
      {
        style: {
          zIndex: 23,
          position: 'static',
          left: box.left,
          top: box.top,
          width: inner.width,
          height: inner.height,
          marginTop: -1,
          marginLeft: 0,
          marginBottom: 1,
          marginRight: 0,
        },
        rowDims: { ...box, height: inner.height },
        id: `${layerId}-img`,
        layerId: `${layerId}-img`,
        type: 'lanhuimage',
        data: { value: 'https://example.test/icon.png' },
        children: [],
        props: { style: { width: inner.width, height: inner.height, margin: '-1px 0 1px 0' } },
      },
    ],
    props: {
      style: {
        display: 'flex',
        flexDirection: 'column',
        margin: `${margins[0]}px ${margins[1]}px ${margins[2]}px ${margins[3]}px`,
      },
    },
  });
  const schema = {
    type: 'lanhublock',
    id: 'row___synthetic',
    layerId: 'row-layer',
    style: rawStyle,
    rowDims: { left: 64, top: 28, width: 658, height: 43 },
    children: [
      rawTextBase('Text_Time_static', 'static-layer', { left: 65, top: 29, width: 54, height: 42 }, 'static'),
      iconRaw('icon-1', { left: 589, top: 36, width: 34, height: 21 }, [7, 0, 14, 470], { width: 34, height: 21 }),
      iconRaw('icon-2', { left: 633, top: 35, width: 31, height: 22 }, [6, 0, 14, 10], { width: 31, height: 22 }),
      iconRaw('icon-3', { left: 674, top: 35, width: 48, height: 23 }, [6, 0, 13, 10], { width: 48, height: 23 }),
      rawTextBase('Text_Time_abs', 'abs-layer', { left: 64, top: 28, width: 54, height: 42 }, 'absolute'),
    ],
    props: {
      style: {
        position: 'relative',
        width: 658,
        flexDirection: 'row',
        display: 'flex',
        justifyContent: 'flex-end',
        margin: '0 28px 0 61px',
        padding: '1px 0 0 1px',
      },
    },
  };
  const before = JSON.stringify(schema);
  const [tree] = buildTreeData(schema);
  assert.equal(tree.type, 'block');
  assert.equal(tree.style.height, undefined);
  assert.equal(tree.children.length, 4);
  assert.deepEqual(tree.children.map((child) => child.layerId), ['icon-1', 'icon-2', 'icon-3', 'abs-layer']);
  assert.equal(tree.children[3].text, '9:41');
  assert.equal(JSON.stringify(schema), before);
});
