// Chrome DevTools MCP evaluate_script, format="function", top-level page only.
// Keep design data in the page. This checks public tools, not clipboard provenance.
(async function () {
  const mode = location.hostname === 'dds.lanhuapp.com' ? 'dds' : 'annotation';
  if (window !== top || (mode === 'annotation' && (location.hostname !== 'lanhuapp.com' ||
      !location.hash.startsWith('#/item/project/detailDetach?')))) return { ok: false, reason: 'wrong-page' };
  const context = document.modelContext;
  if (!context?.getTools || !context.executeTool) return { ok: false, reason: 'unsupported' };
  let stage = 'discovery';
  try {
    const tools = await context.getTools();
    const names = ['lanhu_get_design_info', 'lanhu_get_outline', 'lanhu_search_nodes', 'lanhu_get_context', 'lanhu_get_nodes'];
    const missing = names.filter(name => !tools.some(tool => tool.name === name));
    if (missing.length) return { ok: false, reason: 'missing-tools', missing };
    const internal = new Set(['id', 'layerId', 'treeKey', 'bounds', 'convertedFrom', 'className', 'prompt']);
    let leaked = false;
    async function call(name, input = {}) {
      stage = name;
      const reply = JSON.parse(await context.executeTool(tools.find(tool => tool.name === name), input));
      if (reply.isError) throw new Error();
      return JSON.parse(reply.content[0].text, (key, value) => {
        if (internal.has(key)) leaked = true;
        return value;
      });
    }
    const info = await call('lanhu_get_design_info');
    const root = await call('lanhu_get_nodes', { target: 'root' });
    const ordered = [];
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      ordered.push(node);
      const children = node.children ?? [];
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }

    // Before the first branch all ancestors have one child, so its preorder
    // offset equals its depth. Unfiltered search is not capped by outline depth.
    const index = Math.max(0, ordered.findIndex(node => node.children?.length > 1));
    const topLevel = await call('lanhu_get_outline', { depth: 0, limit: 1 });
    const parent = index === 0 ? topLevel.items[0] :
      (await call('lanhu_search_nodes', { offset: index, limit: 1 })).items[0];
    const scope = { nodeKey: parent.nodeKey, depth: 1 };
    const children = ordered[index].children ?? [];
    const overview = await call('lanhu_get_outline', { ...scope, limit: 3 });
    const sample = overview.items[1] ?? parent;
    const expected = children[0] ?? root;
    const nodeKey = sample.nodeKey;
    const first = await call('lanhu_get_outline', { ...scope, limit: 1 });
    const next = await call('lanhu_get_outline', { ...scope, limit: 2, offset: first.nextOffset ?? 1 });
    const textOf = node => ['string', 'number', 'boolean'].includes(typeof node.text) ? String(node.text) : '';
    const matches = (summary, node) => summary.type === node.type &&
      summary.childCount === (node.children?.length ?? 0) && summary.text === textOf(node).slice(0, 160) &&
      summary.description === node.description?.slice(0, 160);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    // Positive lookup from the parent, plus independent negative controls for both filters.
    const search = await call('lanhu_search_nodes', { nodeKey: parent.nodeKey, type: expected.type, limit: 2 });
    const wrongType = await call('lanhu_search_nodes', { nodeKey, type: expected.type === 'text' ? 'image' : 'text', limit: 1 });
    const absent = await call('lanhu_search_nodes', { query: crypto.randomUUID(), limit: 1 });
    // Use the exported preorder as the oracle, not a node returned by search.
    const source = ordered.find(node => textOf(node).trim()) ?? ordered.find(node => node.description?.trim());
    const query = source && (textOf(source).trim() || source.description.trim()).slice(0, 48).toLowerCase();
    let positive = true;
    if (query) {
      const expectedHit = ordered.find(node => node.type === source.type &&
        (textOf(node).toLowerCase().includes(query) || node.description?.toLowerCase().includes(query)));
      const hit = await call('lanhu_search_nodes', { query, type: source.type, limit: 1 });
      positive = hit.items.length === 1 && matches(hit.items[0], expectedHit);
      // The second child starts after the first subtree. Search the other branch:
      // identical strings may recur there, but the original node must never recur.
      if (positive && children.length > 1) {
        const other = ordered.indexOf(expectedHit) < ordered.indexOf(children[1]) ? 2 : 1;
        const scoped = await call('lanhu_search_nodes', {
          query, type: source.type, nodeKey: overview.items[other].nodeKey, limit: 1,
        });
        positive = scoped.items.every(item => item.nodeKey !== hit.items[0].nodeKey);
      }
    }
    // Also cover textless trees and chains: an unfiltered scoped search starts at its own root.
    const branch = overview.items[2] ?? sample;
    const scoped = await call('lanhu_search_nodes', { nodeKey: branch.nodeKey, limit: 1 });
    const relatives = await call('lanhu_get_context', { nodeKey, depth: 1, limit: 1 });
    const batch = await call('lanhu_get_nodes', { nodeKeys: [nodeKey] });
    // A separately exported subtree can acquire the root-only download instruction.
    const instructions = root._meta?.instructions;
    const withHint = instructions && { ...expected, _meta: { ...expected._meta, instructions } };
    stage = 'consistency';
    const count = ordered.length;
    const checks = {
      design: info.status === 'ready' && info.pageMode === mode && info.nodeCount === count,
      outline: Boolean(nodeKey) && topLevel.items[0].nodeKey === info.root.nodeKey &&
        matches(topLevel.items[0], root) && parent.depth === index && matches(parent, ordered[index]) &&
        matches(overview.items[0], ordered[index]) &&
        overview.items.length === Math.min(3, children.length + 1) && overview.items[0].nodeKey === parent.nodeKey &&
        first.items.length === 1 && first.nextOffset === (children.length ? 1 : null) &&
        next.nextOffset === (children.length > 2 ? 3 : null) && same([...first.items, ...next.items], overview.items) &&
        new Set(overview.items.map(item => item.nodeKey)).size === overview.items.length &&
        next.items.every((item, i) => item.parentKey === parent.nodeKey && matches(item, children[i])),
      search: positive && scoped.items.length === 1 && scoped.items[0].nodeKey === branch.nodeKey &&
        search.items.some(item => item.nodeKey === nodeKey && matches(item, expected)) &&
        search.items.every(item => item.type === expected.type) &&
        wrongType.items.every(item => item.nodeKey !== nodeKey && item.type !== expected.type) && absent.items.length === 0,
      context: relatives.node.nodeKey === nodeKey && matches(relatives.node, expected) &&
        same(relatives.ancestors.map(item => item.nodeKey), children.length ? [parent.nodeKey] : []) &&
        same(relatives.siblings.map(item => item.nodeKey), overview.items.slice(2).map(item => item.nodeKey)) &&
        relatives.siblings.every(item => item.parentKey === parent.nodeKey && matches(item, children[1])) &&
        relatives.nextOffset === (children.length > 2 ? 1 : null),
      export: matches(info.root, root) && batch.length === 1 &&
        (same(batch[0], expected) || Boolean(withHint && same(batch[0], withHint))) && !leaked,
    };
    const skipped = [];
    if (!children.length) skipped.push('child-pagination', 'ancestor-context', 'subtree-export');
    if (children.length < 2) skipped.push('sibling-context');
    if (!query) skipped.push('positive-query');
    if (!query || children.length < 2) skipped.push('sibling-query-exclusion');
    return { ok: Object.values(checks).every(Boolean), mode, nodeCount: count, checks, ...(skipped.length ? { skipped } : {}) };
  } catch {
    return { ok: false, reason: 'invalid-response', stage };
  }
})
