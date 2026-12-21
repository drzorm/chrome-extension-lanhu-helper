const test = require('node:test');
const assert = require('node:assert/strict');
const stringify_rendered = (node) => JSON.stringify(node, (key, value) => key === 'convertedFrom' ? undefined : value);

const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { normalizeBorder, normalizeDashBorder } = require('../../src/core/style/declarations.mts');

test('pixel lengths normalize floating-point residue without touching expressions or unitless values', () => {
  const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
  const schema = { type: 'lanhublock', style: {
    padding: '-1.3766765505351941e-14px 4.440892098500626e-16px 13.999999999999986px -0px',
    margin: '-2.6399999999999864px 0 -2.6399999999999864px 0',
    left: 1e-14, top: -0, height: 13.999999999999986,
    paddingLeft: 2.6399999999999864 - 2.64,
    width: 93, lineHeight: 69.52, letterSpacing: -0.25,
    marginLeft: '1.23456789px', marginRight: '1e-14',
    bottom: 'calc(100% - 2px)', right: '12.3456789%',
    borderRadius: '4px / 8px', fontSize: 'var(--size)',
    minWidth: 296.16319444444434,
    opacity: 1e-14, transform: 'translateX(1e-14px)'
  } };
  const before = JSON.stringify(schema);
  const [node] = buildTreeData(schema);
  assert.deepEqual(node.style, { ...schema.style, boxSizing: 'border-box',
    padding: '0px 0px 14px 0px', margin: '-2.64px 0 -2.64px 0',
    left: 0, top: 0, height: 14, paddingLeft: 0,
    marginLeft: '1.234568px', marginRight: 0
  });
  for (const value of [node.style.left, node.style.top, node.style.paddingLeft]) assert.equal(Object.is(value, -0), false);
  assert.equal(JSON.parse(stringifyNodeForCopy(node)).style.padding, '0px 0px 14px 0px');
  assert.equal(JSON.stringify(schema), before);
});

test('sidebar negative margins follow schema style precedence without deriving offsets from bounds', () => {
  const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
  // Synthetic attribution fixture, not a captured schema or a browser reproduction.
  for (const [top, height, marginTop] of [[1016, 1087, -1015], [1008, 1079, -1007]]) {
    const schema = { type: 'lanhupage', props: { style: {
      display: 'flex', flexDirection: 'column', position: 'relative', width: 1440, height: height + 1
    } }, children: [
      { type: 'lanhublock', props: { style: { height: 72 } }, children: [
        { type: 'lanhutext', data: { value: 'Header logo' } }
      ] },
      { type: 'lanhublock', props: { style: {
        position: 'absolute', top, left: 0, width: 1440, height: 17,
        display: 'flex', flexDirection: 'column'
      } }, children: [{ type: 'lanhublock',
        style: { marginTop: -99 },
        props: { style: { position: 'relative', width: 216, height, marginTop: 0 },
          styleObj: { marginTop: String(marginTop) } },
        styleObj: { marginTop: -7 },
        rowDims: { left: 0, top: 1, width: 216, height }
      }] }
    ] };
    const before = JSON.stringify(schema);
    const sidebar = () => buildTreeData(schema)[0].children[1].children[0];
    assert.equal(sidebar().style.marginTop, marginTop);
    assert.equal(JSON.parse(stringifyNodeForCopy(sidebar())).style.marginTop, marginTop);
    assert.equal(JSON.stringify(schema), before);
    delete schema.children[1].children[0].props.styleObj;
    assert.equal(sidebar().style.marginTop, -7);
    delete schema.children[1].children[0].styleObj;
    assert.equal(sidebar().style.marginTop, 0);
    delete schema.children[1].children[0].props.style.marginTop;
    assert.equal(sidebar().style.marginTop, undefined);
  }
});

test('source paint order keeps header above a later negative-margin sidebar without stacking layout wrappers', () => {
  const schema = { type: 'lanhupage', props: { style: {
    position: 'relative', display: 'flex', flexDirection: 'column'
  } }, children: [
    { type: 'lanhublock', style: { zIndex: 1 }, props: { style: {
      position: 'relative', display: 'flex', flexDirection: 'column'
    } }, children: [{ type: 'lanhublock', style: { zIndex: 33 }, props: { style: {
      display: 'flex', backgroundColor: '#123', height: 64
    } }, children: [{ type: 'lanhutext', data: { value: 'Header logo' } }] }] },
    { type: 'lanhublock', style: { zIndex: 1 }, props: { style: {
      position: 'absolute', top: 1016, display: 'flex', flexDirection: 'column'
    } }, children: [{ type: 'lanhublock', style: { zIndex: 4, marginTop: -99 },
      props: { style: { position: 'relative', backgroundColor: '#234', width: 216, height: 1087, marginTop: 0 },
        styleObj: { marginTop: -1015 } } }] }
  ] };
  const before = JSON.stringify(schema);
  const [root] = buildTreeData(schema);
  assert.equal(root.children[0].style.zIndex, undefined);
  assert.equal(root.children[1].style.zIndex, undefined);
  assert.equal(root.children[0].children[0].style.zIndex, 33);
  assert.equal(root.children[1].children[0].style.zIndex, 4);
  assert.equal(root.children[1].children[0].style.marginTop, -1015);
  assert.equal(root.children[1].style.top, 1016);
  assert.equal(JSON.stringify(schema), before);
});

test('paint-order fallback honors explicit style precedence and does not invent stacking for nonpainted or nonpositioned boxes', () => {
  const band = { type: 'lanhublock', style: { zIndex: 33, top: 999 },
    props: { style: { backgroundColor: '#123', position: 'relative' } } };
  for (const patch of [{ zIndex: 0 }, { zIndex: -1 }]) {
    assert.equal(buildTreeData({ ...band, props: { style: { ...band.props.style, ...patch } } })[0].style.zIndex, patch.zIndex);
  }
  assert.equal(buildTreeData({ ...band, styleObj: { zIndex: 7 }, props: {
    ...band.props, styleObj: { zIndex: 8 }
  } })[0].style.zIndex, 8);
  for (const style of [{ position: 'relative' }, { backgroundColor: '#123' },
    { position: 'relative', backgroundColor: 'transparent' },
    { position: 'relative', backgroundColor: 'rgba(0,0,0,0.000000)' }]) {
    assert.equal(buildTreeData({ ...band, props: { style } })[0].style.zIndex, undefined);
  }
  const [node] = buildTreeData(band);
  assert.equal(node.style.zIndex, 33);
  assert.equal(node.style.top, undefined);
});

test('legitimate negative overlap margins and shorthand order survive parsing and copying', () => {
  const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
  for (const style of [
    { marginTop: '-8px', marginLeft: -4 },
    { margin: '-8px 0 0 -4px', marginTop: -2 },
    { marginTop: -2, margin: '-8px 0 0 -4px' }
  ]) {
    const schema = { type: 'lanhublock', props: { style: {
      display: 'flex', flexDirection: 'column'
    } }, children: [
      { type: 'lanhublock', props: { style: { height: 32 } } },
      { type: 'lanhublock', props: { style }, rowDims: { left: -4, top: 24, width: 32, height: 32 } }
    ] };
    const before = JSON.stringify(schema);
    const node = buildTreeData(schema)[0].children[1];
    const copied = JSON.parse(stringifyNodeForCopy(node));
    assert.deepEqual(copied.style, { ...style, boxSizing: 'border-box' });
    assert.deepEqual(Object.keys(copied.style), [...Object.keys(style), 'boxSizing']);
    assert.equal(JSON.stringify(schema), before);
  }
});

test('loop nthConfig removes trailing grid gutters without changing template bounds or input', () => {
  const schema = { type: 'lanhublock', loopType: true, loopData: [{}, {}, {}, {}],
    props: { style: { width: 326, height: 160, display: 'flex', flexWrap: 'wrap' } },
    children: [{ type: 'lanhublock', nthConfig: ['nth-child(2n)', 'nth-last-child(-n+2)'],
      rowDims: { left: 24, top: 498, width: 155, height: 72 },
      props: { style: { width: 155, height: 72, margin: '0 16px 16px 0' } },
      children: [{ type: 'lanhublock', props: { style: { marginRight: 7 } } }] }] };
  const before = JSON.stringify(schema);
  const cards = buildTreeData(schema)[0].children;
  assert.deepEqual(cards.map((c) => c.style.marginRight ?? 16), [16, 0, 16, 0]);
  assert.deepEqual(cards.map((c) => c.style.marginBottom ?? 16), [16, 16, 0, 0]);
  assert.ok(cards.every((c) => c.style.width === 155 && c.bounds.top === 498));
  assert.ok(cards.every((c) => c.children[0].style.marginRight === 7));
  assert.equal(cards[0].style.width + 16 + cards[1].style.width, 326);
  assert.equal(JSON.stringify(schema), before);
});

test('nthConfig edge resets follow shorthand declarations and use emitted item positions', () => {
  const [root] = buildTreeData({ loopType: true, loop: [{}, {}, {}], children: [
    { type: 'lanhublock', nthConfig: ['nth-child(2n)', 'nth-last-child(-n+2)'],
      props: { style: { marginRight: 9, marginBottom: 9, margin: '0 16px 16px 0' } } }
  ] });
  const second = root.children[1].style;
  assert.equal(second.marginRight, 0);
  assert.equal(second.marginBottom, 0);
  assert.ok(Object.keys(second).indexOf('marginRight') > Object.keys(second).indexOf('margin'));
  assert.ok(Object.keys(second).indexOf('marginBottom') > Object.keys(second).indexOf('margin'));
  assert.equal(root.children[2].style.marginRight, 9);
  assert.equal(root.children[2].style.marginBottom, 0);
  assert.doesNotThrow(() => buildTreeData({ loopType: true, loop: [{}], children: [null] }));
});

test('nthConfig is conservative outside a single unconditional expanded template', () => {
  const template = { type: 'lanhublock', nthConfig: ['nth-child(2n)', 'nth-last-child(-n+2)'],
    style: { marginRight: 16, marginBottom: 16 } };
  assert.equal(buildTreeData(template)[0].style.marginRight, 16);
  for (const children of [[template, template], [{ ...template, condition: 'item.show === true' }]]) {
    const [root] = buildTreeData({ loopType: true, loop: [{ show: true }, { show: true }], children });
    assert.ok(root.children.every((c) => c.style.marginRight === 16 && c.style.marginBottom === 16));
  }
  const [root] = buildTreeData({ loopType: true, loop: [{}, {}, {}], children: [
    { ...template, nthConfig: ['nth-child(2n+1)', 'unknown', 'nth-child(0n)'] }
  ] });
  assert.ok(root.children.every((c) => c.style.marginRight === 16 && c.style.marginBottom === 16));
});

test('special slots resolve nested text, images and styles only for matching loop items', () => {
  const items = [
    { slot3: 3 },
    { slot1: 1, slot2: 2, specialSlot1: { lanhutext0: '隐患说明' },
      specialSlot2: { lanhutext0: '行业高频隐患', lanhuimage0: 'https://example.com/industry.png', color: '#f80' } },
    { slot1: 1, slot2: 2, specialSlot1: { lanhutext0: '重复问题说明' },
      specialSlot2: { lanhutext0: '重复问题提醒', lanhuimage0: 'https://example.com/repeated.png', color: '#0b2' } }
  ];
  const schema = { loopType: true, loopData: items, children: [{ type: 'lanhublock', loop: items, children: [
    { type: 'lanhutext', condition: 'this.item.slot3 === 3', props: { text: '第一张卡片' } },
    { type: 'lanhublock', condition: 'this.item.slot2 === 2', children: [
      { type: 'lanhuimage', props: { src: 'this.item.specialSlot2.lanhuimage0' } },
      { type: 'lanhutext', props: { text: 'item.specialSlot2.lanhutext0',
        styleObj: { color: 'this.item.specialSlot2.color' } } }
    ] },
    { type: 'lanhutext', condition: 'this.item.slot1 === 1', props: { text: 'this.item.specialSlot1.lanhutext0' } }
  ] }] };
  const before = JSON.stringify(schema);
  const [root] = buildTreeData(schema);
  assert.deepEqual(root.children[0].children.map((n) => n.text), ['第一张卡片']);
  for (const [index, item] of items.entries()) {
    if (index === 0) continue;
    const [header, description] = root.children[index].children;
    assert.equal(header.children[0].src, item.specialSlot2.lanhuimage0);
    assert.equal(header.children[1].text, item.specialSlot2.lanhutext0);
    assert.equal(header.children[1].style.color, item.specialSlot2.color);
    assert.equal(description.text, item.specialSlot1.lanhutext0);
  }
  assert.equal(JSON.stringify(schema), before);
});

