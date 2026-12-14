const test = require('node:test');
const assert = require('node:assert/strict');
const { createTreeState } = require('../helpers/test-module').treeStateModule();
const { createDesignTools } = require('../../src/extension/content/webmcp/queries.mts');
const { stringifyNodeForCopy } = require('../../src/core/output/json.mts');

function fixture(wrappers = 0, single = false) {
  const state = createTreeState();
  const node = (treeKey, type, children = []) => ({ treeKey, id: 'private-id', layerId: 'layer', type,
    children, style: {}, bounds: { width: 2 }, convertedFrom: { sourceImage: 'private-source' } });
  const label = { ...node('internal-label', 'text'), text: 'Sign In' };
  const image = { ...node('internal-image', 'image'), src: 'https://assets.test/img.png' };
  let children = single ? [label] : [node('group', 'block', [label, image]), node('other', 'text')];
  for (let i = 0; i < wrappers; i++) children = [node('wrapper-' + i, 'block', children)];
  const root = node('internal-root', 'page', children);
  state.replace([root], 'private-design');
  let active = true;
  const tools = createDesignTools(state, () => active, { pageMode: 'annotation', imageScale: 2, imageFormat: 'png' });
  const call = async (name, input = {}) => {
    const result = await tools.find(tool => tool.name === `lanhu_${name}`).execute(input);
    const output = JSON.parse(result.content[0].text);
    assert.equal(Boolean(result.isError), Boolean(output.error));
    return output;
  };
  return { state, root, tools, call, revoke: () => { active = false; } };
}

test('WebMCP smoke detects independent paging, filter, sibling and subtree errors without returning design data', async () => {
  const smoke = require('node:fs').readFileSync(require.resolve('../../scripts/validation/validation-webmcp-page.js'), 'utf8');
  const { tools, root, state } = fixture();
  const window = {};
  const location = { hostname: 'lanhuapp.com', hash: '#/item/project/detailDetach?image_id=a' };
  const run = async (fault, sampleTools = tools) => {
    const modelContext = {
      getTools: async () => sampleTools,
      async executeTool(tool, input) {
        const args = structuredClone(input);
        if (fault === 'outline') delete args.offset;
        if (fault === 'search') delete args.type;
        if (fault === 'scope' && args.query) delete args.nodeKey;
        if (fault === 'positive' && args.query) args.query = 'never matches';
        const response = await tool.execute(args);
        const output = JSON.parse(response.content[0].text);
        if (fault === 'context' && output.siblings) output.siblings = [];
        if (fault === 'export' && args.nodeKeys) output[0].style = { color: 'wrong' };
        response.content[0].text = JSON.stringify(output);
        return JSON.stringify(response);
      },
    };
    return require('node:vm').runInNewContext(smoke, { document: { modelContext }, location, window, top: window, crypto })();
  };
  assert.equal((await run()).ok, true, 'standalone subtree metadata is allowed');
  for (const depth of [16, 17, 101]) {
    const deep = fixture(depth);
    const report = await run(null, deep.tools);
    assert.equal(report.ok, true);
    assert.equal(report.skipped, undefined);
    assert.equal((await run('context', deep.tools)).checks.context, false);
    assert.equal((await run('scope', deep.tools)).checks.search, false);
  }
  const chain = await run(null, fixture(20, true).tools);
  assert.equal(chain.ok, true);
  assert.deepEqual([...chain.skipped], ['sibling-context', 'sibling-query-exclusion']);
  for (const fault of ['outline', 'search', 'positive', 'scope', 'context', 'export']) {
    const report = await run(fault);
    assert.equal(report.ok, false);
    assert.equal(report.checks[['positive', 'scope'].includes(fault) ? 'search' : fault], false);
    assert.doesNotMatch(JSON.stringify(report), /sign in|assets\.test|nodeKey/i);
  }
  root.children[1].text = 'Sign In';
  assert.equal((await run()).ok, true, 'equal text in a different branch is a valid match');
  delete root.children[1].text;
  delete root.children[0].children[0].text;
  assert.deepEqual([...(await run()).skipped], ['positive-query', 'sibling-query-exclusion']);
  state.describe('internal-label', 'Primary');
  assert.equal((await run('positive')).checks.search, false, 'use a note when no text exists');
});

