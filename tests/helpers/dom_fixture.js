// Minimal deterministic DOM/event fixture for the extension's integration tests.
const fs = require('node:fs');
const { runContentFixture } = require('./test-module');

const createDocument = () => {
  const observers = new Set();
  let doc;
  const notify = () => { for (const observer of [...observers]) observer.callback(); };
  const matches = (node, selector) => {
    if (selector.startsWith('[id="')) return node.id === selector.slice(5, -2);
    if (selector === '[data-lanhu-overlays]') return 'lanhuOverlays' in node.dataset;
    if (selector.startsWith('.')) return selector.slice(1).split('.').every(value => node.classList.contains(value));
    return node.tagName === selector.toLowerCase();
  };
  class Element {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.parentElement = null;
      this.dataset = {};
      this.attributes = {};
      this.style = { setProperty(name, value) { this[name] = value; } };
      this.className = '';
      this.id = '';
      this.scrollTop = 0;
      this.listeners = new Map();
      this.value = '';
      this.textContent = '';
      this.classList = {
        contains: value => this.className.split(/\s+/).includes(value),
        add: (...values) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...values])].join(' '); },
        remove: (...values) => { this.className = this.className.split(/\s+/).filter(value => !values.includes(value)).join(' '); },
        toggle: (value, force) => {
          const enabled = force ?? !this.classList.contains(value);
          this.classList[enabled ? 'add' : 'remove'](value);
          return enabled;
        }
      };
    }
    get isConnected() {
      if (this === doc.documentElement) return true;
      if (this.parentElement) return this.parentElement.isConnected;
      // Shadow-root nodes inherit connection from their host, as in the DOM.
      return this.host ? this.host.isConnected : false;
    }
    appendChild(child) {
      if (child.parentElement) child.remove();
      this.children.push(child);
      child.parentElement = this;
      notify();
      return child;
    }
    replaceChildren(...children) {
      for (const child of [...this.children]) child.remove();
      for (const child of children) this.appendChild(child);
    }
    remove() {
      if (!this.parentElement) return;
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
      notify();
    }
    replaceWith(child) {
      const parent = this.parentElement;
      const index = parent.children.indexOf(this);
      this.parentElement = null;
      parent.children[index] = child;
      child.parentElement = parent;
      notify();
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    removeAttribute(name) { delete this.attributes[name]; }
    addEventListener(type, listener, options) {
      if (options?.signal?.aborted) return;
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      const entry = options?.signal
        ? (event) => { if (!options.signal.aborted) listener(event); }
        : listener;
      this.listeners.get(type).push(entry);
      options?.signal?.addEventListener?.('abort', () => {
        const list = this.listeners.get(type);
        const index = list ? list.indexOf(entry) : -1;
        if (index >= 0) list.splice(index, 1);
      });
    }
    dispatchEvent(event) {
      event.target ||= this;
      event.composedPath ||= () => {
        const path = []; let node = event.target;
        while (node) { path.push(node); node = node.parentElement; }
        return [...path, doc];
      };
      event.stopPropagation ||= () => { event.stopped = true; };
      for (const listener of this.listeners.get(event.type) || []) listener(event);
      if (event.bubbles && !event.stopped) {
        if (this.parentElement) this.parentElement.dispatchEvent(event);
        else if (this === doc.documentElement) doc.dispatchEvent(event);
      }
      return true;
    }
    click() { this.dispatchEvent({ type: 'click', bubbles: true }); }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    closest(selector) {
      return selector.split(',').some(part => matches(this, part.trim())) ? this : this.parentElement?.closest(selector) || null;
    }
    querySelectorAll(selector) {
      const direct = selector.startsWith(':scope > ');
      const parts = (direct ? selector.slice(9) : selector).split(/\s+/);
      let candidates = direct ? [...this.children] : this.descendants();
      candidates = candidates.filter(node => matches(node, parts[0]));
      for (const part of parts.slice(1)) candidates = candidates.flatMap(node => node.descendants()).filter(node => matches(node, part));
      return candidates;
    }
    descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    attachShadow({ mode = 'open' } = {}) {
      const shadowRoot = new Element('#shadow-root');
      shadowRoot.host = this;
      shadowRoot.mode = mode;
      shadowRoot.adoptedStyleSheets = [];
      this.shadowRoot = mode === 'open' ? shadowRoot : null;
      return shadowRoot;
    }
    focus() { doc.activeElement = this; }
    blur() { if (doc.activeElement === this) doc.activeElement = null; }
    scrollIntoView(options) { this.scrollOptions = options; }
    getBoundingClientRect() { return { left: 10, right: 30, top: 100, width: 20, height: 20 }; }
  }
  doc = {
    URL: 'https://dds.lanhuapp.com/design',
    activeElement: null,
    listeners: new Map(),
    createElement: tag => new Element(tag),
    createElementNS: (namespace, tag) => Object.assign(new Element(tag), { namespace }),
    addEventListener: Element.prototype.addEventListener,
    dispatchEvent(event) {
      for (const listener of this.listeners.get(event.type) || []) listener(event);
      return true;
    },
    querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    getElementById(id) { return this.documentElement.descendants().find(node => node.id === id) || null; },
    defaultView: {
      document: null,
      listeners: new Map(),
      addEventListener: Element.prototype.addEventListener,
      dispatchEvent(event) {
        for (const listener of this.listeners.get(event.type) || []) listener(event);
        return true;
      },
      KeyboardEvent: class { constructor(type, options) { this.type = type; Object.assign(this, options); } },
      MutationObserver: class {
        constructor(callback) { this.callback = callback; }
        observe() { observers.add(this); }
        disconnect() { observers.delete(this); }
      }
    }
  };
  doc.defaultView.document = doc;
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.body);
  return doc;
};

