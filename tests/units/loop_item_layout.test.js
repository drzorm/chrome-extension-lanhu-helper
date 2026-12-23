const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const frame = (x, y, width, height) => ({ x, y, width, height });
const urls = ['https://assets.test/icon-a.png', 'https://assets.test/icon-b.png', 'https://assets.test/icon-c.png', 'https://assets.test/icon-d.png'];
const labels = ['视频监控', '巡查点', '巡检任务', '报警值守'];
const cellBoxes = [
  frame(15, 59, 56, 69),
  frame(120, 59, 46, 69),
  frame(209, 59, 56, 69),
  frame(303, 59, 56, 69),
];
const imageBoxes = [
  frame(22, 59, 46, 46),
  frame(120, 59, 46, 46),
  frame(214, 59, 46, 46),
  frame(308, 59, 46, 46),
];
const textBoxes = [
  frame(15, 113, 56, 15),
  frame(122, 113, 42, 15),
  frame(209, 113, 56, 15),
  frame(303, 113, 56, 15),
];

const raw = (overrides = {}) => {
  const layers = [
    {
      id: 'row',
      type: 'layer-group',
      left: 15,
      top: 59,
      width: 344,
      height: 69,
      layerOriginFrame: frame(15, 59, 344, 69),
      ddsOriginFrame: frame(15, 59, 344, 69),
    },
  ];
  for (let index = 0; index < 4; index += 1) {
    const cellId = `cell-${index}`;
    const imageId = `icon-${index}`;
    const textId = `label-${index}`;
    const cell = overrides.cells?.[index] || {};
    const image = overrides.images?.[index] || {};
    const text = overrides.texts?.[index] || {};
    layers.push({
      id: cellId,
      parentID: 'row',
      type: 'layer-group',
      left: cellBoxes[index].x,
      top: cellBoxes[index].y,
      width: cellBoxes[index].width,
      height: cellBoxes[index].height,
      layerOriginFrame: cell.frame || cellBoxes[index],
      ddsOriginFrame: cell.frame || cellBoxes[index],
    });
    layers.push({
      id: imageId,
      parentID: cellId,
      type: 'layer-group',
      left: imageBoxes[index].x,
      top: imageBoxes[index].y,
      width: imageBoxes[index].width,
      height: imageBoxes[index].height,
      layerOriginFrame: image.frame || imageBoxes[index],
      ddsOriginFrame: image.frame || imageBoxes[index],
      ddsImage: { imageUrl: image.url || urls[index], size: { width: 46, height: 46 } },
      image: { imageUrl: `https://assets.test/export-${index}.png`, size: { width: 46, height: 46 } },
    });
    layers.push({
      id: textId,
      parentID: cellId,
      type: 'text',
      name: text.label || labels[index],
      left: textBoxes[index].x,
      top: textBoxes[index].y,
      width: textBoxes[index].width,
      height: textBoxes[index].height,
      layerOriginFrame: text.frame || textBoxes[index],
      ddsOriginFrame: text.frame || textBoxes[index],
      font: { content: text.label || labels[index] },
      textInfo: { text: text.label || labels[index] },
    });
  }
  return { info: layers };
};

const loopData = (data = labels.map((label, index) => ({ lanhuimage0: urls[index], lanhutext0: label }))) => data;
const containerStyle = (overrides = {}) => ({
  width: 56,
  height: 69,
  marginRight: 49,
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  ...overrides,
});
const schema = (options = {}) => {
  const data = options.loop || loopData();
  const template = options.template || 0;
  const rowStyle = {
    width: 344,
    height: 69,
    display: 'flex',
    flexDirection: 'row',
    ...(options.rowStyle || {}),
  };
  return {
    type: 'lanhublock',
    rowDims: { left: 15, top: 59, width: 344, height: 69 },
    style: rowStyle,
    props: { style: rowStyle },
    loopType: true,
    loopData: data,
    children: [
      {
        type: 'lanhublock',
        layerId: 'synthetic-template',
        loop: options.childLoop || data,
        style: containerStyle(options.containerStyle),
        props: { style: containerStyle(options.containerStyle), styleObj: options.styleObj || {} },
        ...(options.styleObj ? { styleObj: options.styleObj } : {}),
        rowDims: { ...cellBoxes[template] },
        children: [
          {
            type: 'lanhuimage',
            layerId: `icon-${template}`,
            data: { value: 'this.item.lanhuimage0' },
            props: { src: 'this.item.lanhuimage0', style: { width: 46, height: 46, marginLeft: 7 } },
            style: { width: 46, height: 46, marginLeft: 7 },
            rowDims: { ...imageBoxes[template] },
            children: [],
          },
          {
            type: 'lanhutext',
            layerId: `label-${template}`,
            data: { value: 'this.item.lanhutext0' },
            props: {
              text: 'this.item.lanhutext0',
              style: {
                width: 56,
                height: 15,
                whiteSpace: 'nowrap',
                textAlign: 'center',
                marginTop: 8,
                ...(options.textStyle || {}),
              },
            },
            style: { width: 56, height: 15, marginTop: 8 },
            rowDims: { ...textBoxes[template] },
            children: [],
          },
        ],
      },
    ],
  };
};
const render = (rawInput = raw(), schemaInput = schema()) => {
  const index = buildLayerDataIndex(rawInput);
  const beforeRaw = JSON.stringify(rawInput);
  const beforeSchema = JSON.stringify(schemaInput);
  const tree = buildTreeData(schemaInput, normalizeImageData(rawInput), { layerDataIndex: index });
  const root = Array.isArray(tree) ? tree[0] : tree;
  return {
    index,
    root,
    rawUnchanged: JSON.stringify(rawInput) === beforeRaw,
    schemaUnchanged: JSON.stringify(schemaInput) === beforeSchema,
  };
};
const generated = (item) => ({
  width: item.style.width,
  marginLeft: item.style.marginLeft,
  marginRight: item.style.marginRight,
});

