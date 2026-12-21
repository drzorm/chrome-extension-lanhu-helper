const test = require('node:test');
const assert = require('node:assert/strict');
const { applyLoopRowAnchor } = require('../../src/core/conversion/rules/layout/loop-row-anchor.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const fixture = () => {
  const bar = {
    treeKey: '0:bar',
    id: 'Block_bar',
    type: 'block',
    layerId: 'bar-layer',
    bounds: { left: 32, top: 903, width: 3, height: 12 },
    style: {
      backgroundColor: 'rgba(76,145,255,1)',
      width: 3,
      height: 12,
      display: 'flex',
      flexDirection: 'column',
      margin: '5px 0 5px 0',
      flexShrink: 0,
      zIndex: 112,
      boxSizing: 'border-box',
    },
    children: [],
  };
  const text = {
    treeKey: '0:text',
    id: 'Text_title',
    type: 'text',
    layerId: 'text-layer',
    text: '巡更项清单',
    textFormat: 'html',
    bounds: { left: 43, top: 898, width: 80, height: 22 },
    style: {
      width: 96,
      overflowWrap: 'break-word',
      color: 'rgba(29,33,41,1)',
      fontSize: 16,
      fontFamily: 'PingFangSC-Medium',
      fontWeight: 'normal',
      textAlign: 'left',
      whiteSpace: 'nowrap',
      lineHeight: 22,
      marginLeft: 8,
      zIndex: 111,
      display: 'inline',
      boxSizing: 'border-box',
    },
    children: [],
  };
  const icon = {
    treeKey: '0:icon',
    id: 'Image_arrow',
    type: 'image',
    layerId: 'icon-layer',
    bounds: { left: 327, top: 901, width: 16, height: 16 },
    style: { width: 16, height: 16, margin: '3px 0 3px 204px', zIndex: 113, boxSizing: 'border-box' },
    children: [],
  };
  const converted = {
    treeKey: '0:row',
    id: 'row___1',
    type: 'block',
    style: {
      width: 343,
      flexDirection: 'row',
      display: 'flex',
      justifyContent: 'center',
      padding: '16px 16px 18px 16px',
      boxSizing: 'border-box',
    },
    bounds: { left: 16, top: 882, width: 343, height: 56 },
    children: [bar, text, icon],
  };
  const raw = {
    type: 'lanhublock',
    id: 'row___1',
    layerId: 'row-layer',
    loop: [{ lanhutext0: '巡更项清单' }, { lanhutext0: '巡更对象清单' }],
    rowDims: { left: 16, top: 882, width: 343, height: 56 },
    styleObj: {},
    children: [
      {
        type: 'lanhublock',
        layerId: 'bar-layer',
        rowDims: { left: 32, top: 903, width: 3, height: 12 },
        styleObj: {},
        data: { value: '' },
        children: [],
      },
      {
        type: 'lanhutext',
        layerId: 'text-layer',
        rowDims: { left: 43, top: 898, width: 80, height: 22 },
        styleObj: {},
        data: { value: 'this.item.lanhutext0' },
        children: [],
      },
      {
        type: 'lanhuimage',
        layerId: 'icon-layer',
        rowDims: { left: 327, top: 901, width: 16, height: 16 },
        data: { value: 'this.item.lanhuimage0' },
        children: [],
      },
    ],
  };
  return { raw, converted };
};

test('restores the icon margin when a loop row declares a wider text style than its template frame', () => {
  const { raw, converted } = fixture();
  const before = JSON.stringify(raw);
  applyLoopRowAnchor(raw, converted, true);
  assert.equal(converted.children[2].style.marginLeft, 188);
  assert.equal(converted.children[2].style.margin, '3px 0 3px 204px');
  assert.equal(converted.children[0].style.flexShrink, 0);
  assert.equal(JSON.stringify(raw), before);
});