test('loop conditions use strict literal comparisons and never execute expressions', () => {
  const conditions = [
    ['item.n === 2', true], ['this.item.n === "2"', false], ['item.n !== 2', false],
    ["item.label === '标题'", true], ['item.flag === false', true], ['item.empty === null', true],
    ['item.missing === 1', false], ['item.nested.n === 0', true],
    ['item.n === 2 || alert(1)', true], ['item.n === invalid()', true]
  ];
  for (const [condition, visible] of conditions) {
    const [root] = buildTreeData({ loopType: true,
      loop: [{ n: 2, label: '标题', flag: false, empty: null, nested: { n: 0 } }],
      children: [{ condition, type: 'lanhutext', props: { text: '内容' } }] });
    assert.equal(root.children.length, visible ? 1 : 0, condition);
  }
  assert.equal(buildTreeData({ condition: 'item.n === 2', type: 'lanhutext' }).length, 1);
});

test('nested bindings preserve missing paths and reject inherited or prototype properties', () => {
  const item = Object.assign(Object.create({ inherited: { text: 'unsafe' } }),
    { nested: { zero: 0, flag: false, text: '' } });
  const bindings = ['item.missing.text', 'this.item.inherited.text', 'item.__proto__.text',
    'item.constructor.name', 'item.nested.zero', 'item.nested.flag', 'item.nested.text'];
  const [root] = buildTreeData({ loopType: true, loop: [item], children: bindings.map((text) => (
    { type: 'lanhutext', props: { text } }
  )) });
  assert.deepEqual(root.children.map((n) => n.text), [...bindings.slice(0, 4), 0, false, '']);
});

test('A13 adds solid only to a single width plus color border', () => {
  assert.equal(normalizeBorder('1px  rgba(39,122,255,1)'), '1px solid rgba(39,122,255,1)');
  for (const value of ['1px solid rgba(39,122,255,1)', '1px  rgba(39,122,255,1) 1px',
    '1px none red', 'inherit', 'var(--border)', '1px', 'red', '1px #12345']) {
    assert.equal(normalizeBorder(value), value);
  }
  const schema = { style: { border: '1px  rgba(0,180,42,1)' } };
  assert.equal(buildTreeData(schema)[0].style.border, '1px solid rgba(0,180,42,1)');
  assert.equal(schema.style.border, '1px  rgba(0,180,42,1)');
});
test('numeric DDS dash lengths become legal border shorthands in copied output', () => {
  const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
  // 4996c206, 0/0/0/1/4/2: source layer 68E76FF7 has dash: [6]
  // and borderOptions.dashPattern: ['6']; schema incorrectly embeds it as a CSS style.
  const raw = '1px 6 rgba(151,151,151,1)';
  for (const key of ['border', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'outline']) {
    const schema = { type: 'lanhublock', props: { style: {
      [key]: raw, borderRadius: '4px', width: 608, height: 168
    } } };
    const before = JSON.stringify(schema);
    const [node] = buildTreeData(schema);
    const copied = JSON.parse(stringifyNodeForCopy(node));
    assert.equal(copied.style[key], '1px dashed rgba(151,151,151,1)', key);
    assert.doesNotMatch(copied.style[key], /\s6\s/);
    assert.equal(copied.style.borderRadius, '4px');
    assert.equal(JSON.stringify(schema), before);
    for (const value of ['1px solid #999', '2px dotted red', 'none', 'var(--border)', 'inherit']) {
      assert.equal(buildTreeData({ style: { [key]: value } })[0].style[key], value);
    }
  }
  const [loop] = buildTreeData({ loopType: true, loop: [{ border: raw }],
    children: [{ props: { styleObj: { border: 'this.item.border' } } }] });
  assert.equal(loop.children[0].style.border, '1px dashed rgba(151,151,151,1)');
});

test('comma-separated DDS dash lengths become legal dashed border shorthands', () => {
  const raw = '0.6px 2,2 rgba(238,58,43,1)';
  for (const key of ['border', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'outline']) {
    const schema = { type: 'lanhublock', props: { style: {
      [key]: raw, borderRadius: '50%', width: 94, height: 94
    } } };
    const before = JSON.stringify(schema);
    const [node] = buildTreeData(schema);
    assert.equal(node.style[key], '0.6px dashed rgba(238,58,43,1)', key);
    assert.equal(JSON.stringify(schema), before, key);
  }
  for (const [value, expected] of [
    ['1px 2,2 #fff', '1px dashed #fff'],
    ['0.5rem 2, 2, 2, 2 rgba(1,2,3,0.5)', '0.5rem dashed rgba(1,2,3,0.5)'],
  ]) assert.equal(normalizeDashBorder(value), expected, value);
  for (const value of ['1px 2,0 rgba(1,2,3,1)', '1px 2, rgba(1,2,3,1)', '1px ,2 rgba(1,2,3,1)',
    '1px 2,,2 rgba(1,2,3,1)', '1px 2,2', '1px 2,2 #12345', '1px 2,2 red', '1px solid rgba(1,2,3,1)']) {
    assert.equal(normalizeDashBorder(value), value, value);
  }
});

test('ISSUE-1 appends transparent only to explicit width and colorless border style', () => {
  for (const borderStyle of ['solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset']) {
    assert.equal(normalizeBorder(`1px ${borderStyle} `), `1px ${borderStyle} transparent`);
  }
  assert.equal(normalizeBorder('0.5rem\tdashed'), '0.5rem dashed transparent');
  for (const value of ['1px solid rgba(39,122,255,1)', '1px solid #fff', '1px', 'none', 'var(--x)',
    '1px  solid #fff ', '1px hidden', '1px none', 'solid', 'var(--width) solid', '1px solid var(--x)', null, 0]) {
    assert.equal(normalizeBorder(value), value);
  }
  const schema = { props: { style: { border: '1px solid ' } }, loopType: true,
    loop: [{ border: '2px dotted' }],
    children: [{ props: { styleObj: { border: 'this.item.border' } } }] };
  const before = JSON.stringify(schema);
  const [node] = buildTreeData(schema);
  assert.equal(node.style.border, '1px solid transparent');
  assert.equal(node.children[0].style.border, '2px dotted transparent');
  assert.equal(JSON.stringify(schema), before);
});

test('image backgrounds without CSS radii omit redundant rectangular borders in copied output', () => {
  const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
  for (const key of ['background', 'backgroundImage']) {
    for (const image of ['https://example.com/card.png', 'data:image/svg+xml,%3Csvg%2F%3E']) {
      const style = { [key]: `url("${image}") 0px 0px no-repeat`, backgroundSize: '343px 527px',
        border: '1px solid rgba(255,255,255,1)', padding: '4px', width: 343, height: 527 };
      const schema = { type: 'lanhublock', props: { style },
        children: [{ type: 'lanhutext', value: '内容' }] };
      const before = JSON.stringify(schema);
      const [node] = buildTreeData(schema);
      const { border, ...expected } = style;
      assert.equal(border, '1px solid rgba(255,255,255,1)');
      assert.deepEqual(node.style, { ...expected, boxSizing: 'border-box' });
      const copied = JSON.parse(stringifyNodeForCopy(node));
      assert.equal(Object.hasOwn(copied.style, 'border'), false);
      assert.equal(copied.children[0].text, '内容');
      assert.equal(JSON.stringify(schema), before);
    }
  }
  const [loop] = buildTreeData({ loopType: true, loop: [{ bg: 'url(card.png)', border: '1px  #fff' }],
    children: [{ props: { styleObj: { background: 'this.item.bg', border: 'this.item.border' } } }] });
  assert.equal(loop.children[0].style.background, 'url(card.png)');
  assert.equal(loop.children[0].style.border, undefined);
});

test('real borders remain for CSS radii, pure color backgrounds and image elements', () => {
  const border = '1px  rgba(39,122,255,1)';
  for (const radius of ['2px', '0px', 0]) {
    const [node] = buildTreeData({ style: { background: 'url(button.png)', borderRadius: radius, border } });
    assert.equal(node.style.border, '1px solid rgba(39,122,255,1)');
    assert.equal(node.style.borderRadius, radius);
  }
  for (const key of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']) {
    assert.equal(buildTreeData({ style: { background: 'url(card.png)', [key]: '2px', border } })[0].style.border,
      '1px solid rgba(39,122,255,1)');
  }
  for (const background of ['rgba(0,180,42,0.1)', 'linear-gradient(red, blue)', 'none']) {
    const [node] = buildTreeData({ style: { background, border: '1px  rgba(0,180,42,1)' } });
    assert.equal(node.style.border, '1px solid rgba(0,180,42,1)');
  }
  const [image] = buildTreeData({ type: 'lanhuimage', value: 'card.png', style: { border } });
  assert.equal(image.style.border, '1px solid rgba(39,122,255,1)');
});

test('border cleanup follows conversion and never opens a previously rejected conversion path', () => {
  const { buildLayerDataIndex, resolveVectorStyles } = require('../../src/extension/vector-composition.mts');
  const url = 'https://example.com/rectangle.png';
  const frame = { x: 0, y: 0, width: 100, height: 40 };
  const layer = { type: 'shape', ddsType: 'rectangle', radius: [4],
    layerOriginFrame: frame, ddsOriginFrame: frame, ddsImage: { imageUrl: url },
    fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }] };
  const style = { background: `url(${url})`, border: '1px solid rgba(39,122,255,1)' };
  const [rounded] = buildTreeData({ style }, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.equal(rounded.style.background, 'rgba(255,255,255,1)');
  assert.equal(rounded.style.borderRadius, '4px');
  assert.equal(rounded.style.border, style.border);
  assert.equal(rounded.convertedFrom.sourceStyle.border, style.border);

  const fractional = { ...layer, layerOriginFrame: { ...frame, width: 100.5 },
    ddsOriginFrame: { ...frame, width: 101 },
    borders: [{ type: 'color', position: 'inside', thickness: 1, color: { r: 39, g: 122, b: 255, a: 1 } }] };
  const index = buildLayerDataIndex({ info: [fractional] });
  assert.ok(resolveVectorStyles(style.background, index, {}).background.startsWith('url("data:image/svg+xml,'));
  assert.equal(resolveVectorStyles(style.background, index, style), null);
  const [fallback] = buildTreeData({ style }, null, { layerDataIndex: index });
  assert.equal(fallback.style.background, style.background);
  assert.equal(fallback.style.border, undefined);
  assert.equal(fallback.convertedFrom, undefined);
});

test('border spacing uses design bounds to remove only duplicated edge insets', () => {
  const schema = { style: { display: 'flex', flexDirection: 'column', position: 'relative',
    width: 250, height: 178, border: '1px solid #eee' },
  rowDims: { left: 1150, top: 605, width: 250, height: 178 }, children: [
    { style: { width: 248, height: 68, margin: '1px 0 0 1px' },
      rowDims: { left: 1151, top: 606, width: 248, height: 68 } },
    { style: { width: 226, height: 26, margin: '10px 0 12px 12px' },
      rowDims: { left: 1162, top: 745, width: 226, height: 26 } },
    { style: { position: 'absolute', top: 12, left: 12, width: 10, height: 10 },
      rowDims: { left: 1162, top: 617, width: 10, height: 10 } }
  ] };
  const original = JSON.stringify(schema);
  const [node] = buildTreeData(schema);
  assert.equal(node.style.border, '1px solid #eee');
  assert.equal(node.children[0].style.marginTop, 0);
  assert.equal(node.children[0].style.marginLeft, 0);
  assert.equal(node.children[1].style.marginLeft, 11);
  assert.equal(node.children[1].style.marginBottom, 11);
  assert.equal(node.children[1].style.margin, '10px 0 12px 12px'); // sibling gap is unchanged
  assert.equal(node.children[2].style.left, 11);
  assert.equal(node.children[2].style.top, 11);
  assert.equal(JSON.stringify(schema), original);
});

