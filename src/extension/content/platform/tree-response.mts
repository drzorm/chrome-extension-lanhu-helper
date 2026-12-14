import type { TreeConversionResponse } from '../../background/tree-conversion.mts';

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const owns = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  keys.every((key) => Object.hasOwn(value, key));
const optional = (value: Record<string, unknown>, key: string, check: (field: unknown) => boolean): boolean =>
  Object.hasOwn(value, key) ? check(value[key]) : !(key in value);

// Chrome delivers JSON data, not live source objects. Reject accessors/exotic
// values/cycles without invoking getters or normalizing/projecting any fields.
// Iterative traversal avoids adding a call-stack limit to large valid messages.
const jsonData = (root: unknown): boolean => {
  const active = new Set<object>();
  const complete = new Set<object>();
  const pending: { value: unknown; exit?: boolean }[] = [{ value: root }];
  while (pending.length) {
    const item = pending.pop();
    if (!item) break;
    const value = item.value;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') continue;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return false;
      continue;
    }
    if (typeof value !== 'object') return false;
    if (item.exit) {
      active.delete(value);
      complete.add(value);
      continue;
    }
    if (active.has(value)) return false;
    if (complete.has(value)) continue;
    if (!record(value) && (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)) return false;
    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => typeof key !== 'string')) return false;
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Array.isArray(value) && Object.keys(descriptors).length !== value.length + 1) return false;
    active.add(value);
    pending.push({ value, exit: true });
    for (const key of keys) {
      if (typeof key !== 'string') return false;
      const descriptor = descriptors[key];
      if (!descriptor || !('value' in descriptor)) return false;
      if (Array.isArray(value) && key === 'length') continue;
      if (!descriptor.enumerable) return false;
      if (Array.isArray(value) && (!/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)) return false;
      pending.push({ value: descriptor.value });
    }
  }
  return true;
};

// This is a message-boundary validator, deliberately separate from source
// adapters and rule proofs. Valid payloads pass by reference with unknown JSON
// metadata intact. Invalid payloads must never reach editable state/rendering.
export const isTreeConversionResponse = (value: unknown): value is TreeConversionResponse => {
  try {
    if (!jsonData(value) || !record(value) || !owns(value, ['status', 'requestId'])) return false;
    if (value.requestId !== null && !count(value.requestId)) return false;
    if (value.status === 'empty' || value.status === 'error') {
      return optional(
        value,
        'error',
        (error) =>
          record(error) &&
          owns(error, ['name', 'message']) &&
          typeof error.name === 'string' &&
          typeof error.message === 'string'
      );
    }
    if (
      value.status !== 'ok' ||
      !count(value.requestId) ||
      !owns(value, ['designKey', 'tree', 'imageStatsByKey']) ||
      typeof value.designKey !== 'string' ||
      !optional(value, 'schemaVersion', (version) => typeof version === 'string' && version.length > 0)
    )
      return false;
    if (!Array.isArray(value.tree) || !record(value.imageStatsByKey)) return false;
    const keys = new Set<string>();
    const pending: unknown[] = [...value.tree];
    while (pending.length) {
      const node = pending.pop();
      if (
        !record(node) ||
        !owns(node, ['treeKey', 'id', 'type', 'style', 'children']) ||
        typeof node.treeKey !== 'string' ||
        !node.treeKey ||
        keys.has(node.treeKey) ||
        typeof node.id !== 'string' ||
        typeof node.type !== 'string' ||
        !['page', 'block', 'text', 'image'].includes(node.type) ||
        !record(node.style) ||
        !Array.isArray(node.children)
      )
        return false;
      keys.add(node.treeKey);
      if (
        !optional(node, 'layerId', (field) => typeof field === 'string') ||
        !optional(node, 'description', (field) => typeof field === 'string') ||
        !optional(node, 'loopItemCount', count) ||
        !optional(node, 'loopTemplate', (field) => field === true) ||
        !optional(node, 'textFormat', (field) => field === 'html') ||
        !optional(
          node,
          'bounds',
          (box) =>
            record(box) &&
            owns(box, ['left', 'top', 'width', 'height']) &&
            ['left', 'top', 'width', 'height'].every((key) => typeof box[key] === 'number')
        ) ||
        !optional(
          node,
          'convertedFrom',
          (proof) =>
            record(proof) && optional(proof, 'sourceStyle', record) && optional(proof, 'rasterizedText', Array.isArray)
        )
      )
        return false;
      // Avoid spread argument limits on wide trees.
      for (const child of node.children) pending.push(child);
    }
    for (const [key, stats] of Object.entries(value.imageStatsByKey)) {
      if (
        !keys.has(key) ||
        !record(stats) ||
        !owns(stats, ['total', 'rewritten']) ||
        !count(stats.total) ||
        !count(stats.rewritten) ||
        stats.rewritten > stats.total
      )
        return false;
    }
    return true;
  } catch {
    // Malformed live test doubles/proxies must fail closed just like bad JSON.
    return false;
  }
};