test('restores per-item widths, gutters, icon and label slots when the source row proves them', () => {
  const inputRaw = raw();
  const inputSchema = schema();
  const { index, root, rawUnchanged, schemaUnchanged } = render(inputRaw, inputSchema);
  assert.equal(Object.keys(index).filter((key) => key.startsWith('loopItem:')).length, 12);
  assert.equal(rawUnchanged, true);
  assert.equal(schemaUnchanged, true);
  assert.deepEqual(root.children.map(generated), [
    { width: 56, marginLeft: 0, marginRight: 0 },
    { width: 46, marginLeft: 49, marginRight: 0 },
    { width: 56, marginLeft: 43, marginRight: 0 },
    { width: 56, marginLeft: 38, marginRight: 0 },
  ]);
  assert.deepEqual(
    root.children.map((item) => ({
      width: item.children[0].style.width,
      height: item.children[0].style.height,
      marginLeft: item.children[0].style.marginLeft,
    })),
    [
      { width: 46, height: 46, marginLeft: 7 },
      { width: 46, height: 46, marginLeft: 0 },
      { width: 46, height: 46, marginLeft: 5 },
      { width: 46, height: 46, marginLeft: 5 },
    ]
  );
  assert.deepEqual(
    root.children.map((item) => ({
      width: item.children[1].style.width,
      marginLeft: item.children[1].style.marginLeft,
    })),
    [
      { width: 56, marginLeft: 0 },
      { width: 42, marginLeft: 2 },
      { width: 56, marginLeft: 0 },
      { width: 56, marginLeft: 0 },
    ]
  );
  assert.deepEqual(
    root.children.map((item) => item.children[1].text),
    labels
  );
});

test('rejects incomplete rows, overlaps, duplicate bindings and vertical differences', () => {
  for (const [name, overrides] of [
    ['row does not span parent width', { cells: [{ frame: frame(15, 59, 55, 69) }] }],
    ['overlapping cells', { cells: [{}, { frame: frame(70, 59, 46, 69) }] }],
    [
      'duplicate bindings',
      { images: [{}, { url: urls[0] }], texts: [{}, { label: labels[0] }] },
    ],
    ['vertical difference', { texts: [{}, { frame: frame(122, 112, 42, 15) }] }],
  ]) {
    const inputRaw = raw(overrides);
    const { index, root } = render(inputRaw);
    assert.equal(
      Object.keys(index).filter((key) => key.startsWith('loopItem:')).length,
      0,
      name
    );
    assert.deepEqual(
      root.children.map((item) => ({
        width: item.style.width,
        marginRight: item.style.marginRight,
      })),
      Array.from({ length: 4 }, () => ({ width: 56, marginRight: 49 })),
      name
    );
    assert.equal(root.children[1].children[0].style.marginLeft, 7, name);
  }
});

test('leaves generated layout untouched when bindings or explicit overrides conflict', () => {
  const swapped = loopData();
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  for (const [name, options, expectedWidth] of [
    ['swapped loop bindings', { loop: swapped, childLoop: swapped }, 56],
    ['explicit style override', { styleObj: { width: 80 } }, 80],
    ['parent centers the row', { rowStyle: { justifyContent: 'center' } }, 56],
    ['second cell used as template', { template: 1 }, 56],
  ]) {
    const { root } = render(raw(), schema(options));
    assert.deepEqual(
      root.children.map((item) => ({
        width: item.style.width,
        marginRight: item.style.marginRight,
      })),
      Array.from({ length: 4 }, () => ({ width: expectedWidth, marginRight: 49 })),
      name
    );
    assert.equal(root.children[1].children[0].style.marginLeft, 7, name);
    assert.equal(root.children[1].children[1].style.width, 56, name);
  }
});