test('WebMCP export follows public copy policy recursively, including live notes and ordered batches', async () => {
  const { state, root, call } = fixture();
  assert.deepEqual(await call('get_nodes', { target: 'selection' }), { error: 'NO_SELECTION' });
  state.selectedKey = 'internal-label';
  state.describe('internal-label', 'Primary');
  const info = await call('get_design_info');
  assert.equal(info.nodeCount, 5);
  assert.equal(info.imageScale, 2);
  assert.equal(info.selection.description, 'Primary');
  const copy = JSON.parse(stringifyNodeForCopy(root, { includeNodeIds: false, includeBounds: false, omitConvertedFrom: true }));
  assert.deepEqual(await call('get_nodes'), copy);
  const selected = await call('get_nodes', { target: 'selection' });
  assert.deepEqual(selected, copy.children[0].children[0]);
  assert.deepEqual(await call('get_nodes', { nodeKeys: [info.selection.nodeKey, info.root.nodeKey] }), [selected, copy]);
  assert.doesNotMatch(JSON.stringify([info, copy]), /private-|internal-|treeKey|convertedFrom|bounds|layerId/);
  assert.equal(root.id, 'private-id');
});

test('WebMCP subtree scope, depth, live search filters, pagination and context preserve tree order', async () => {
  const { state, call } = fixture();
  const first = await call('get_outline', { limit: 2 });
  assert.equal(first.nextOffset, 2);
  const group = first.items[1].nodeKey;
  const rest = await call('get_outline', { offset: first.nextOffset });
  assert.deepEqual(rest.items.map(item => item.type), ['text', 'image', 'text']);
  assert.equal(rest.nextOffset, null);
  assert.equal((await call('get_outline', { nodeKey: group, depth: 0 })).items.length, 1);
  state.describe('internal-label', 'Primary');
  const matches = await call('search_nodes', { query: 'primary', type: 'text', hasDescription: true, nodeKey: group });
  assert.equal(matches.items.length, 1);
  assert.equal(matches.items[0].nodeKey, rest.items[0].nodeKey);
  assert.equal((await call('search_nodes', { nodeKey: group, type: 'text', hasDescription: false })).items.length, 0);
  const context = await call('get_context', { nodeKey: matches.items[0].nodeKey, depth: 1 });
  assert.deepEqual(context.ancestors.map(item => item.nodeKey), [group]);
  assert.deepEqual(context.siblings.map(item => item.type), ['image']);
  assert.equal(state.selectedKey, '');
});

test('WebMCP rejects invalid arguments, foreign handles, obsolete trees and inactive sessions', async () => {
  const { state, call, revoke } = fixture();
  for (const input of [null, [], { limit: 0 }, { limit: 101 }, { depth: -1 }, { offset: 0.5 }, { includeNodeIds: true }]) {
    assert.equal((await call('get_outline', input)).error, 'INVALID_ARGUMENTS');
  }
  const key = (await call('get_design_info')).root.nodeKey;
  for (const input of [{ nodeKeys: [] }, { nodeKeys: [key, key] }, { target: 'root', nodeKeys: [key] }]) {
    assert.equal((await call('get_nodes', input)).error, 'INVALID_ARGUMENTS');
  }
  assert.equal((await call('get_nodes', { nodeKeys: [key, 'internal-label'] })).error, 'UNKNOWN_NODE');
  assert.equal((await fixture().call('get_context', { nodeKey: key })).error, 'UNKNOWN_NODE');
  state.replace([], 'next');
  assert.equal((await call('get_nodes')).error, 'INACTIVE');
  revoke();
  assert.equal((await call('get_design_info')).error, 'INACTIVE');
});
