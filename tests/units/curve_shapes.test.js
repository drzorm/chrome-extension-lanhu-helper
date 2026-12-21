const test = require('node:test');
const assert = require('node:assert/strict');
const { readUniformCornerRadii } = require('../../src/core/source/curve-shapes.mts');

const point = (x, y, radius) => ({
  point: { x, y },
  curveFrom: { x, y },
  curveTo: { x, y },
  cornerRadius: radius,
  curveMode: 1,
});

test('normalizes near-unit corner coordinates within 0.5%', () => {
  const layer = {
    points: [
      point(1, 0, 8),
      point(0.9970930218696594, 1, 8),
      point(0, 1, 8),
      point(0.0029069767333567142, 0, 8),
    ],
  };
  assert.deepEqual(readUniformCornerRadii(layer), [8, 8, 8, 8]);
});

test('rejects a corner displaced beyond the tolerance', () => {
  const layer = {
    points: [point(1, 0, 8), point(0.98, 1, 8), point(0, 1, 8), point(0.0029, 0, 8)],
  };
  assert.equal(readUniformCornerRadii(layer), null);
});
