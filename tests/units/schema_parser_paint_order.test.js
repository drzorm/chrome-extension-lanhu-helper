const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');
const { verifySolidShapeGroups } = require('../../src/extension/platform/verify-vector-assets.mts');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');

// Synthetic attribution fixture, not a recovered schema or a real browser retest.
const placeholderUrl = 'https://example.com/empty-mask.png';
const maskIndex = () => buildLayerDataIndex({ info: [{
  id: 'empty-mask', type: 'shape', ddsType: 'rectangle', hasClippingMask: true,
  fills: [], borders: [], shadow: [], ddsImage: { imageUrl: placeholderUrl }
}] });
const content = (zIndex, children = []) => ({ type: 'lanhublock', style: { zIndex },
  props: { style: { position: 'absolute', left: 0, top: 0, width: 160, height: 80,
    background: `url(${placeholderUrl}) 100% no-repeat`, backgroundSize: '100% 100%' } }, children });
const label = (zIndex = 291) => ({ type: 'lanhutext', style: { zIndex },
  props: { style: { position: 'relative' } }, data: { value: 'Card content' } });
const parse = (schema, index = maskIndex()) => buildTreeData(schema, null, { layerDataIndex: index })[0];

test('proven empty backgrounds do not trap nested card content behind sibling flex images', () => {
  const nested = content(223, [label(224), content(237, [label(), content(251, [label(313)])])]);
  const schema = { type: 'lanhublock', style: { zIndex: 220 }, props: { style: {
    position: 'relative', display: 'flex', flexDirection: 'column', backgroundColor: '#fff'
  } }, children: [
    { type: 'lanhublock', props: { style: { display: 'flex', flexDirection: 'row' } },
      children: [222, 236, 250].map((zIndex) => ({ type: 'lanhuimage', style: { zIndex },
        props: { src: `https://example.com/card-${zIndex}.png`, style: { width: 160, height: 80 } } })) },
    nested
  ] };
  const before = JSON.stringify(schema);
  const root = parse(schema);
  assert.equal(root.style.zIndex, 220);
  assert.deepEqual(root.children[0].children.map((node) => node.style.zIndex), [222, 236, 250]);
  let group = root.children[1];
  for (const zIndex of [224, 291, 313]) {
    assert.equal(group.style.zIndex, undefined);
    assert.equal(group.style.background, undefined);
    assert.equal(group.style.backgroundSize, undefined);
    assert.equal(group.style.position, 'absolute');
    assert.equal(group.style.width, 160);
    assert.equal(group.children[0].style.zIndex, zIndex);
    group = group.children[1];
  }
  const copied = JSON.parse(stringifyNodeForCopy(root));
  assert.equal(copied.children[1].style.zIndex, undefined);
  assert.equal(JSON.stringify(schema), before);
});

test('empty-image conversion drops only fallback z-index on a flex item', () => {
  const schema = { type: 'lanhublock', props: { style: { display: 'flex' } }, children: [{
    type: 'lanhuimage', style: { zIndex: 223 },
    props: { src: placeholderUrl, style: { width: 160, height: 80, marginLeft: 4 } }
  }] };
  const node = parse(schema).children[0];
  assert.equal(node.type, 'block');
  assert.equal(node.src, undefined);
  assert.deepEqual(node.style, { width: 160, height: 80, marginLeft: 4, boxSizing: 'border-box' });
});

test('explicit generated and source-only z-index survive empty-paint conversion', () => {
  for (const zIndex of [0, -1, 223, 'auto', 'var(--layer)']) {
    for (const location of ['props', 'styleObj', 'propsStyleObj']) {
      const schema = content(223, [label()]);
      if (location === 'props') schema.props.style.zIndex = zIndex;
      if (location === 'styleObj') schema.styleObj = { zIndex };
      if (location === 'propsStyleObj') schema.props.styleObj = { zIndex };
      assert.equal(parse(schema).style.zIndex, zIndex, location);
    }
  }
  const schema = content(223, [label()]);
  schema.style = { ...schema.props.style, zIndex: 223 };
  delete schema.props.style;
  assert.equal(parse(schema).style.zIndex, 223);
});

test('missing or conflicted source proof preserves the original image and paint order', () => {
  for (const index of [null, {}, { [placeholderUrl]: null }]) {
    const node = parse(content(223, [label()]), index);
    assert.equal(node.style.zIndex, 223);
    assert.match(node.style.background, /empty-mask\.png/);
    assert.equal(node.convertedFrom, undefined);
  }
});

test('empty-paint conversion does not remove order for remaining paint or isolation effects', () => {
  for (const patch of [
    { border: '1px solid #123' }, { borderTop: '1px solid #123' },
    { outline: '1px solid #123' }, { boxShadow: '0 1px 3px #123' },
    { backgroundColor: '#123' }, { backgroundImage: 'linear-gradient(red, blue)' },
    { opacity: 0.5 }, { transform: 'translateX(1px)' }, { isolation: 'isolate' },
    { filter: 'blur(1px)' }, { backdropFilter: 'blur(1px)' }, { mixBlendMode: 'multiply' },
    { contain: 'paint' }, { willChange: 'transform' }, { maskImage: 'url(mask.png)' },
    { clipPath: 'inset(0)' }, { position: 'fixed' }, { position: 'sticky' }
  ]) {
    const schema = content(223, [label()]);
    Object.assign(schema.props.style, patch);
    assert.equal(parse(schema).style.zIndex, 223, JSON.stringify(patch));
  }
});

