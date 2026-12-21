const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { collectGroupOpacity, withGroupOpacity } = require('../../src/core/source/group-opacity.mts');
const { resolveNodeStyle } = require('../../src/core/conversion/resolve-node-style.mts');

const textTree = value => buildTreeData({ type: 'lanhutext', value, props: { style: {} } }, {},
  { imageScale: 1, imageFormat: 'png' })[0].text;

test('word-separating nbsp becomes a breakable space; other nbsp and text stay byte-identical', () => {
  assert.equal(textTree('GB&nbsp;50444-2008&nbsp;第5.2.1条'), 'GB 50444-2008&nbsp;第5.2.1条');
  assert.equal(textTree('A&nbsp;B&nbsp;C'), 'A B C');
  assert.equal(textTree('&nbsp;开头&nbsp;'), '&nbsp;开头&nbsp;');
  assert.equal(textTree('规范》&nbsp;50444'), '规范》&nbsp;50444');
  assert.equal(textTree('<br/>无变化'), '<br/>无变化');
  assert.equal(textTree('A&nbsp;&nbsp;B'), 'A&nbsp;&nbsp;B');
  assert.equal(textTree('A B'), 'A B');
});

const sourceTextData = (content, layerId = 'source-text') => ({ info: [
  { id: 'source-parent', type: 'layer-group', isVisible: true },
  { id: layerId, parentID: 'source-parent', type: 'text', isVisible: true,
    layerOriginFrame: { x: 0, y: 0, width: 595, height: 44 },
    ddsOriginFrame: { x: 0, y: 0, width: 595, height: 44 },
    font: { content, size: 14, line: 22,
      styles: [{ content, size: 14, minimumLineHeight: 22, maximumLineHeight: 22 }] } },
] });
const sourceTextTree = (schemaText, sourceContent, style = {}) => {
  const data = sourceTextData(sourceContent);
  const schema = { type: 'lanhutext', layerId: 'source-text', data: { value: schemaText },
    style: { width: 595, height: 44, fontSize: 14, lineHeight: 22, overflowWrap: 'break-word', ...style },
    props: { text: schemaText, style: { width: 595, height: 44, fontSize: 14, lineHeight: 22,
      overflowWrap: 'break-word', ...style } } };
  return buildTreeData(schema, data, { layerDataIndex: buildLayerDataIndex(data) })[0];
};

test('source inline text restores ordinary breakable spaces encoded as nbsp in schema', () => {
  const node = sourceTextTree('发现&nbsp;14&nbsp;项，系统激励加&nbsp;0.00&nbsp;分',
    '发现 14 项，系统激励加 0.00 分');
  assert.equal(node.text, '发现 14 项，系统激励加 0.00 分');
  assert.equal(sourceTextTree('发现&nbsp;14 项', '发现\u00a014 项').text, '发现&nbsp;14 项');
  assert.equal(sourceTextTree('发现&nbsp;14 项', '发现 14 项', { whiteSpace: 'nowrap' }).text,
    '发现&nbsp;14 项');
  assert.equal(sourceTextTree('<br/>发现&nbsp;14 项', '发现 14 项').text, '<br/>发现&nbsp;14 项');
  assert.equal(sourceTextTree('发现&nbsp;15 项', '发现 14 项').text, '发现&nbsp;15 项');
});

test('source inline spaces keep leading, trailing and extra internal width while one interior space stays breakable', () => {
  assert.equal(sourceTextTree('&nbsp;&nbsp;&nbsp;正文', '   正文').text, '&nbsp;&nbsp;&nbsp;正文');
  assert.equal(sourceTextTree('正文&nbsp;&nbsp;', '正文  ').text, '正文&nbsp;&nbsp;');
  assert.equal(sourceTextTree('积分奖励&nbsp;&nbsp;+20分', '积分奖励  +20分').text,
    '积分奖励&nbsp; +20分');
  assert.equal(sourceTextTree('A&nbsp;&nbsp;&nbsp;B', 'A   B').text, 'A&nbsp;&nbsp; B');
  assert.equal(sourceTextTree('&nbsp;&nbsp;发现&nbsp;14&nbsp;项&nbsp;', '  发现 14 项 ').text,
    '&nbsp;&nbsp;发现 14 项&nbsp;');
  // Existing source NBSP and mismatched source proof remain byte-identical.
  assert.equal(sourceTextTree('发现&nbsp;14 项', '发现\u00a014 项').text, '发现&nbsp;14 项');
  assert.equal(sourceTextTree('发现&nbsp;15 项', '发现 14 项').text, '发现&nbsp;15 项');
});