test('border spacing supports row layouts, fractional borders, padding and margin longhands', () => {
  const [node] = buildTreeData({ style: { display: 'flex', width: 100, height: 40,
    border: '0.5px solid #eee', padding: '2px 3px' },
  rowDims: { left: 0, top: 0, width: 100, height: 40 }, children: [
    { style: { margin: '2px 4px', marginLeft: 5, width: 88, height: 36 },
      rowDims: { left: 8, top: 4, width: 88, height: 36 } }
  ] });
  assert.equal(node.children[0].style.marginLeft, 4.5);
  assert.equal(node.children[0].style.marginTop, 1.5);
  assert.equal(node.children[0].style.marginRight, undefined);
});

test('border spacing honors shorthand order and does not subtract a border twice', () => {
  const raw = { style: { display: 'flex', flexDirection: 'column', width: 100, height: 40,
    border: '1px solid #eee' }, rowDims: { left: 0, top: 0, width: 100, height: 40 }, children: [
    { style: { marginLeft: 8, marginTop: 9, margin: '2px', width: 90, height: 20 },
      rowDims: { left: 2, top: 2, width: 90, height: 20 } }
  ] };
  const [first] = buildTreeData(raw);
  const child = first.children[0];
  assert.equal(child.style.marginLeft, 1);
  assert.equal(child.style.marginTop, 1);
  const keys = Object.keys(child.style);
  assert.ok(keys.indexOf('marginLeft') > keys.indexOf('margin'));
  assert.ok(keys.indexOf('marginTop') > keys.indexOf('margin'));
  const [second] = buildTreeData({ ...raw, children: [{ ...raw.children[0], style: child.style }] });
  assert.deepEqual(second.children[0].style, child.style);
});

test('border spacing compensates both proven main edges in centered shrink-sensitive cards', () => {
  const [node] = buildTreeData({ style: { display: 'flex', flexDirection: 'column',
    justifyContent: 'flex-center', width: 105, height: 96, border: '1px solid #eee' },
  rowDims: { left: 0, top: 0, width: 105, height: 96 }, children: [
    { type: 'lanhutext', value: '李总', style: { width: 28, height: 20, margin: '8px 0 0 8px' },
      rowDims: { left: 8, top: 8, width: 28, height: 20 } },
    { style: { display: 'flex', width: 97, height: 24, margin: '36px 0 8px 8px' },
      rowDims: { left: 8, top: 64, width: 97, height: 24 } }
  ] });
  assert.equal(node.style.justifyContent, 'center');
  assert.equal(node.children[0].style.marginTop, 7);
  assert.equal(node.children[1].style.marginBottom, 7);
  assert.equal(node.children[1].style.margin, '36px 0 8px 8px');
});

test('border spacing preserves content-origin margins and unproven layouts', () => {
  const base = { style: { display: 'flex', flexDirection: 'column', width: 100, height: 40,
    border: '1px solid #eee' }, rowDims: { left: 0, top: 0, width: 100, height: 40 },
  children: [{ style: { width: 90, height: 20, margin: '2px' },
    rowDims: { left: 3, top: 3, width: 90, height: 20 } }] };
  const unchanged = (schema) => {
    const [node] = buildTreeData(schema);
    for (const key of ['marginTop', 'marginLeft', 'marginBottom', 'marginRight']) {
      assert.equal(node.children[0].style[key], undefined);
    }
  };
  unchanged(base);
  const duplicate = { ...base, children: [{ ...base.children[0],
    rowDims: { left: 2, top: 2, width: 90, height: 20 } }] };
  for (const style of [{ flexWrap: 'wrap' }, { flexDirection: 'column-reverse' }, { boxSizing: 'content-box' },
    { transform: 'scale(2)' }, { borderLeftWidth: 2 }, { width: '100%' },
    { justifyContent: 'center', alignItems: 'center' }, { padding: 'auto' }]) {
    unchanged({ ...duplicate, style: { ...duplicate.style, ...style } });
  }
  unchanged({ ...duplicate, rowDims: undefined });
  unchanged({ ...duplicate, children: [{ ...duplicate.children[0], rowDims: undefined }] });
  unchanged({ ...duplicate, children: [{ ...duplicate.children[0], style: { margin: 'auto' } }] });
  const [loop] = buildTreeData({ ...duplicate, loopType: true, loop: [{}, {}] });
  assert.equal(loop.children[0].style.marginLeft, undefined);
});

test('ISSUE-2 normalizes supported flex-prefixed alignment keywords', () => {
  const keys = ['justifyContent', 'alignItems', 'alignContent', 'alignSelf'];
  for (const key of keys) {
    assert.equal(buildTreeData({ style: { [key]: 'flex-center' } })[0].style[key], 'center');
    assert.equal(buildTreeData({ style: { [key]: 'FLEX-CENTER' } })[0].style[key], 'CENTER');
    for (const value of ['flex-start', 'flex-end', 'FLEX-START', 'FLEX-END']) {
      assert.equal(buildTreeData({ style: { [key]: value } })[0].style[key], value.slice(5));
    }
    for (const value of ['start', 'end', 'center', 'normal', 'stretch', 'inherit',
      ' flex-end ', 'safe center', 'var(--alignment)', 'flex-unknown', null, 0]) {
      assert.equal(buildTreeData({ style: { [key]: value } })[0].style[key], value);
    }
  }
  for (const key of ['justifyContent', 'alignContent']) {
    assert.equal(buildTreeData({ style: { [key]: 'space-between' } })[0].style[key], 'space-between');
    assert.equal(buildTreeData({ style: { [key]: 'flex-space-between' } })[0].style[key], 'space-between');
  }
  for (const key of ['alignItems', 'alignSelf']) {
    assert.equal(buildTreeData({ style: { [key]: 'flex-space-between' } })[0].style[key], 'flex-space-between');
  }
  for (const key of ['color', 'display', 'flexDirection', 'justifyItems']) {
    for (const value of ['flex-center', 'flex-start', 'flex-end']) {
      assert.equal(buildTreeData({ style: { [key]: value } })[0].style[key], value);
    }
  }
  const schema = { loopType: true, loop: [{ alignment: 'flex-center' }],
    children: [{ props: { styleObj: { alignItems: 'this.item.alignment' } } }] };
  const before = JSON.stringify(schema);
  assert.equal(buildTreeData(schema)[0].children[0].style.alignItems, 'center');
  assert.equal(JSON.stringify(schema), before);
});

test('ISSUE-2 supports other flex-prefixed alignment keywords per property', () => {
  const cases = [
    ['justifyContent', ['space-around', 'space-evenly', 'stretch', 'left', 'right'],
      ['flex-auto', 'flex-baseline', 'flex-self-start']],
    ['alignItems', ['stretch', 'baseline', 'self-start', 'self-end'],
      ['flex-space-around', 'flex-space-evenly', 'flex-left', 'flex-auto']],
    ['alignContent', ['space-around', 'space-evenly', 'stretch', 'baseline'],
      ['flex-auto', 'flex-left', 'flex-self-start']],
    ['alignSelf', ['stretch', 'baseline', 'auto', 'self-start', 'self-end'],
      ['flex-space-around', 'flex-space-evenly', 'flex-left']]
  ];
  for (const [key, keywords, unchanged] of cases) {
    for (const keyword of keywords) {
      const value = `flex-${keyword}`;
      assert.equal(buildTreeData({ style: { [key]: value } })[0].style[key], keyword, `${key}: ${value}`);
    }
    for (const value of unchanged) {
      assert.equal(buildTreeData({ style: { [key]: value } })[0].style[key], value, `${key}: ${value}`);
    }
  }
  assert.equal(buildTreeData({ style: { justifyContent: 'FLEX-SPACE-AROUND' } })[0].style.justifyContent, 'SPACE-AROUND');
});

test('A4 normalizes bare numeric lengths after binding but keeps CSS expressions and unitless properties', () => {
  const [node] = buildTreeData({ style: { fontSize: '0', width: '100%', height: '24',
    margin: '10px 0', fontWeight: '500', opacity: '0.5', lineHeight: '1.5',
    paddingLeft: ' 4 ', letterSpacing: '-0.25', top: 'calc(100% - 2px)' },
    children: [{ type: 'lanhutext', style: { fontSize: '14' }, value: '可见文字' }] });
  assert.equal(node.style.fontSize, 0);
  assert.equal(node.children[0].style.fontSize, 14);
  assert.equal(node.style.height, 24);
  assert.equal(node.style.lineHeight, 1.5);
  assert.equal(node.style.paddingLeft, 4);
  assert.equal(node.style.letterSpacing, -0.25);
  assert.equal(node.style.width, '100%');
  assert.equal(node.style.margin, '10px 0');
  assert.equal(node.style.top, 'calc(100% - 2px)');
  assert.equal(node.style.fontWeight, '500');
  assert.equal(node.style.opacity, '0.5');
});

test('multi-run text wrappers retain their explicit source font size instead of a generated zero-size strut', () => {
  const fixture = require('../fixtures/zero-font-text-runs.json');
  const before = JSON.stringify(fixture);
  const [node] = buildTreeData(fixture);
  assert.equal(node.style.fontSize, 14);
  assert.equal(node.style.lineHeight, 22);
  assert.equal(node.children[0].style.display, 'inline');
  assert.equal(node.children[0].text + node.children[1].text, fixture.data.value);
  assert.equal(JSON.stringify(fixture), before);
});

test('preserves explicit zero font sizes unless a complete homogeneous source text run proves the replacement', () => {
  const fixture = require('../fixtures/zero-font-text-runs.json');
  for (const change of [
    (node) => { delete node.style.fontSize; },
    (node) => { node.style.fontSize = 0; },
    (node) => { node.data.value = 'different content'; },
    (node) => { node.children[1].type = 'lanhublock'; },
    (node) => { node.children[1].props.style.fontSize = 18; },
    (node) => { node.children[1].props.style.lineHeight = 24; },
    (node) => { node.children[1].rowDims.top += 1; },
    (node) => { node.children[1].condition = 'item.show === true'; },
    (node) => { node.loopType = true; },
    (node) => { node.props.styleObj = { fontSize: 0 }; },
    (node) => { node.children.push(null); }
  ]) {
    const node = structuredClone(fixture);
    change(node);
    assert.equal(buildTreeData(node)[0].style.fontSize, 0, change.toString());
  }
});

test('A6 copied text declares HTML format without changing entities or line breaks', () => {
  const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
  const [root] = buildTreeData({ children: [
    { type: 'lanhutext', value: '保持&nbsp;空格<br/>换行' }
  ] });
  const copied = JSON.parse(stringifyNodeForCopy(root));
  assert.equal(copied.children[0].text, '保持&nbsp;空格<br/>换行');
  assert.equal(copied.children[0].textFormat, 'html');
});

