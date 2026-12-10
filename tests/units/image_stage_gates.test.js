const test = require('node:test');
const assert = require('node:assert/strict');
const { convertNodeImage } = require('../../src/core/conversion/convert-node-image.mts');
const { createImageLookupKeys } = require('../../src/core/assets/image-url.mts');
const { createDdsImageReaders } = require('../../src/core/source/dds/image-assets.mts');
const keys = createImageLookupKeys(URL);
const imageData = createDdsImageReaders(keys).readImageMappings({
  'https://assets.test/a.png': { image: 'https://cdn.test/a.png', width: 10, height: 20 },
});

// Image-stage feature tests for the ordered image fallback. They document
// observable branches and call order; conversion behavior is not changed here.
const setup = (overrides = {}) => {
  const calls = [], indexes = [];
  const rec = (name, result) => (...args) => {
    calls.push(name);
    if (['vector', 'divider', 'imageStyle', 'padded'].includes(name)) indexes.push([name, args[1]]);
    return result ?? null;
  };
  const resolvers = {
    resolveVectorStyles: rec('vector', overrides.vector),
    resolveDividerStyles: rec('divider', overrides.divider),
    resolveImageStyles: rec('imageStyle', overrides.imageStyle),
    resolvePlainShapeImage: rec('plain', overrides.plain),
    resolveProgressImage: rec('progress', overrides.progress),
    resolvePlacedImage: rec('placed', overrides.placed),
    resolvePaddedImage: rec('padded', overrides.padded),
  };
  const node = { type: 'lanhuimage', layerId: 'img', value: 'https://assets.test/a.png', ...(overrides.node ?? {}) };
  const nextNode = { treeKey: '0', id: 'img', type: 'image', style: { ...(overrides.style ?? {}) }, children: [] };
  const parseOptions = { layerDataIndex: overrides.index ?? { 'shape:img': {} }, imageData, imageScale: 2, imageFormat: 'webp',
    completeExports: overrides.exported ? new Map([[node, overrides.exported]]) : undefined };
  const result = convertNodeImage(node, nextNode, overrides.type ?? 'image', overrides.loop ?? null, parseOptions,
    { parentStyle: overrides.parentStyle }, overrides.resolvedStyle ?? { emptyPaint: false }, resolvers);
  return { result, node, nextNode, calls, indexes, index: parseOptions.layerDataIndex };
};

test('image stage converts a complete export to its processed src and records the export id', () => {
  const { result, nextNode, calls, indexes } = setup({
    exported: { image: 'https://assets.test/a.png', frame: { x: 0, y: 0, width: 10, height: 20 }, exportLayerId: 'export' },
    vector: { background: 'should-not-be-used' },
  });
  assert.equal(nextNode.type, 'image');
  // Export evidence supplies its own image url; it is not remapped through imageData.
  assert.equal(nextNode.src, 'https://assets.test/a.png?x-oss-process=image/resize,w_20,h_40/format,webp');
  assert.equal(nextNode.convertedFrom.exportLayerId, 'export');
  // The export short-circuits the paint index and the padded lookup.
  assert.ok(indexes.length > 0);
  assert.ok(indexes.every(([, index]) => index === null));
  assert.equal(calls.includes('padded'), false);
  assert.deepStrictEqual(result.imageDecorations.values, []);
  assert.equal(result.emptyPaint, false);
});

test('image stage keeps the progress and plain-shape short circuits after the placed probe', () => {
  const progress = setup({ progress: { style: { position: 'relative' }, decoration: { position: 'absolute' } } });
  assert.equal(progress.nextNode.type, 'block');
  assert.deepStrictEqual(progress.nextNode.style, { position: 'relative' });
  assert.deepStrictEqual(progress.result.imageDecorations.values, [{ position: 'absolute' }]);
  assert.equal(progress.result.imageDecorations.kind, 'compiled');
  assert.equal(progress.result.imageDecorations.rule, 'progress');
  // Placed evidence is probed first, then the progress short circuit stops everything else.
  assert.deepStrictEqual(progress.calls, ['placed', 'progress']);

  const plain = setup({ plain: { backgroundColor: 'rgba(1,2,3,1)' } });
  assert.equal(plain.nextNode.type, 'block');
  assert.deepStrictEqual(plain.nextNode.style, { backgroundColor: 'rgba(1,2,3,1)' });
  assert.deepStrictEqual(plain.result.imageDecorations.values, []);
  assert.equal(plain.result.emptyPaint, false);
  assert.deepStrictEqual(plain.calls, ['placed', 'progress', 'plain']);
});

