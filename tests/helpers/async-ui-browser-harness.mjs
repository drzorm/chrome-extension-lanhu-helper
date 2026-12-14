// Test-only Chrome messaging/clipboard ports. Conversion is real; delivery is
// explicitly controlled so browser tests exercise races without timing sleeps.
import { createTreeConversionHandler } from '../../src/extension/background/tree-conversion.mts';

const wire = value => JSON.parse(JSON.stringify(value));
let snapshot = null;
const listeners = new Set();
const retiredListeners = [];
const requests = [];
const copies = [];
const convert = createTreeConversionHandler(() => snapshot);
let activeDelivery = null;
const runtime = {
  // Match Chrome's callback-scoped error lifetime. Count reads on this delivery,
  // not globally, so earlier callbacks cannot mask an unchecked stale error.
  get lastError() {
    if (!activeDelivery) return undefined;
    activeDelivery.lastErrorReads++;
    return activeDelivery.error;
  },
  onMessage: {
    addListener(listener) { listeners.add(listener); },
    removeListener(listener) { listeners.delete(listener); retiredListeners.push(listener); },
  },
  sendMessage(message, reply) {
    if (message.type === 'ENSURE_SCHEMA') {
      harness.sourceRequests.push(message.versionId);
      return;
    }
    if (message.type !== 'CONVERT_TREE') throw new Error(`Unexpected message: ${message.type}`);
    if (harness.throwTransport) throw new Error('Extension context invalidated');
    // Freeze the result when requested, not when delivered. Otherwise reversed
    // callbacks would all carry the newest source and conceal stale application.
    requests.push({ message: wire(message), response: wire(convert(message, { tab: { id: 7 } })), reply, delivered: false });
  },
};
const harness = {
  requests, copies, sourceRequests: [], pageClicks: 0,
  deferClipboard: false, throwTransport: false,
  get listenerCount() { return listeners.size; },
  get retiredListenerCount() { return retiredListeners.length; },
  setSource(data, url = 'synthetic-design', imageData = null, schemaVersion = 'v1') {
    snapshot = { data, url, imageData, layerDataIndex: null, schemaVersion };
  },
  notify() { for (const listener of listeners) listener({ type: 'SCHEMA_CHANGED' }); },
  notifyRetired() { for (const listener of retiredListeners) listener({ type: 'SCHEMA_CHANGED' }); },
  deliver(requestId, mode = 'ok') {
    const request = requests.find(entry => entry.message.requestId === requestId);
    if (!request || request.delivered) throw new Error(`Unknown or settled request: ${requestId}`);
    request.delivered = true;
    const delivery = { lastErrorReads: 0, error: mode === 'lastError'
      ? { message: 'The message port closed before a response was received' } : undefined };
    activeDelivery = delivery;
    try { request.reply(mode === 'missing' || mode === 'lastError' ? undefined : wire(request.response)); }
    finally { activeDelivery = null; }
    return { lastErrorReads: delivery.lastErrorReads };
  },
  settleCopy(index, success) {
    const copy = copies[index];
    if (!copy || copy.settled || !copy.resolve) throw new Error(`Unknown or settled clipboard operation: ${index}`);
    copy.settled = true;
    if (success) copy.resolve();
    else copy.reject(new Error('clipboard denied'));
  },
};
globalThis.__asyncUI = harness;
globalThis.chrome = { runtime };
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
  writeText(text) {
    const copy = { text, settled: !harness.deferClipboard };
    copies.push(copy);
    if (!harness.deferClipboard) return Promise.resolve();
    return new Promise((resolve, reject) => { copy.resolve = resolve; copy.reject = reject; });
  },
} });
document.getElementById('text').addEventListener('click', () => { harness.pageClicks++; });
