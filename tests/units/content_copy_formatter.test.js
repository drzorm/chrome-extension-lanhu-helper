const test = require('node:test');
const assert = require('node:assert/strict');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');

test('stringifyNodeForCopy adds image download instructions only to root metadata', () => {
  const child = Object.freeze({ type: 'image', value: 'https://lanhu-oss.example/image.png' });
  const node = Object.freeze({ type: 'block', children: Object.freeze([child]) });
  const copied = JSON.parse(stringifyNodeForCopy(node));

  assert.equal(copied._meta.instructions, 'Download all remote images (including backgrounds) into the project and use local paths, not remote URLs.');
  assert.equal(Object.hasOwn(copied, 'prompt'), false);
  assert.deepEqual(copied.children, [child]);
  assert.equal(Object.hasOwn(node, 'prompt'), false);
  assert.equal(Object.hasOwn(child, 'prompt'), false);
});

test('stringifyNodeForCopy detects remote image sources and backgrounds at any depth', () => {
  const cases = [
    { type: 'image', src: 'https://example.com/image.png' },
    { type: 'image', value: '//example.com/image.png' },
    { style: { backgroundImage: 'url("https://example.com/background.png")' } },
    { style: { background: "linear-gradient(red, blue), url('http://example.com/background.png')" } },
    { style: { 'background-image': 'url(//example.com/background.png)' } }
  ];

  for (const node of cases) {
    assert.ok(JSON.parse(stringifyNodeForCopy(node))._meta.instructions);
    const copied = JSON.parse(stringifyNodeForCopy({ children: [{ children: [node] }] }));
    assert.ok(copied._meta.instructions);
    assert.equal(Object.hasOwn(copied.children[0].children[0], 'prompt'), false);
  }
});

test('stringifyNodeForCopy omits the prompt without remote image resources', () => {
  const cases = [
    { type: 'text', value: 'https://example.com/image.png' },
    { type: 'image', src: './images/local.png' },
    { type: 'image', src: 'data:image/png;base64,abc' },
    { type: 'image', src: 'blob:https://example.com/image' },
    { type: 'image', value: 'this.item.image' },
    { style: { backgroundImage: 'url("/images/local.png")' } },
    { style: { background: 'linear-gradient(red, blue)' } },
    { children: [{ type: 'image', src: '/images/local.png' }] }
  ];

  for (const node of cases) {
    assert.equal(Object.hasOwn(JSON.parse(stringifyNodeForCopy(node)), 'prompt'), false);
  }
});

test('A5 includes node and layer identifiers only when enabled, recursively', () => {
  const { buildTreeData } = require('../../src/extension/design-conversion.mts');
  const [node] = buildTreeData({ id: 'root', layerId: 'root-layer', children: [
    { id: 'child', layerId: 'child-layer', type: 'lanhutext', value: 'text' }
  ] });
  for (const enabled of [false, true]) {
    const copied = JSON.parse(stringifyNodeForCopy(node, { includeNodeIds: enabled }));
    assert.equal(copied.id, enabled ? 'root' : undefined);
    assert.equal(copied.layerId, enabled ? 'root-layer' : undefined);
    assert.equal(copied.children[0].id, enabled ? 'child' : undefined);
    assert.equal(copied.children[0].layerId, enabled ? 'child-layer' : undefined);
    assert.equal(copied.className, undefined);
  }
  assert.equal(node.id, 'root');
  assert.equal(node.layerId, 'root-layer');
});

test('source bounds follow the caller option and the release-build default', () => {
  const bounds = { left: 10, top: 20, width: 30, height: 40 };
  const childBounds = { left: 12, top: 22, width: 5, height: 8 };
  const node = Object.freeze({ type: 'block', bounds: Object.freeze(bounds), children: Object.freeze([
    Object.freeze({ type: 'text', text: 'hi', bounds: Object.freeze(childBounds) })
  ]) });

  const kept = JSON.parse(stringifyNodeForCopy(node, { includeBounds: true }));
  assert.deepEqual(kept.bounds, bounds);
  assert.deepEqual(kept.children[0].bounds, childBounds);

  const stripped = JSON.parse(stringifyNodeForCopy(node, { includeBounds: false }));
  assert.equal(Object.hasOwn(stripped, 'bounds'), false);
  assert.equal(Object.hasOwn(stripped.children[0], 'bounds'), false);
  assert.equal(stripped.type, 'block');
  assert.equal(stripped.children[0].text, 'hi');

  // Node harnesses leave the build constant undefined, so regression copies
  // and renderer output keep the field.
  assert.deepEqual(JSON.parse(stringifyNodeForCopy(node)).bounds, bounds);
  assert.deepEqual(node.bounds, bounds);
});