const artboard = (r, g, b) => ({ id: 'artboard', isPage: true, ddsType: 'artboard-group', opacity: 50,
  fills: [{ color: { r, g, b } }] });

test('group opacity multiplies only non-artboard ancestor opacities', () => {
  const imageData = { info: [
    artboard(245, 247, 250),
    { id: 'group', parentID: 'artboard', opacity: 99, ddsType: 'layer-group' },
    { id: 'inner', parentID: 'group', opacity: 99, ddsType: 'layer-group' },
    { id: 'button', parentID: 'inner', opacity: 100 },
    { id: 'shape', parentID: 'button', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }] },
    { id: 'quiet', parentID: 'button', opacity: 100, fills: [{ color: { r: 242, g: 243, b: 245 } }] },
    { id: 'opaque', parentID: 'artboard', opacity: 100 },
    { id: 'orphan', parentID: 'missing', opacity: 100 },
  ] };
  const map = collectGroupOpacity(imageData);
  assert.equal(map.get('shape'), 0.9801);
  assert.equal(map.get('button'), 0.9801);
  // No own fill: keep the product (the DOM gate decides whether a node owns paint).
  assert.equal(map.has('group'), false);
  assert.equal(map.has('opaque'), false);
  assert.equal(map.has('artboard'), false);
  assert.equal(map.has('orphan'), false);
  // Counterexample: #F2F3F5 at 0.9801 moves <1 level, so browser rounding can flip
  // a channel. Such layers keep their opaque paint when the product is near 1.
  assert.equal(map.has('quiet'), false);
  // A real dim (50%) of the same light fill is visible and must be published.
  assert.equal(collectGroupOpacity({ info: [artboard(245, 247, 250),
    { id: 'group', parentID: 'artboard', opacity: 50 },
    { id: 'half', parentID: 'group', opacity: 100, fills: [{ color: { r: 242, g: 243, b: 245 } }] }] }).get('half'), 0.5);
});

test('group opacity ignores malformed trees instead of inventing values', () => {
  for (const value of [null, undefined, {}, { info: 'x' }, { info: [null, 1, 'x'] }]) {
    assert.equal(collectGroupOpacity(value).size, 0);
  }
  const cycle = { info: [{ id: 'a', parentID: 'b', opacity: 90 }, { id: 'b', parentID: 'a', opacity: 90 }] };
  const map = collectGroupOpacity(cycle);
  assert.ok([...map.values()].every(value => value > 0 && value < 1));
  const self = { info: [{ id: 'a', parentID: 'a', opacity: 90 }] };
  assert.equal(collectGroupOpacity(self).has('a'), false);
});

const ports = {
  resolveSourceBackground: () => null, resolveExportedMaskGroup: () => null, resolveVectorStyles: () => null,
  resolveMergedStyles: () => null, resolveShapeSlicePaint: () => null, resolveUnpaintedBackground: () => null,
};
const options = { sourceSchema: null, layerDataIndex: {}, imageData: {}, imageScale: 1, imageFormat: 'png' };
const tree = { info: [
  artboard(245, 247, 250),
  { id: 'group', parentID: 'artboard', opacity: 97 },
  { id: 'blue', parentID: 'group', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }] },
  { id: 'grey', parentID: 'group', opacity: 100, fills: [{ color: { r: 242, g: 243, b: 245 } }] },
  { id: 'text', parentID: 'group', opacity: 100, fills: [{ color: { r: 78, g: 89, b: 105 } }] },
] };