test('A7 reports actual image rewrite coverage including backgrounds, loops and missing mappings', () => {
  const { normalizeImageData, getImageRewriteStats } = require('../../src/extension/design-conversion.mts');
  const imageData = normalizeImageData({ info: [
    { image: { imageUrl: 'https://origin.test/a.png', width: 10, height: 20 },
      ddsImage: { imageUrl: 'https://dds.test/a.png' } },
    { image: { imageUrl: 'https://origin.test/only.png' } },
    { ddsImage: { imageUrl: 'https://dds.test/only.png' } },
    { image: { imageUrl: 'https://origin.test/invalid.png' },
      ddsImage: { imageUrl: 'https://dds.test/invalid.png' } }
  ] });
  const tree = buildTreeData({ style: { background: 'url(https://dds.test/a.png)' },
    loopType: true, loop: [{}, {}], children: [
      { type: 'lanhuimage', value: 'https://dds.test/a.png' },
      { type: 'lanhuimage', value: 'https://dds.test/missing.png' },
      { type: 'lanhuimage', value: 'https://dds.test/invalid.png' }
    ] }, imageData, { imageScale: 2, imageFormat: 'webp' });
  assert.deepEqual(getImageRewriteStats(tree, imageData, { imageScale: 2, imageFormat: 'webp' }),
    { total: 7, rewritten: 3 });
  assert.deepEqual(getImageRewriteStats(tree, {}), { total: 7, rewritten: 0 });
  assert.deepEqual(getImageRewriteStats(tree, imageData, { imageScale: 1, imageFormat: 'png' }),
    { total: 7, rewritten: 0 });
  assert.deepEqual(getImageRewriteStats([], imageData), { total: 0, rewritten: 0 });
});

test('merge_image references count individually as unrewritten without changing exported nodes', () => {
  const { getImageRewriteStats } = require('../../src/extension/design-conversion.mts');
  const fixture = require('../fixtures/image-rewrite-coverage.json');
  const before = JSON.stringify(fixture);
  const thumbnail = fixture.children[1].value;
  const images = { [thumbnail]: { image: thumbnail, width: 10, height: 20 } };
  for (const imageScale of [2, 1, 2]) {
    const options = { imageScale, imageFormat: 'png' };
    const tree = buildTreeData(fixture, images, options);
    const exported = JSON.stringify(tree);
    const stats = getImageRewriteStats(tree, images, options);
    assert.deepEqual(stats, { total: 4, rewritten: 1 });
    assert.equal(stats.total - stats.rewritten, 3);
    assert.equal(tree[0].style.backgroundImage, fixture.style.backgroundImage);
    assert.equal(tree[0].children[0].src, fixture.children[0].value);
    assert.match(tree[0].children[1].src,
      new RegExp(`x-oss-process=image/resize,w_${10 * imageScale},h_${20 * imageScale}/format,png$`));
    assert.equal(JSON.stringify(tree), exported);
  }
  assert.equal(JSON.stringify(fixture), before);
  // An existing real fixture also retains its unmapped merged backgrounds.
  const realTree = require('../fixtures/audit-merged-crop-mask.json').nodes
    .flatMap(node => buildTreeData(node));
  const realStats = getImageRewriteStats(realTree, {});
  assert.ok(realStats.total > 0);
  assert.equal(realStats.rewritten, 0);
});

test('restores a verified omitted leading artboard group without moving absolute page children', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const fixture = require('../fixtures/omitted-page-band.json');
  const before = JSON.stringify(fixture);
  const index = buildLayerDataIndex(fixture.layers);
  // The page supplement must also survive the background session's JSON storage.
  const [page] = buildTreeData(fixture.schema, {}, { layerDataIndex: JSON.parse(JSON.stringify(index)) });
  assert.equal(page.children.length, 4);
  const band = page.children[0];
  assert.equal(band.style.height, 44);
  assert.equal(band.style.flexShrink, 0);
  assert.equal(band.style.position, 'relative');
  assert.equal(band.children[1].type, 'image');
  assert.equal(band.children[1].style.left, 293);
  assert.equal(band.children[2].children[1].text, '9:27');
  assert.equal(band.children[2].children[1].style.fontFamily, 'PingFangSC-Semibold');
  assert.equal(page.children[1].bounds.top, 44);
  assert.equal(page.children[3].style.top, 716);
  assert.equal(page.style.paddingTop, 0);
  assert.equal(JSON.stringify(fixture), before);
  // Panel-only identities must not pretend to be official schema DOM ids.
  assert.equal(band.id, '');
  assert.ok(band.treeKey);
});

test('does not infer page gaps from bounds alone or duplicate represented/unsafe artboard layers', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const fixture = require('../fixtures/omitted-page-band.json');
  assert.equal(buildTreeData(fixture.schema)[0].children.length, 3);
  const cases = [
    (schema) => { schema.layerId = 'other-page'; },
    (schema) => { schema.type = 'lanhublock'; },
    (schema) => { schema.props.style.paddingTop = 44; },
    (schema) => { schema.props.style.justifyContent = 'center'; },
    (schema) => { schema.props.style.flexDirection = 'column-reverse'; },
    (schema) => { schema.props.style.gap = 4; },
    (schema) => { schema.children[0].props.style.marginTop = 44; },
    (schema) => { schema.children[0].rowDims.top = 45; },
    (schema) => { schema.children[0].props.style.position = 'relative'; schema.children[0].props.style.top = 44; },
    (schema) => { schema.children[0].loopType = true; schema.children[0].loop = [{}]; },
    (schema) => { schema.children[2].props.style.top = 0; schema.children[2].rowDims.top = 0; },
    (schema) => { schema.rowDims.height = 700; },
    (schema) => { schema.children[0].layerId = fixture.layers.info.find(l => l.parentID === fixture.layers.ArtboardID).id; },
    (schema, layers) => { layers.info.find(l => l.parentID === layers.ArtboardID).isVisible = false; },
    (schema, layers) => { layers.info.find(l => l.parentID === layers.ArtboardID).rotation = 10; },
    (schema, layers) => { layers.info.push({ ...layers.info.find(l => l.parentID === layers.ArtboardID), id: 'overlapping-band' }); },
    (schema, layers) => { layers.info.find(l => l.type === 'text').font.styles.push({ content: 'unsupported run' }); },
    (schema, layers) => { layers.info.find(l => l.parentID === layers.ArtboardID).layers = {}; },
    (schema, layers) => { layers.info.find(l => l.type === 'text').font.transform = 1; }
  ];
  for (const change of cases) {
    const { schema, layers } = structuredClone(fixture);
    change(schema, layers);
    const [page] = buildTreeData(schema, {}, { layerDataIndex: buildLayerDataIndex(layers) });
    assert.equal(page.children.length, 3, change.toString());
  }
});

test('A9 distinguishes expanded loops from empty templates without changing their children', () => {
  for (const field of ['loop', 'loopData']) {
    const [node] = buildTreeData({ id: 'template', layerId: 'layer', loopType: true,
      [field]: [{ title: '一' }, { title: '二' }],
      children: [{ type: 'lanhutext', value: 'this.item.title' }] });
    assert.equal(node.loopExpandedFrom, 'layer');
    assert.equal(node.loopItemCount, 2);
    assert.deepEqual(node.children.map(child => child.text), ['一', '二']);
    assert.equal(Object.hasOwn(node, 'loopTemplate'), false);
  }
  const [template] = buildTreeData({ loopType: true, loop: [],
    children: [{ type: 'lanhutext', value: 'this.item.title' }] });
  assert.equal(template.loopTemplate, true);
  assert.equal(template.children.length, 1);
  assert.equal(template.children[0].text, 'this.item.title');
  assert.equal(Object.hasOwn(template, 'loopItemCount'), false);
});

test('A10 conversion preserves original sources and background sizing without changing paint or fallback', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const layer = require('../fixtures/translucent-hazard-capsule.json');
  const style = { background: `url(${layer.ddsImage.imageUrl}) -1px 0px no-repeat`,
    backgroundSize: '93px 25px', padding: '2px 10px 3px 4px' };
  const [node] = buildTreeData({ style }, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.equal(node.convertedFrom.sourceImage, layer.ddsImage.imageUrl);
  assert.equal(node.convertedFrom.sourceBackgroundSize, style.backgroundSize);
  assert.deepEqual(node.convertedFrom.sourceStyle, style);
  assert.equal(node.style.background, 'rgba(0,0,0,0.65)');
  assert.equal(node.style.borderRadius, '999px');
  assert.equal(node.style.padding, style.padding);
  const [fallback] = buildTreeData({ style });
  assert.equal(Object.hasOwn(fallback, 'convertedFrom'), false);
  assert_node_style(fallback.style, style);
  const url = 'https://example.com/empty.png';
  const index = buildLayerDataIndex({ info: [
    { ddsType: 'rectangle', ddsImage: { imageUrl: url }, hasClippingMask: true, clippingMaskMode: 0 }
  ] });
  const [image] = buildTreeData({ type: 'lanhuimage', value: url, style: { width: 16, height: 16 } },
    null, { layerDataIndex: index });
  assert.equal(image.type, 'block');
  assert.equal(image.convertedFrom.sourceImage, url);
  assert.deepEqual(image.convertedFrom.sourceStyle, { width: 16, height: 16 });
});

test('A12 preserves complete canvas bounds as metadata without changing layout or fabricating coordinates', () => {
  const rowDims = { left: 12.5, top: -3, width: 108, height: 24, ignored: true };
  const schema = { rowDims, style: { width: 20, marginTop: 8 },
    children: [{ rowDims: { left: 14, top: 0, width: 10, height: 12 } }] };
  const [node] = buildTreeData(schema);
  assert.deepEqual(node.bounds, { left: 12.5, top: -3, width: 108, height: 24 });
  assert.deepEqual(node.children[0].bounds, schema.children[0].rowDims);
  assert_node_style(node.style, schema.style);
  assert.notEqual(node.bounds, rowDims);
  for (const invalid of [undefined, {}, { ...rowDims, left: NaN }, { ...rowDims, width: '108' }]) {
    assert.equal(Object.hasOwn(buildTreeData({ rowDims: invalid })[0], 'bounds'), false);
  }
});

test('PingFangSC-Regular maps to Medium in output without mutating source styles or weights', () => {
  const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
  const schema = { style: { fontFamily: 'PingFangSC-Regular' }, children: [
    { type: 'lanhutext', value: '正文', props: { style: { fontFamily: 'PingFangSC-Regular', fontWeight: 400 } } },
    { type: 'lanhutext', value: '标题', style: { fontFamily: 'PingFangSC-Medium', fontWeight: 500 } }
  ] };
  const before = JSON.stringify(schema);
  const [node] = buildTreeData(schema);
  assert.equal(node.style.fontFamily, 'PingFangSC-Medium');
  assert.equal(node.children[0].style.fontFamily, 'PingFangSC-Medium');
  assert.equal(node.children[0].style.fontWeight, 400);
  assert.equal(node.children[1].style.fontFamily, 'PingFangSC-Medium');
  assert.equal(node.children[1].style.fontWeight, 500);
  assert.equal(JSON.parse(stringifyNodeForCopy(node)).children[0].style.fontFamily, 'PingFangSC-Medium');
  assert.equal(JSON.stringify(schema), before);
});

