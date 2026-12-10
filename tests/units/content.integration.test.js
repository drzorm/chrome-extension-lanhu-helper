const test = require('node:test');
const assert = require('node:assert/strict');
const { createHelper } = require('../helpers/dom_fixture');

// Lifecycle tests need the real shadow mount; it reads these from the global scope.
const withRealMount = (run) => {
  const saved = new Map(
    ['CSSStyleSheet', 'Event', 'MutationObserver', '__LANHU_UI_CSS__'].map((key) => [key, globalThis[key]])
  );
  globalThis.CSSStyleSheet = class {
    replaceSync(text) {
      this.text = text;
    }
  };
  globalThis.Event = class {
    constructor(type) {
      this.type = type;
    }
  };
  globalThis.__LANHU_UI_CSS__ = '';
  const { createDocument } = require('../helpers/dom_fixture');
  const create = (options = {}) => {
    // The mount observer belongs to this document, so install it before the helper runs.
    const document = createDocument();
    globalThis.MutationObserver = document.defaultView.MutationObserver;
    return createHelper({ ...options, realMount: true, document });
  };
  const restore = () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  };
  let result;
  try {
    result = run(create);
  } catch (error) {
    restore();
    throw error;
  }
  return result && typeof result.then === 'function' ? result.finally(restore) : (restore(), result);
};

const schema = () => ({
  id: 'root', layerId: 'design-a', type: 'lanhublock', children: [
    { id: 'group', type: 'lanhublock', children: [
      { id: 'text', type: 'lanhutext', value: 'Hello' },
      { id: 'image', type: 'lanhuimage', value: 'https://dds.test/image.png' }
    ] }
  ]
});
const imageData = { info: [{ image: { imageUrl: 'https://origin.test/image.png', width: 10, height: 20 },
  ddsImage: { imageUrl: 'https://dds.test/image.png' } }] };
const keyFor = (helper, id) => helper.treeState.byId.get(id)[0];
const rowFor = (helper, id) => helper.treeItems.get(keyFor(helper, id)).children[0];
const addPageNode = (document, id) => {
  const element = document.createElement('div');
  element.id = id;
  document.body.appendChild(element);
  return element;
};

test('loop copies have independent copy/remark identities and never guess official targets', async () => {
  const { helper, document, copied } = createHelper();
  helper.handleSchemaData({ id: 'root', type: 'lanhublock', loopType: true,
    loop: [{ name: 'A' }, { name: 'B' }], children: [
      { id: 'same', type: 'lanhutext', value: 'item.name' }
    ] });
  const keys = helper.treeState.byId.get('same');
  assert.notEqual(keys[0], keys[1]);
  assert.equal(helper.treeItems.get(keys[1]).dataset.id, 'same');
  helper.treeItems.get(keys[1]).children[0].children[4].click();
  await Promise.resolve();
  assert.equal(copied[0].text, 'B');
  assert.equal(copied[0].treeKey, undefined);
  helper.includeNodeIds = true;
  helper.copyNodeAndChildren(keyFor(helper, 'root'));
  await Promise.resolve();
  assert.equal(copied[1].children[1].id, 'same');
  assert.equal(copied[1].children[1].treeKey, undefined);
  const remark = helper.treeItems.get(keys[1]).children[0].children[3];
  remark.click();
  const popover = document.querySelector('.lanhu-helper-description-popover');
  popover.querySelector('textarea').value = 'second copy';
  popover.querySelector('.lanhu-helper-description-confirm').click();
  assert.equal(helper.treeState.nodes.get(keys[1]).description, 'second copy');
  assert.equal(helper.treeState.nodes.get(keys[0]).description, undefined);
  let pageClicks = 0;
  addPageNode(document, 'same').click = () => { pageClicks += 1; };
  helper.selectTreeItem(keys[1], helper.treeItems.get(keys[1]).children[0]);
  assert.equal(pageClicks, 0);
  assert.equal(helper.getPageTarget(keys[1]), null);
  assert.equal(helper.treeState.nodes.has(keys[1]), true);
});

