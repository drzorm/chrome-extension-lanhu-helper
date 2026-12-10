const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');

test('ISSUE-002 rejects conflicting weak image aliases for images and CSS backgrounds', () => {
  const records = ['a', 'b'].map((host, i) => ({
    ddsImage: { imageUrl: `https://${host}.test/path/shared.png` },
    image: { imageUrl: `https://origin.test/${host}.png`, width: 10 + i, height: 20 }
  }));
  for (const images of [records, [...records].reverse()]) {
    const data = normalizeImageData({ info: images });
    for (const url of ['shared.png', '/path/shared.png', 'https://c.test/path/shared.png']) {
      assert.equal(buildTreeData({ type: 'lanhuimage', value: url }, data)[0].src, url);
      const [node] = buildTreeData({ type: 'lanhublock', props: { style: { background: `url("${url}")` } } }, data);
      assert.equal(node.style.background, `url("${url}")`);
    }
    const [exact] = buildTreeData({ type: 'lanhuimage', value: 'https://a.test/path/shared.png' }, data);
    assert.match(exact.src, /origin\.test\/a\.png\?x-oss-process=image\/resize,w_10,h_20/);
  }
});

test('ISSUE-002 preserves exact URL priority, queries, unique aliases and loop references', () => {
  const data = normalizeImageData({ info: [
    { ddsImage: { imageUrl: 'https://a.test/pic.png?token=a' },
      image: { imageUrl: 'https://origin.test/a.png?auth=ok', width: 10, height: 20 } },
    { ddsImage: { imageUrl: 'https://a.test/pic.png?token=b' },
      image: { imageUrl: 'https://origin.test/b.png', width: 30, height: 40 } },
    { ddsImage: { imageUrl: 'https://a.test/unique.png' },
      image: { imageUrl: 'https://origin.test/unique.png', width: 5, height: 6 } }
  ] });
  const [root] = buildTreeData({ loopType: true, loop: [
    { src: 'https://a.test/pic.png?token=a&x-oss-process=image/resize,w_1' },
    { src: 'unique.png' }, { src: 'pic.png' }
  ], children: [{ type: 'lanhuimage', value: 'item.src' }] }, data, { imageScale: 2, imageFormat: 'webp' });
  assert.equal(root.children[0].src, 'https://origin.test/a.png?auth=ok&x-oss-process=image/resize,w_20,h_40/format,webp');
  assert.match(root.children[1].src, /unique\.png\?x-oss-process=image\/resize,w_10,h_12\/format,webp/);
  assert.equal(root.children[2].src, 'pic.png');
});

test('ISSUE-003 uses nullish text precedence and retains zero, false and explicit empty text', () => {
  for (const value of [0, '0', '', false, null, undefined]) {
    const [node] = buildTreeData({ type: 'lanhutext', data: { value }, props: { text: 'fallback' }, value: 'last' });
    assert.equal(node.text, value ?? 'fallback');
    assert.equal(JSON.parse(stringifyNodeForCopy(node)).text, value ?? 'fallback');
  }
  assert.equal(buildTreeData({ type: 'lanhutext', props: { text: 0 }, value: 'last' })[0].text, 0);
  assert.equal(buildTreeData({ type: 'lanhutext', value: 0 })[0].text, 0);
  assert.equal(buildTreeData({ type: 'lanhutext' })[0].text, '');
  const [root] = buildTreeData({ loopType: true, loop: [{ text: 0 }, { text: '' }],
    children: [{ type: 'lanhutext', data: { value: 'item.text' } }] });
  assert.deepEqual(root.children.map(node => node.text), [0, '']);
});

test('ISSUE-003 tree labels and mechanical HTML rendering retain numeric zero safely', () => {
  const { createLabel } = require('../../src/extension/content/ui/tree-renderer.mts');
  const { createDocument } = require('../helpers/dom_fixture');
  const { createRenderHtml } = require('../../scripts/validation/validation_page');
  const document = createDocument();
  for (const text of [0, false, '', '<img src=x onerror=alert(1)>']) {
    const label = createLabel(document, { type: 'text', text, children: [] });
    assert.equal(label.textContent, String(text));
    assert.equal(label.children.length, 0);
  }
  const createElement = document.createElement;
  document.createElement = tag => {
    const el = createElement(tag);
    el.append = (...children) => children.forEach(child => el.appendChild(child));
    return el;
  };
  document.importNode = node => node;
  const artboard = document.createElement('main');
  document.querySelector = () => artboard;
  document.querySelectorAll = () => [];
  document.images = [];
  document.fonts = { ready: Promise.resolve() };
  const htmlInput = [];
  const html = createRenderHtml({ type: 'block', children: [
    { type: 'text', text: 0 }, { type: 'text', text: 0, textFormat: 'html' }
  ] });
  require('node:vm').runInNewContext(/<script nonce="validation">([\s\S]*)<\/script>/.exec(html)[1], {
    document, window: {}, CSS: { supports: () => true }, getComputedStyle: () => ({}),
    DOMParser: class { parseFromString(value) {
      htmlInput.push(value);
      return { body: { querySelectorAll: () => [], childNodes: [] } };
    } },
    requestAnimationFrame: callback => callback()
  });
  assert.equal(artboard.children[0].children[0].textContent, '0');
  assert.deepEqual(htmlInput, ['0']);
});

test('ISSUE-008 storage read failures use defaults and failed writes do not block settings', () => {
  const { createHelper } = require('../helpers/dom_fixture');
  const { helper } = createHelper({ localStorage: {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); }
  } });
  assert.equal(helper.imageScale, 1);
  assert.equal(helper.imageFormat, 'png');
  assert.equal(helper.includeNodeIds, false);
  helper.handleSchemaData({ type: 'lanhutext', value: 0 });
  const scale = helper.panel.querySelector('.lanhu-helper-scale');
  scale.value = '2';
  scale.dispatchEvent({ type: 'change' });
  assert.equal(helper.imageScale, 2);
  const format = helper.panel.querySelector('.lanhu-helper-format');
  format.value = 'webp';
  format.dispatchEvent({ type: 'change' });
  assert.equal(helper.imageFormat, 'webp');
  const ids = helper.panel.querySelector('.lanhu-helper-include-ids');
  ids.click();
  assert.equal(helper.includeNodeIds, true);
  assert.equal(ids.attributes['aria-pressed'], 'true');
  assert.equal(helper.treeData[0].text, 0);
});

test('ISSUE-008 valid settings persist on reload and invalid stored values use defaults', () => {
  const { createHelper } = require('../helpers/dom_fixture');
  const stored = new Map();
  const localStorage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) };
  const { helper } = createHelper({ localStorage });
  const scale = helper.panel.querySelector('.lanhu-helper-scale');
  scale.value = '3';
  scale.dispatchEvent({ type: 'change' });
  const format = helper.panel.querySelector('.lanhu-helper-format');
  format.value = 'svg';
  format.dispatchEvent({ type: 'change' });
  helper.panel.querySelector('.lanhu-helper-include-ids').click();
  const restored = createHelper({ localStorage }).helper;
  assert.equal(restored.imageScale, 3);
  assert.equal(restored.imageFormat, 'svg');
  assert.equal(restored.includeNodeIds, true);
  const invalid = createHelper({ storedValues: {
    'lanhu-helper-image-scale': '99', 'lanhu-helper-image-format': 'gif', 'lanhu-helper-include-ids': 'yes'
  } }).helper;
  assert.equal(invalid.imageScale, 1);
  assert.equal(invalid.imageFormat, 'png');
  assert.equal(invalid.includeNodeIds, false);
});
