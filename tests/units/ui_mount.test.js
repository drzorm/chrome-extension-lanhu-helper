const test = require('node:test');
const assert = require('node:assert/strict');
const { createDocument } = require('../helpers/dom_fixture');

// mount.mts reads these from the global scope, exactly as the bundled content script does.
const installBrowserGlobals = () => {
  const saved = new Map(
    ['chrome', 'CSSStyleSheet', 'Event', 'MutationObserver', '__LANHU_UI_CSS__', '__LANHU_DEBUG__'].map((key) => [key, globalThis[key]])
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
  delete globalThis.__LANHU_DEBUG__;
  const document = createDocument();
  globalThis.MutationObserver = document.defaultView.MutationObserver;
  const restore = () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  };
  return { document, restore };
};

const { mountExtensionUI } = require('../../src/extension/content/ui/mount.mts');
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('one document keeps a single live mount and recreates it after disposal', () => {
  const { document, restore } = installBrowserGlobals();
  try {
    const first = mountExtensionUI(document);
    assert.equal(document.querySelector('lanhu-helper'), first.host);
    assert.equal(first.root.adoptedStyleSheets.length, 1);
    // A second mount reuses the live UI instead of stacking a second host.
    assert.equal(mountExtensionUI(document), first);
    first.dispose();
    assert.equal(first.signal.aborted, true);
    assert.equal(document.querySelector('lanhu-helper'), null);
    const second = mountExtensionUI(document);
    assert.notEqual(second, first);
    assert.equal(document.querySelector('lanhu-helper'), second.host);
    second.dispose();
  } finally {
    restore();
  }
});

test('release uses a closed root while dev keeps an open root', () => {
  const { document, restore } = installBrowserGlobals();
  try {
    for (const debug of [false, true]) {
      globalThis.__LANHU_DEBUG__ = debug;
      const ui = mountExtensionUI(document);
      assert.equal(ui.root.mode, debug ? 'open' : 'closed');
      assert.equal(ui.host.shadowRoot, debug ? ui.root : null);
      assert.equal(ui.root.contains(ui.overlay), true);
      assert.equal(ui.root.adoptedStyleSheets.length, 1);
      assert.equal(mountExtensionUI(document), ui);
      ui.dispose();
    }
  } finally {
    restore();
  }
});

for (const mode of ['open', 'closed']) {
test(`a stale owned ${mode} host is disposed and removed before the next mount`, () => {
  const { document, restore } = installBrowserGlobals();
  try {
    const pageHost = document.createElement('lanhu-helper');
    pageHost.attachShadow({ mode });
    document.body.appendChild(pageHost);
    const owned = document.createElement('lanhu-helper');
    const root = owned.attachShadow({ mode });
    const overlay = document.createElement('div');
    overlay.dataset.lanhuOverlays = '';
    root.appendChild(overlay);
    document.body.appendChild(owned);
    globalThis.chrome = { dom: { openOrClosedShadowRoot: host => host === owned ? root : null } };
    const stale = document.createElement('div');
    stale.id = 'lanhu-helper-host';
    stale.dataset.lanhuOwned = 'ui';
    stale.attachShadow({ mode });
    document.body.appendChild(stale);
    const events = [];
    pageHost.addEventListener('lanhu-helper-dispose', () => events.push('page'));
    owned.addEventListener('lanhu-helper-dispose', () => events.push('owned'));
    stale.addEventListener('lanhu-helper-dispose', () => events.push('dispose'));
    const ui = mountExtensionUI(document);
    assert.deepEqual(events, ['owned', 'dispose']);
    assert.equal(pageHost.isConnected, true);
    assert.equal(owned.isConnected, false);
    assert.equal(stale.parentElement, null);
    assert.notEqual(ui.host, stale);
    ui.dispose();
  } finally {
    restore();
  }
});

}

test('scheduled callbacks stop after disposal and onDispose fires immediately when aborted', async () => {
  const { document, restore } = installBrowserGlobals();
  try {
    const ui = mountExtensionUI(document);
    const calls = [];
    ui.onDispose(() => calls.push('dispose'));
    ui.schedule(() => calls.push('scheduled'), 0);
    await tick();
    assert.deepEqual(calls, ['scheduled']);
    ui.dispose();
    ui.schedule(() => calls.push('late'), 0);
    await tick();
    assert.deepEqual(calls, ['scheduled', 'dispose']);
    ui.onDispose(() => calls.push('after'));
    assert.deepEqual(calls, ['scheduled', 'dispose', 'after']);
    assert.equal(ui.signal.aborted, true);
  } finally {
    restore();
  }
});

test('removing the host disposes once and reports removal only while the document is live', async () => {
  const { document, restore } = installBrowserGlobals();
  try {
    let removals = 0;
    const ui = mountExtensionUI(document, () => {
      removals += 1;
    });
    ui.host.remove();
    await tick();
    assert.equal(ui.signal.aborted, true);
    assert.equal(removals, 1);
    // A second removal notification cannot report the (already disposed) host again.
    ui.host.remove();
    await tick();
    assert.equal(removals, 1);
  } finally {
    restore();
  }
});

test('pagehide keeps a BFCache placeholder but disposes on a real unload', () => {
  const { document, restore } = installBrowserGlobals();
  try {
    const cached = mountExtensionUI(document);
    document.defaultView.dispatchEvent({ type: 'pagehide', persisted: true });
    assert.equal(cached.signal.aborted, false);
    document.defaultView.dispatchEvent({ type: 'pagehide', persisted: false });
    assert.equal(cached.signal.aborted, true);
    assert.equal(document.querySelector('lanhu-helper'), null);
  } finally {
    restore();
  }
});

test('disposal releases every registered cleanup even when one throws', () => {
  const { document, restore } = installBrowserGlobals();
  const warn = console.warn;
  const warnings = [];
  console.warn = (message) => warnings.push(message);
  try {
    const ui = mountExtensionUI(document);
    const calls = [];
    ui.onDispose(() => calls.push('first'));
    ui.onDispose(() => {
      throw new Error('invalidated context');
    });
    ui.onDispose(() => calls.push('third'));
    ui.dispose();
    assert.deepEqual(calls, ['first', 'third']);
    assert.equal(warnings.length, 1);
    assert.equal(document.querySelector('lanhu-helper'), null);
  } finally {
    console.warn = warn;
    restore();
  }
});