const createHelper = (options = {}) => {
  const document = options.document || createDocument();
  const storage = new Map(Object.entries(options.storedValues || {}));
  const copied = [];
  const toasts = [];
  const runtimeListeners = [];
  const listenerWrappers = new Map();
  const schemaRequests = [];
  let snapshot = options.initialSnapshot ?? null;
  let helper;
  const convert = require('../../src/extension/background/tree-conversion.mts')
    .createTreeConversionHandler(options.getSnapshot || (() => snapshot));
  const receiveSource = (schema, imageData, layerDataIndex, imageDataMissing, url = '') => {
    snapshot = { data: schema, imageData, layerDataIndex, imageDataMissing: imageDataMissing ?? imageData == null, url };
  };
  const window = {
    ...document.defaultView,
    innerWidth: 1000, innerHeight: 800,
    location: options.location || { hostname: 'dds.lanhuapp.com', hash: '' },
    // Window listeners share the document view registry so page-level events
    // (resize/pagehide) can be dispatched and released through the same signal.
    listeners: document.defaultView.listeners,
    confirm: () => true,
    localStorage: options.localStorage || { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
  };
  const context = {
    window, document, console, setTimeout, clearTimeout,
    clipboard: options.clipboard ?? { async copyText(value) { copied.push(JSON.parse(value)); } },
    CSS: { escape: value => value },
    chrome: { runtime: {
      onMessage: {
        addListener: listener => {
          const wrapper = (message) => {
            if (message?.type === 'SCHEMA_DATA') {
              receiveSource(message.data, message.imageData, message.layerDataIndex, message.imageDataMissing, message.url);
              listener({ type: 'SCHEMA_CHANGED' });
            } else listener(message);
          };
          listenerWrappers.set(listener, wrapper);
          runtimeListeners.push(wrapper);
        },
        removeListener: (listener) => {
          const index = runtimeListeners.indexOf(listenerWrappers.get(listener) || listener);
          listenerWrappers.delete(listener);
          if (index >= 0) runtimeListeners.splice(index, 1);
        }
      },
      sendMessage: (message, callback) => {
        if (message.type === 'ENSURE_SCHEMA') {
          schemaRequests.push(message);
          callback({ status: 'ignored' });
          return undefined;
        }
        if (message.type !== 'CONVERT_TREE') return callback({ status: 'empty' });
        if (options.treeError) {
          const response = { status: 'error', requestId: message.requestId, error: options.treeError };
          if (options.deferTreeResponses) options.deferTreeResponses.push(() => callback(response));
          else callback(response);
          return undefined;
        }
        const original = console.error;
        let response;
        // Worker logging is separate from the page console in Chrome, too.
        console.error = () => {};
        try { response = convert(message, { tab: { id: 7 } }); }
        finally { console.error = original; }
        if (options.deferTreeResponses) options.deferTreeResponses.push(() => callback(response));
        else callback(response);
      }
    } }
  };
  const entry = require.resolve('../../src/extension/content/entry.mts');
  const source = fs.readFileSync(entry, 'utf8')
    .replace('new LanhuHelper(false);', 'globalThis.helper = new LanhuHelper(false);')
    .replace('new LanhuHelper(true);', 'globalThis.helper = new LanhuHelper(true);');
  if (options.idDebug !== undefined) {
    context.__LANHU_DEBUG__ = options.idDebug;
  }
  runContentFixture(source, context, { realMount: options.realMount });
  helper = context.helper;
  {
    const notify = helper.handleSchemaData.bind(helper);
    helper.handleSchemaData = (...args) => { if (args.length) receiveSource(...args); notify(); };
  }
  context.helper.showToast = message => toasts.push(message);
  return { helper: context.helper, document, window, copied, toasts, runtimeListeners, schemaRequests, options };
};

module.exports = { createDocument, createHelper };