test('parameter changes and late image data preserve edits, selection, collapse and scroll', () => {
  const { helper, document, runtimeListeners } = createHelper();
  helper.handleSchemaData(schema(), imageData, null, false, 'schema-a');
  const groupKey = keyFor(helper, 'group');
  const groupItem = helper.treeItems.get(groupKey);
  const textKey = keyFor(helper, 'text');
  helper.treeState.describe(textKey, 'keep me');
  helper.selectTreeItem(textKey, rowFor(helper, 'text'));
  helper.toggleTreeItem(rowFor(helper, 'group').children[0]);
  const content = helper.panel.querySelector('.lanhu-helper-content');
  content.scrollTop = 90;
  rowFor(helper, 'text').children[3].click();
  assert.ok(document.querySelector('.lanhu-helper-description-popover'));
  const scale = helper.panel.querySelector('.lanhu-helper-scale');
  scale.value = '2';
  scale.dispatchEvent({ type: 'change' });
  assert.equal(helper.treeState.nodes.get(textKey).description, 'keep me');
  assert.equal(helper.treeItems.get(groupKey), groupItem);
  assert.equal(helper.treeItems.get(groupKey).children[1].style.display, 'none');
  assert.equal(rowFor(helper, 'text').classList.contains('selected'), true);
  assert.equal(content.scrollTop, 90);
  assert.equal(document.querySelector('.lanhu-helper-description-popover'), null);
  assert.equal(rowFor(helper, 'text').classList.contains('remark-active'), false);
  const format = helper.panel.querySelector('.lanhu-helper-format');
  format.value = 'webp';
  format.dispatchEvent({ type: 'change' });
  const image = rowFor(helper, 'image').children[2].children[0];
  assert.match(image.src, /w_20,h_40\/format,webp/);
  assert.equal(image.loading, 'lazy');
  assert.equal(image.decoding, 'async');
  runtimeListeners[0]({ type: 'SCHEMA_DATA', data: schema(), imageData, url: 'schema-a' });
  assert.equal(helper.treeState.nodes.get(textKey).description, 'keep me');
  assert.equal(rowFor(helper, 'image').children[2].children[0], image);
  assert.equal(helper.treeState.collapsed.has(groupKey), true);
  assert.equal(content.scrollTop, 90);
  helper.handleSchemaData({ ...schema(), layerId: 'design-b' }, null, null, true, 'schema-b');
  assert.equal(helper.treeState.descriptions.size, 0);
  assert.equal(helper.treeState.collapsed.size, 0);
  assert.equal(helper.treeState.selectedKey, '');
  assert.equal(content.scrollTop, 0);
});

