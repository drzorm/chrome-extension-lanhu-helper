const test = require('node:test');
const assert = require('node:assert/strict');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { compileLoopRow } = require('../../src/core/source/loop-row.mts');
const { applyLoopItemStyle } = require('../../src/core/conversion/rules/layout/loop-item-style.mts');

const K = 0.2761423749153967;
const ellipsePoints = () => {
  const cardinal = [[1, 0.5], [0.5, 1], [0, 0.5], [0.5, 0]];
  const control = (point, neighbor) =>
    point[0] === 0.5
      ? { x: point[0] + Math.sign(neighbor[0] - point[0]) * K, y: point[1] }
      : { x: point[0], y: point[1] + Math.sign(neighbor[1] - point[1]) * K };
  return cardinal.map((point, index) => ({
    point: { x: point[0], y: point[1] },
    hasCurveFrom: true,
    hasCurveTo: true,
    curveMode: 2,
    curveFrom: control(point, cardinal[(index + 1) % 4]),
    curveTo: control(point, cardinal[(index + 3) % 4]),
  }));
};
const color = (r, g, b) => ({ r, g, b, a: 1 });
const colors = [[232, 255, 234], [255, 236, 232], [248, 248, 248], [248, 248, 248], [248, 248, 248]];
const makeRow = (over = {}) => {
  const top = 571;
  const rowParent = { id: 'row-parent', type: 'layer-group', left: 24, top, width: 328, height: 96, isVisible: true };
  const info = [rowParent];
  const shapes = [];
  for (let index = 0; index < 5; index += 1) {
    const left = 24 + index * 73;
    const shapeId = `cell-shape-${index}`;
    const group = { id: `cell-group-${index}`, type: 'layer-group', parentID: 'row-parent', left, top, width: 36, height: 36, isVisible: true, opacity: 100, blendMode: 0, rotation: 0 };
    const [r, g, b] = colors[index];
    const shape = {
      id: shapeId,
      type: 'shape',
      parentID: group.id,
      left,
      top,
      width: 36,
      height: 36,
      isClosed: true,
      booleanOperation: -1,
      isVisible: true,
      opacity: 100,
      blendMode: 0,
      rotation: 0,
      points: ellipsePoints(),
      fills: [{ type: 'color', fillType: 0, opacity: 1, isEnabled: true, color: color(r, g, b) }],
      ...(index === 2
        ? {
            borders: [{
              type: 'color', fillType: 0, position: '内边框', thickness: 1, opacity: 1,
              blendMode: 0, isEnabled: true, color: color(0, 107, 255),
            }],
          }
        : {}),
      ...over,
    };
    info.push(group, shape);
    shapes.push(shape);
  }
  return { info, rowParent, shapes };
};
const loopColors = colors.map(([r, g, b]) => `rgba(${r},${g},${b},1.000000)`);
const loopNode = (over = {}) => ({
  type: 'lanhublock',
  layerId: 'cell-shape-0',
  children: [{ id: 'text' }],
  loop: loopColors.map((value) => ({ lanhuBg0: value })),
  styleObj: { background: 'item.lanhuBg0' },
  props: { styleObj: { background: 'item.lanhuBg0' } },
  ...over,
});
const style = (over = {}) => ({
  borderRadius: '50%',
  width: 36,
  height: 36,
  padding: '7px 14px 7px 15px',
  background: 'rgba(248,248,248,1.000000)',
  display: 'flex',
  flexDirection: 'column',
  boxSizing: 'border-box',
  ...over,
});

test('source row evidence publishes ordered ellipse cells with the selected border', () => {
  const { info } = makeRow();
  const index = buildLayerDataIndex({ info });
  const fact = index['loopRow:cell-shape-0'];
  assert.ok(fact);
  assert.equal(fact.cells.length, 5);
  assert.deepEqual(fact.cells.map((cell) => cell.frame.x), [24, 97, 170, 243, 316]);
  assert.deepEqual(fact.cells.map((cell) => cell.fill), colors.map(([r, g, b]) => [r, g, b, 1]));
  assert.equal(fact.cells[0].border, null);
  assert.deepEqual(fact.cells[2].border, { thickness: 1, color: [0, 107, 255, 1] });
  assert.equal(index['loopRow:cell-shape-1'], undefined, 'only the leftmost row cell carries the row fact');
});

