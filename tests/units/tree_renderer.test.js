const test = require('node:test');
const assert = require('node:assert/strict');

const { createTreeRoot } = require('../../src/extension/content/ui/tree-renderer.mts');

const createFakeElement = (tagName) => ({
  tagName,
  className: '',
  dataset: {},
  style: {},
  attributes: {},
  children: [],
  title: '',
  tabIndex: -1,
  appendChild(node) {
    this.children.push(node);
    return node;
  },
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  },
  removeAttribute(name) {
    delete this.attributes[name];
  },
  set textContent(value) {
    this._textContent = value;
  },
  get textContent() {
    return this._textContent;
  }
});

const createFakeDocument = () => ({
  createElement(tagName) {
    return createFakeElement(tagName);
  },
  createTextNode(textContent) {
    return {
      tagName: '#text',
      textContent
    };
  }
});

test('createTreeRoot exposes a single-tab tree with roving rows', () => {
  const doc = createFakeDocument();
  const root = createTreeRoot(doc, [
    {
      id: 'root',
      type: 'block',
      treeKey: 'k-root',
      children: [
        { id: 'mid', type: 'block', treeKey: 'k-mid', children: [{ id: 'leaf', type: 'text', text: 'x', treeKey: 'k-leaf', children: [] }] },
        { id: 'leaf2', type: 'text', text: 'y', treeKey: 'k-leaf2', children: [] },
      ],
    },
  ]);

  assert.equal(root.attributes.role, 'tree');
  const item = root.children[0];
  assert.equal(item.attributes.role, 'none');
  const row = item.children[0];
  assert.equal(row.attributes.role, 'treeitem');
  assert.equal(row.attributes['aria-selected'], 'false');
  assert.equal(row.attributes['aria-expanded'], 'true');
  // The tree has exactly one Tab stop: its first row.
  assert.equal(row.tabIndex, 0);
  const toggle = row.children[0];
  assert.equal(toggle.attributes.role, 'button');
  assert.equal(toggle.tabIndex, -1, 'the disclosure leaves the tab order');
  assert.equal(toggle.attributes['aria-expanded'], 'true');
  assert.equal(toggle.attributes['aria-label'], '折叠子节点');
  assert.equal(item.children[1].attributes.role, 'group');
  const childRow = item.children[1].children[0].children[0];
  assert.equal(childRow.tabIndex, -1, 'only the roving row is tabbable');

  const leafRow = item.children[1].children[1].children[0];
  assert.equal(leafRow.attributes['aria-expanded'], undefined, 'leaf rows carry no expanded state');
  assert.equal(leafRow.tabIndex, -1);
  assert.equal(leafRow.children[0].tabIndex, -1, 'leaf toggles stay out of the tab order');
  assert.equal(leafRow.children[0].attributes.role, 'presentation');
  assert.equal(leafRow.children[0].attributes['aria-label'], undefined);
});

test('createTreeRoot writes labels through textContent', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: '<img src=x onerror=alert(1)>',
      className: '<img src=x onerror=alert(1)>',
      children: []
    }
  ]);

  const treeItem = root.children[0];
  const treeNode = treeItem.children[0];
  const label = treeNode.children[2];

  assert.equal(label.textContent, '<img src=x onerror=alert(1)>');
});

test('ISSUE-4 documents unaddressable decorations without fabricating tree ids', () => {
  const readme = require('node:fs').readFileSync(require.resolve('../../README.md'), 'utf8');
  assert.match(readme, /无 id 装饰节点不可寻址，不参与页面与面板树的双向联动/);
  assert.match(readme, /仍保留在节点树和复制结果中/);
  assert.match(readme, /不会为其伪造可与官方 DOM 对应的 id/);
  for (const identity of [{}, { id: '' }]) {
    const decoration = { ...identity, type: 'block', className: 'background-decoration_0',
      style: { position: 'absolute', zIndex: -1, background: 'linear-gradient(red, blue)' }, children: [] };
    const before = JSON.stringify(decoration);
    const root = createTreeRoot(createFakeDocument(), [
      { id: 'parent', type: 'block', children: [decoration] }
    ]);
    const parent = root.children[0];
    const item = parent.children[1].children[0];
    assert.equal(parent.dataset.id, 'parent');
    assert.equal(item.dataset.id, '');
    assert.equal(item.children[0].children[2].textContent, 'block');
    assert.equal(JSON.stringify(decoration), before);
  }
});

test('createTreeRoot uses node type as default label', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'block',
      className: 'Display name',
      children: []
    }
  ]);

  const label = root.children[0].children[0].children[2];

  assert.equal(label.textContent, 'block');
});

test('createTreeRoot marks remark button when node has description', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'block',
      description: '需要确认间距',
      children: []
    }
  ]);

  const remark = root.children[0].children[0].children[3];

  assert.equal(remark.className, 'lanhu-helper-remark has-description');
  assert.equal(remark.title, '需要确认间距');
});