test('panel exposes unrewritten reference counts across scale/format changes and clears stale warnings', () => {
  const { helper } = createHelper();
  const fixture = require('../fixtures/image-rewrite-coverage.json');
  const thumbnail = fixture.children[1].value;
  const images = { info: [{ image: { imageUrl: thumbnail, width: 10, height: 20 },
    ddsImage: { imageUrl: thumbnail } }] };
  const warning = () => helper.panel.querySelector('.lanhu-helper-image-warning');
  assert.equal(warning(), null);
  helper.handleSchemaData(fixture, images);
  assert.equal(warning(), null); // Default @1x + PNG needs no capability hint.
  for (const value of ['2', '1', '2']) {
    const scale = helper.panel.querySelector('.lanhu-helper-scale');
    scale.value = value;
    scale.dispatchEvent({ type: 'change' });
    if (value === '1') {
      assert.equal(warning(), null);
      continue;
    }
    assert.ok(warning());
    assert.match(warning().title, /未改写.*3/);
    assert.match(warning().title, /保留原始引用/);
    assert.match(warning().title, /倍率\/格式不保证生效/);
    assert.match(warning().title, /不代表加载失败或一定模糊/);
    assert.match(warning().title, /按引用次数统计/);
    assert.equal(warning().textContent, '部分图片参数未生效（3处）');
    assert.notEqual(warning().hidden, true);
    assert.equal(helper.treeData[0].children[0].src, fixture.children[0].value);
  }
  const format = helper.panel.querySelector('.lanhu-helper-format');
  format.value = 'webp';
  format.dispatchEvent({ type: 'change' });
  assert.match(warning().title, /未改写.*3/);
  const scale = helper.panel.querySelector('.lanhu-helper-scale');
  scale.value = '1';
  scale.dispatchEvent({ type: 'change' });
  assert.match(warning().title, /未改写.*3/); // @1x still warns for format conversion.
  for (const value of ['png', 'jpg', 'png', 'svg', 'png', 'webp']) {
    format.value = value;
    format.dispatchEvent({ type: 'change' });
    if (value === 'png') assert.equal(warning(), null);
    else assert.match(warning().title, /未改写.*3/);
  }
  // All references successfully rewritten: no warning, including no stale title.
  helper.handleSchemaData({ children: [fixture.children[1]] }, images);
  assert.equal(warning(), null);
  helper.handleSchemaData(fixture, images);
  assert.ok(warning());
  helper.handleSchemaData({ type: 'lanhutext', value: 'No images' });
  assert.equal(warning(), null);
  helper.handleSchemaData(null);
  assert.equal(warning(), null);
});

test('reverse page selection uses indexed paths and expands ancestors', () => {
  const { helper, document } = createHelper();
  helper.handleSchemaData(schema());
  const pageNode = addPageNode(document, 'text');
  const inner = document.createElement('span');
  inner.id = 'unrelated-inner-id';
  pageNode.appendChild(inner);
  helper.toggleTreeItem(rowFor(helper, 'group').children[0]);
  inner.click();
  assert.equal(helper.treeState.selectedKey, keyFor(helper, 'text'));
  assert.equal(helper.treeState.collapsed.has(keyFor(helper, 'group')), false);
  assert.equal(rowFor(helper, 'text').classList.contains('selected'), true);
});

test('an empty response keeps the current tree, edits and loading state instead of resetting them', () => {
  const { helper, document } = createHelper();
  helper.handleSchemaData(schema());
  const key = keyFor(helper, 'text');
  helper.treeState.describe(key, 'keep');
  helper.treeState.selectedKey = key;
  helper.treeState.collapsed.add(keyFor(helper, 'group'));
  const tree = JSON.stringify(helper.treeData);
  const designKey = helper.treeState.designKey;
  const stat = { designKey: helper.designKey, stats: JSON.stringify(helper.imageStatsByKey) };
  helper.acceptTree({ status: 'empty', requestId: 42 });
  assert.equal(JSON.stringify(helper.treeData), tree);
  assert.equal(helper.treeState.designKey, designKey);
  assert.equal(helper.treeState.nodes.get(key).description, 'keep');
  assert.equal(helper.treeState.selectedKey, key);
  assert.deepEqual({ designKey: helper.designKey, stats: JSON.stringify(helper.imageStatsByKey) }, stat);
  assert.equal(document.querySelector('.lanhu-helper-empty'), null);
});

test('a pending refresh keeps the applied tree interactive and only announces busy state', async () => {
  const deferred = [];
  const { helper, document, copied } = createHelper({ deferTreeResponses: deferred });
  deferred.shift()();
  helper.handleSchemaData(schema());
  deferred.shift()();
  const key = keyFor(helper, 'text');
  addPageNode(document, 'text');
  helper.imageScale = 2;
  helper.renderTree();
  assert.equal(helper.panel.attributes['aria-busy'], 'true');
  assert.equal(deferred.length, 1, 'refresh still pending');
  helper.copyNodeAndChildren(key);
  helper.selectTreeItem(key, rowFor(helper, 'text'));
  await Promise.resolve();
  assert.equal(copied.length, 1);
  assert.equal(helper.treeState.selectedKey, key);
  deferred.shift()();
  assert.equal(helper.panel.attributes['aria-busy'], 'false');
  // A response that never arrives must not leave interactions blocked.
  helper.renderTree();
  helper.copyNodeAndChildren(key);
  await Promise.resolve();
  assert.equal(copied.length, 2);
  assert.equal(helper.panel.attributes['aria-busy'], 'true');
});