test('maps Lanhu PostScript font names to the installed family without overriding explicit weights', () => {
  const aliases = [
    ['MicrosoftYaHei', 'Microsoft YaHei', undefined, undefined],
    ['MicrosoftYaHei-Bold', 'Microsoft YaHei', 700, 700],
    ['MicrosoftYaHeiRegular', 'Microsoft YaHei', 'normal', 'normal'],
    ['MicrosoftYaHeiSemibold', 'Microsoft YaHei', 'normal', 600],
    ['AlibabaPuHuiTi-Bold', 'Alibaba PuHuiTi', 700, 700],
    ['AlibabaPuHuiTi_2_95_ExtraBold', '"Alibaba PuHuiTi 3.0"', undefined, 800],
    ['DIN-Bold', 'DIN', 700, 700],
    ['DINPro-Medium', 'DINPro', 500, 500],
    ['FZFW-QingYinTiS-E--GB1-0', 'FZFW Qing Yin TiS E', undefined, undefined],
    ['AdobeHeitiStd-Regular', 'Adobe Heiti Std', undefined, undefined]
  ];
  for (const [source, expected, sourceWeight, expectedWeight] of aliases) {
    const style = { fontFamily: source, fontSize: 16 };
    if (sourceWeight !== undefined) style.fontWeight = sourceWeight;
    const schema = { type: 'lanhutext', value: '字', style };
    const before = JSON.stringify(schema);
    const [node] = buildTreeData(schema);
    assert.equal(node.style.fontFamily, expected, source);
    assert.equal(node.style.fontWeight, expectedWeight, source);
    assert.equal(node.style.fontSize, 16, source);
    assert.equal(JSON.stringify(schema), before, source); // source styles stay untouched
  }
  // A weight the source already stated always wins over the name suffix.
  const [kept] = buildTreeData({ type: 'lanhutext', value: '字',
    style: { fontFamily: 'MicrosoftYaHeiSemibold', fontWeight: 500 } });
  assert.equal(kept.style.fontFamily, 'Microsoft YaHei');
  assert.equal(kept.style.fontWeight, 500);
  const [keptAlibaba] = buildTreeData({ type: 'lanhutext', value: '字',
    style: { fontFamily: 'AlibabaPuHuiTi_2_95_ExtraBold', fontWeight: 500 } });
  assert.equal(keptAlibaba.style.fontFamily, '"Alibaba PuHuiTi 3.0"');
  assert.equal(keptAlibaba.style.fontWeight, 500);
});

test('reports placeholder font names without rewriting them', () => {
  const { getFontRewriteStats } = require('../../src/core/conversion/passes/font-families.mts');
  const [node] = buildTreeData({ type: 'lanhutext', value: '字', style: { fontFamily: 'FontName' } });
  assert.equal(node.style.fontFamily, 'FontName');
  assert.deepEqual(getFontRewriteStats([node]), { total: 1, placeholders: { FontName: 1 } });
  assert.deepEqual(getFontRewriteStats([]), { total: 0, placeholders: {} });
});

test('A3 retains other font names and documents platform limitations', () => {
  const fs = require('node:fs');
  for (const fontFamily of ['PingFangSC-Semibold', 'DingTalk-JinBuTi',
    'AlibabaPuHuiTi-Regular', 'UnknownFont-Regular']) {
    const [node] = buildTreeData({ type: 'lanhutext', value: '换行', style: { fontFamily } });
    assert.equal(node.style.fontFamily, fontFamily);
  }
  const readme = fs.readFileSync(require.resolve('../../README.md'), 'utf8');
  assert.match(readme, /文字排版依赖本机字体/);
  assert.match(readme, /插件无法提供字体文件/);
  assert.match(readme, /跨平台.*换行位置/);
  assert.match(readme, /fontSize: 0.*JSON\/CSS 语义仍为零字号/);
});

test('zero font-size stays literal and is not treated as a downstream adaptation', () => {
  const readme = require('node:fs').readFileSync(require.resolve('../../README.md'), 'utf8');
  assert.match(readme, /忠实消费及机械验证必须输出 `font-size: 0px`/);
  assert.match(readme, /可选的下游外观适配，不是 JSON 契约/);
  assert.match(readme, /不得将该结果作为原样还原的验证证据/);
  const [node] = buildTreeData({ type: 'lanhutext', value: 'zero', props: { style: { fontSize: 0 } } });
  assert.equal(node.style.fontSize, 0);
});

test('A2 keeps explicit boxSizing even when converted outside borders supply their own default', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://example.com/bordered.png';
  const layer = { ddsType: 'rectangle', ddsImage: { imageUrl: url }, radius: [4],
    fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    borders: [{ type: 'color', position: '外边框', thickness: 1, color: { r: 220, g: 224, b: 230, a: 1 } }],
    layerOriginFrame: { x: 1, y: 1, width: 100, height: 40 },
    ddsOriginFrame: { x: 0, y: 0, width: 102, height: 42 } };
  const [node] = buildTreeData({ style: { width: 102, height: 42,
    boxSizing: 'content-box', background: `url(${url})` } },
    null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.equal(node.style.background, 'rgba(255,255,255,1)');
  assert.equal(node.style.boxSizing, 'content-box');
  assert.equal(node.convertedFrom.sourceImage, url);
});

test('A7 does not count a pre-existing image process as a successful rewrite when dimensions are missing', () => {
  const { getImageRewriteStats } = require('../../src/extension/design-conversion.mts');
  const url = 'https://example.com/invalid.png?x-oss-process=image/resize,w_10,h_20/format,png';
  const tree = [{ type: 'image', src: url }];
  const index = { [url]: { image: url } };
  assert.deepEqual(getImageRewriteStats(tree, index), { total: 1, rewritten: 0 });
});

const assert_node_style = (actual, expected) => assert.deepEqual(actual, { boxSizing: 'border-box', ...expected });

test('A2 defaults every parsed node to border-box without overriding explicit values', () => {
  const [root] = buildTreeData({ children: [
    { type: 'lanhutext', value: 'text' }, { type: 'lanhuimage', value: 'local.png' },
    { style: { boxSizing: 'content-box' } }
  ] });
  assert.equal(root.style.boxSizing, 'border-box');
  assert.equal(root.children[0].style.boxSizing, 'border-box');
  assert.equal(root.children[1].style.boxSizing, 'border-box');
  assert.equal(root.children[2].style.boxSizing, 'content-box');
});

test('A1 text explicitly uses inline layout and retains declared dimensions', () => {
  const schema = { type: 'lanhutext', value: '相邻文本', style: { width: 108, height: 24, display: 'block' } };
  const [node] = buildTreeData(schema);
  assert.equal(node.style.display, 'inline');
  assert.equal(node.style.width, 108);
  assert.equal(node.style.height, 24);
  assert.equal(schema.style.display, 'block');
});

test('fixed-size rectangle, gradient and circle image nodes reuse CSS paint without raster sources', () => {
  const { buildLayerDataIndex, resolveVectorStyles } = require('../../src/extension/vector-composition.mts');
  const frame = { x: 10, y: 20, width: 100, height: 40 };
  const url = 'https://example.com/paint.png';
  const rectangle = { ddsType: 'rectangle', ddsImage: { imageUrl: url }, radius: [4],
    layerOriginFrame: frame, ddsOriginFrame: { ...frame },
    fills: [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 0.5 } }] };
  const gradient = { ...rectangle, fills: [{ type: 'gradient', gradient: { type: 'linear',
    from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, colorStops: [
      { position: 0, color: { r: 255, g: 0, b: 0, a: 1 } },
      { position: 1, color: { r: 0, g: 0, b: 255, a: 1 } }
    ] } }] };
  const circle = require('../fixtures/work-record-backgrounds.json').info
    .find((layer) => layer.ddsImage.imageUrl.includes('5d82b217'));
  for (const layer of [rectangle, gradient, circle]) {
    const source = layer.ddsImage.imageUrl;
    const style = { width: layer.ddsOriginFrame.width, height: layer.ddsOriginFrame.height, marginLeft: 8 };
    const index = buildLayerDataIndex({ info: [layer] });
    const schema = { type: 'lanhuimage', data: { value: source }, style,
      children: [{ type: 'lanhutext', data: { value: '保留子节点' } }] };
    const before = JSON.stringify(schema);
    const [node] = buildTreeData(schema, { [source]: { image: 'https://example.com/mapped.png', ...layer.ddsOriginFrame } },
      { layerDataIndex: index, imageScale: 2 });
    assert.equal(node.type, 'block');
    assert.equal(Object.hasOwn(node, 'src'), false);
    assert_node_style(node.style, { ...style, ...resolveVectorStyles(`url(${source})`, index, style) });
    assert.equal(node.children[0].text, '保留子节点');
    assert.equal(JSON.stringify(schema), before);
  }
  const index = buildLayerDataIndex({ info: [rectangle] });
  for (const extra of [{ width: 200 }, { height: undefined }, { width: '100%' },
    { objectFit: 'cover' }, { objectFit: 'contain' }, { objectPosition: 'left top' },
    { background: 'red' }, { backgroundColor: 'red' }, { border: '1px solid black' },
    { borderRadius: '8px' }, { boxShadow: '0 0 2px black' }, { borderWidth: '2px' },
    { borderLeft: '1px solid black' }, { padding: '4px' }]) {
    const style = { width: 100, height: 40, ...extra };
    const [node] = buildTreeData({ type: 'lanhuimage', value: url, style }, null, { layerDataIndex: index });
    assert.equal(node.type, 'image', JSON.stringify(extra));
    assert.equal(node.src, url);
    assert_node_style(node.style, style);
  }
});

test('translucent hazard capsule replaces only its bitmap background and preserves its children', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const layer = require('../fixtures/translucent-hazard-capsule.json');
  const schema = { type: 'lanhublock', id: 'capsule', props: { style: {
    background: `url(${layer.ddsImage.imageUrl}) -1px 0px no-repeat`, backgroundSize: '93px 25px',
    display: 'flex', flexDirection: 'row', padding: '2px 10px 3px 4px'
  } }, children: [
    { type: 'lanhuimage', id: 'dot', data: { value: 'https://example.com/dot.png' } },
    { type: 'lanhutext', id: 'text', data: { value: 'XXX隐患' }, props: { style: { color: 'white' } } }
  ] };
  const [node] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.equal(node.style.background, 'rgba(0,0,0,0.65)');
  assert.equal(node.style.borderRadius, '999px');
  assert.equal(node.style.backgroundSize, undefined);
  assert.equal(node.style.padding, '2px 10px 3px 4px');
  assert.equal(node.style.opacity, undefined);
  const [original] = buildTreeData(schema);
  assert.deepEqual(node.children, original.children);
});

test('keeps background shorthand colors when vector conversion cannot preserve composition', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://example.com/translucent.png';
  const index = buildLayerDataIndex({ info: [{ ddsType: 'rectangle', ddsImage: { imageUrl: url },
    fills: [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 0.5 } }] }] });
  for (const color of ['red', '#ff0000', 'rgba(255, 0, 0, 0.5)', 'hsl(0 100% 50%)', 'var(--base-color)']) {
    const style = { background: `url(${url}) 0 0 / 100% 100% no-repeat ${color}`, width: 100, height: 40 };
    const [node] = buildTreeData({ type: 'lanhublock', style }, null, { layerDataIndex: index });
    assert_node_style(node.style, style);
  }
});

test('keeps independent background paint when a vector image would replace the shorthand', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://example.com/translucent.png';
  const index = buildLayerDataIndex({ info: [{ ddsType: 'rectangle', ddsImage: { imageUrl: url },
    fills: [{ type: 'color', color: { r: 10, g: 20, b: 30, a: 0.5 } }] }] });
  for (const paint of [
    { background: 'red', backgroundImage: `url(${url})` },
    { backgroundColor: 'red', backgroundImage: `url(${url})` },
    { backgroundColor: 'red', background: `url(${url})` },
    { background: 'linear-gradient(red, blue)', backgroundImage: `url(${url})` }
  ]) {
    const style = { ...paint, width: 100, height: 40, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' };
    const schema = { type: 'lanhublock', props: { style },
      children: [{ type: 'lanhutext', data: { value: '文字' } }] };
    const before = JSON.stringify(schema);
    const [node] = buildTreeData(schema, null, { layerDataIndex: index });
    assert_node_style(node.style, style);
    assert.equal(node.children[0].text, '文字');
    assert.equal(JSON.stringify(schema), before);
  }
  for (const paint of [{}, { backgroundColor: 'transparent' }, { background: 'none' }]) {
    const [node] = buildTreeData({ type: 'lanhublock', style: { ...paint, backgroundImage: `url(${url})` } },
      null, { layerDataIndex: index });
    assert.equal(node.style.background, 'rgba(10,20,30,0.5)');
  }
});