test('image stage keeps the flex gate, empty paint and decoration branches', () => {
  const flex = setup({ parentStyle: { display: 'flex', flexDirection: 'row', width: 300 }, style: { width: 10, height: 20 }, vector: { background: 'x' } });
  // A retained flex image must not consult the paint index; padded lookup stays allowed.
  assert.ok(flex.indexes.length > 0);
  const nonPadded = flex.indexes.filter(([name]) => name !== 'padded').map(([, index]) => index);
  assert.ok(nonPadded.length > 0);
  assert.ok(nonPadded.every(index => index === null), 'retained flex images must skip the paint index');
  assert.equal(flex.indexes.at(-1)[0], 'padded');
  assert.equal(flex.indexes.at(-1)[1], flex.index);

  const empty = setup({ vector: {} });
  assert.equal(empty.nextNode.type, 'block');
  assert.equal(empty.result.emptyPaint, true, 'an empty paint record proves an empty image paint');
  assert.deepStrictEqual(empty.nextNode.style, {});

  const decorated = setup({ vector: { background: '#000', decorationNodes: [{ background: 'url(https://assets.test/a.png)' }, null] } });
  assert.equal(decorated.nextNode.type, 'block');
  assert.equal(decorated.result.imageDecorations.values.length, 2);
  assert.equal(decorated.result.imageDecorations.kind, 'wire');
  assert.equal(decorated.result.imageDecorations.values[0].background,
    'url(https://cdn.test/a.png?x-oss-process=image/resize,w_20,h_40/format,webp)');
});

test('image stage keeps the paint, divider, padded, placed and plain-src fallback order', () => {
  const paint = setup({ imageStyle: { background: 'rgba(4,5,6,1)' } });
  assert.equal(paint.nextNode.type, 'block');
  assert.deepStrictEqual(paint.nextNode.style, { background: 'rgba(4,5,6,1)' });

  const divider = setup({ divider: { background: 'rgba(7,8,9,1)' } });
  assert.deepStrictEqual(divider.nextNode.style, { background: 'rgba(7,8,9,1)' });

  const padded = setup({ padded: { style: { position: 'relative' }, decorationNodes: [{ left: 1 }] } });
  assert.deepStrictEqual(padded.nextNode.style, { position: 'relative' });
  assert.deepStrictEqual(padded.result.imageDecorations.values, [{ left: 1 }]);
  assert.equal(padded.result.imageDecorations.rule, 'paddedImage');
  assert.deepStrictEqual(padded.calls,
    ['placed', 'progress', 'plain', 'vector', 'vector', 'divider', 'divider', 'imageStyle', 'imageStyle', 'padded']);

  const placed = setup({ placed: { image: 'https://assets.test/a.png', frame: { x: 0, y: 0, width: 10, height: 20 }, offset: { x: 2, y: 3 } } });
  assert.equal(placed.nextNode.type, 'block');
  // Placed evidence carries the raw asset url; it is not remapped through imageData.
  assert.equal(placed.nextNode.style.background,
    'url("https://assets.test/a.png?x-oss-process=image/resize,w_20,h_40/format,webp") -2px -3px no-repeat');
  assert.equal(placed.nextNode.style.backgroundSize, '10px 20px');
  assert.equal(placed.nextNode.convertedFrom.sourceImage, 'https://assets.test/a.png');

  const fallback = setup({});
  assert.equal(fallback.nextNode.type, 'image');
  assert.equal(fallback.nextNode.src, 'https://cdn.test/a.png?x-oss-process=image/resize,w_20,h_40/format,webp');
  assert.equal(fallback.nextNode.convertedFrom, undefined);
});

test('image stage keeps loop-scope gates: no export, placed or padded evidence is consumed', () => {
  const { result, nextNode, calls } = setup({
    loop: { item: {} },
    exported: { image: 'https://assets.test/a.png', frame: { x: 0, y: 0, width: 10, height: 20 }, exportLayerId: 'export' },
    placed: { image: 'https://assets.test/a.png', frame: { x: 0, y: 0, width: 10, height: 20 }, offset: { x: 0, y: 0 } },
    padded: { style: { position: 'relative' }, decorationNodes: [] },
  });
  assert.equal(calls.includes('placed'), false);
  assert.equal(calls.includes('padded'), false);
  assert.equal(nextNode.convertedFrom, undefined);
  assert.equal(nextNode.type, 'image');
  assert.deepStrictEqual(result.imageDecorations.values, []);
});

test('image stage ignores non-image nodes and preserves a missing source', () => {
  const text = setup({ type: 'text', node: { type: 'lanhutext' } });
  assert.deepStrictEqual(text.calls, []);
  assert.equal(text.nextNode.src, undefined);

  const missing = setup({ type: 'image', node: { value: undefined } });
  assert.equal(missing.nextNode.src, '');
});