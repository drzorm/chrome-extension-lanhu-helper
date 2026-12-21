const test = require('node:test');
const assert = require('node:assert/strict');
const { applySourceShapeBox } = require('../../src/core/conversion/rules/layout/source-shape-box.mts');
const { compileRoundedShape } = require('../../src/core/source/rounded-shape.mts');

const url = 'https://dds.example.com/button.png';
const solid = (overrides = {}) => ({
  layer: {
    ddsImage: { imageUrl: url, size: { width: 72, height: 27 } },
    layerOriginFrame: { x: 275, y: 327.5, width: 72, height: 26 },
    ddsOriginFrame: { x: 275, y: 327, width: 72, height: 27 },
    ...overrides,
  },
  color: 'rgba(255,255,255,1)',
  radius: 8,
  circle: false,
});

test('source shape box extends a half-pixel bottom band without moving content', () => {
  const entry = solid({
    layerOriginFrame: { x: 16, y: 227, width: 343, height: 138.5 },
    ddsOriginFrame: { x: 16, y: 227, width: 343, height: 139 },
  });
  const node = {
    type: 'block',
    layerId: 'card',
    bounds: { left: 16, top: 227, width: 343, height: 138 },
    style: { backgroundColor: 'rgba(255,255,255,1)', borderRadius: '8px', display: 'flex' },
  };
  assert.equal(applySourceShapeBox(node, { 'shape:card': entry }), true);
  assert.equal(node.style.boxShadow, '0 0.5px 0 0 rgba(255,255,255,1)');
  assert.equal(node.style.height, undefined);
  assert.equal(node.style.borderRadius, '8px');
  assert.equal(entry.layer.layerOriginFrame.height, 138.5);

  for (const patch of [
    { style: { ...node.style, backgroundColor: 'rgba(1,2,3,1)' } },
    { style: { ...node.style, borderRadius: '4px' } },
    { style: { ...node.style, overflow: 'hidden' } },
    { bounds: { left: 16, top: 227, width: 343, height: 137.4 } },
    { type: 'text' },
  ]) {
    const candidate = {
      type: patch.type ?? 'block',
      layerId: 'card',
      bounds: patch.bounds ?? { left: 16, top: 227, width: 343, height: 138 },
      style: { ...(patch.style ?? node.style), boxShadow: undefined },
    };
    assert.equal(applySourceShapeBox(candidate, { 'shape:card': entry }), false);
    assert.equal(candidate.style.boxShadow, undefined);
  }
});

test('source shape box paints a half-pixel rounded button in CSS and compensates padding', () => {
  const entry = { ...solid(), boxShadow: 'inset 0 0 0 1px rgba(0,107,255,1)' };
  const node = {
    type: 'block',
    layerId: 'button',
    bounds: { left: 275, top: 328, width: 72, height: 26 },
    style: {
      display: 'flex',
      flexDirection: 'column',
      boxSizing: 'border-box',
      padding: '2px 8px 2px 8px',
      background: 'url("data:image/svg+xml,<svg/>") 0 0 / 100% 100% no-repeat',
    },
    convertedFrom: { sourceImage: url },
  };
  const before = JSON.stringify(entry);
  const cleanStyle = { ...node.style };
  assert.equal(applySourceShapeBox(node, { 'shape:button': entry }), true);
  assert.deepEqual(node.style, {
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    padding: '2.5px 8px 1.5px 8px',
    backgroundColor: 'rgba(255,255,255,1)',
    borderRadius: '8px',
    boxShadow: 'inset 0 0 0 1px rgba(0,107,255,1)',
    transform: 'translateY(-0.5px)',
  });
  assert.equal(JSON.stringify(entry), before);

  for (const patch of [
    { convertedFrom: { sourceImage: 'https://dds.example.com/other.png' } },
    { style: { ...cleanStyle, padding: 'calc(1px)' } },
    { style: { ...cleanStyle, transform: 'scale(1)' } },
    { bounds: { left: 275, top: 328.6, width: 72, height: 26 } },
  ]) {
    const candidate = {
      type: 'block',
      layerId: 'button',
      bounds: patch.bounds ?? { left: 275, top: 328, width: 72, height: 26 },
      style: { ...(patch.style ?? cleanStyle) },
      convertedFrom: patch.convertedFrom ?? { sourceImage: url },
    };
    const beforeStyle = JSON.stringify(candidate.style);
    assert.equal(applySourceShapeBox(candidate, { 'shape:button': entry }), false);
    assert.equal(JSON.stringify(candidate.style), beforeStyle);
  }
});

test('source shape box restores a transparent rounded border radius from source evidence', () => {
  const entry = {
    kind: 'roundedBorder',
    layer: { layerOriginFrame: { x: 124, y: 376, width: 42, height: 22 } },
    color: 'rgba(245,63,63,1)',
    thickness: 1,
    radius: 4,
  };
  const node = {
    type: 'block',
    layerId: 'tag',
    bounds: { left: 124, top: 376, width: 42, height: 22 },
    style: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: 42,
      height: 22,
      borderWidth: 1,
      border: '1px solid rgba(245,63,63,1)',
      display: 'flex',
    },
  };
  const cleanStyle = { ...node.style };
  assert.equal(applySourceShapeBox(node, { 'shape:tag': entry }), true);
  assert.equal(node.style.borderRadius, '4px');
  assert.equal(node.style.border, '1px solid rgba(245,63,63,1)');

  for (const patch of [
    { style: { ...cleanStyle, border: '1px solid rgba(255,125,0,1)' } },
    { style: { ...cleanStyle, boxShadow: 'inset 0 0 0 1px red' } },
    { style: { ...cleanStyle, backgroundColor: 'rgba(255,255,255,1)' } },
    { style: { ...cleanStyle, borderRadius: '4px' } },
    { bounds: { left: 125, top: 376, width: 42, height: 22 } },
  ]) {
    const candidate = {
      type: 'block',
      layerId: 'tag',
      bounds: patch.bounds ?? { left: 124, top: 376, width: 42, height: 22 },
      style: { ...(patch.style ?? cleanStyle) },
    };
    const before = JSON.stringify(candidate.style);
    assert.equal(applySourceShapeBox(candidate, { 'shape:tag': entry }), false);
    assert.equal(JSON.stringify(candidate.style), before);
  }
});