test('loop item border restores the ring without moving text or changing the box', () => {
  const { info } = makeRow();
  const index = buildLayerDataIndex({ info });
  for (let position = 0; position < 5; position += 1) {
    const current = style();
    applyLoopItemStyle(loopNode(), { index: position, scoped: true, item: { lanhuBg0: loopColors[position] } }, current, index);
    if (position === 2) {
      assert.equal(current.border, '1px solid rgba(0,107,255,1)');
      assert.equal(current.padding, '6px 13px 6px 14px');
      assert.equal(current.boxShadow, undefined);
      assert.equal(current.width, 36);
      assert.equal(current.height, 36);
      assert.equal(current.borderRadius, '50%');
    } else {
      assert.deepEqual(current, style());
    }
  }
});

test('loop row evidence rejects non-ellipse, unsupported border and row geometry variants', () => {
  for (const over of [
    { points: [{ point: { x: 0, y: 0 } }, { point: { x: 1, y: 0 } }, { point: { x: 1, y: 1 } }, { point: { x: 0, y: 1 } }] },
    { borders: [{ type: 'color', fillType: 0, position: '外边框', thickness: 1, opacity: 1, blendMode: 0, isEnabled: true, color: color(0, 107, 255) }] },
    { borders: [{ type: 'color', fillType: 0, position: '内边框', thickness: 1, opacity: 1, blendMode: 0, isEnabled: true, color: { ...color(0, 107, 255), a: 0.5 } }] },
    { opacity: 50 },
    { rotation: 10 },
    { fills: [{ type: 'color', fillType: 0, opacity: 0.5, isEnabled: true, color: color(248, 248, 248) }] },
    { left: 25 },
  ]) {
    const { info } = makeRow(over);
    const index = buildLayerDataIndex({ info });
    assert.equal(index?.['loopRow:cell-shape-0'], undefined, JSON.stringify(over));
  }
  const { info } = makeRow();
  const shape = info.find((item) => item.id === 'cell-shape-1');
  const children = new Map();
  for (const item of info) if (item.parentID) children.set(item.parentID, [...(children.get(item.parentID) || []), item]);
  const counts = new Map(info.map((item) => [item.id, 1]));
  assert.equal(compileLoopRow(shape, info, children, counts), null, 'non-leftmost template does not own the row fact');
});

test('loop item consumer keeps strict binding, style and padding gates', () => {
  const { info } = makeRow();
  const index = buildLayerDataIndex({ info });
  const context = { index: 2, scoped: true, item: { lanhuBg0: loopColors[2] } };
  const cases = [
    [loopNode({ loop: loopNode().loop.slice(0, 4) }), style()],
    [loopNode({ loop: loopNode().loop.map((item, i) => (i === 2 ? { lanhuBg0: 'rgba(0,0,0,1)' } : item)) }), style()],
    [loopNode({ styleObj: { background: 'item.lanhuBg0', width: 'item.w' } }), style()],
    [loopNode({ styleObj: { background: 'item.other' }, props: { styleObj: { background: 'item.other' } } }), style()],
    [loopNode(), style({ borderRadius: '4px' })],
    [loopNode(), style({ border: '1px solid red' })],
    [loopNode(), style({ boxShadow: '0 0 0 1px red' })],
    [loopNode(), style({ outline: '1px solid red' })],
    [loopNode(), style({ transform: 'translateX(1px)' })],
    [loopNode(), style({ boxSizing: 'content-box' })],
    [loopNode(), style({ padding: '0px 13px 0px 14px' })],
    [loopNode(), style({ padding: undefined })],
    [loopNode({ loop: undefined }), style()],
    [loopNode({ layerId: 'other' }), style()],
  ];
  for (const [node, current] of cases) {
    const before = JSON.stringify(current);
    applyLoopItemStyle(node, context, current, index);
    assert.equal(JSON.stringify(current), before, JSON.stringify(node));
  }
  const backgroundColorBinding = loopNode({
    styleObj: { backgroundColor: 'item.lanhuBg0' },
    props: { styleObj: { backgroundColor: 'item.lanhuBg0' } },
  });
  const colorBound = style();
  applyLoopItemStyle(backgroundColorBinding, context, colorBound, index);
  assert.equal(colorBound.border, '1px solid rgba(0,107,255,1)');
  const noScope = style();
  applyLoopItemStyle(loopNode(), { index: 2, item: { lanhuBg0: loopColors[2] } }, noScope, index);
  assert.equal(noScope.border, undefined);
  const outOfRange = style();
  applyLoopItemStyle(loopNode(), { index: 9, scoped: true }, outOfRange, index);
  assert.equal(outOfRange.border, undefined);
  const noFact = style();
  applyLoopItemStyle(loopNode(), context, noFact, {});
  assert.equal(noFact.border, undefined);
});
