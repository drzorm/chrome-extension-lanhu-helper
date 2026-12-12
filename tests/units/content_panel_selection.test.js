const test = require('node:test');
const assert = require('node:assert/strict');

test('panel renders only the tree even when image data is missing or cannot be rewritten', () => {
  const { helper } = require('../helpers/dom_fixture').createHelper();
  const content = helper.panel.querySelector('.lanhu-helper-content');
  const schema = { type: 'lanhuimage', value: 'https://dds.test/image.png' };
  helper.handleSchemaData(schema, null, null, true);
  assert.equal(content.children.length, 1);
  assert.equal(content.children[0].className, 'lanhu-helper-tree');
  helper.handleSchemaData(schema, { info: [
    { image: { imageUrl: 'https://origin.test/image.png', width: 10, height: 20 },
      ddsImage: { imageUrl: schema.value } }
  ] }, null, false);
  assert.equal(content.children.length, 1);
  assert.equal(content.children[0].className, 'lanhu-helper-tree');
});


test('include IDs bug button defaults to inactive, persists toggles and preserves its title', () => {
  const fs = require('node:fs');
  const createElement = (tagName) => ({
    tagName, children: [], attributes: {}, listeners: {},
    appendChild(child) { this.children.push(child); },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, listener) { this.listeners[name] = listener; }
  });
  const storage = new Map();
  const context = {
    window: { location: { hostname: 'dds.lanhuapp.com', hash: '' }, localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    } },
    document: { createElement, body: createElement('body'),
      createElementNS: (namespace, tagName) => ({ ...createElement(tagName), namespace }) }
  };
  const source = fs.readFileSync(require.resolve('../../src/extension/content/entry.mts'), 'utf8')
    .replace('new LanhuHelper(false);', 'globalThis.Helper = LanhuHelper;');
  require('../helpers/test-module').runContentFixture(source, context);
  context.Helper.prototype.init = () => {};
  const helper = new context.Helper();
  assert.equal(helper.includeNodeIds, false);
  helper.makeDraggable = () => {};
  helper.createPanel();

  const header = helper.panel.children[0];
  const button = header.children.find(child => child.className === 'lanhu-helper-include-ids');
  assert.equal(button.tagName, 'button');
  assert.equal(button.type, 'button');
  assert.equal(button.title, '调试时使用：复制 JSON 时包含节点 id、layerId 和 bounds');
  assert.equal(button.attributes['aria-label'], button.title);
  assert.equal(button.attributes['aria-pressed'], 'false');
  assert.equal(button.children[0].tagName, 'svg');
  assert.equal(button.children[0].namespace, 'http://www.w3.org/2000/svg');
  assert.equal(header.children[header.children.indexOf(button) - 1].tagName, 'select');

  button.listeners.click();
  assert.equal(helper.includeNodeIds, true);
  assert.equal(button.attributes['aria-pressed'], 'true');
  assert.equal(storage.get('lanhu-helper-include-ids'), 'true');
  const restoredHelper = new context.Helper();
  assert.equal(restoredHelper.includeNodeIds, true);
  restoredHelper.makeDraggable = () => {};
  restoredHelper.createPanel();
  const restoredButton = restoredHelper.panel.children[0].children
    .find(child => child.className === 'lanhu-helper-include-ids');
  assert.equal(restoredButton.attributes['aria-pressed'], 'true');
  button.listeners.click();
  assert.equal(helper.includeNodeIds, false);
  assert.equal(button.attributes['aria-pressed'], 'false');
  assert.equal(storage.get('lanhu-helper-include-ids'), 'false');
  assert.equal(new context.Helper().includeNodeIds, false);
  assert.equal(button.title, '调试时使用：复制 JSON 时包含节点 id、layerId 和 bounds');
});

const { getClosestElementId: get_closest_element_id } = require('../../src/extension/content/page/selection.mts');
const { syncTreeSelection: sync_tree_selection } = require('../../src/extension/content/ui/tree-selection.mts');

const create_class_list = (initial = []) => {
  const values = new Set(initial);

  return {
    add(...tokens) {
      for (const token of tokens) {
        values.add(token);
      }
    },
    remove(...tokens) {
      for (const token of tokens) {
        values.delete(token);
      }
    },
    contains(token) {
      return values.has(token);
    },
    toggle(token, force) {
      if (force === undefined) {
        if (values.has(token)) {
          values.delete(token);
          return false;
        }

        values.add(token);
        return true;
      }

      if (force) {
        values.add(token);
        return true;
      }

      values.delete(token);
      return false;
    }
  };
};

const create_tree_item = (id, options = {}) => {
  const node_element = {
    classList: create_class_list(options.selected ? ['selected'] : []),
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    scroll_calls: [],
    scrollIntoView(args) {
      this.scroll_calls.push(args);
    }
  };

  const toggle_element = {
    classList: create_class_list(options.leaf ? ['leaf'] : ['collapsed']),
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }
  };

  const child_list = options.leaf
    ? null
    : {
        style: {
          display: options.expanded ? '' : 'none'
        }
      };

  return {
    dataset: { id },
    querySelector(selector) {
      if (selector === ':scope > .lanhu-helper-tree-node') {
        return node_element;
      }

      if (selector === ':scope > ul') {
        return child_list;
      }

      if (selector === ':scope > .lanhu-helper-tree-node .lanhu-helper-tree-toggle') {
        return toggle_element;
      }

      return null;
    },
    node_element,
    toggle_element,
    child_list
  };
};

const create_panel = (items) => ({
  querySelectorAll(selector) {
    if (selector === '.lanhu-helper-tree-item') {
      return items;
    }

    if (selector === '.lanhu-helper-tree-node.selected') {
      return items
        .map((item) => item.node_element)
        .filter((node) => node.classList.contains('selected'));
    }

    return [];
  }
});

test('get_closest_element_id returns the nearest ancestor id', () => {
  const root = { id: 'root-id', parentElement: null };
  const middle = { id: 'target-id', parentElement: root };
  const leaf = { id: '', parentElement: middle };

  assert.equal(get_closest_element_id(leaf), 'target-id');
});

test('sync_tree_selection expands ancestors and selects target node', () => {
  const previously_selected = create_tree_item('previous', { selected: true, leaf: true });
  const root = create_tree_item('root');
  const child = create_tree_item('child');
  const target = create_tree_item('target', { leaf: true });
  const panel = create_panel([previously_selected, root, child, target]);

  const changed = sync_tree_selection(panel, ['root', 'child', 'target']);

  assert.equal(changed, true);
  assert.equal(previously_selected.node_element.classList.contains('selected'), false);
  assert.equal(previously_selected.node_element.attributes['aria-selected'], 'false');
  assert.equal(root.toggle_element.classList.contains('expanded'), true);
  assert.equal(root.toggle_element.classList.contains('collapsed'), false);
  assert.equal(root.child_list.style.display, '');
  assert.equal(child.toggle_element.classList.contains('expanded'), true);
  assert.equal(child.child_list.style.display, '');
  assert.equal(target.node_element.classList.contains('selected'), true);
  assert.deepEqual(target.node_element.scroll_calls, [
    { behavior: 'smooth', block: 'center' }
  ]);
});