test('empty-image conversion keeps separately declared CSS paint and explicit z-index', () => {
  for (const patch of [{ backgroundColor: '#123' }, { zIndex: 7 }, { boxShadow: '0 0 2px #123' }]) {
    const schema = { type: 'lanhuimage', style: { zIndex: 223 },
      props: { src: placeholderUrl, style: { position: 'absolute', width: 160, height: 80, ...patch } } };
    const node = parse(schema);
    assert.equal(node.type, 'block');
    assert.equal(node.style.zIndex, patch.zIndex ?? 223);
    for (const [key, value] of Object.entries(patch)) assert.equal(node.style[key], value);
  }
});

test('pixel verification is required for an unknown bitmap and one visible pixel keeps its context', async () => {
  const originals = { createImageBitmap: globalThis.createImageBitmap, OffscreenCanvas: globalThis.OffscreenCanvas };
  let alpha = 0;
  let closed = 0;
  globalThis.createImageBitmap = async () => ({ width: 2, height: 1, close() { closed += 1; } });
  globalThis.OffscreenCanvas = class {
    getContext() { return { drawImage() {}, getImageData() {
      return { data: new Uint8ClampedArray([17, 108, 155, 0, 17, 108, 155, alpha]) };
    } }; }
  };
  try {
    for (const visible of [false, true]) {
      alpha = visible ? 1 : 0;
      const index = buildLayerDataIndex({ info: [{ type: 'shape', ddsType: 'rectangle',
        ddsImage: { imageUrl: placeholderUrl }, ddsOriginFrame: { width: 2, height: 1 } }] });
      const schema = content(223, [label()]);
      assert.equal(parse(schema, index).style.zIndex, 223);
      await verifySolidShapeGroups(index, async () => ({ ok: true, blob: async () => new Blob() }));
      const node = parse(schema, index);
      assert.equal(node.style.zIndex, visible ? 223 : undefined);
      assert.equal(Boolean(node.style.background), visible);
      if (!visible) {
        assert.equal(node.convertedFrom.sourceStyle.zIndex, 223);
        assert.equal(node.emptyPaint, undefined);
        for (const patch of [{ opacity: 0.5 }, { transform: 'translateX(1px)' }, { isolation: 'isolate' }]) {
          const isolated = structuredClone(schema);
          Object.assign(isolated.props.style, patch);
          assert.equal(parse(isolated, index).style.zIndex, 223);
        }
      }
    }
    assert.equal(closed, 2);
  } finally {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test('empty backgrounds keep layout, clipping and radius without adding an output marker', () => {
  const schema = content(223, [label()]);
  schema.rowDims = { left: 10, top: 20, width: 160, height: 80 };
  Object.assign(schema.props.style, { overflow: 'hidden', borderRadius: '4px', margin: '-2px 0 0 4px' });
  const node = parse(schema);
  assert.equal(node.style.zIndex, undefined);
  for (const key of ['left', 'top', 'width', 'height', 'position', 'overflow', 'borderRadius', 'margin']) {
    assert.equal(node.style[key], schema.props.style[key]);
  }
  assert.deepEqual(node.bounds, schema.rowDims);
  assert.equal(node.children[0].style.zIndex, 291);
  assert.equal(node.emptyPaint, undefined);
});

test('painted vector conversion and header/sidebar order still retain source paint indices', () => {
  const index = buildLayerDataIndex({ info: [{ type: 'shape', ddsType: 'rectangle',
    ddsImage: { imageUrl: placeholderUrl }, fills: [{ type: 'color', color: { r: 1, g: 17, b: 28, a: 1 } }]
  }] });
  const painted = parse(content(223, [label()]), index);
  assert.equal(painted.style.zIndex, 223);
  assert.equal(painted.style.background, 'rgba(1,17,28,1)');
  const schema = { type: 'lanhupage', props: { style: { display: 'flex' } }, children: [
    { type: 'lanhublock', style: { zIndex: 1 }, props: { style: { position: 'relative' } }, children: [
      { type: 'lanhublock', style: { zIndex: 33 }, props: { style: { position: 'relative', backgroundColor: '#123' } } }
    ] },
    { type: 'lanhublock', style: { zIndex: 1 }, props: { style: { position: 'absolute' } }, children: [
      { type: 'lanhublock', style: { zIndex: 4 }, props: { style: { position: 'relative', marginTop: -1015,
        backgroundColor: '#234' } } }
    ] }
  ] };
  const root = parse(schema);
  assert.equal(root.children[0].style.zIndex, undefined);
  assert.equal(root.children[1].style.zIndex, undefined);
  assert.equal(root.children[0].children[0].style.zIndex, 33);
  assert.equal(root.children[1].children[0].style.zIndex, 4);
  assert.equal(root.children[1].children[0].style.marginTop, -1015);
});
