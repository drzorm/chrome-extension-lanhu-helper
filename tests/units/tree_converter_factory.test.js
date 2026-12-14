const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const esbuild = require('esbuild');
const { adaptDdsConversionInput } = require('../../src/core/source/adapters/dds-conversion.mts');
const { resolveInlineRowWidths } = require('../../src/core/conversion/rules/layout/inline-row-widths.mts');

// Exercise the actual factory body with observable stage ports. This is a
// composition contract, not an independent old-engine conversion oracle.
const code = esbuild.transformSync(
  fs.readFileSync(require.resolve('../../src/core/conversion/pipeline.mts'), 'utf8'),
  { loader: 'ts', format: 'cjs' }
).code;
const loadFactory = (ports) => {
  const module = { exports: {} };
  const dependencies = {
    '../source/adapters/dds-conversion.mts': { adaptDdsConversionInput },
    '../source/group-opacity.mts': require('../../src/core/source/group-opacity.mts'),
    './parse-node.mts': { createNodeParser: ports.createNodeParser },
    './prepare-source-tree.mts': { prepareSourceTree: ports.prepare },
    './finalize-output.mts': { finishOutputTree: ports.finish },
    './rules/layout/inline-row-widths.mts': { resolveInlineRowWidths },
    './passes/omitted-lines.mts': require('../../src/core/conversion/passes/omitted-lines.mts'),
    './passes/wrapper-shadow.mts': require('../../src/core/conversion/passes/wrapper-shadow.mts'),
  };
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require(specifier) {
      assert.ok(Object.hasOwn(dependencies, specifier), `unexpected dependency: ${specifier}`);
      return dependencies[specifier];
    },
  });
  return module.exports.createTreeConverter;
};
const facts = () => ({ sourceLayoutStyles: new Map(), completeExports: new Map(), omittedArtworkNodes: new Set() });
const fixture = () => {
  const calls = [];
  const prepared = [];
  const parses = [];
  const roots = [];
  const imageIndex = {};
  const readImages = (raw) => { calls.push(['images', raw]); return imageIndex; };
  const parse = (...args) => {
    calls.push(['parse']);
    parses.push(args);
    const root = { children: [] };
    roots.push(root);
    return root;
  };
  const ports = {
    createNodeParser(reader, resolvers) {
      calls.push(['bind', reader, resolvers]);
      return parse;
    },
    prepare(schema, options, resolvers) {
      calls.push(['prepare', schema, options, resolvers]);
      const result = facts();
      prepared.push(result);
      return result;
    },
    finish(root) { calls.push(['finish', root]); },
  };
  const resolvers = {
    resolveClippedCardRow() {},
    resolveExportedMaskGroup() {},
    resolvePageBand(root, index) { calls.push(['band', root, index]); return null; },
  };
  return { calls, prepared, parses, roots, imageIndex, readImages, parse, ports, resolvers };
};

test('tree converter binds one parser before capturing preparation and page-band ports', () => {
  const f = fixture();
  const reads = [];
  const resolvers = Object.fromEntries(Object.keys(f.resolvers).map(key => [key, f.resolvers[key]]));
  for (const key of Object.keys(resolvers)) {
    Object.defineProperty(resolvers, key, { get() { reads.push(key); return f.resolvers[key]; } });
  }
  const bind = f.ports.createNodeParser;
  f.ports.createNodeParser = (...args) => {
    assert.deepEqual(reads, [], 'parser must be created before factory port capture');
    return bind(...args);
  };
  const converter = loadFactory(f.ports)(f.readImages, resolvers);
  assert.equal(converter.parseNode, f.parse);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][0], 'bind');
  assert.equal(f.calls[0][1], f.readImages);
  assert.equal(f.calls[0][2], resolvers);
  assert.deepEqual(reads, ['resolveClippedCardRow', 'resolveExportedMaskGroup', 'resolvePageBand']);
  // The captured functions, not a later resolver replacement, own these stages.
  const clip = f.resolvers.resolveClippedCardRow;
  const exported = f.resolvers.resolveExportedMaskGroup;
  for (const key of Object.keys(f.resolvers)) {
    f.resolvers[key] = () => { throw new Error('replacement must not run'); };
  }
  converter.buildTreeData({});
  const preparation = f.calls.find(([name]) => name === 'prepare');
  assert.equal(preparation[3].resolveClippedCardRow, clip);
  assert.equal(preparation[3].resolveExportedMaskGroup, exported);
  assert.equal(f.calls.filter(([name]) => name === 'bind').length, 1);
  assert.equal(reads.length, 3);
});