test('a transport failure is reported without discarding the applied tree', () => {
  const { helper, toasts } = createHelper();
  helper.handleSchemaData(schema());
  const tree = JSON.stringify(helper.treeData);
  const stats = JSON.stringify(helper.imageStatsByKey);
  helper.panel.setAttribute('aria-busy', 'true');
  const original = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    helper.reportTransportError('worker unavailable');
  } finally {
    console.warn = original;
  }
  assert.equal(JSON.stringify(helper.treeData), tree);
  assert.equal(JSON.stringify(helper.imageStatsByKey), stats);
  assert.equal(helper.panel.attributes['aria-busy'], 'false');
  assert.match(toasts.at(-1), /已保留当前结构树/);
  assert.match(warnings[0], /worker unavailable/);
});

test('the busy announcement is bounded so a dropped response cannot leave it stuck', (t) => {
  // The fixture context captures setTimeout when the helper is created.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const deferred = [];
  const { helper } = createHelper({ deferTreeResponses: deferred });
  deferred.shift()();
  helper.handleSchemaData(schema());
  deferred.shift()();
  helper.renderTree();
  assert.equal(helper.panel.attributes['aria-busy'], 'true');
  t.mock.timers.tick(10000);
  assert.equal(helper.panel.attributes['aria-busy'], 'false');
});

test('ambiguous DOM ids are never clicked even with a unique tree id', () => {
  const { helper, document } = createHelper();
  helper.handleSchemaData(schema());
  addPageNode(document, 'text');
  addPageNode(document, 'text');
  assert.equal(helper.getPageTarget(keyFor(helper, 'text')), null);
  assert.equal(helper.treeState.byId.has('text'), true);
});

test('large unchanged trees reuse all rows and only allocate a changed label', () => {
  const { helper, document } = createHelper();
  const input = { id: 'root', type: 'lanhublock',
    children: Array.from({ length: 1000 }, (_, index) => ({
      id: `text-${index}`, type: 'lanhutext', value: `Text ${index}`
    })) };
  let allocations = 0;
  const createElement = document.createElement;
  document.createElement = tag => { allocations += 1; return createElement(tag); };
  helper.handleSchemaData(input);
  const firstAllocations = allocations;
  assert.ok(firstAllocations > 7000);
  const item = helper.treeItems.get(keyFor(helper, 'text-500'));
  helper.imageScale = 2;
  helper.renderTree();
  assert.equal(allocations, firstAllocations);
  assert.equal(helper.treeItems.get(keyFor(helper, 'text-500')), item);
  input.children[500].value = 'Changed';
  helper.handleSchemaData(input);
  assert.equal(allocations, firstAllocations + 1);
  assert.equal(item.children[0].children[2].textContent, 'Changed');
});

test('UI-originated document clicks are ignored through composedPath, page clicks still select', () => {
  const { helper, document } = createHelper();
  helper.handleSchemaData(schema());
  const pageNode = addPageNode(document, 'text');
  const selected = helper.treeState.selectedKey;
  const uiChild = document.createElement('button');
  helper.ui.root.appendChild(uiChild);
  // A UI click reaches the document with the Shadow host on its composed path;
  // the page lookup must not run at all.
  document.dispatchEvent({
    type: 'click',
    target: uiChild,
    composedPath: () => [uiChild, helper.ui.root, helper.ui.host, document],
  });
  assert.equal(helper.treeState.selectedKey, selected);
  // The same page node without the UI host in the path still selects normally.
  pageNode.click();
  assert.equal(helper.treeState.selectedKey, keyFor(helper, 'text'));
});
test('disposing the UI invalidates the revision and clears the injected flag', () => {
  withRealMount((create) => {
    const { helper, window } = create();
    helper.handleSchemaData(schema());
    const revision = helper.schemaRevision;
    assert.equal(window.lanhuHelperInjected, true);
    helper.ui.dispose();
    assert.equal(window.lanhuHelperInjected, false);
    assert.equal(helper.schemaRevision, revision + 1);
  });
});