test('status labels add background decorations without changing text, padding or remote icon scaling', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const data = require('../fixtures/status-labels.json');
  const index = buildLayerDataIndex(data);
  const groups = data.info.filter((layer) => index[layer.ddsImage?.imageUrl]?.statusLabel);
  assert.equal(groups.length, 2);
  for (const group of groups) {
    const schema = { type: 'lanhublock', id: 'label', layerId: group.id,
      props: { style: { background: `url(${group.ddsImage.imageUrl})`, backgroundSize: '100% 100%',
        display: 'flex', flexDirection: 'column', padding: '4px 7px 0 41px', marginRight: 141 } },
      children: [{ type: 'lanhutext', id: 'text', data: { value: '已捕获更多项' },
        props: { style: { color: 'white', lineHeight: 24, whiteSpace: 'nowrap' } } }] };
    const before = JSON.stringify(schema);
    const icon = data.info.find((layer) => layer.ddsType === 'shape-group');
    const [label] = buildTreeData(schema, { [icon.ddsImage.imageUrl]: {
      image: 'https://example.com/status-icon.png', width: 16, height: 16 } },
    { layerDataIndex: index, imageScale: 2 });
    assert.equal(label.children.length, 3);
    assert.equal(label.children[2].id, 'text');
    assert.equal(label.children[2].text, '已捕获更多项');
    assert.equal(label.style.padding, '4px 7px 0 41px');
    assert.equal(label.style.marginRight, 141);
    assert.equal(label.style.position, 'relative');
    assert.equal(label.style.isolation, 'isolate');
    assert.equal(label.style.background, undefined);
    assert.equal(label.style.decorationNodes, undefined);
    assert.equal(label.style.width, undefined);
    assert.equal(label.children[0].style.zIndex, -1);
    assert.equal(label.children[1].style.width, 34);
    assert.ok(!stringify_rendered(label).includes(group.ddsImage.imageUrl));
    if (group.id === '063EF787-4183-42D3-9C11-EF39AC0A0C85') {
      assert.ok(label.children[1].style.background.includes('status-icon.png?x-oss-process=image/resize,w_32,h_32/format,png'));
      assert.ok(label.children[1].style.background.includes('/ 16px 16px'));
    }
    assert.equal(JSON.stringify(schema), before);
  }
});

test('buildTreeData replaces the gradient label background but keeps text and layout', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const layer = require('../fixtures/gradient-label.json');
  const tree = buildTreeData({ id: 'label', layerId: layer.id, type: 'lanhublock',
    style: { width: 64, height: 24, position: 'absolute', left: 0, top: 0,
      background: `url(${layer.ddsImage.imageUrl}) 100% no-repeat`, backgroundSize: '100% 100%',
      paddingTop: 3, paddingBottom: 3, paddingLeft: 8, paddingRight: 8 },
    props: { className: 'text-wrapper_8', style: { width: 64, height: 24,
      position: 'absolute', left: 0, top: 0, padding: '3px 8px 3px 8px',
      background: `url(${layer.ddsImage.imageUrl}) 100% no-repeat`, backgroundSize: '100% 100%' } },
    children: [{ id: 'text', type: 'lanhutext', data: { value: 'Ai已识别' } }]
  }, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  assert.equal(tree[0].style.width, 64);
  assert.equal(tree[0].style.height, 24);
  assert.equal(tree[0].style.position, 'absolute');
  assert.equal(tree[0].style.paddingLeft, 7);
  assert.equal(tree[0].style.padding, '2px 7px 2px 7px');
  assert.equal(tree[0].style.border, '1px solid transparent');
  assert.ok(!tree[0].style.background.includes('url('));
  assert.equal(tree[0].style.backgroundSize, undefined);
  assert.equal(tree[0].children.length, 1);
});

test('buildTreeData substitutes the stepped panel SVG without clipping children or changing layout', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const layer = require('../fixtures/svg-panel.json');
  const originalStyle = { height: 860, display: 'flex', flexDirection: 'column', padding: '0 4px 18px 3px',
    background: `url(${layer.ddsImage.imageUrl}) 100% no-repeat`, backgroundSize: '100% 100%' };
  const tree = buildTreeData({ id: 'panel', type: 'lanhublock', layerId: layer.id,
    props: { style: originalStyle }, children: [{ id: 'text', type: 'lanhutext', data: { value: '现场安全措施' } }]
  }, null, { layerDataIndex: buildLayerDataIndex({ info: [layer] }) });
  const panel = tree[0];
  assert.ok(panel.style.background.startsWith('url("data:image/svg+xml,'));
  assert.equal(panel.style.backgroundSize, undefined);
  assert.equal(panel.style.height, 860);
  assert.equal(panel.style.padding, originalStyle.padding);
  assert.equal(panel.style.display, 'flex');
  assert.equal(panel.style.flexDirection, 'column');
  assert.equal(panel.style.clipPath, undefined);
  assert.equal(panel.style.filter, undefined);
  assert.equal(panel.children[0].text, '现场安全措施');
  assert.equal(originalStyle.backgroundSize, '100% 100%');
});

test('buildTreeData splits the AI button with dimensions from node.style and keeps its text', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const data = require('../fixtures/merged-button.json');
  const [mask, icon, text] = data.info;
  const mergedUrl = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/merge_image/imgs/a571603bb64e43d6b30ad51c6eb5b763_mergeImage.png';
  const schema = { id: 'button', type: 'lanhublock', layerId: mask.id,
    style: { width: 324, height: 46 }, props: { style: { backgroundImage: `url(${mergedUrl})`, borderRadius: '8px',
      display: 'flex', flexDirection: 'column', padding: '12px 132px 12px 145px', margin: '16px 27px 0 9px' } },
    children: [{ id: 'text', layerId: text.id, type: 'lanhutext', data: { value: 'AI识别' } }]
  };
  const index = buildLayerDataIndex(data);
  const [button] = buildTreeData(schema, null, { layerDataIndex: index });
  assert.ok(button.style.backgroundImage.includes(icon.ddsImage.imageUrl));
  assert.ok(button.style.backgroundImage.includes('linear-gradient('));
  assert.equal(button.style.backgroundPosition, '109px 7px, 0 0');
  assert.equal(button.style.backgroundSize, '32px 32px, 100% 100%');
  assert.equal(button.style.padding, schema.props.style.padding);
  assert.equal(button.style.margin, schema.props.style.margin);
  assert.equal(button.children[0].text, 'AI识别');
  assert.ok(!stringify_rendered(button).includes('mergeImage.png'));
  const [withoutText] = buildTreeData({ ...schema, children: [] }, null, { layerDataIndex: index });
  assert.equal(withoutText.style.backgroundImage, `url(${mergedUrl})`);
});

test('buildTreeData normalizes missing fields without throwing', () => {
  const tree = buildTreeData({
    id: 'root',
    children: [
      {
        id: 'child',
        children: [null]
      }
    ]
  });

  assert.equal(tree.length, 1);
  assert.equal(tree[0].type, 'block');
  assert.equal(tree[0].children[0].type, 'block');
  assert.deepEqual(tree[0].children[0].children, []);
});

test('buildTreeData expands loop children and resolves loop bindings', () => {
  const tree = buildTreeData({
    id: 'loop-root',
    type: 'lanhublock',
    props: {
      className: 'LoopRoot',
      style: {
        display: 'flex'
      }
    },
    loopType: true,
    loopData: [
      {
        title: '父级标题一',
        image: 'https://img/parent-1.png',
        color: '#111111'
      },
      {
        title: '父级标题二',
        image: 'https://img/parent-2.png',
        color: '#222222'
      }
    ],
    children: [
      {
        id: 'loop-child',
        type: 'lanhublock',
        props: {
          className: 'Card',
          style: {
            width: 160
          },
          styleObj: {
            backgroundColor: 'item.color'
          }
        },
        loop: [
          {
            title: '子级标题一',
            image: 'https://img/child-1.png',
            color: '#aaaaaa'
          }
        ],
        children: [
          {
            id: 'text-node',
            type: 'lanhutext',
            props: {
              className: 'Title',
              text: 'this.item.title',
              style: {
                fontSize: 14
              },
              styleObj: {
                color: 'item.color'
              }
            }
          },
          {
            id: 'image-node',
            type: 'lanhuimage',
            props: {
              className: 'Image',
              src: 'this.item.image',
              style: {
                width: 24
              }
            }
          }
        ]
      }
    ]
  });

  assert.equal(tree.length, 1);
  assert.equal(tree[0].className, 'LoopRoot');
  assert.equal(tree[0].children.length, 2);

  assert.deepEqual(tree[0].children[0], {
    treeKey: '0:loop-root/l0/c0:loop-child',
    id: 'loop-child',
    type: 'block',
    className: 'Card',
    style: {
      width: 160,
      backgroundColor: '#aaaaaa',
      boxSizing: 'border-box'
    },
    children: [
      {
        treeKey: '0:loop-root/l0/c0:loop-child/c0:text-node',
        id: 'text-node',
        type: 'text',
        className: 'Title',
        style: {
          fontSize: 14,
          display: 'inline',
          color: '#aaaaaa',
          boxSizing: 'border-box'
        },
        text: '子级标题一',
        textFormat: 'html',
        children: []
      },
      {
        treeKey: '0:loop-root/l0/c0:loop-child/c1:image-node',
        id: 'image-node',
        type: 'image',
        className: 'Image',
        style: {
          width: 24,
          boxSizing: 'border-box'
        },
        src: 'https://img/child-1.png',
        children: []
      }
    ]
  });

  assert.deepEqual(tree[0].children[1], {
    treeKey: '0:loop-root/l1/c0:loop-child',
    id: 'loop-child',
    type: 'block',
    className: 'Card',
    style: {
      width: 160,
      backgroundColor: '#222222',
      boxSizing: 'border-box'
    },
    children: [
      {
        treeKey: '0:loop-root/l1/c0:loop-child/c0:text-node',
        id: 'text-node',
        type: 'text',
        className: 'Title',
        style: {
          fontSize: 14,
          display: 'inline',
          color: '#222222',
          boxSizing: 'border-box'
        },
        text: '父级标题二',
        textFormat: 'html',
        children: []
      },
      {
        treeKey: '0:loop-root/l1/c0:loop-child/c1:image-node',
        id: 'image-node',
        type: 'image',
        className: 'Image',
        style: {
          width: 24,
          boxSizing: 'border-box'
        },
        src: 'https://img/parent-2.png',
        children: []
      }
    ]
  });

  assert.equal('value' in tree[0].children[0].children[0], false);
  assert.equal('loopType' in tree[0], false);
  assert.equal('loopData' in tree[0], false);
});

test('buildTreeData replaces schema image urls with scaled original image urls', () => {
  const tree = buildTreeData(
    {
      id: 'root',
      type: 'lanhublock',
      style: {
        background: 'url(https://dds.example.com/background.png) 100% no-repeat'
      },
      children: [
        {
          id: 'image-node',
          type: 'lanhuimage',
          value: 'https://dds.example.com/icon.png'
        }
      ]
    },
    {
      'https://dds.example.com/background.png': {
        image: 'https://origin.example.com/background.png',
        width: 60,
        height: 160
      },
      'https://dds.example.com/icon.png': {
        image: 'https://origin.example.com/icon.png',
        width: 12,
        height: 8
      }
    },
    {
      imageScale: 2
    }
  );

  assert.equal(
    tree[0].style.background,
    'url(https://origin.example.com/background.png?x-oss-process=image/resize,w_120,h_320/format,png) 100% no-repeat'
  );
  assert.equal(
    tree[0].children[0].src,
    'https://origin.example.com/icon.png?x-oss-process=image/resize,w_24,h_16/format,png'
  );
});

test('buildTreeData defaults image scale to 1x and preserves unknown image urls', () => {
  const tree = buildTreeData(
    {
      id: 'root',
      type: 'lanhuimage',
      props: {
        src: 'https://dds.example.com/missing.png'
      }
    },
    {}
  );

  assert.equal(tree[0].src, 'https://dds.example.com/missing.png');
});