test('A11 strips prompt from the node tree and keeps separate metadata without mutating input', () => {
  const node = { prompt: 'kept', _meta: { audit: 'keep' }, children: [
    { type: 'image', src: 'https://example.com/image.png', prompt: 'kept child' }
  ] };
  const copied = JSON.parse(stringifyNodeForCopy(node));
  assert.equal(Object.hasOwn(copied, 'prompt'), false);
  assert.equal(Object.hasOwn(copied.children[0], 'prompt'), false);
  assert.equal(copied._meta.audit, 'keep');
  assert.ok(copied._meta.instructions.includes('Download all remote images'));
  assert.equal(node.prompt, 'kept');
  assert.deepEqual(node._meta, { audit: 'keep' });
  assert.equal(Object.hasOwn(JSON.parse(stringifyNodeForCopy({ type: 'text', text: 'text' })), '_meta'), false);
});

test('manual copy omits convertedFrom recursively without mutating the conversion tree', () => {
  const { copyNodeAndChildren } = require('../../src/extension/content/copy-node.mts');
  const proof = Object.freeze({ sourceImage: 'https://example.com/source.png', sourceStyle: { width: 180 } });
  const child = Object.freeze({ type: 'text', text: '全屏/退出', convertedFrom: proof });
  const node = Object.freeze({ type: 'block', style: { width: 180 }, convertedFrom: proof,
    children: Object.freeze([child]) });
  for (const debugBuild of [false, true]) {
    let copied;
    const owner = { treeState: { nodes: new Map([['root', node]]) }, includeNodeIds: true,
      ui: { signal: new AbortController().signal }, showToast() {} };
    copyNodeAndChildren(owner, 'root', debugBuild, (text) => { copied = text; return Promise.resolve(); });
    assert.deepEqual(JSON.parse(copied), { type: 'block', style: { width: 180 },
      children: [{ type: 'text', text: '全屏/退出' }] });
  }
  assert.equal(node.convertedFrom, proof);
  assert.equal(child.convertedFrom, proof);
  assert.deepEqual(JSON.parse(stringifyNodeForCopy(node)).convertedFrom, proof);
});

test('stringifyNodeForCopy removes id and className in all levels', () => {
  const node = {
    id: 'root',
    className: 'Container',
    parentId: 'keep-parent',
    class_name: 'keep-snake-case',
    style: {
      width: 100,
      height: 80
    },
    children: [
      {
        id: 'child',
        className: 'Text',
        elementId: 'keep-element-id',
        children: []
      }
    ]
  };

  assert.equal(
    stringifyNodeForCopy(node),
    '{"parentId":"keep-parent","class_name":"keep-snake-case","style":{"width":100,"height":80},"children":[{"elementId":"keep-element-id"}]}'
  );
});

test('stringifyNodeForCopy removes dynamic this.item placeholder values', () => {
  const node = {
    type: 'block',
    value: 'this.item.lanhutext0',
    children: [
      {
        type: 'text',
        value: '正常文案'
      },
      {
        type: 'image',
        value: 'this.item.lanhuimage0'
      }
    ]
  };

  assert.equal(
    stringifyNodeForCopy(node),
    '{"type":"block","children":[{"type":"text","value":"正常文案"},{"type":"image"}]}'
  );
});

test('stringifyNodeForCopy removes empty description values', () => {
  const node = {
    type: 'block',
    description: '',
    children: [
      {
        type: 'text',
        description: '保留备注'
      }
    ]
  };

  assert.equal(
    stringifyNodeForCopy(node),
    '{"type":"block","children":[{"type":"text","description":"保留备注"}]}'
  );
});
