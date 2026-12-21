const test = require('node:test');
const assert = require('node:assert/strict');
const { compileInlineTextGaps } = require('../../src/core/source/inline-gap.mts');
const { applyInlineTextGap } = require('../../src/core/conversion/rules/layout/inline-text-gap.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const frame = (x, y, width, height) => ({ x, y, width, height });
const rawText = (id, parentID, text, x, width, top = 650, height = 22, fontSize = 14) => ({
  id,
  type: 'text',
  parentID,
  isVisible: true,
  rotation: 0,
  isFlippedHorizontal: false,
  isFlippedVertical: false,
  hasClippingMask: false,
  opacity: 100,
  blendMode: 0,
  textBehaviour: 0,
  layerOriginFrame: frame(x, top, width, height),
  ddsOriginFrame: frame(x, top, width, height),
  font: {
    content: text,
    size: fontSize,
    line: height,
    color: { a: 1, r: 29, g: 33, b: 41, value: 'rgba(29,33,41,1)' },
    styles: [{ content: text, size: String(fontSize), minimumLineHeight: height, maximumLineHeight: height, font: 'PingFangSC-Regular', color: { a: 0, r: 0, g: 0, b: 0, value: 'rgba(29,33,41,1)' } }],
  },
});
const parent = (id) => ({ id, type: 'layer-group', isVisible: true, rotation: 0, isFlippedHorizontal: false, isFlippedVertical: false });
const sourceGap = (nodes, parentId) => {
  const childrenByParent = new Map();
  for (const node of nodes) {
    if (!childrenByParent.has(node.parentID)) childrenByParent.set(node.parentID, []);
    childrenByParent.get(node.parentID).push(node);
  }
  const idCounts = new Map();
  for (const node of nodes) idCounts.set(node.id, (idCounts.get(node.id) || 0) + 1);
  return compileInlineTextGaps(nodes, childrenByParent, idCounts);
};
const sourceFixture = () => {
  const p = parent('group');
  const title = rawText('title', 'group', '异常巡更项数', 199, 84, 650, 22, 14);
  const unit = rawText('unit', 'group', '(项)', 287, 20, 651, 22, 12);
  const number = rawText('number', 'group', '4', 203, 10, 676, 22, 18);
  return { p, title, unit, number, nodes: [p, title, unit, number] };
};

test('publishes the source title-unit gap only for same-row text siblings', () => {
  const { nodes } = sourceFixture();
  const sources = sourceGap(nodes, 'group');
  assert.equal(sources.length, 1);
  assert.equal(sources[0].layerId, 'unit');
  assert.equal(sources[0].evidence.gap, 4);
  assert.equal(sources[0].evidence.parentId, 'group');
  assert.equal(sources[0].evidence.title.id, 'title');
  assert.equal(sources[0].evidence.title.text, '异常巡更项数');
  assert.deepEqual(sources[0].evidence.title.frame, { x: 199, y: 650, width: 84, height: 22 });
  assert.equal(sources[0].evidence.unit.text, '(项)');
  assert.deepEqual(sources[0].evidence.unit.frame, { x: 287, y: 651, width: 20, height: 22 });
  // The nearest preceding title wins if multiple same-row texts sit to the left.
  const farTitle = rawText('far-title', 'group', 'far', 10, 20, 650, 22, 12);
  const nearest = sourceGap([...nodes, farTitle], 'group');
  assert.equal(nearest.length, 1);
  assert.equal(nearest[0].evidence.title.id, 'title');
  assert.equal(nearest[0].evidence.gap, 4);
});

test('rejects misaligned, overlapping, ambiguous, hidden or malformed source pairs', () => {
  for (const mutate of [
    ({ nodes }) => { nodes.find((n) => n.id === 'unit').layerOriginFrame.x = 250; nodes.find((n) => n.id === 'unit').ddsOriginFrame.x = 250; },
    ({ nodes }) => { nodes.find((n) => n.id === 'unit').layerOriginFrame.y = 710; nodes.find((n) => n.id === 'unit').ddsOriginFrame.y = 710; },
    ({ nodes }) => { nodes.find((n) => n.id === 'unit').parentID = 'other'; },
    ({ nodes }) => { nodes.find((n) => n.id === 'unit').isVisible = false; },
    ({ nodes }) => { nodes.find((n) => n.id === 'unit').rotation = 12; },
    ({ nodes }) => { nodes.find((n) => n.id === 'unit').hasClippingMask = true; },
    ({ nodes }) => { nodes.find((n) => n.id === 'title').isFlippedHorizontal = true; },
    ({ nodes }) => { nodes.push(rawText('unit', 'group', '(项)', 287, 20, 651, 22, 12)); },
    ({ nodes }) => { nodes.push(rawText('title', 'group', '异常巡更项数', 199, 84, 650, 22, 14)); },
    ({ nodes }) => { nodes.push(rawText('tie', 'group', '另一标题', 183, 100, 650, 22, 14)); },
  ]) {
    const fixture = sourceFixture();
    const { nodes } = fixture;
    mutate({ nodes });
    const sources = sourceGap(nodes, 'group');
    assert.equal(sources.length, 0);
  }
});

const conversionFixture = () => {
  const rawTitle = {
    type: 'lanhutext',
    layerId: 'title-layer',
    data: { value: 'this.item.lanhutext0' },
    styleObj: {},
    children: [],
  };
  const rawUnit = {
    type: 'lanhutext',
    layerId: 'unit-layer',
    condition: 'this.item.slot2 === 2',
    data: { value: 'this.item.specialSlot2.lanhutext0' },
    styleObj: {},
    rowDims: { left: 128, top: 651, width: 20, height: 22 },
    children: [],
  };
  const rawOther = {
    type: 'lanhutext',
    layerId: 'other-layer',
    condition: 'this.item.slot1 === 1',
    data: { value: 'this.item.specialSlot1.lanhutext0' },
    styleObj: {},
    children: [],
  };
  const raw = {
    type: 'lanhublock',
    layerId: 'row-layer',
    styleObj: {},
    children: [rawTitle, rawUnit, rawOther],
  };
  const title = {
    treeKey: '0:title',
    id: 'Text_title',
    type: 'text',
    layerId: 'title-layer',
    text: '异常巡更项数',
    textFormat: 'html',
    bounds: { left: 40, top: 650, width: 70, height: 22 },
    style: {
      width: 84,
      overflowWrap: 'break-word',
      color: 'rgba(78,89,105,1)',
      fontSize: 14,
      fontFamily: 'PingFangSC-Medium',
      fontWeight: 'normal',
      textAlign: 'left',
      whiteSpace: 'nowrap',
      lineHeight: 22,
      zIndex: 83,
      display: 'inline',
      boxSizing: 'border-box',
    },
    children: [],
  };
  const unit = {
    treeKey: '0:unit',
    id: 'Text_unit',
    type: 'text',
    layerId: 'unit-layer',
    text: '(项)',
    textFormat: 'html',
    bounds: { left: 128, top: 651, width: 20, height: 22 },
    style: {
      overflowWrap: 'break-word',
      color: 'rgba(134,144,156,1)',
      fontSize: 12,
      fontFamily: 'PingFangSC-Medium',
      fontWeight: 'normal',
      textAlign: 'left',
      whiteSpace: 'nowrap',
      lineHeight: 22,
      margin: '1px 0 -1px 18px',
      zIndex: 89,
      display: 'inline',
      boxSizing: 'border-box',
    },
    children: [],
  };
  const converted = {
    treeKey: '0:row',
    id: 'row___1',
    type: 'block',
    layerId: 'row-layer',
    bounds: { left: 40, top: 650, width: 94, height: 22 },
    style: { width: 94, height: 22, flexDirection: 'row', display: 'flex', boxSizing: 'border-box' },
    children: [title, unit],
  };
  const facts = {
    'inlineGap:unit-layer': {
      gap: 4,
      parentId: 'group',
      title: { id: 'raw-title', frame: { x: 199, y: 650, width: 84, height: 22 }, text: '异常巡更项数' },
      unit: { frame: { x: 287, y: 651, width: 20, height: 22 }, text: '(项)' },
    },
  };
  return { raw, converted, facts };
};

test('reduces an excessive conditional unit margin to the source gap without changing vertical margins', () => {
  const { raw, converted, facts } = conversionFixture();
  const before = JSON.stringify(raw);
  applyInlineTextGap(raw, converted, facts, true);
  assert.equal(converted.children[1].style.marginLeft, 4);
  assert.equal(converted.children[1].style.margin, '1px 0 -1px 18px');
  assert.equal(JSON.stringify(raw), before);
  applyInlineTextGap(raw, converted, facts, true);
  assert.equal(converted.children[1].style.marginLeft, 4);
});

test('does not increase a gap, change static rows, or accept non-loop/missing-fact states', () => {
  for (const mutate of [
    ({ converted }) => { converted.children[1].style.margin = '1px 0 -1px 2px'; },
    ({ converted }) => { converted.children[1].style.marginLeft = 4; },
    ({ facts }) => { delete facts['inlineGap:unit-layer']; },
    (value) => { value.loopScoped = false; },
  ]) {
    const value = conversionFixture();
    mutate(value);
    const before = value.converted.children[1].style.marginLeft;
    applyInlineTextGap(value.raw, value.converted, value.facts, value.loopScoped !== false);
    assert.equal(value.converted.children[1].style.marginLeft, before);
  }
});

test('rejects dynamic records, missing bindings, wrong layout or mismatched source frames', () => {
  for (const mutate of [
    ({ raw }) => { raw.loopType = true; },
    ({ raw }) => { raw.styleObj = { color: 'red' }; },
    ({ raw }) => { raw.children.pop(); },
    ({ raw }) => { raw.children[1].condition = undefined; },
    ({ raw }) => { raw.children[0].condition = 'this.item.slot1 === 1'; },
    ({ raw }) => { raw.children[0].data.value = 'static'; },
    ({ raw }) => { raw.children[1].data.value = 'static'; },
    ({ raw }) => { raw.children[1].rowDims.width = 21; },
    ({ converted }) => { converted.style.display = 'block'; },
    ({ converted }) => { converted.style.flexDirection = 'column'; },
    ({ converted }) => { converted.style.justifyContent = 'space-between'; },
    ({ converted }) => { converted.style.width = 95; },
    ({ converted }) => { converted.style.height = 23; },
    ({ converted }) => { converted.style.padding = '1px 0 0 0'; },
    ({ converted }) => { converted.style.gap = 1; },
    ({ converted }) => { converted.style.transform = 'translateX(1px)'; },
    ({ converted }) => { converted.children.length = 3; converted.children.push(structuredClone(converted.children[1])); },
    ({ converted }) => { converted.children[0].style.width = 80; },
    ({ converted }) => { converted.children[0].style.whiteSpace = 'normal'; },
    ({ converted }) => { converted.children[0].style.marginLeft = 1; },
    ({ converted }) => { converted.children[1].text = '(项x)'; },
    ({ converted }) => { converted.children[1].style.margin = '1px 1px -1px 18px'; },
    ({ converted }) => { converted.children[1].style.transform = 'scale(1)'; },
    ({ converted }) => { converted.children[1].bounds.width = 21; },
    ({ facts }) => { facts['inlineGap:unit-layer'].unit.text = '(件)'; },
    ({ facts }) => { facts['inlineGap:unit-layer'].title.frame.width = 80; },
    ({ facts }) => { facts['inlineGap:unit-layer'].gap = -1; },
  ]) {
    const { raw, converted, facts } = conversionFixture();
    mutate({ raw, converted, facts });
    applyInlineTextGap(raw, converted, facts, true);
    assert.equal(converted.children[1].style.marginLeft, undefined);
  }
});

test('buildTreeData wiring restores the gap from the source fact inside a loop', () => {
  const sourceParent = parent('B50EAE53-72EA-4FA1-B5A6-04E63B1C8963');
  const sourceTitle = rawText('FF606792-35CF-475E-82E9-B8906FB28CD3', sourceParent.id, '异常巡更项数', 199, 84, 650, 22, 14);
  const sourceUnit = rawText('8C8C9601-DFF4-45EE-9C42-50ADF4900D52', sourceParent.id, '(项)', 287, 20, 651, 22, 12);
  const raw = { info: [sourceParent, sourceTitle, sourceUnit] };
  const index = buildLayerDataIndex(raw);
  assert.equal(index['inlineGap:8C8C9601-DFF4-45EE-9C42-50ADF4900D52'].gap, 4);
  const item = (text) => ({ lanhutext0: text, specialSlot2: { lanhutext0: '(项)' }, slot2: 2 });
  const schema = {
    type: 'lanhupage',
    props: { style: { position: 'relative', width: 375, height: 200, display: 'flex', flexDirection: 'column' } },
    children: [
      {
        type: 'lanhublock',
        id: 'grid',
        layerId: 'grid-layer',
        loopType: true,
        loopData: [item('异常巡更项数'), item('正常巡更项数')],
        rowDims: { left: 32, top: 0, width: 310, height: 72 },
        props: { style: { width: 310, height: 72, display: 'flex', flexDirection: 'row', flexWrap: 'wrap' } },
        children: [
          {
            type: 'lanhublock',
            id: 'card',
            layerId: 'card-layer',
            rowDims: { left: 32, top: 0, width: 151, height: 64 },
            props: { style: { width: 151, height: 64, display: 'flex', flexDirection: 'column' } },
            children: [
              {
                type: 'lanhublock',
                id: 'row',
                layerId: 'row-layer',
                rowDims: { left: 40, top: 8, width: 94, height: 22 },
                style: { width: 94, height: 22 },
                props: { style: { width: 94, height: 22, flexDirection: 'row', display: 'flex' } },
                children: [
                  {
                    type: 'lanhutext',
                    id: 'Text_title',
                    layerId: '12B55F04-625F-42DC-ACC7-682B8FD4892E',
                    rowDims: { left: 40, top: 8, width: 70, height: 22 },
                    data: { value: 'this.item.lanhutext0' },
                    style: { width: 84, height: 22, whiteSpace: 'nowrap', fontSize: 14, lineHeight: 22, display: 'inline' },
                    props: { text: 'this.item.lanhutext0', style: { width: 84, whiteSpace: 'nowrap', fontSize: 14, lineHeight: 22 } },
                    children: [],
                  },
                  {
                    type: 'lanhutext',
                    id: 'Text_unit2',
                    layerId: '8C8C9601-DFF4-45EE-9C42-50ADF4900D52',
                    condition: 'this.item.slot2 === 2',
                    rowDims: { left: 128, top: 9, width: 20, height: 22 },
                    data: { value: 'this.item.specialSlot2.lanhutext0' },
                    style: { width: 20, height: 22, marginTop: 1, marginBottom: -1, marginLeft: 18, whiteSpace: 'nowrap', fontSize: 12, lineHeight: 22, display: 'inline' },
                    props: { text: 'this.item.specialSlot2.lanhutext0', style: { whiteSpace: 'nowrap', fontSize: 12, lineHeight: 22, margin: '1px 0 -1px 18px' } },
                    children: [],
                  },
                  {
                    type: 'lanhutext',
                    id: 'Text_unit1',
                    layerId: 'E6DD8F38-A496-477A-AAC1-337FE1201392',
                    condition: 'this.item.slot1 === 1',
                    rowDims: { left: 114, top: 8, width: 20, height: 22 },
                    data: { value: 'this.item.specialSlot1.lanhutext0' },
                    style: { width: 20, height: 22, marginLeft: 4, whiteSpace: 'nowrap', fontSize: 12, lineHeight: 22, display: 'inline' },
                    props: { text: 'this.item.specialSlot1.lanhutext0', style: { whiteSpace: 'nowrap', fontSize: 12, lineHeight: 22, marginLeft: 4 } },
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const [tree] = buildTreeData(schema, raw, { layerDataIndex: index });
  const rows = [];
  const findRows = (node) => {
    if (!node) return;
    if (node.type === 'block' && node.children?.some((c) => c.text === '(项)')) rows.push(node);
    for (const child of node.children || []) findRows(child);
  };
  findRows(tree);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.children.length, 2);
    assert.equal(row.children[1].style.marginLeft, 4);
    assert.equal(row.children[1].style.margin, '1px 0 -1px 18px');
  }
});