test('keeps the icon margin when the row is not loop scoped or has no loop items', () => {
  for (const mutate of [
    (f) => { f.loopScoped = false; },
    (f) => { f.raw.loop = [{ lanhutext0: '巡更项清单' }]; },
    (f) => { delete f.raw.loop; },
  ]) {
    const value = fixture();
    value.loopScoped = true;
    mutate(value);
    applyLoopRowAnchor(value.raw, value.converted, value.loopScoped);
    assert.equal(value.converted.children[2].style.marginLeft, undefined);
  }
});

test('rejects dynamic parent or child records and non-matching identity mapping', () => {
  for (const mutate of [
    ({ raw }) => { raw.loopType = true; },
    ({ raw }) => { raw.condition = { a: 1 }; },
    ({ raw }) => { raw.styleObj = { padding: '1px' }; },
    ({ raw }) => { raw.props = { styleObj: { color: 'red' } }; },
    ({ raw }) => { raw.children[0].condition = { a: 1 }; },
    ({ raw }) => { raw.children[1].styleObj = { color: 'red' }; },
    ({ raw }) => { raw.children[2].layerId = 'other'; },
    ({ raw }) => { raw.children[0].layerId = ''; },
    ({ raw }) => { raw.children[2].loopType = true; },
  ]) {
    const { raw, converted } = fixture();
    mutate({ raw, converted });
    applyLoopRowAnchor(raw, converted, true);
    assert.equal(converted.children[2].style.marginLeft, undefined);
  }
});

test('requires the fixed centered row geometry and padding proof', () => {
  for (const mutate of [
    ({ converted }) => { converted.style.display = 'block'; },
    ({ converted }) => { converted.style.flexDirection = 'column'; },
    ({ converted }) => { converted.style.flexWrap = 'wrap'; },
    ({ converted }) => { converted.style.justifyContent = 'flex-end'; },
    ({ converted }) => { converted.style.boxSizing = 'content-box'; },
    ({ converted }) => { converted.style.gap = 1; },
    ({ converted }) => { converted.style.border = '1px solid red'; },
    ({ converted }) => { converted.style.transform = 'translateX(1px)'; },
    ({ converted }) => { converted.style.width = 342; },
    ({ converted }) => { converted.style.height = 57; },
    ({ converted }) => { converted.bounds.width = 344; },
    ({ converted }) => { converted.bounds.left = 17; },
    ({ converted }) => { converted.style.padding = '16px 16px 18px 15px'; },
    ({ converted }) => { converted.children.length = 2; },
    ({ converted }) => { converted.children.pop(); },
  ]) {
    const { raw, converted } = fixture();
    mutate({ raw, converted });
    applyLoopRowAnchor(raw, converted, true);
    assert.equal(converted.children[2]?.style.marginLeft, undefined);
  }
});

test('requires the painted fixed bar, bound text and source-anchored icon geometry', () => {
  for (const mutate of [
    ({ raw, converted }) => { converted.children[0].style.flexShrink = 1; },
    ({ raw, converted }) => { converted.children[0].style.backgroundColor = 'transparent'; },
    ({ raw, converted }) => { converted.children[0].style.width = 5; },
    ({ raw, converted }) => { converted.children[0].style.margin = '5px 0 5px 1px'; },
    ({ converted }) => { converted.children[0].bounds.width = 4; },
    ({ raw }) => { raw.children[0].rowDims.left = 33; },
    ({ raw }) => { raw.children[1].data.value = 'static text'; },
    ({ converted }) => { converted.children[1].style.whiteSpace = 'normal'; },
    ({ converted }) => { converted.children[1].style.width = 80; },
    ({ converted }) => { converted.children[1].style.marginLeft = 7; },
    ({ raw }) => { raw.children[1].rowDims.left = 44; },
    ({ converted }) => { converted.children[1].textFormat = undefined; },
    ({ converted }) => { converted.children[1].convertedFrom = { sourceStyle: {} }; },
    ({ converted }) => { converted.children[2].type = 'block'; },
    ({ converted }) => { converted.children[2].style.width = 15; },
    ({ converted }) => { converted.children[2].style.margin = '3px 0 3px 188px'; },
    ({ raw }) => { raw.children[2].rowDims.left = 320; },
    ({ raw }) => { raw.children[2].rowDims.width = 23; },
    ({ converted }) => { converted.children[2].style.flexGrow = 1; },
  ]) {
    const { raw, converted } = fixture();
    mutate({ raw, converted });
    applyLoopRowAnchor(raw, converted, true);
    assert.equal(converted.children[2].style.marginLeft, undefined);
  }
});