test('remount preserves panel placement, hidden state and listener ownership', () => {
  withRealMount((create) => {
    const { helper, document, window } = create();
    helper.handleSchemaData(schema());
    helper.panel.style.cssText = 'left: 12px';
    helper.hidePanel();
    const previous = helper.ui;
    const clickListeners = document.listeners.get('click').length;
    // Disposal is what the page-removal path does before remounting.
    previous.dispose();
    assert.equal(document.listeners.get('click').length, clickListeners - 1);
    helper.remountUI();
    assert.notEqual(helper.ui, previous);
    assert.equal(window.lanhuHelperInjected, true);
    assert.equal(helper.panel.style.cssText, 'left: 12px');
    assert.equal(helper.panel.hidden, true);
    // The old mount's document listener was released; exactly one replaces it.
    assert.equal(document.listeners.get('click').length, clickListeners);
    helper.ui.dispose();
  });
});

test('remount refuses while the page already owns an injected instance or the body is gone', () => {
  withRealMount((create) => {
    const { helper, document, window } = create();
  helper.handleSchemaData(schema());
  const current = helper.ui;
  window.lanhuHelperInjected = true;
  helper.remountUI();
  assert.equal(helper.ui, current);
  window.lanhuHelperInjected = false;
  const body = document.body;
  document.documentElement.children.splice(document.documentElement.children.indexOf(body), 1);
  body.parentElement = null;
  helper.remountUI();
  assert.equal(helper.ui, current);
  document.documentElement.appendChild(body);
  helper.ui.dispose();
  });
});
test('remount releases the old schema listener and ignores its late messages', () => {
  withRealMount((create) => {
    const { helper, runtimeListeners } = create();
    helper.handleSchemaData(schema());
    assert.equal(runtimeListeners.length, 1);
    const previousListener = runtimeListeners[0];
    const designKey = helper.designKey;
    helper.ui.dispose();
    // The subscription is released with the mount, not left dangling on the page.
    assert.equal(runtimeListeners.length, 0);
    helper.remountUI();
    assert.equal(runtimeListeners.length, 1);
    assert.notEqual(runtimeListeners[0], previousListener);
    previousListener({ type: 'SCHEMA_DATA', data: schema(), imageData: null, layerDataIndex: null, url: 'stale' });
    assert.equal(helper.designKey, designKey);
    helper.ui.dispose();
    assert.equal(runtimeListeners.length, 0);
  });
});

test('a schema read failure shows the error node and clears tree state', () => {
  const { helper } = createHelper();
  const broken = { type: 'lanhupage', layerId: 'broken' };
  Object.defineProperty(broken, 'children', {
    // A live accessor cannot arrive through Chrome messaging (JSON only); the
    // Worker-side source validation must reject it without calling the getter.
    enumerable: true,
    get() {
      throw new Error('malformed schema');
    },
  });
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    helper.handleSchemaData(broken);
  } finally {
    console.error = originalError;
  }
  assert.equal(helper.treeData.length, 0);
  assert.equal(helper.treeItems.size, 0);
  assert.equal(helper.panel.querySelector('.lanhu-helper-error').textContent, '结构数据解析失败');
  assert.equal(helper.panel.querySelector('.lanhu-helper-tree'), null);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /结构树解析\/渲染失败/);
});
test('a delayed initial cache response cannot overwrite a newer schema push', () => {
  let respond;
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../../src/extension/content/entry.mts'), 'utf8')
    .replace('  new LanhuHelper();', '  globalThis.Helper = LanhuHelper;');
  const context = { window: {}, chrome: { runtime: { sendMessage: (message, callback) => { respond = callback; } } } };
  require('../helpers/test-module').runContentFixture(source, context);
  const instance = Object.create(context.Helper.prototype);
  instance.schemaRevision = 0;
  instance.treeRequestId = 0;
  instance.ui = { signal: new AbortController().signal };
  instance.prepareTreeRequest = () => {};
  let applied = false;
  instance.acceptTree = () => { applied = true; };
  instance.requestLatestTree();
  instance.schemaRevision = 1;
  respond({ status: 'ok', data: { id: 'old' } });
  assert.equal(applied, false);
});