test('buildTreeData matches image data when schema url omits query parameters', () => {
  const tree = buildTreeData(
    {
      id: 'root',
      type: 'lanhuimage',
      value: 'https://lanhu-oss-2537-2.lanhuapp.com/SketchPngabc'
    },
    {
      'https://lanhu-oss-2537-2.lanhuapp.com/SketchPngabc?version=1': {
        image: 'https://lanhu-oss-proxy.lanhuapp.com/SketchPngabc',
        width: 60,
        height: 160
      }
    },
    {
      imageScale: 3
    }
  );

  assert.equal(
    tree[0].src,
    'https://lanhu-oss-proxy.lanhuapp.com/SketchPngabc?x-oss-process=image/resize,w_180,h_480/format,png'
  );
});

test('buildTreeData appends scaled params when schema already uses original image url', () => {
  const tree = buildTreeData(
    {
      id: 'root',
      type: 'lanhuimage',
      value: 'https://lanhu-oss-proxy.lanhuapp.com/SketchPngabc'
    },
    {
      'https://lanhu-oss-proxy.lanhuapp.com/SketchPngabc': {
        image: 'https://lanhu-oss-proxy.lanhuapp.com/SketchPngabc',
        width: 60,
        height: 160
      }
    },
    {
      imageScale: 2
    }
  );

  assert.equal(
    tree[0].src,
    'https://lanhu-oss-proxy.lanhuapp.com/SketchPngabc?x-oss-process=image/resize,w_120,h_320/format,png'
  );
});

test('buildTreeData uses selected image format in process params', () => {
  const tree = buildTreeData(
    {
      id: 'root',
      type: 'lanhuimage',
      value: 'https://dds.example.com/icon.png'
    },
    {
      'https://dds.example.com/icon.png': {
        image: 'https://origin.example.com/icon.png',
        width: 12,
        height: 8
      }
    },
    {
      imageScale: 2,
      imageFormat: 'webp'
    }
  );

  assert.equal(
    tree[0].src,
    'https://origin.example.com/icon.png?x-oss-process=image/resize,w_24,h_16/format,webp'
  );
});

test('buildTreeData supports svg image format in process params', () => {
  const tree = buildTreeData(
    {
      id: 'root',
      type: 'lanhuimage',
      value: 'https://dds.example.com/icon.png'
    },
    {
      'https://dds.example.com/icon.png': {
        image: 'https://origin.example.com/icon.png',
        width: 12,
        height: 8
      }
    },
    {
      imageFormat: 'svg'
    }
  );

  assert.equal(
    tree[0].src,
    'https://origin.example.com/icon.png?x-oss-process=image/resize,w_12,h_8/format,svg'
  );
});

test('buildTreeData replaces existing image process params on original image url', () => {
  const tree = buildTreeData(
    {
      id: 'root',
      type: 'lanhuimage',
      value: 'https://dds.example.com/icon.png'
    },
    {
      'https://dds.example.com/icon.png': {
        image: 'https://origin.example.com/icon.png?x-oss-process=image/resize,w_10,h_10/format,png&v=1',
        width: 12,
        height: 8
      }
    },
    {
      imageScale: 3,
      imageFormat: 'jpg'
    }
  );

  assert.equal(
    tree[0].src,
    'https://origin.example.com/icon.png?v=1&x-oss-process=image/resize,w_36,h_24/format,jpg'
  );
});

test('replaces safe vector backgrounds before original URL resolution without retaining preview URLs', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://dds.example.com/card.png';
  const layerDataIndex = buildLayerDataIndex({ info: [{
    ddsType: 'rectangle', ddsImage: { imageUrl: url },
    fills: [{ type: 'color', color: { r: 1, g: 2, b: 3, a: 1 } }], radius: 4
  }] });
  const images = { [url]: { image: 'https://origin.example.com/card.png', width: 10, height: 20 } };
  for (const key of ['background', 'backgroundImage']) {
    const [node] = buildTreeData({
      type: 'lanhublock', style: { borderRadius: 2, [key]: `url("${url}")`, backgroundSize: 'cover', backgroundRepeat: 'no-repeat' },
      children: [{ type: 'lanhublock', style: { background: `url(${url})` } }]
    }, images, { layerDataIndex, imageScale: 2 });
    assert_node_style(node.style, { background: 'rgba(1,2,3,1)', borderRadius: '4px' });
    assert.equal(Object.hasOwn(node, 'bgUrl'), false);
    assert.equal(node.children[0].style.background, 'rgba(1,2,3,1)');
  }
});

test('reused outside borders preserve export dimensions without retaining bitmap previews', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://dds.example.com/reused-card.png';
  const layer = (y) => ({
    ddsType: 'rectangle', ddsImage: { imageUrl: url }, radius: [4],
    fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    borders: [{ type: 'color', position: '外边框', thickness: 1, color: { r: 220, g: 224, b: 230, a: 1 } }],
    layerOriginFrame: { x: 1, y, width: 592, height: 168 },
    ddsOriginFrame: { x: 0, y: y - 1, width: 594, height: 170 }
  });
  const layerDataIndex = buildLayerDataIndex({ info: [layer(88), layer(732)] });
  for (const key of ['background', 'backgroundImage']) {
    const [node] = buildTreeData({
      type: 'lanhublock', style: { width: 594, height: 170, [key]: `url(${url})`, backgroundSize: 'cover' }
    }, {}, { layerDataIndex });
    assert_node_style(node.style, {
      width: 594, height: 170, background: 'rgba(255,255,255,1)', borderRadius: '5px',
      border: '1px solid rgba(220,224,230,1)', boxSizing: 'border-box'
    });
    assert.equal(Object.hasOwn(node, 'bgUrl'), false);
  }
});

test('converts original-sized rectangles with negatively offset export backgrounds', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://dds.example.com/cropped-card.png';
  const layerDataIndex = buildLayerDataIndex({ info: [{
    ddsType: 'rectangle', ddsImage: { imageUrl: url }, radius: [4],
    fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    borders: [{ type: 'color', position: '外边框', thickness: 1, color: { r: 220, g: 224, b: 230, a: 1 } }],
    layerOriginFrame: { x: 1304, y: 88, width: 592, height: 168 },
    ddsOriginFrame: { x: 1303, y: 87, width: 594, height: 170 }
  }] });
  const style = {
    width: 592, height: 168, background: `url(${url}) -1px -1px no-repeat`,
    backgroundSize: '594px 170px', display: 'flex', flexDirection: 'column'
  };
  const child = { type: 'lanhublock', props: { style: { margin: '24px 0 0 24px' } } };
  const [node] = buildTreeData({ props: { style }, children: [child] }, {}, { layerDataIndex });
  assert_node_style(node.style, {
    width: 592, height: 168, display: 'flex', flexDirection: 'column',
    background: 'rgba(255,255,255,1)', borderRadius: '4px', boxShadow: '0 0 0 1px rgba(220,224,230,1)'
  });
  assert.equal(node.children[0].style.margin, '24px 0 0 24px');
  assert.equal(Object.hasOwn(node, 'bgUrl'), false);
  for (const overrides of [
    { background: `url(${url}) 0px 0px no-repeat` },
    { backgroundSize: 'cover' }, { backgroundSize: '592px 168px' },
    { boxShadow: '0 0 2px black' }, { height: 170 }
  ]) {
    const invalidStyle = { ...style, ...overrides };
    const [invalid] = buildTreeData({ style: invalidStyle }, {}, { layerDataIndex });
    assert_node_style(invalid.style, invalidStyle);
    assert.equal(invalid.bgUrl, undefined);
  }
});

test('bottom-cropped exports restore the original rectangle dimensions', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://lanhu-oss-proxy.lanhuapp.com/SketchPng1fcda21c0095f0ab865997d62bae455c0ca1d377ab07ef4e68cb64583a3125b8';
  const layer = {
    ddsType: 'rectangle', ddsImage: { imageUrl: url }, radius: [4],
    fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    borders: [{ type: 'color', position: '外边框', thickness: 1, color: { r: 220, g: 224, b: 230, a: 1 } }],
    layerOriginFrame: { x: 1304, y: 916, width: 592, height: 168 },
    ddsOriginFrame: { x: 1303, y: 915, width: 594, height: 109 }
  };
  const layerDataIndex = buildLayerDataIndex({ info: [layer] });
  for (const height of [108, 168]) {
    const [node] = buildTreeData({ props: { style: {
      width: 592, height, background: `url(${url}) -1px -1px no-repeat`,
      backgroundSize: '594px 109px', display: 'flex'
    } }, children: [{ type: 'lanhutext', value: '内容' }] }, {}, { layerDataIndex });
    assert_node_style(node.style, {
      width: 592, height: 168, display: 'flex', background: 'rgba(255,255,255,1)',
      borderRadius: '4px', boxShadow: '0 0 0 1px rgba(220,224,230,1)'
    });
    assert.equal(Object.hasOwn(node, 'bgUrl'), false);
    assert.equal(node.children[0].text, '内容');
  }
  for (const ddsOriginFrame of [
    { x: 1303, y: 916, width: 594, height: 109 },
    { x: 1303, y: 915, width: 593, height: 109 },
    { x: 1303, y: 915, width: 594, height: 1 }
  ]) {
    const style = { width: 592, height: 108, background: `url(${url}) -1px -1px no-repeat`, backgroundSize: '594px 109px' };
    const [node] = buildTreeData({ style }, {}, { layerDataIndex: buildLayerDataIndex({ info: [{ ...layer, ddsOriginFrame }] }) });
    assert_node_style(node.style, style);
  }
  assert.equal(layer.layerOriginFrame.height, 168);
});

test('removes reused transparent mask backgrounds while preserving dimensions and children', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://lanhu-oss-proxy.lanhuapp.com/SketchPng057c5e7aa73462c3d69786b5d82df97810a43945af335af428137ecf5e247087';
  const mask = (x) => ({
    ddsType: 'rectangle', ddsImage: { imageUrl: url }, hasClippingMask: true, clippingMaskMode: 0,
    layerOriginFrame: { x, y: 872, width: 32, height: 32 },
    ddsOriginFrame: { x, y: 872, width: 32, height: 32 }, layers: []
  });
  const layerDataIndex = buildLayerDataIndex({ info: [mask(1377), mask(1417), mask(1457)] });
  for (const key of ['background', 'backgroundImage']) {
    const [node] = buildTreeData({ props: { style: {
      width: 32, height: 32, [key]: `url(${url})`, backgroundSize: '32px 32px', backgroundRepeat: 'no-repeat'
    } }, children: [{ type: 'lanhutext', value: '1' }] }, {}, { layerDataIndex });
    assert_node_style(node.style, { width: 32, height: 32 });
    assert.equal(node.children[0].text, '1');
    assert.equal(Object.hasOwn(node, 'bgUrl'), false);
    assert.equal(stringify_rendered(node).includes('SketchPng057c'), false);
  }
  for (const extra of [
    { fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }] },
    { borders: [{ type: 'color' }] }, { shadow: [{ type: '外阴影' }] },
    { fills: 'invalid' }, { layers: [{}] }, { clippingMaskMode: 1 }
  ]) {
    const style = { width: 32, height: 32, background: `url(${url})` };
    const [node] = buildTreeData({ style }, {}, {
      layerDataIndex: buildLayerDataIndex({ info: [{ ...mask(1377), ...extra }] })
    });
    assert_node_style(node.style, style);
  }
});

