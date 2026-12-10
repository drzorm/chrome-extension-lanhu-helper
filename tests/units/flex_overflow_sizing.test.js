const test = require('node:test');
const assert = require('node:assert/strict');
const { preserveFlexItemSizes: keepFlexItemSizes } = require('../../src/core/conversion/passes/flex-sizing.mts');

// PS children keep their source sizes; a generated flex container that overflows its
// own fixed main size would otherwise shrink them and roll the rest of the column up.
const block = (style, children = []) => ({ type: 'block', style, children });
const item = (size, style = {}) => block({ width: size, height: size, ...style });

const column = (children, style = {}) => block({
  display: 'flex', flexDirection: 'column', width: 300, height: 693, boxSizing: 'border-box', ...style
}, children);

const shrinks = (container) => container.children.map((child) => child.style.flexShrink);

test('an overflowing column keeps its source item sizes', () => {
  // 22-2 + 85+372 + 8+221+13 = 719 in a 693px box: the first item lost 6px.
  const node = column([
    item(22, { width: 97, margin: '-2px 0 0 452px' }),
    item(372, { width: 820, margin: '85px 0 0 410px' }),
    item(221, { width: 583, margin: '8px 0 13px 470px' }),
    block({ position: 'absolute', left: -120, top: -24, width: 510, height: 965 },
      [item(10)])
  ]);
  keepFlexItemSizes([node]);
  assert.deepEqual(shrinks(node), [0, 0, 0, undefined]);
});

test('containers that fit, other displays and non-flex children stay untouched', () => {
  const fitting = column([item(20, { marginTop: 10 }), item(30, { marginTop: 20 })]);
  keepFlexItemSizes([fitting]);
  assert.deepEqual(shrinks(fitting), [undefined, undefined]);

  const overflowing = column([item(400), item(400)]);
  const inline = { ...overflowing, style: { ...overflowing.style, display: 'block' } };
  keepFlexItemSizes([inline]);
  assert.deepEqual(shrinks(inline), [undefined, undefined]);

  keepFlexItemSizes([overflowing]);
  assert.deepEqual(shrinks(overflowing), [0, 0]);
});

test('rows measure the inline axis and skip items without a proven size', () => {
  const row = block({ display: 'flex', flexDirection: 'row', width: 100, height: 20 }, [
    item(60, { marginRight: 5 }), item(50)
  ]);
  keepFlexItemSizes([row]);
  assert.deepEqual(shrinks(row), [0, 0]);

  const unknown = column([item(400), block({ marginTop: 10 })]);
  keepFlexItemSizes([unknown]);
  assert.deepEqual(shrinks(unknown), [undefined, undefined]);

  const explicit = column([item(400, { flexShrink: 1 }), item(400)]);
  keepFlexItemSizes([explicit]);
  assert.deepEqual(shrinks(explicit), [1, undefined]);
});

test('wrapping flex containers retain automatic shrinking but nested nowrap rows are checked', () => {
  for (const flexWrap of ['wrap', 'wrap-reverse']) {
    const nested = column([item(400), item(400)]);
    const row = block({ display: 'flex', width: 100, flexWrap }, [item(150), item(60), nested]);
    keepFlexItemSizes([row]);
    assert.deepEqual(shrinks(row), [undefined, undefined, undefined]);
    assert.deepEqual(shrinks(nested), [0, 0]);
  }
  const nowrap = block({ display: 'flex', width: 100, flexWrap: 'nowrap' }, [item(150), item(60)]);
  keepFlexItemSizes([nowrap]);
  assert.deepEqual(shrinks(nowrap), [0, 0]);
});

test('main-axis min/max constraints make the declared size insufficient proof', () => {
  for (const constraint of ['minWidth', 'maxWidth']) {
    const row = block({ display: 'flex', width: 100 }, [item(60, { [constraint]: 20 }), item(100)]);
    keepFlexItemSizes([row]);
    assert.deepEqual(shrinks(row), [undefined, undefined]);
  }
  for (const constraint of ['minHeight', 'maxHeight']) {
    const node = column([item(400, { [constraint]: 20 }), item(400)]);
    keepFlexItemSizes([node]);
    assert.deepEqual(shrinks(node), [undefined, undefined]);
  }
});

test('margin shorthands resolve per side and only proven overflow is restored', () => {
  const shorthand = (margin, height) => {
    const node = column([item(400, { margin }), item(height)]);
    keepFlexItemSizes([node]);
    return node.children[0].style.flexShrink;
  };
  // 400 + 8 + 8 + 300 = 716 > 693
  assert.equal(shorthand('8px', 300), 0);
  // top/bottom 8 + 400 + 300 = 708 > 693
  assert.equal(shorthand('8px 10px', 300), 0);
  // top 8 + bottom 13 + 400 + 273 = 694 > 693
  assert.equal(shorthand('8px 10px 13px', 273), 0);
  // top 8 + bottom 13 + 400 + 271 = 692 fits
  assert.equal(shorthand('8px 10px 13px', 271), undefined);
  // 400 + 400 = 800 fits a taller box with margins
  assert.equal(shorthand('8px 10px 13px 20px', 300), 0);
  const tall = column([item(400, { margin: '8px 10px 13px 20px' }), item(283)],
    { height: 720 });
  keepFlexItemSizes([tall]);
  assert.equal(tall.children[0].style.flexShrink, undefined);
});