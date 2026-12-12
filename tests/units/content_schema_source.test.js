const test = require('node:test');
const assert = require('node:assert/strict');

const { requestSchemaSource } = require('../../src/extension/content/platform/schema-source.mts');

test('reports the design version, or lets the worker infer it on a detail page', () => {
  const sent = [];
  let lastErrorReads = 0;
  const host = { runtime: {
    sendMessage(message, listener) {
      sent.push({ message, listener });
      listener({ status: 'pending' });
    },
    get lastError() { lastErrorReads += 1; return undefined; }
  } };
  requestSchemaSource(host, 'v1');
  requestSchemaSource(host);
  assert.deepEqual(sent.map(entry => entry.message), [
    { type: 'ENSURE_SCHEMA', versionId: 'v1' },
    { type: 'ENSURE_SCHEMA', versionId: '' },
  ]);
  assert.equal(typeof sent[0].listener, 'function');
  assert.equal(lastErrorReads, 2);
});

test('an invalidated runtime stays silent', () => {
  const host = { runtime: { sendMessage() { throw new Error('Extension context invalidated'); } } };
  assert.doesNotThrow(() => requestSchemaSource(host));
});