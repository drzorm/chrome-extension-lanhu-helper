const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');

const render = (style) => buildTreeData({ type: 'lanhublock',
  props: { style: { display: 'flex' } },
  children: [{ type: 'lanhutext', layerId: 21, data: { value: '钱可可' },
    props: { style: { width: 42, height: 14, fontSize: 14, ...style } }, children: [] }]
}, null, {})[0].children[0];

test('PS justification enums are mapped to CSS text-align keywords', () => {
  assert.equal(render({ textAlign: 'justifyLeft' }).style.textAlign, 'left');
  assert.equal(render({ textAlign: 'justifyCenter' }).style.textAlign, 'center');
  assert.equal(render({ textAlign: 'justifyRight' }).style.textAlign, 'right');
  assert.equal(render({ textAlign: 'justifyJustify' }).style.textAlign, 'justify');
});

test('valid keywords, unknown dialects and non-string values are left untouched', () => {
  for (const value of ['left', 'center', 'right', 'justify', 'start', 'end', 'justifySomething']) {
    assert.equal(render({ textAlign: value }).style.textAlign, value);
  }
  assert.equal(render({ textAlign: 3 }).style.textAlign, 3);
  assert.equal(render({}).style.textAlign, undefined);
});

test('text-align normalization does not touch other alignment or layout properties', () => {
  const node = render({ textAlign: 'justifyCenter', justifyContent: 'space-between',
    alignItems: 'center', whiteSpace: 'nowrap', width: 42, textIndent: 2 });
  assert.equal(node.style.textAlign, 'center');
  assert.equal(node.style.justifyContent, 'space-between');
  assert.equal(node.style.alignItems, 'center');
  assert.equal(node.style.whiteSpace, 'nowrap');
  assert.equal(node.style.width, 42);
  assert.equal(node.style.textIndent, 2);
});