test('source shape box ignores unrelated shape kinds and exact-matching boxes', () => {
  const exact = solid();
  const node = {
    type: 'block',
    layerId: 'same',
    bounds: { left: 275, top: 327.5, width: 72, height: 26 },
    style: { backgroundColor: 'rgba(255,255,255,1)', borderRadius: '8px' },
    convertedFrom: { sourceImage: url },
  };
  assert.equal(applySourceShapeBox(node, { 'shape:same': exact }), false);
  assert.equal(applySourceShapeBox(node, { 'shape:same': { ...exact, kind: 'gradient' } }), false);
  assert.equal(applySourceShapeBox(node, null), false);
  assert.equal(applySourceShapeBox({ ...node, layerId: undefined }, { 'shape:same': exact }), false);
});

test('source shape box reads geometry accessors once in a stable order', () => {
  const reads = [];
  const style = { border: '1px solid rgba(245,63,63,1)', borderWidth: 1 };
  const frame = {};
  for (const [key, value] of Object.entries({ x: 124, y: 376, width: 42, height: 22 })) {
    Object.defineProperty(frame, key, { enumerable: true, get() { reads.push(`frame.${key}`); return value; } });
  }
  const bounds = {};
  for (const [key, value] of Object.entries({ left: 124, top: 376, width: 42, height: 22 })) {
    Object.defineProperty(bounds, key, { enumerable: true, get() { reads.push(`bounds.${key}`); return value; } });
  }
  const layer = { get layerOriginFrame() { reads.push('entry.layerOriginFrame'); return frame; } };
  const entry = { get kind() { reads.push('entry.kind'); return 'roundedBorder'; }, get layer() { reads.push('entry.layer'); return layer; }, color: 'rgba(245,63,63,1)', thickness: 1, radius: 4 };
  const node = {
    get type() { reads.push('node.type'); return 'block'; },
    get layerId() { reads.push('node.layerId'); return 'tag'; },
    get style() { reads.push('node.style'); return style; },
    get bounds() { reads.push('node.bounds'); return bounds; },
  };
  assert.equal(applySourceShapeBox(node, { 'shape:tag': entry }), true);
  assert.deepEqual(reads, [
    'node.type', 'node.layerId', 'node.style', 'node.bounds',
    'bounds.left', 'bounds.top', 'bounds.width', 'bounds.height',
    'entry.kind', 'entry.layer', 'entry.layerOriginFrame',
    'frame.x', 'frame.y', 'frame.width', 'frame.height',
  ]);
  assert.equal(style.borderRadius, '4px');
});

test('compileRoundedShape publishes transparent uniform rounded inside-border rectangles', () => {
  const points = [
    [{ x: 0, y: 0 }, 4],
    [{ x: 1, y: 0 }, 4],
    [{ x: 1, y: 1 }, 4],
    [{ x: 0, y: 1 }, 4],
  ].map(([point, cornerRadius]) => ({ point, cornerRadius, hasCurveFrom: false, hasCurveTo: false, curveMode: 1 }));
  const layer = {
    id: 'tag',
    type: 'shape',
    isClosed: true,
    booleanOperation: -1,
    isVisible: true,
    isFlippedHorizontal: false,
    isFlippedVertical: false,
    shouldBreakMaskChain: false,
    hasClippingMask: false,
    blendMode: 0,
    opacity: 100,
    rotation: 0,
    radius: [4],
    fills: [],
    borders: [{
      type: 'color',
      fillType: 0,
      position: '内边框',
      thickness: 1,
      opacity: 1,
      isEnabled: true,
      color: { r: 245, g: 63, b: 63, a: 1 },
    }],
    borderOptions: { dashPattern: [] },
    ddsImage: { imageUrl: url, size: { width: 42, height: 22 } },
    layerOriginFrame: { x: 124, y: 376, width: 42, height: 22 },
    ddsOriginFrame: { x: 124, y: 376, width: 42, height: 22 },
    layers: [],
    points,
  };
  assert.deepEqual(compileRoundedShape(layer), {
    kind: 'roundedBorder',
    layer,
    color: 'rgba(245,63,63,1)',
    thickness: 1,
    radius: 4,
  });
  for (const patch of [
    { radius: [4, 2, 4, 4] },
    { radius: undefined },
    { opacity: 50 },
    { hasClippingMask: true },
    { borders: [{ ...layer.borders[0], position: 'outside' }] },
    { borders: [{ ...layer.borders[0], thickness: 12 }] },
    { borderOptions: { dashPattern: [2, 2] } },
    { ddsOriginFrame: { x: 123, y: 376, width: 42, height: 22 } },
  ]) {
    assert.equal(compileRoundedShape({ ...layer, ...patch }), null);
  }
});