test('remount keeps in-memory settings and never re-reads storage', () => {
  withRealMount((create) => {
    const values = new Map([
      ['lanhu-helper-image-scale', '2'],
      ['lanhu-helper-image-format', 'webp'],
    ]);
    const reads = [];
    const localStorage = {
      getItem(key) { reads.push(key); return values.get(key) ?? null; },
      setItem(key, value) { values.set(key, value); },
    };
    const { helper, window } = create({ localStorage });
    assert.equal(helper.imageScale, 2);
    assert.equal(helper.imageFormat, 'webp');
    assert.deepEqual(reads, [
      'lanhu-helper-image-scale',
      'lanhu-helper-image-format',
      'lanhu-helper-include-ids',
    ]);

    const scale = helper.panel.querySelector('.lanhu-helper-scale');
    scale.value = '3';
    scale.dispatchEvent({ type: 'change' });
    const format = helper.panel.querySelector('.lanhu-helper-format');
    format.value = 'svg';
    format.dispatchEvent({ type: 'change' });
    helper.panel.querySelector('.lanhu-helper-include-ids').click();
    assert.equal(values.get('lanhu-helper-image-scale'), '3');
    assert.equal(values.get('lanhu-helper-image-format'), 'svg');
    assert.equal(values.get('lanhu-helper-include-ids'), 'true');

    // Another tab writes the same keys. This document has no storage
    // subscription: it keeps its in-memory values and reads nothing again.
    values.set('lanhu-helper-image-scale', '1');
    values.set('lanhu-helper-image-format', 'png');
    values.set('lanhu-helper-include-ids', 'false');
    reads.length = 0;
    window.dispatchEvent({ type: 'storage', key: 'lanhu-helper-image-scale' });
    assert.deepEqual(reads, []);
    assert.equal(helper.imageScale, 3);
    assert.equal(helper.imageFormat, 'svg');
    assert.equal(helper.includeNodeIds, true);

    helper.ui.dispose();
    helper.remountUI();
    assert.deepEqual(reads, []);
    assert.equal(helper.imageScale, 3);
    assert.equal(helper.imageFormat, 'svg');
    assert.equal(helper.includeNodeIds, true);
    assert.equal(helper.panel.querySelector('.lanhu-helper-scale').value, '3');
    assert.equal(helper.panel.querySelector('.lanhu-helper-format').value, 'svg');
    assert.equal(helper.panel.querySelector('.lanhu-helper-include-ids').attributes['aria-pressed'], 'true');
    // Remount never writes the current state back over the other tab's value.
    assert.equal(values.get('lanhu-helper-image-scale'), '1');
    helper.ui.dispose();
  });
});

