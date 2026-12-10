const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');
const { validateCopiedText } = require('../../scripts/validation/validation-acquire');
// Synthetic container fixture: no captured design data or inferred bounds styles.
const fixture = require('../fixtures/fallback-node-types-schema.json');

const copy = (schema) => JSON.parse(stringifyNodeForCopy(buildTreeData(schema)[0]));

test('button containers become blocks without native button defaults or inferred dimensions', () => {
  const before = JSON.stringify(fixture);
  const button = copy(fixture).children[0];
  assert.equal(button.type, 'block');
  assert.deepEqual(button.style, { ...fixture.children[0].props.style, boxSizing: 'border-box' });
  assert.equal(Object.hasOwn(button.style, 'width'), false);
  assert.equal(Object.hasOwn(button.style, 'height'), false);
  assert.deepEqual(button.bounds, fixture.children[0].rowDims);
  assert.deepEqual(button.children.map((child) => child.type), ['image', 'text']);
  assert.equal(button.children[0].src, 'https://example.com/icon.png');
  assert.equal(button.children[1].text, '选择&nbsp;范围<br/>');
  assert.equal(button.children[1].style.zIndex, 17);
  assert.equal(button.children[1].style.margin, '-16px 0 0 18px');
  assert.equal(JSON.stringify(fixture), before);
});

test('missing and arbitrary container types retain hierarchy, explicit zero styles and text values', () => {
  const container = copy(fixture).children[1];
  const custom = container.children[0];
  assert.equal(container.type, 'block');
  assert.equal(custom.type, 'block');
  assert.deepEqual(container.style, { ...fixture.children[1].props.style, boxSizing: 'border-box' });
  assert.deepEqual(custom.style, { ...fixture.children[1].children[0].props.style, boxSizing: 'border-box' });
  assert.deepEqual(custom.children.map((child) => child.text), [0, false, '']);
  assert.ok(custom.children.every((child) => child.type === 'text' && child.textFormat === 'html'));
  for (const type of ['button', 'unknown', 'lanhuunknown', '', 'lanhu', null, 7, 'third-party-widget']) {
    const node = copy({ ...fixture.children[1], type });
    assert.equal(node.type, 'block', String(type));
    assert.deepEqual(node.children, container.children);
    assert.deepEqual(node.style, container.style);
  }
});

test('fallback output satisfies the unchanged acquisition contract without pruning nodes', () => {
  const output = stringifyNodeForCopy(buildTreeData(fixture)[0]);
  assert.deepEqual(validateCopiedText(output, { rootWidth: 375, rootHeight: 1557 }), {
    nodes: 9, types: ['page', 'block', 'image', 'text'], rootType: 'page'
  });
});

test('known prefixed and unprefixed types keep their existing payload semantics', () => {
  for (const type of ['page', 'block', 'text', 'image']) {
    for (const prefix of ['', 'lanhu']) {
      const node = copy({ type: prefix + type, data: { value: type === 'image' ? 'https://example.com/image.png' : 'text' } });
      assert.equal(node.type, type);
      if (type === 'text') assert.equal(node.text, 'text');
      if (type === 'image') assert.equal(node.src, 'https://example.com/image.png');
    }
  }
});
