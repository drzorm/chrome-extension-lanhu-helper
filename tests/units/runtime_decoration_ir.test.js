const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveNodeStyle } = require('../../src/core/conversion/resolve-node-style.mts');
const { createNodeParser } = require('../../src/core/conversion/parse-node.mts');
const { createDdsImageReaders } = require('../../src/core/source/dds/image-assets.mts');
const { createImageLookupKeys } = require('../../src/core/assets/image-url.mts');
const { compiledDecorations, wireDecorations } = require('../../src/core/conversion/ir.mts');

const readImages = createDdsImageReaders(createImageLookupKeys(URL)).readImageMappings;
const source = () => ({ id: 'root', type: 'lanhublock', style: { background: 'url(https://asset.test/a.png)' } });
const ports = overrides => ({
  ...Object.fromEntries(['SourceBackground', 'ExportedMaskGroup', 'VectorStyles', 'MergedStyles', 'ShapeSlicePaint',
    'UnpaintedBackground', 'SourceRadius', 'SourceOverflowOffset', 'FrameBorder', 'SourceBox', 'TextEffects',
    'OutsetTextFrame', 'DividerStyles', 'ImageStyles', 'PlainShapeImage', 'ProgressImage', 'PlacedImage', 'PaddedImage']
    .map(name => [`resolve${name}`, () => null])),
  resolveOmittedDividers: () => [],
  ...overrides,
});
const options = node => ({ sourceSchema: node, layerDataIndex: {}, imageData: readImages({}), imageScale: 1, imageFormat: 'png' });

test('compiled decoration batches carry rule identity without mutating arrays, styles or final JSON', () => {
  const values = [{ custom: true }];
  const batch = compiledDecorations('layerPaint', values);
  assert.equal(batch.kind, 'compiled');
  assert.equal(batch.rule, 'layerPaint');
  assert.equal(batch.values, values);
  assert.deepStrictEqual(values, [{ custom: true }]);
  assert.equal(wireDecorations(values).values, values);

  const node = source();
  const frame = { x: 0, y: 0, width: 10, height: 20 };
  const resolvers = ports({ resolveExportedMaskGroup: () => ({ image: 'https://asset.test/a.png',
    sourceImage: 'original', frame, paintFrame: { ...frame, x: 2 }, exportLayerId: 'slice' }) });
  const stage = resolveNodeStyle(node, null, options(node), resolvers);
  assert.equal(stage.decorations.kind, 'compiled');
  assert.equal(stage.decorations.rule, 'exportPaint');
  assert.equal(stage.decorations.values.length, 1);
  const tree = createNodeParser(readImages, resolvers)(node, null, options(node));
  assert.deepStrictEqual(tree.children[0].style, { boxSizing: 'border-box', ...stage.decorations.values[0] });
  assert.equal(Object.hasOwn(tree.children[0], 'kind'), false);
  assert.equal(Object.hasOwn(tree.children[0], 'rule'), false);
  assert.equal(Object.hasOwn(tree.children[0].style, 'kind'), false);
  assert.equal(Object.hasOwn(tree.children[0].style, 'rule'), false);
});

test('wire decoration batches keep primitive spread and source-owned kind/rule fields instead of treating them as tags', () => {
  const node = source();
  const raw = [null, 'xy', { kind: 'source-kind', rule: 'source-rule', custom: 0 }];
  const resolvers = ports({ resolveVectorStyles: () => ({ decorationNodes: raw }) });
  const stage = resolveNodeStyle(node, null, options(node), resolvers);
  assert.equal(stage.decorations.kind, 'wire');
  assert.equal(Object.hasOwn(stage.decorations, 'rule'), false);
  assert.equal(stage.decorations.values[0], null);
  assert.equal(stage.decorations.values[1], 'xy');
  const tree = createNodeParser(readImages, resolvers)(node, null, options(node));
  assert.equal(tree.children.length, 3);
  assert.deepStrictEqual(tree.children[0].style, { boxSizing: 'border-box' });
  assert.deepStrictEqual(tree.children[1].style, { 0: 'x', 1: 'y', boxSizing: 'border-box' });
  assert.deepStrictEqual(tree.children[2].style, { boxSizing: 'border-box', ...raw[2] });
  assert.deepStrictEqual(raw, [null, 'xy', { kind: 'source-kind', rule: 'source-rule', custom: 0 }]);
});