test('panel drag and remark overlay stay in the active shadow mount and follow scroll/resize', () => {
  withRealMount((create) => {
    const { helper, document, window } = create();
    helper.handleSchemaData(schema());
    // UI is shadow-only; the panel is not queryable from the design document.
    assert.equal(document.querySelector('.lanhu-helper-panel'), null);
    const panel = helper.panel;
    assert.equal(helper.ui.root.querySelector('.lanhu-helper-panel'), panel);

    const remark = rowFor(helper, 'text').children[3];
    remark.click();
    const popover = helper.ui.root.querySelector('.lanhu-helper-description-popover');
    assert.ok(popover);
    assert.equal(helper.ui.overlay.contains(popover), true);
    const rect = (value) => {
      remark.getBoundingClientRect = () => value;
    };
    const position = () => [
      popover.style.left,
      popover.style.top,
      popover.style['--lanhu-helper-description-arrow-left'],
    ];
    assert.deepEqual(position(), ['10px', '72px', '8px']);

    // The panel content scroll and the window resize reuse the mount-scoped
    // popover lookup rather than querying the design document.
    rect({ left: 100, right: 150, top: 300, width: 50, height: 20 });
    helper.panel.querySelector('.lanhu-helper-content').dispatchEvent({ type: 'scroll' });
    assert.deepEqual(position(), ['130px', '272px', '8px']);
    rect({ left: 200, right: 260, top: 500, width: 60, height: 20 });
    window.dispatchEvent({ type: 'resize' });
    assert.deepEqual(position(), ['240px', '472px', '8px']);

    const header = panel.querySelector('.lanhu-helper-header');
    panel.offsetLeft = 10;
    panel.offsetTop = 20;
    rect({ left: 300, right: 350, top: 600, width: 50, height: 20 });
    header.dispatchEvent({ type: 'mousedown', clientX: 50, clientY: 60 });
    document.dispatchEvent({ type: 'mousemove', clientX: 60, clientY: 80 });
    assert.equal(panel.style.left, '20px');
    assert.equal(panel.style.top, '40px');
    assert.equal(panel.style.bottom, 'auto');
    assert.deepEqual(position(), ['330px', '572px', '8px']);

    // Mouseup ends the drag; header controls never start a new one.
    document.dispatchEvent({ type: 'mouseup' });
    panel.querySelector('.lanhu-helper-close').dispatchEvent({
      type: 'mousedown', bubbles: true, clientX: 5, clientY: 5,
    });
    document.dispatchEvent({ type: 'mousemove', clientX: 200, clientY: 200 });
    assert.equal(panel.style.left, '20px');
    document.dispatchEvent({ type: 'mouseup' });
    document.dispatchEvent({ type: 'mousemove', clientX: 300, clientY: 300 });
    assert.equal(panel.style.left, '20px');

    assert.equal(document.listeners.get('mousemove').length, 1);
    assert.equal(window.listeners.get('resize').length, 1);
    assert.equal(header.listeners.get('mousedown').length, 1);
    helper.ui.dispose();
    assert.equal(document.listeners.get('mousemove').length, 0);
    assert.equal(window.listeners.get('resize').length, 0);
    assert.equal(header.listeners.get('mousedown').length, 0);
  });
});

test('copy settlements stay with the originating mount', async () => {
  await withRealMount(async (create) => {
    const pending = [];
    const { helper, toasts } = create({
      clipboard: {
        copyText() {
          return new Promise((resolve, reject) => pending.push({ resolve, reject }));
        },
      },
    });
    helper.handleSchemaData(schema());
    const key = keyFor(helper, 'text');
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    helper.copyNodeAndChildren(key);
    assert.equal(pending.length, 1);
    // The promise settles after the mount is replaced; its toast would belong
    // to the old UI and must not reach the new one.
    helper.ui.dispose();
    helper.remountUI();
    pending[0].reject(new Error('stale denied'));
    await flush();
    assert.deepEqual(toasts, []);

    helper.copyNodeAndChildren(key);
    assert.equal(pending.length, 2);
    pending[1].reject(new Error('denied'));
    await flush();
    assert.deepEqual(toasts, ['复制失败: denied']);

    helper.copyNodeAndChildren(key);
    pending[2].resolve();
    await flush();
    assert.deepEqual(toasts, ['复制失败: denied', '已复制到剪贴板']);
    helper.ui.dispose();
  });
});
