const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { createRenderHtml } = require('../../scripts/validation/validation_page');

test('424px absolute flex with 754px content is mechanically mapped without bounds-based repair', () => {
  const schema = require('../fixtures/absolute-flex-overflow-schema.json');
  const [original] = buildTreeData(schema);
  const [converted] = buildTreeData(schema, null, { layerDataIndex: buildLayerDataIndex(
    require('../fixtures/timing-title-bar.json')) });
  assert.equal(original.children[0].children[0].type, 'image');
  assert.equal(converted.children[0].children[0].type, 'image');
  assert.equal(converted.children[0].children[0].src, original.children[0].children[0].src);
  assert.equal(converted.children[0].children[0].convertedFrom, undefined);
  assert.equal(converted.children[0].style.height, 424);
  assert.equal(converted.children[0].children.reduce((sum, node) => sum + node.style.height, 0), 754);

  const element = (tag) => ({ tag, dataset: {}, children: [],
    style: { setProperty(key, value) { this[key] = value; } },
    append(...children) { this.children.push(...children); }, addEventListener() {}
  });
  // This mock proves mapping only. It deliberately does not simulate flex layout,
  // CSS validity, resource loading or browser geometry; those need real-browser evidence.
  for (const input of [original, converted]) {
    const artboard = element('main');
    vm.runInNewContext(/<script nonce="validation">([\s\S]*)<\/script>/.exec(createRenderHtml(input))[1], {
      window: {}, document: { createElement: element, querySelector: () => artboard,
        querySelectorAll: () => [], images: [], fonts: { ready: Promise.resolve() } },
      CSS: { supports: () => true }, requestAnimationFrame: (callback) => callback()
    });
    const page = artboard.children[0];
    const container = page.children[0];
    assert.equal(page.style.padding, '0 0 616px 1px');
    assert.equal(page.style.overflow, 'hidden');
    assert.equal(container.style.position, 'absolute');
    assert.equal(container.style.height, '424px');
    assert.equal(container.style.display, 'flex');
    assert.equal(container.style['flex-direction'], 'column');
    assert.equal(container.children[0].style.height, '44px');
    assert.equal(container.children[1].style['min-height'], '710px');
    assert.equal(container.children[0].tag, 'img');
    assert.equal(container.children[0].style.top, undefined);
  }
});

test('image fallback respects explicit flex minima, non-shrinking items and unconstrained parents', () => {
  const fixture = require('../fixtures/absolute-flex-overflow-schema.json');
  const options = { layerDataIndex: buildLayerDataIndex(require('../fixtures/timing-title-bar.json')) };
  for (const [parent, child, expected] of [
    [{}, {}, 'image'],
    [{}, { minHeight: 'auto' }, 'image'],
    [{ flexDirection: 'row' }, {}, 'image'],
    [{ flexDirection: 'column-reverse' }, {}, 'image'],
    [{ height: 'auto' }, {}, 'block'],
    [{ display: 'block' }, {}, 'block'],
    [{}, { minHeight: 0 }, 'block'],
    [{}, { flexShrink: 0 }, 'block'],
    [{}, { flex: 'none' }, 'block'],
    [{}, { position: 'absolute' }, 'block'],
    [{}, { overflow: 'hidden' }, 'block']
  ]) {
    const schema = structuredClone(fixture);
    Object.assign(schema.children[0].style, parent);
    Object.assign(schema.children[0].children[0].props.style, child);
    const before = JSON.stringify(schema);
    const [node] = buildTreeData(schema, null, options);
    assert.equal(node.children[0].children[0].type, expected, JSON.stringify({ parent, child }));
    assert.equal(JSON.stringify(schema), before);
  }
});