test('style stage applies group opacity once, only to a visible paint owner', () => {
  const blue = { type: 'lanhublock', layerId: 'blue', style: { width: 10, backgroundColor: 'rgba(0,107,255,1)' } };
  const applied = withGroupOpacity(tree, () => resolveNodeStyle(blue, null, { ...options, sourceSchema: blue }, ports));
  assert.equal(applied.style.opacity, 0.97);

  // Counterexample 1: imperceptible grey fill stays opaque (no T0 +1 flip).
  const grey = { type: 'lanhublock', layerId: 'grey', style: { width: 10, backgroundColor: 'rgba(242,243,245,1)' } };
  const greyResult = withGroupOpacity(tree, () => resolveNodeStyle(grey, null, { ...options, sourceSchema: grey }, ports));
  assert.equal(greyResult.style.opacity, undefined);

  // Text color is a paint owner when the schema flattened away the raw group.
  const text = { type: 'lanhutext', layerId: 'text', style: { color: 'rgba(78,89,105,1)', fontSize: 14 } };
  const textResult = withGroupOpacity(tree, () => resolveNodeStyle(text, null, { ...options, sourceSchema: text }, ports));
  assert.equal(textResult.style.opacity, 0.97);

  // With a painted ancestor already carrying the same product, text inherits and never re-applies.
  const inherited = withGroupOpacity(tree, () =>
    resolveNodeStyle(text, null, { ...options, sourceSchema: text, parentStyle: applied.style }, ports));
  assert.equal(inherited.style.opacity, undefined);

  // Counterexample: explicit source opacity wins over the group product.
  const textConfigured = { ...text, style: { ...text.style, opacity: 0.4 } };
  const textKept = withGroupOpacity(tree, () =>
    resolveNodeStyle(textConfigured, null, { ...options, sourceSchema: textConfigured }, ports));
  assert.equal(textKept.style.opacity, 0.4);

  // Counterexample: no group-opacity fact leaves the text style untouched.
  const plainText = { type: 'lanhutext', layerId: 'plain', style: { color: 'rgba(78,89,105,1)', fontSize: 14 } };
  assert.equal(
    withGroupOpacity({ info: [artboard(245, 247, 250), { id: 'plain', parentID: 'artboard', opacity: 100 }] }, () =>
      resolveNodeStyle(plainText, null, { ...options, sourceSchema: plainText }, ports)
    ).style.opacity,
    undefined
  );

  // Source opacity wins; no active build means no application.
  const configured = { ...blue, style: { ...blue.style, opacity: 0.5 } };
  const kept = withGroupOpacity(tree, () => resolveNodeStyle(configured, null, { ...options, sourceSchema: configured }, ports));
  assert.equal(kept.style.opacity, 0.5);
  assert.equal(resolveNodeStyle(blue, null, { ...options, sourceSchema: blue }, ports).style.opacity, undefined);
});