test('clears transparent image sources and backgrounds after original URL mapping', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://lanhu-oss-proxy.lanhuapp.com/SketchPng057c5e7aa73462c3d69786b5d82df97810a43945af335af428137ecf5e247087';
  const schemaUrl = 'https://lanhu-oss-proxy.lanhuapp.com/SketchPng03d5cb3b1c3c9a06e9d51b1869c6e27f9d428a133060bd5c4c2328c0816aeb47';
  const imageData = { [schemaUrl]: { image: url, width: 16, height: 16 } };
  const layerDataIndex = buildLayerDataIndex({ info: [{
    ddsType: 'rectangle', ddsImage: { imageUrl: url }, hasClippingMask: true, clippingMaskMode: 0
  }] });
  const style = { width: 16, height: 16, marginTop: 3 };
  for (const src of [url, schemaUrl]) {
    const [node] = buildTreeData({ type: 'lanhuimage', data: { value: src }, props: { style } }, imageData, { layerDataIndex });
    assert.equal(node.type, 'block');
    assert_node_style(node.style, style);
    assert.equal(Object.hasOwn(node, 'src'), false);
    assert.equal(stringify_rendered(node).includes('SketchPng'), false);
  }
  const [backgroundNode] = buildTreeData({ style: { ...style, background: `url(${schemaUrl})`, backgroundSize: '100% 100%' } }, imageData, { layerDataIndex });
  assert_node_style(backgroundNode.style, style);
  const [unknownImage] = buildTreeData({ type: 'lanhuimage', value: 'https://example.com/icon.png', style }, imageData, { layerDataIndex });
  assert.equal(unknownImage.type, 'image');
  assert.equal(unknownImage.src, 'https://example.com/icon.png');
});

test('converts reused flat-color rectangles only with rounded-down export dimensions', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://example.com/rounded-down.png';
  const layer = (y, extra = {}) => ({
    ddsType: 'rectangle', ddsImage: { imageUrl: url },
    fills: [{ type: 'color', color: { r: 247, g: 248, b: 250, a: 1 } }],
    layerOriginFrame: { x: 295, y, width: 1560.4648403591582, height: 58.7 },
    ddsOriginFrame: { x: 295, y, width: 1560, height: 58 }, ...extra
  });
  const layerDataIndex = buildLayerDataIndex({ info: [layer(621), layer(732)] });
  assert.ok(layerDataIndex[url]);
  for (const width of [1560.4648403591582, 1560]) {
    const [node] = buildTreeData({ style: {
      width, height: 58, background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%'
    } }, {}, { layerDataIndex });
    assert_node_style(node.style, { width, height: 58, background: 'rgba(247,248,250,1)' });
    assert.equal(stringify_rendered(node).includes(url), false);
  }
  for (const extra of [
    { radius: [4] },
    { borders: [{ type: 'color', position: 'inside', thickness: 1, color: { r: 0, g: 0, b: 0, a: 1 } }] },
    { shadow: [{ type: '外阴影', color: { r: 0, g: 0, b: 0, a: 1 }, offsetX: 0, offsetY: 0, blurRadius: 1, spread: 0 }] },
    { ddsOriginFrame: { x: 294, y: 621, width: 1561, height: 58 } },
    { ddsOriginFrame: { x: 295, y: 621, width: 1562, height: 58 } },
    { ddsOriginFrame: { x: 295, y: 621, width: 1561, height: 58 } },
    { ddsOriginFrame: { x: 295, y: 621, width: 1560, height: 59 } }
  ]) {
    const style = { width: 1561, height: 58, background: `url(${url})` };
    const [node] = buildTreeData({ style }, {}, { layerDataIndex: buildLayerDataIndex({ info: [layer(621, extra)] }) });
    assert_node_style(node.style, style);
  }
});

test('splits merged mask backgrounds into a color and an exported decoration image', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const mergedUrl = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/merge_image/imgs/783d5374c726413cb5445f9060e524f5_mergeImage.png';
  const decorationUrl = 'https://lanhu-oss-proxy.lanhuapp.com/SketchPng9e013320e7ea34227e9cca534599d6206756fae10b7176401f205549813b293d';
  const frame = { x: 271, y: 330, width: 1611, height: 101 };
  const group = { id: 'group', type: 'layer-group', layerOriginFrame: frame, layers: [] };
  const mask = {
    id: 'mask', parentID: 'group', ddsType: 'rectangle', hasClippingMask: true, clippingMaskMode: 0,
    layerOriginFrame: frame, ddsOriginFrame: frame, radius: [8],
    fills: [{ type: 'color', color: { r: 232, g: 241, b: 255, a: 1 } }]
  };
  const bitmap = {
    id: 'bitmap', parentID: 'group', type: 'bitmap', opacity: 26,
    layerOriginFrame: { x: 1698, y: 340, width: 121.1125827814567, height: 108 },
    ddsOriginFrame: { x: 1698, y: 340, width: 121, height: 91 },
    ddsImage: { imageUrl: decorationUrl }
  };
  const style = { width: 1611, height: 101, borderRadius: '8px', backgroundImage: `url(${mergedUrl})`, display: 'flex' };
  const schema = { type: 'lanhublock', layerId: 'mask', props: { style }, children: [{ type: 'lanhutext', value: '报表' }] };
  const layerDataIndex = buildLayerDataIndex({ info: [mask, bitmap, group] });
  const [node] = buildTreeData(schema, { [decorationUrl]: { image: 'https://example.com/unbaked.png', width: 121, height: 108 } }, { layerDataIndex });
  assert_node_style(node.style, {
    width: 1611, height: 101, display: 'flex', borderRadius: '8px',
    backgroundColor: 'rgba(232,241,255,1)', backgroundImage: `url("${decorationUrl}")`,
    backgroundPosition: '1427px 10px', backgroundSize: '121px 91px', backgroundRepeat: 'no-repeat'
  });
  assert.equal(node.children[0].text, '报表');
  assert.equal(Object.hasOwn(node, 'bgUrl'), false);
  assert.equal(stringify_rendered(node).includes('mergeImage'), false);
  assert.equal(node.style.opacity, undefined);
  for (const info of [
    [mask, group], [mask, bitmap, group, { id: 'extra', parentID: 'group', type: 'bitmap' }],
    [{ ...mask, fills: [{ type: 'color', color: { r: 232, g: 241, b: 255, a: 0.5 } }] }, bitmap, group],
    [mask, { ...bitmap, rotation: 90 }, group],
    [mask, { ...bitmap, ddsOriginFrame: { x: 1698, y: 340, width: 121, height: 108 } }, group],
    [mask, bitmap, { ...group, opacity: 50 }]
  ]) {
    const [invalid] = buildTreeData(schema, {}, { layerDataIndex: buildLayerDataIndex({ info }) });
    assert_node_style(invalid.style, style);
  }
  for (const overrides of [{ layerId: 'unknown' }, { props: { style: { ...style, width: '100%' } } }]) {
    const invalidSchema = { ...schema, ...overrides };
    const [invalid] = buildTreeData(invalidSchema, {}, { layerDataIndex });
    assert_node_style(invalid.style, invalidSchema.props.style);
  }
});

test('converts the real title-bar image node to a block with a fixed-size arrow background', () => {
  const data = require('../fixtures/timing-title-bar.json');
  const schema = require('../fixtures/timing-title-bar-schema.json');
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const icon = data.info.find((node) => node.name === '形状结合');
  const before = JSON.stringify(schema);
  const options = { layerDataIndex: buildLayerDataIndex(data) };
  // Lookup must also work before mapping the whole-image URL to another host.
  for (const images of [null, { [schema.data.value]: { image: 'https://example.com/title.png', width: 375, height: 44 } }]) {
    const [node] = buildTreeData(schema, images, options);
    assert.equal(node.type, 'block');
    assert.equal(node.src, undefined);
    assert_node_style(node.style, { ...schema.props.style, backgroundColor: 'transparent',
      backgroundImage: `url("${icon.ddsImage.imageUrl}")`, backgroundPosition: '18px 14px',
      backgroundSize: '10px 16px', backgroundRepeat: 'no-repeat' });
    assert.equal(stringify_rendered(node).includes('SketchPnge82c5017'), false);
  }
  for (const extra of [{ filter: 'blur(2px)' }, { opacity: 0.5 }, { background: 'red' }]) {
    const changed = { ...schema, props: { ...schema.props, style: { ...schema.props.style, ...extra } } };
    const [node] = buildTreeData(changed, null, options);
    assert.equal(node.type, 'image');
    assert.equal(node.src, schema.data.value);
  }
  assert.equal(JSON.stringify(schema), before);
});

test('title bar keeps child text and layout while using only the fixed-size arrow image', () => {
  const data = require('../fixtures/timing-title-bar.json');
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const group = data.info.find((node) => node.name === '标题栏');
  const icon = data.info.find((node) => node.name === '形状结合');
  const style = { width: 375, height: 44, paddingLeft: 32,
    background: `url("${group.ddsImage.imageUrl}") 100% no-repeat`, backgroundSize: '100% 100%' };
  const [node] = buildTreeData({ type: 'lanhublock', style,
    children: [{ type: 'lanhutext', data: { value: '实施计时' } }] },
  { [icon.ddsImage.imageUrl]: { image: 'https://example.com/arrow.png', width: 10, height: 16 } },
  { layerDataIndex: buildLayerDataIndex(data), imageScale: 2, imageFormat: 'webp' });
  assert_node_style(node.style, { width: 375, height: 44, paddingLeft: 32,
    backgroundColor: 'transparent', backgroundImage: `url("${icon.ddsImage.imageUrl}")`,
    backgroundPosition: '18px 14px', backgroundSize: '10px 16px', backgroundRepeat: 'no-repeat' });
  assert.equal(node.children[0].text, '实施计时');
  assert.equal(stringify_rendered(node).includes(group.ddsImage.imageUrl), false);
});

test('converts flat-color shapes with rounded-down export coordinates without changing layout', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://lanhu-oss-proxy.lanhuapp.com/SketchPng6e08fb91dbb68345046d568faee6b8252fe52db24c7ead38cf29ab475b2b76a6';
  const layer = {
    type: 'shape', isClosed: true, booleanOperation: -1, ddsImage: { imageUrl: url },
    points: [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({
      point: { x, y }, hasCurveFrom: false, hasCurveTo: false, cornerRadius: 0, curveMode: 1
    })),
    fills: [{ type: 'color', color: { r: 242, g: 243, b: 245, a: 1 } }],
    layerOriginFrame: { x: 296.16319444444434, y: 515, width: 1561.6280348036025, height: 48 },
    ddsOriginFrame: { x: 296, y: 515, width: 1561, height: 48 }
  };
  const style = {
    left: 296.16319444444434, top: 515, width: 1561.6280348036025, height: 48,
    background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%'
  };
  const layerDataIndex = buildLayerDataIndex({ info: [layer] });
  const [node] = buildTreeData({ style }, {}, { layerDataIndex });
  assert_node_style(node.style, {
    left: style.left, top: style.top, width: style.width, height: style.height,
    background: 'rgba(242,243,245,1)'
  });
  assert.equal(stringify_rendered(node).includes('SketchPng'), false);
  const [roundedUp] = buildTreeData({ style }, {}, { layerDataIndex: buildLayerDataIndex({ info: [
    { ...layer, ddsOriginFrame: { ...layer.ddsOriginFrame, width: 1562 } }
  ] }) });
  assert_node_style(roundedUp.style, node.style);
  for (const extra of [
    { ddsOriginFrame: { ...layer.ddsOriginFrame, width: 1563 } },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, x: 295 } },
    { ddsOriginFrame: { ...layer.ddsOriginFrame, x: 297 } },
    { borders: [{ type: 'color', position: 'inside', thickness: 1, color: { r: 0, g: 0, b: 0, a: 1 } }] },
    { ddsType: 'rectangle', radius: [4] }
  ]) {
    const [invalid] = buildTreeData({ style }, {}, { layerDataIndex: buildLayerDataIndex({ info: [{ ...layer, ...extra }] }) });
    assert_node_style(invalid.style, style);
  }
});

test('unsupported vectors keep bitmap styles unchanged and do not duplicate effects', () => {
  const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
  const url = 'https://dds.example.com/complex.png';
  const layerDataIndex = buildLayerDataIndex({ info: [{
    ddsType: 'shape-group', ddsImage: { imageUrl: url },
    opacity: 50, rotation: 90, radius: 4
  }] });
  const style = { background: `url(${url})`, backgroundSize: 'cover', transform: 'translateX(2px)' };
  const [node] = buildTreeData({ style }, {}, { layerDataIndex });
  assert_node_style(node.style, style);
  assert.equal('bgUrl' in node, false);
});