test('tree converter passes raw preparation inputs and overrides caller-owned parse facts in spread order', () => {
  const f = fixture();
  const schema = {};
  const rawImages = {};
  const symbol = Symbol('metadata');
  const order = [];
  const options = { layerDataIndex: {}, sourceLayoutStyles: 'caller', completeExports: 'caller',
    omittedArtworkNodes: 'caller', sourceSchema: 'caller', imageData: 'caller', imageDataIndexed: false,
    get extra() { order.push('spread'); return 42; }, [symbol]: 'retained' };
  Object.defineProperty(options, 'hidden', { enumerable: false, get() { throw new Error('hidden read'); } });
  const reader = (raw) => { order.push('images'); return f.readImages(raw); };
  const converter = loadFactory(f.ports)(reader, f.resolvers);
  const result = converter.buildTreeData(schema, rawImages, options);
  const preparation = f.calls.find(([name]) => name === 'prepare');
  assert.equal(preparation[1], schema);
  assert.equal(preparation[2], options);
  assert.equal(preparation[3].resolveClippedCardRow, f.resolvers.resolveClippedCardRow);
  assert.equal(preparation[3].resolveExportedMaskGroup, f.resolvers.resolveExportedMaskGroup);
  assert.equal(preparation[3].resolveInlineRowWidths, resolveInlineRowWidths);
  const [parsedSchema, loop, parsedOptions] = f.parses[0];
  assert.equal(parsedSchema, schema);
  assert.equal(loop, null);
  for (const key of Object.keys(f.prepared[0])) assert.equal(parsedOptions[key], f.prepared[0][key]);
  assert.equal(parsedOptions.sourceSchema, schema);
  assert.equal(parsedOptions.imageData, f.imageIndex);
  assert.equal(parsedOptions.imageDataIndexed, true);
  assert.equal(parsedOptions.extra, 42);
  assert.equal(parsedOptions[symbol], 'retained');
  assert.equal(Object.hasOwn(parsedOptions, 'hidden'), false);
  assert.deepEqual(order, ['spread', 'images']);
  assert.equal(options.sourceSchema, 'caller');
  assert.equal(options.imageDataIndexed, false);
  assert.equal(result[0], f.roots[0]);
  assert.deepEqual(f.calls.map(([name]) => name), ['bind', 'prepare', 'images', 'parse', 'band', 'finish']);
});

test('tree converter reuses its parser but not per-build options or prepared fact containers', () => {
  const f = fixture();
  const converter = loadFactory(f.ports)(f.readImages, f.resolvers);
  const schema = {};
  converter.buildTreeData(schema);
  converter.buildTreeData(schema);
  const inputs = f.calls.filter(([name]) => name === 'prepare');
  assert.notEqual(inputs[0][2], inputs[1][2]);
  assert.notEqual(f.parses[0][2], f.parses[1][2]);
  for (const key of Object.keys(f.prepared[0])) {
    assert.equal(f.parses[0][2][key], f.prepared[0][key]);
    assert.equal(f.parses[1][2][key], f.prepared[1][key]);
    assert.notEqual(f.parses[0][2][key], f.parses[1][2][key]);
  }
  assert.equal(f.calls.filter(([name]) => name === 'bind').length, 1);
  assert.equal(f.calls.filter(([name]) => name === 'images').length, 2);
});

test('tree converter prepends a truthy page band before finishing the same root', () => {
  for (const band of [null, undefined, false, 0, { id: 'band' }]) {
    const f = fixture();
    const child = {};
    const root = { children: [child] };
    const index = {};
    f.ports.createNodeParser = () => () => root;
    f.resolvers.resolvePageBand = (received, facts) => {
      assert.equal(received, root);
      assert.equal(facts, index);
      return band;
    };
    f.ports.finish = (received) => {
      assert.equal(received, root);
      assert.deepEqual(root.children, band ? [band, child] : [child]);
      f.calls.push(['finish']);
    };
    const converter = loadFactory(f.ports)(f.readImages, f.resolvers);
    assert.equal(converter.buildTreeData({}, null, { layerDataIndex: index })[0], root);
    assert.equal(f.calls.filter(([name]) => name === 'finish').length, 1);
  }
});

test('tree converter still reads images for a null parse result but skips page band and finish', () => {
  const f = fixture();
  f.ports.createNodeParser = () => () => { f.calls.push(['parse']); return null; };
  const converter = loadFactory(f.ports)(f.readImages, f.resolvers);
  const result = converter.buildTreeData(null);
  assert.equal(result.length, 0);
  assert.deepEqual(f.calls.map(([name]) => name), ['prepare', 'images', 'parse']);
  assert.equal(f.calls[1][1], undefined);
});

