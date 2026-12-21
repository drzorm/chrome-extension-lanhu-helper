const test = require('node:test');
const assert = require('node:assert/strict');
const { finishNodeChildren } = require('../../src/core/conversion/finish-node-children.mts');

const baseNode = (overrides = {}) => ({
  styleObj: {},
  props: { styleObj: {} },
  children: [],
  ...overrides,
});
const baseNext = (overrides = {}) => ({ children: [], style: {}, ...overrides });
const resolvers = (overrides = {}) => ({
  resolveSourceOverflowOffset: () => null,
  resolveFrameBorder: () => null,
  resolveSourceBox: () => null,
  resolveOmittedDividers: () => [],
  ...overrides,
});
const finish = (options = {}) =>
  finishNodeChildren(
    options.node ?? baseNode(),
    options.nextNode ?? baseNext(),
    options.loop ?? null,
    options.resolved ?? { style: {} },
    { treePath: options.treePath ?? '0' },
    options.decorations ?? [],
    options.emptyPaint ?? false,
    options.resolvers ?? resolvers()
  );

test('flattened exports skip overflow, frame/source-box and omitted-divider corrections', () => {
  const calls = [];
  const next = baseNext({ convertedFrom: {} });
  finish({
    nextNode: next,
    resolved: { style: {}, convertedFrom: {}, flattened: true },
    resolvers: resolvers({
      resolveSourceOverflowOffset: () => {
        calls.push('overflow');
        return [];
      },
      resolveFrameBorder: () => {
        calls.push('frame');
        return null;
      },
      resolveSourceBox: () => {
        calls.push('box');
        return null;
      },
      resolveOmittedDividers: () => {
        calls.push('dividers');
        return [];
      },
    }),
  });
  assert.deepEqual(calls, []);
  assert.deepEqual(next.children, []);
});

test('source overflow patches target raw child identity and fill only missing keys', () => {
  const raw = { id: 'child' };
  const node = baseNode({ children: [raw] });
  const next = baseNext({ children: [{ style: {} }, { style: { marginLeft: 5, top: 1 } }] });
  finish({
    node,
    nextNode: next,
    decorations: [{}],
    resolvers: resolvers({
      resolveSourceOverflowOffset: () => [[raw, { marginLeft: -1, color: 'red' }]],
    }),
  });
  assert.deepEqual(next.children[0].style, {});
  assert.deepEqual(next.children[1].style, { marginLeft: 5, top: 1, color: 'red' });
  assert.equal(next.children[1].style.marginLeft, 5, 'existing values are not overwritten');
  assert.equal(next.children[1].style.color, 'red');
});

test('explicit style overrides and convertedFrom skip frame/source-box corrections', () => {
  const calls = [];
  const track = () =>
    resolvers({
      resolveFrameBorder: () => {
        calls.push('frame');
        return null;
      },
      resolveSourceBox: () => {
        calls.push('box');
        return null;
      },
    });
  finish({ node: baseNode({ styleObj: { background: 'x' } }), resolvers: track() });
  assert.deepEqual(calls, []);
  finish({ node: baseNode(), nextNode: baseNext({ convertedFrom: {} }), resolvers: track() });
  assert.deepEqual(calls, []);
  finish({ node: baseNode(), resolvers: track() });
  assert.deepEqual(calls, ['frame', 'box']);
});

test('omitted dividers append relative decoration nodes after children', () => {
  const next = baseNext();
  finish({
    nextNode: next,
    treePath: '7',
    resolvers: resolvers({ resolveOmittedDividers: () => [{ height: 1 }] }),
  });
  assert.equal(next.style.position, 'relative');
  assert.deepEqual(next.children, [
    {
      treeKey: '7/divider0',
      id: '',
      type: 'block',
      className: 'source-divider_1',
      style: { height: 1 },
      children: [],
    },
  ]);
});

test('frame and source-box patches apply after the proof gate', () => {
  const next = baseNext({ style: { border: '1px solid red' } });
  finish({
    nextNode: next,
    resolvers: resolvers({
      resolveFrameBorder: () => ({ outline: '2px solid blue' }),
      resolveSourceBox: () => ({ outline: '3px solid green', clip: true, radius: 4 }),
    }),
  });
  assert.equal(next.style.border, undefined);
  assert.equal(next.style.outline, '3px solid green');
  assert.equal(next.style.overflow, 'hidden');
  assert.equal(next.style.borderRadius, 4);
});

test('flattened probe uses in without invoking the getter', () => {
  const calls = [];
  const resolved = new Proxy(
    { style: {} },
    {
      has(target, key) {
        calls.push(`has:${String(key)}`);
        return false;
      },
      get(target, key) {
        calls.push(`get:${String(key)}`);
        return target[key];
      },
    }
  );
  finish({ resolved, nextNode: baseNext({ convertedFrom: {} }) });
  assert.equal(calls.includes('get:flattened'), false);
});

test('missing synthetic child is skipped without creating nodes', () => {
  const raw = { id: 'child' };
  const node = baseNode({ children: [raw] });
  const next = baseNext({ children: [] });
  finish({
    node,
    nextNode: next,
    resolvers: resolvers({ resolveSourceOverflowOffset: () => [[raw, { marginLeft: -1 }]] }),
  });
  assert.deepEqual(next.children, []);
});

test('loop context skips overflow while forwarding loop scope to omitted dividers', () => {
  const calls = [];
  const dividerArgs = [];
  finish({
    loop: { item: {} },
    resolvers: resolvers({
      resolveSourceOverflowOffset: () => {
        calls.push('overflow');
        return [];
      },
      resolveOmittedDividers: (...args) => {
        calls.push('dividers');
        dividerArgs.push(args);
        return [];
      },
    }),
  });
  assert.deepEqual(calls, ['dividers']);
  assert.equal(dividerArgs[0][3], true);
});

test('null overflow evidence is a no-op', () => {
  const next = baseNext({ children: [{ style: {} }] });
  finish({ nextNode: next });
  assert.deepEqual(next.children[0].style, {});
});

test('source overflow with no source children is a no-op', () => {
  const raw = { id: 'child' };
  const node = baseNode({ children: undefined });
  const next = baseNext({ children: [{ style: {} }] });
  finish({
    node,
    nextNode: next,
    resolvers: resolvers({ resolveSourceOverflowOffset: () => [[raw, { marginLeft: -1 }]] }),
  });
  assert.deepEqual(next.children[0].style, {});
});

test('empty divider evidence leaves position and children untouched', () => {
  const next = baseNext();
  finish({ nextNode: next, resolvers: resolvers({ resolveOmittedDividers: () => [] }) });
  assert.equal(next.style.position, undefined);
  assert.deepEqual(next.children, []);
});

test('empty-paint cleanup skips non-block nodes', () => {
  const source = baseNode({ props: { style: {}, styleObj: {} }, style: { zIndex: 1 } });
  const next = baseNext({ type: 'text', style: { zIndex: 1 } });
  finish({ node: source, nextNode: next, emptyPaint: true });
  assert.equal(next.style.zIndex, 1);
});

test('empty-paint cleanup requires a block with no decorations', () => {
  const source = baseNode({ props: { style: {}, styleObj: {} }, style: { zIndex: 1 } });
  const next = baseNext({ type: 'block', style: { zIndex: 1 } });
  finish({ node: source, nextNode: next, emptyPaint: true });
  assert.equal(next.style.zIndex, undefined);

  const decorated = baseNext({ type: 'block', style: { zIndex: 1 } });
  finish({ node: source, nextNode: decorated, emptyPaint: true, decorations: [{}] });
  assert.equal(decorated.style.zIndex, 1);
});