test('loop-expanded text applies the per-item group opacity by bound content and rejects ambiguous content', () => {
  const raw = { info: [
    artboard(245, 247, 250),
    { id: 'outer', parentID: 'artboard', opacity: 100 },
    { id: 'faded1', parentID: 'outer', opacity: 30 },
    { id: 'faded2', parentID: 'outer', opacity: 30 },
    { id: 'row', parentID: 'outer', opacity: 100, fills: [{ color: { r: 255, g: 255, b: 255 } }] },
    { id: 'tpl', parentID: 'faded1', opacity: 100, type: 'text', font: { content: '13时' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
    { id: 'mid', parentID: 'outer', opacity: 100, type: 'text', font: { content: '14时' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
    { id: 'last', parentID: 'faded2', opacity: 100, type: 'text', font: { content: '15时' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
  ] };
  const schema = {
    type: 'lanhublock', layerId: 'row', loopType: true,
    loopData: [{ label: '13时' }, { label: '14时' }, { label: '15时' }],
    props: { style: { width: 375, height: 44, backgroundColor: 'rgba(255,255,255,1)', display: 'flex', flexDirection: 'row', justifyContent: 'space-between' } },
    children: [{
      type: 'lanhutext', layerId: 'tpl', data: { value: 'this.item.label' },
      props: { style: { color: 'rgba(29,33,41,1)', fontSize: 15, lineHeight: 20 } }, children: [],
    }],
  };
  const index = buildLayerDataIndex(raw);
  const normalized = normalizeImageData(raw);
  const [tree] = buildTreeData(schema, normalized, { layerDataIndex: index, imageScale: 1, imageFormat: 'png' });
  assert.deepEqual(tree.children.map(text => text.style.opacity), [0.3, undefined, 0.3]);

  // Negative: the same text appearing at different group opacities is ambiguous and stays untouched.
  const conflictRaw = { info: [
    artboard(245, 247, 250),
    { id: 'outer', parentID: 'artboard', opacity: 100 },
    { id: 'faded', parentID: 'outer', opacity: 30 },
    { id: 'a', parentID: 'faded', opacity: 100, type: 'text', font: { content: '同' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
    { id: 'b', parentID: 'outer', opacity: 100, type: 'text', font: { content: '同' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
  ] };
  const conflictSchema = {
    type: 'lanhublock', layerId: 'outer', loopType: true, loopData: [{ label: '同' }],
    props: { style: { width: 100, height: 20, display: 'flex', flexDirection: 'row' } },
    children: [{
      type: 'lanhutext', layerId: 'a', data: { value: 'this.item.label' },
      props: { style: { color: 'rgba(29,33,41,1)', fontSize: 14 } }, children: [],
    }],
  };
  const conflictIndex = buildLayerDataIndex(conflictRaw);
  const [conflictTree] = buildTreeData(conflictSchema, normalizeImageData(conflictRaw), {
    layerDataIndex: conflictIndex, imageScale: 1, imageFormat: 'png',
  });
  assert.equal(conflictTree.children[0].style.opacity, undefined);

  // Positive: identical text with identical opacity across raw layers is unambiguous.
  const sameRaw = { info: [
    artboard(245, 247, 250),
    { id: 'outer', parentID: 'artboard', opacity: 100 },
    { id: 'g1', parentID: 'outer', opacity: 30 },
    { id: 'g2', parentID: 'outer', opacity: 30 },
    { id: 'a', parentID: 'g1', opacity: 100, type: 'text', font: { content: '同' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
    { id: 'b', parentID: 'g2', opacity: 100, type: 'text', font: { content: '同' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
  ] };
  const sameSchema = {
    type: 'lanhublock', layerId: 'outer', loopType: true, loopData: [{ label: '同' }],
    props: { style: { width: 100, height: 20, display: 'flex', flexDirection: 'row' } },
    children: [{
      type: 'lanhutext', layerId: 'a', data: { value: 'this.item.label' },
      props: { style: { color: 'rgba(29,33,41,1)', fontSize: 14 } }, children: [],
    }],
  };
  const [sameTree] = buildTreeData(sameSchema, normalizeImageData(sameRaw), {
    layerDataIndex: buildLayerDataIndex(sameRaw), imageScale: 1, imageFormat: 'png',
  });
  assert.equal(sameTree.children[0].style.opacity, 0.3);

  // Counterexample: explicit loop item opacity wins.
  const explicitSchema = {
    ...schema,
    children: [{
      ...schema.children[0],
      props: { style: { ...schema.children[0].props.style, opacity: 0.4 } },
    }],
  };
  const [explicitTree] = buildTreeData(explicitSchema, normalized, {
    layerDataIndex: index, imageScale: 1, imageFormat: 'png',
  });
  assert.deepEqual(explicitTree.children.map(text => text.style.opacity), [0.4, 0.4, 0.4]);

  // Nested painted ancestor product: loop text applies only the remaining ratio.
  const nestedRaw = { info: [
    artboard(245, 247, 250),
    { id: 'outer', parentID: 'artboard', opacity: 50 },
    { id: 'wrapper', parentID: 'outer', opacity: 100, fills: [{ color: { r: 255, g: 255, b: 255 } }] },
    { id: 'inner', parentID: 'outer', opacity: 60 },
    { id: 'label', parentID: 'inner', opacity: 100, type: 'text', font: { content: '13时' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
  ] };
  const nestedSchema = {
    type: 'lanhublock', layerId: 'wrapper', loopType: true, loopData: [{ label: '13时' }],
    props: { style: { width: 100, height: 20, backgroundColor: 'rgba(255,255,255,1)', display: 'flex', flexDirection: 'row' } },
    children: [{
      type: 'lanhutext', layerId: 'label', data: { value: 'this.item.label' },
      props: { style: { color: 'rgba(29,33,41,1)', fontSize: 14 } }, children: [],
    }],
  };
  const [nestedTree] = buildTreeData(nestedSchema, normalizeImageData(nestedRaw), {
    layerDataIndex: buildLayerDataIndex(nestedRaw), imageScale: 1, imageFormat: 'png',
  });
  assert.equal(nestedTree.style.opacity, 0.5);
  assert.equal(nestedTree.children[0].style.opacity, 0.6);
});

test('flattened schema applies group opacity to a text leaf once without a painted ancestor', () => {
  const raw = { info: [
    artboard(245, 247, 250),
    { id: 'outer', parentID: 'artboard', opacity: 100},
    { id: 'faded', parentID: 'outer', opacity: 30 },
    { id: 'row', parentID: 'outer', opacity: 100, fills: [{ color: { r: 255, g: 255, b: 255 } }] },
    { id: 'label', parentID: 'faded', opacity: 100, type: 'text', font: { content: '13时' },
      fills: [{ color: { r: 29, g: 33, b: 41 } }] },
  ] };
  const schema = {
    type: 'lanhublock', layerId: 'row',
    props: { style: { width: 375, height: 44, backgroundColor: 'rgba(255,255,255,1)', display: 'flex', flexDirection: 'row', justifyContent: 'space-between' } },
    children: [{
      type: 'lanhutext', layerId: 'label', data: { value: '13时' },
      props: { style: { color: 'rgba(29,33,41,1)', fontSize: 15, lineHeight: 20 } }, children: [],
    }],
  };
  const index = buildLayerDataIndex(raw);
  const normalized = normalizeImageData(raw);
  const [tree] = buildTreeData(schema, normalized, { layerDataIndex: index, imageScale: 1, imageFormat: 'png' });
  assert.equal(tree.style.opacity, undefined);
  assert.equal(tree.children[0].style.opacity, 0.3);
});

test('flattened schema applies group opacity once on a painted ancestor and keeps nested ratios', () => {
  const raw = { info: [
    artboard(245, 247, 250),
    { id: 'group', parentID: 'artboard', opacity: 60 },
    { id: 'outer', parentID: 'group', opacity: 100, borders: [{ color: { r: 245, g: 63, b: 63, a: 1 } }] },
    { id: 'inner', parentID: 'group', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }] },
    { id: 'nested', parentID: 'group', opacity: 50 },
    { id: 'deep', parentID: 'nested', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }] },
  ] };
  const schema = {
    type: 'lanhublock', layerId: 'outer',
    props: { style: { width: 100, height: 100, border: '5px solid rgba(245,63,63,1)', display: 'flex', flexDirection: 'column' } },
    children: [{
      type: 'lanhublock', layerId: 'inner',
      props: { style: { width: 64, height: 66, backgroundColor: 'rgba(0,107,255,1)' } },
      children: [{
        type: 'lanhublock', layerId: 'deep',
        props: { style: { width: 20, height: 20, backgroundColor: 'rgba(0,107,255,1)' } }, children: [],
      }],
    }],
  };
  const index = buildLayerDataIndex(raw);
  assert.ok(Object.getOwnPropertySymbols(index).length > 0);
  const normalized = normalizeImageData(raw);
  const [tree] = buildTreeData(schema, normalized, { layerDataIndex: index, imageScale: 1, imageFormat: 'png' });
  assert.equal(tree.style.opacity, 0.6);
  assert.equal(tree.children[0].style.opacity, undefined);
  assert.equal(tree.children[0].children[0].style.opacity, 0.5);
  const [withoutIndex] = buildTreeData(schema, normalized, { imageScale: 1, imageFormat: 'png' });
  assert.equal(withoutIndex.style.opacity, undefined);
});

test('nested DDS page hierarchy applies ancestor blendOptions.opacity without competing flattened copies', () => {
  const raw = { info: [
    { id: -777777, isPage: true, layers: [
      { id: 564, type: 'layerSection', blendOptions: { opacity: { value: 30, units: 'percentUnit' } }, layers: [
        { id: 548, type: 'shapeLayer', blendOptions: { opacity: { value: 60, units: 'percentUnit' } },
          fill: { color: { red: 113, green: 171, blue: 211 } } },
      ] },
      { id: 552, type: 'shapeLayer', fill: { color: { red: 113, green: 171, blue: 211 } } },
    ] },
    // Flattened top-level aliases are not canonical roots when a page tree exists.
    { id: 548, type: 'shapeLayer', blendOptions: { opacity: { value: 60, units: 'percentUnit' } } },
  ] };
  const map = collectGroupOpacity(raw);
  assert.equal(map.get('548'), 0.3);
  assert.equal(map.get(548), undefined);
  assert.equal(map.has('552'), false);
  assert.equal(map.has('564'), false);

  const schema = {
    type: 'lanhublock', layerId: 548,
    props: { style: { width: 898, height: 2, backgroundColor: 'rgba(113,171,211,0.6)' } },
    children: [],
  };
  const [tree] = buildTreeData(schema, raw, { layerDataIndex: buildLayerDataIndex(raw) });
  assert.equal(tree.style.opacity, 0.3);
  assert.equal(tree.style.backgroundColor, 'rgba(113,171,211,0.6)');
});

test('nested DDS group opacity gates malformed opacity, conflicts, artboards and near-1 light fills', () => {
  const nested = { info: [{ id: 'page', isPage: true, layers: [
    { id: 'bad-unit', blendOptions: { opacity: { value: 30, units: 'ratio' } }, layers: [
      { id: 'bad-child', fill: { color: { red: 1, green: 2, blue: 3 } } },
    ] },
    { id: 'near-light', blendOptions: { opacity: { value: 99, units: 'percentUnit' } }, layers: [
      { id: 'light', fill: { color: { red: 242, green: 243, blue: 245 } } },
    ] },
    { id: 'dark', blendOptions: { opacity: { value: 50, units: 'percentUnit' } }, layers: [
      { id: 'dark-child', fill: { color: { red: 242, green: 243, blue: 245 } } },
    ] },
    { id: 'g1', blendOptions: { opacity: { value: 30, units: 'percentUnit' } }, layers: [{ id: 'same' }] },
    { id: 'g2', blendOptions: { opacity: { value: 50, units: 'percentUnit' } }, layers: [{ id: 'same' }] },
    { id: 'dup-a', blendOptions: { opacity: { value: 30, units: 'percentUnit' } }, layers: [{ id: 'dup' }] },
    { id: 'dup-b', blendOptions: { opacity: { value: 30, units: 'percentUnit' } }, layers: [{ id: 'dup' }] },
  ] }] };
  const map = collectGroupOpacity(nested);
  assert.equal(map.has('bad-child'), false);
  assert.equal(map.has('light'), false);
  assert.equal(map.get('dark-child'), 0.5);
  assert.equal(map.has('same'), false);
  assert.equal(map.get('dup'), 0.3);
  assert.equal(map.has('page'), false);
});

test('the Worker installs the raw layer tree so normalized image data keeps group opacity', () => {
  const { createTreeConversionHandler } = require('../../src/extension/background/tree-conversion.mts');
  const schema = { type: 'lanhublock', layerId: 'shape', id: 'shape', style: { backgroundColor: 'rgba(0,107,255,1)' } };
  const raw = { info: [artboard(245, 247, 250), { id: 'group', parentID: 'artboard', opacity: 99 },
    { id: 'shape', parentID: 'group', opacity: 100, fills: [{ color: { r: 0, g: 107, b: 255 } }],
      image: { imageUrl: 'https://asset.test/a.png' }, ddsImage: { imageUrl: 'https://asset.test/a.png' } }] };
  const convert = createTreeConversionHandler(() => ({ data: schema, imageData: raw, layerDataIndex: null, url: 'opacity' }));
  const result = convert({ type: 'CONVERT_TREE', requestId: 1, imageScale: 1, imageFormat: 'png' }, { tab: { id: 1 } });
  assert.equal(result.status, 'ok');
  assert.equal(result.tree[0].style.opacity, 0.99);
  // Direct Core calls with normalized data alone cannot recover the raw tree.
  assert.equal(collectGroupOpacity(normalizeImageData(raw)).size, 0);
});