test('tree converter initialization preserves parser-first capture order and exact getter failures', () => {
  const keys = ['resolveClippedCardRow', 'resolveExportedMaskGroup', 'resolvePageBand'];
  for (const stop of ['bind', ...keys]) {
    const failure = new Error(stop);
    const calls = [];
    const resolvers = new Proxy({}, { get(_target, key) {
      calls.push(key);
      if (key === stop) throw failure;
      return () => null;
    } });
    const factory = loadFactory({
      createNodeParser(reader, received) {
        calls.push('bind');
        assert.equal(received, resolvers);
        assert.equal(reader, images);
        if (stop === 'bind') throw failure;
        return () => null;
      },
      prepare() { throw new Error('preparation during initialization'); },
      finish() { throw new Error('finish during initialization'); },
    });
    const images = () => { throw new Error('image read during initialization'); };
    assert.throws(() => factory(images, resolvers), error => error === failure);
    const order = ['bind', ...keys];
    assert.deepEqual(calls, order.slice(0, order.indexOf(stop) + 1));
  }
});

test('tree converter spreads prepared facts after caller options and stops at prepared accessor failures', () => {
  const f = fixture();
  const order = [];
  const failure = new Error('prepared accessor');
  const symbol = Symbol('prepared');
  const prepared = { get sourceSchema() { order.push('prepared:sourceSchema'); return 'replaced'; },
    get imageData() { order.push('prepared:imageData'); throw failure; },
    get later() { throw new Error('later getter reached'); }, [symbol]: 'unreached' };
  f.ports.prepare = () => { order.push('prepare'); return prepared; };
  const images = () => { throw new Error('images after prepared failure'); };
  const converter = loadFactory(f.ports)(images, f.resolvers);
  assert.throws(() => converter.buildTreeData({}, null, {
    get caller() { order.push('caller'); return true; },
  }), error => error === failure);
  assert.deepEqual(order, ['prepare', 'caller', 'prepared:sourceSchema', 'prepared:imageData']);
  assert.equal(f.parses.length, 0);
});

test('tree converter keeps single page-band children lookup and exact unshift failures', () => {
  for (const mode of ['missing', 'changing', 'method-getter', 'method-call']) {
    const f = fixture();
    const calls = [];
    const failure = new Error(mode);
    let reads = 0;
    const children = { get unshift() {
      calls.push('unshift:get');
      if (mode === 'method-getter') throw failure;
      return function (band) {
        assert.equal(this, children);
        assert.equal(band, true);
        calls.push('unshift:call');
        throw failure;
      };
    } };
    const root = { get children() {
      calls.push('children');
      reads += 1;
      return mode === 'missing' || (mode === 'changing' && reads > 1) ? null : children;
    } };
    f.ports.createNodeParser = () => () => root;
    f.resolvers.resolvePageBand = () => { calls.push('band'); return true; };
    f.ports.finish = () => { throw new Error('finish after failed insertion'); };
    const converter = loadFactory(f.ports)(f.readImages, f.resolvers);
    assert.throws(() => converter.buildTreeData({}), error =>
      mode === 'missing' ? error.name === 'TypeError' : error === failure);
    assert.deepEqual(calls, mode === 'missing' ? ['band', 'children']
      : mode === 'method-getter' ? ['band', 'children', 'unshift:get']
        : ['band', 'children', 'unshift:get', 'unshift:call']);
    assert.equal(reads, 1, 'insertion reads root.children once, not once for a guard and again for the method');
  }
});

test('tree converter propagates exact stage and option-spread failures without downstream work', () => {
  const order = ['prepare', 'spread', 'images', 'parse', 'band', 'finish'];
  for (const stop of order) {
    const failure = new Error(stop);
    const calls = [];
    const step = name => { calls.push(name); if (name === stop) throw failure; };
    const ports = {
      createNodeParser: () => () => { step('parse'); return { children: [] }; },
      prepare() { step('prepare'); return facts(); },
      finish() { step('finish'); },
    };
    const converter = loadFactory(ports)(() => { step('images'); return {}; }, {
      resolveClippedCardRow() {}, resolveExportedMaskGroup() {},
      resolvePageBand() { step('band'); return null; },
    });
    const options = { get extra() { step('spread'); return true; } };
    assert.throws(() => converter.buildTreeData({}, {}, options), error => error === failure);
    assert.deepEqual(calls, order.slice(0, order.indexOf(stop) + 1));
  }
});