test('createTreeRoot places remark and copy buttons after the label', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'block',
      children: []
    }
  ]);

  const row = root.children[0].children[0];
  const remark = row.children[3];
  const copy = row.children[4];

  assert.equal(row.children.length, 5);
  assert.equal(remark.className, 'lanhu-helper-remark');
  assert.equal(copy.className, 'lanhu-helper-copy');
  assert.equal(row.children.some(child => child.className === 'lanhu-helper-delete'), false);
});

test('createTreeRoot uses text content for text labels', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'text',
      text: 'Hello world',
      children: []
    }
  ]);

  const label = root.children[0].children[0].children[2];

  assert.equal(label.textContent, 'Hello world');
});

test('createTreeRoot uses image element for image labels', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'image',
      src: 'https://example.com/image.png',
      children: []
    }
  ]);

  const label = root.children[0].children[0].children[2];
  const image = label.children[0];

  assert.equal(image.tagName, 'img');
  assert.equal(image.className, 'lanhu-helper-tree-label-image');
  assert.equal(image.src, 'https://example.com/image.png');
  assert.equal(image.alt, 'image');
});

test('createTreeRoot uses image element for leaf nodes with background image', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'block',
      style: {
        background: 'url(https://example.com/background.png)'
      },
      children: []
    }
  ]);

  const label = root.children[0].children[0].children[2];
  const image = label.children[0];

  assert.equal(image.tagName, 'img');
  assert.equal(image.className, 'lanhu-helper-tree-label-image');
  assert.equal(image.src, 'https://example.com/background.png');
  assert.equal(image.alt, 'block');
});

test('createTreeRoot uses image element for leaf nodes with backgroundImage', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'block',
      style: {
        backgroundImage: 'url("https://example.com/background.png")'
      },
      children: []
    }
  ]);

  const label = root.children[0].children[0].children[2];
  const image = label.children[0];

  assert.equal(image.tagName, 'img');
  assert.equal(image.className, 'lanhu-helper-tree-label-image');
  assert.equal(image.src, 'https://example.com/background.png');
  assert.equal(image.alt, 'block');
});

test('createTreeRoot uses type and background preview for block nodes with children', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'block',
      style: {
        backgroundImage: 'url(https://example.com/background.png)'
      },
      children: [
        {
          id: 'child',
          type: 'text',
          text: 'Child',
          children: []
        }
      ]
    }
  ]);

  const label = root.children[0].children[0].children[2];
  const text = label.children[0];
  const image = label.children[1];

  assert.equal(text.tagName, 'span');
  assert.equal(text.textContent, 'block');
  assert.equal(text.style.flexShrink, '0');
  assert.equal(image.tagName, 'img');
  assert.equal(image.className, 'lanhu-helper-tree-label-image');
  assert.equal(image.src, 'https://example.com/background.png');
  assert.equal(image.alt, 'block');
  assert.equal(image.style.flex, '1');
  assert.equal(image.style.height, '30px');
});

test('createTreeRoot falls back to type label when background has no image url', () => {
  const root = createTreeRoot(createFakeDocument(), [
    {
      id: 'root',
      type: 'block',
      style: {
        background: '#ffffff'
      },
      children: []
    }
  ]);

  const label = root.children[0].children[0].children[2];

  assert.equal(label.textContent, 'block');
  assert.equal(label.children.length, 0);
});

test('SVG data URL backgrounds keep labels without a preview', () => {
  for (const property of ['background', 'backgroundImage']) {
    for (const src of [
      'data:image/svg+xml;base64,PHN2Zy8+',
      'DATA:IMAGE/SVG+XML;charset=utf-8;BASE64,PHN2Zy8+',
      'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E',
      'data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E'
    ]) {
      for (const children of [[], [{ type: 'text', text: 'Child', children: [] }]]) {
        const style = { [property]: `url("${src}")` };
        const root = createTreeRoot(createFakeDocument(), [{ type: 'block', style, children }]);
        const label = root.children[0].children[0].children[2];

        assert.equal(label.textContent, 'block');
        assert.equal(label.children.length, 0);
        assert.equal(style[property], `url("${src}")`);
      }
    }
  }
});

test('SVG base64 backgrounds preserve text labels', () => {
  const root = createTreeRoot(createFakeDocument(), [{
    type: 'text', text: 'Hello world',
    style: { background: 'url(data:image/svg+xml;base64,PHN2Zy8+)' },
    children: []
  }]);
  const label = root.children[0].children[0].children[2];

  assert.equal(label.textContent, 'Hello world');
  assert.equal(label.children.length, 0);
});

test('PNG base64 backgrounds still display a preview', () => {
  const src = 'data:image/png;base64,iVBORw0KGgo=';
  const root = createTreeRoot(createFakeDocument(), [{
    type: 'block', style: { background: `url(${src})` }, children: []
  }]);
  const label = root.children[0].children[0].children[2];

  assert.equal(label.children[0].tagName, 'img');
  assert.equal(label.children[0].src, src);
});

test('converted vector backgrounds display the node type without an image preview', () => {
  const root = createTreeRoot(createFakeDocument(), [{
    type: 'block', style: { background: 'rgba(1,2,3,1)' },
    children: []
  }]);
  const label = root.children[0].children[0].children[2];
  assert.equal(label.textContent, 'block');
  assert.equal(label.children.length, 0);
});