test('buildTreeData wiring adjusts both loop-expanded rows of a synthetic schema', () => {
  const item = (text) => ({ lanhutext0: text, lanhuimage0: 'https://example.test/arrow.png' });
  const schema = {
    type: 'lanhupage',
    props: { style: { position: 'relative', width: 375, height: 200, display: 'flex', flexDirection: 'column' } },
    children: [
      {
        type: 'lanhublock',
        id: 'list_col',
        layerId: 'list-col-layer',
        loopType: true,
        loopData: [item('巡更项清单'), item('巡更对象清单')],
        rowDims: { left: 16, top: 16, width: 343, height: 128 },
        props: { style: { height: 128, display: 'flex', flexDirection: 'column' } },
        children: [
          {
            type: 'lanhublock',
            id: 'list_row',
            layerId: 'list-row-layer',
            loop: [item('巡更项清单'), item('巡更对象清单')],
            rowDims: { left: 16, top: 16, width: 343, height: 56 },
            style: { paddingTop: 16, paddingBottom: 18, paddingLeft: 16, paddingRight: 16 },
            props: {
              style: {
                width: 343,
                flexDirection: 'row',
                display: 'flex',
                justifyContent: 'flex-center',
                padding: '16px 16px 18px 16px',
                marginBottom: 16,
              },
            },
            children: [
              {
                type: 'lanhublock',
                id: 'bar',
                layerId: 'bar-layer',
                rowDims: { left: 32, top: 37, width: 3, height: 12 },
                style: { backgroundColor: 'rgba(76,145,255,1)', width: 3, height: 12, marginTop: 5, marginBottom: 5 },
                props: { style: { backgroundColor: 'rgba(76,145,255,1)', width: 3, height: 12, display: 'flex', flexDirection: 'column', margin: '5px 0 5px 0' } },
                children: [],
              },
              {
                type: 'lanhutext',
                id: 'title',
                layerId: 'title-layer',
                rowDims: { left: 43, top: 32, width: 80, height: 22 },
                data: { value: 'this.item.lanhutext0' },
                style: { width: 96, marginLeft: 8, whiteSpace: 'nowrap', lineHeight: 22, fontSize: 16, position: 'static', left: 43, top: 32, height: 22 },
                props: { text: 'this.item.lanhutext0', style: { width: 96, marginLeft: 8, whiteSpace: 'nowrap', lineHeight: 22, fontSize: 16 } },
                children: [],
              },
              {
                type: 'lanhuimage',
                id: 'arrow',
                layerId: 'arrow-layer',
                rowDims: { left: 327, top: 35, width: 16, height: 16 },
                data: { value: 'this.item.lanhuimage0' },
                style: { width: 16, height: 16, marginTop: 3, marginBottom: 3, marginLeft: 204 },
                props: { style: { width: 16, height: 16, margin: '3px 0 3px 204px' } },
                children: [],
              },
            ],
          },
        ],
      },
    ],
  };
  const [tree] = buildTreeData(schema);
  const rows = [];
  const findRows = (node) => {
    if (!node) return;
    if (node.type === 'block' && node.style?.justifyContent === 'center') rows.push(node);
    for (const child of node.children || []) findRows(child);
  };
  findRows(tree);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.children.length, 3);
    assert.equal(row.children[2].style.marginLeft, 188);
    assert.equal(row.children[0].style.flexShrink, 0);
  }
});
