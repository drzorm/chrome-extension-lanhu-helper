const test = require('node:test');
const assert = require('node:assert/strict');

const { createSchemaSource, isSchemaResourceUrl } = require('../../src/extension/background/schema-source.mts');

const schemaUrl = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/dds_backend/prod/pipeline/schema_a/schema.json';

test('accepts only the HTTPS schema resource host and path', () => {
  assert.equal(isSchemaResourceUrl(schemaUrl), true);
  assert.equal(isSchemaResourceUrl(schemaUrl.replace('https:', 'http:')), false);
  assert.equal(isSchemaResourceUrl('https://example.com/a/schema.json'), false);
  assert.equal(isSchemaResourceUrl('https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/a/other.json'), false);
  assert.equal(isSchemaResourceUrl('not a url'), false);
});

test('resolves the version revision with the browser session and validates the resource', async () => {
  const calls = [];
  const source = createSchemaSource(async (url, init) => {
    calls.push({ url, init });
    return { ok: true, json: async () => ({ code: '00000', data: { data_resource_url: schemaUrl } }) };
  });
  assert.equal(await source.resolveSchemaUrl('2b68 80df'), schemaUrl);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://dds.lanhuapp.com/api/dds/image/store_schema_revise?version_id=2b68%2080df');
  assert.equal(calls[0].init.credentials, 'include');
  assert.equal(calls[0].init.signal.aborted, false);
});

test('missing revision, rejected session and unexpected resources resolve to null', async () => {
  const responses = [
    { ok: false, json: async () => ({}) },
    { ok: true, json: async () => ({ code: '10011', data: null }) },
    { ok: true, json: async () => ({ data: { data_resource_url: 'https://example.com/schema.json' } }) },
    { ok: true, json: async () => null }
  ];
  for (const response of responses) {
    const source = createSchemaSource(async () => response);
    assert.equal(await source.resolveSchemaUrl('v1'), null);
  }
  const failing = createSchemaSource(async () => { throw new Error('offline'); });
  assert.equal(await failing.resolveSchemaUrl('v1'), null);
});

test('aborts a stalled revision lookup at its own timeout', async () => {
  let signal;
  const source = createSchemaSource((url, init) => {
    signal = init.signal;
    return new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  }, 10);
  assert.equal(await source.resolveSchemaUrl('v1'), null);
  assert.equal(signal.aborted, true);
});