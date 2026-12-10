// Validation belongs at the external Worker boundary, not inside rule readers.
// Valid inputs retain their object identities, property order and unknown JSON
// metadata. Direct Core calls still exercise the existing accessor/coercion rules.
function fail(path: string, expected: string): never {
  throw new TypeError(`${path}: ${expected}`);
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const plainPrototype = (prototype: object | null): boolean => {
  if (prototype === null || prototype === Object.prototype) return true;
  if (Object.getPrototypeOf(prototype) !== null) return false;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'constructor');
  return (
    typeof descriptor?.value === 'function' &&
    Function.prototype.toString.call(descriptor.value) === 'function Object() { [native code] }'
  );
};

// Iterative DFS distinguishes shared references from actual cycles. Descriptors
// avoid invoking a getter merely to decide whether the source is admissible.
const validateGraph = (root: unknown, path: string): void => {
  const active = new WeakSet<object>();
  const complete = new WeakSet<object>();
  const pending: { value: unknown; path: string; exit?: boolean }[] = [{ value: root, path }];
  while (pending.length) {
    const item = pending.pop();
    if (!item) break;
    const value = item.value;
    if (value === null || value === undefined || typeof value === 'string' || typeof value === 'boolean') continue;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail(item.path, 'number');
      continue;
    }
    if (typeof value !== 'object') fail(item.path, 'JSON data');
    if (item.exit) {
      active.delete(value);
      complete.add(value);
      continue;
    }
    if (active.has(value)) fail(item.path, 'cycle');
    if (complete.has(value)) continue;
    const array = Array.isArray(value);
    const prototype = Object.getPrototypeOf(value);
    // Objects returned by a host fetch can belong to another JS realm. Check
    // intrinsic prototype shape, not equality with this realm's Object.prototype.
    if (array ? prototype !== null && !Array.isArray(prototype) : !plainPrototype(prototype)) fail(item.path, 'object');
    const keys = Reflect.ownKeys(value);
    if (array && keys.length !== value.length + 1) fail(item.path, 'dense');
    active.add(value);
    pending.push({ ...item, exit: true });
    for (let index = keys.length - 1; index >= 0; index--) {
      const key = keys[index];
      if (typeof key !== 'string') fail(item.path, 'keys');
      if (array && key === 'length') continue;
      if (array && (!/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)) fail(item.path, 'index');
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor)) fail(`${item.path}[${JSON.stringify(key)}]`, 'data');
      if (array && descriptor.value === undefined) fail(`${item.path}[${key}]`, 'array element');
      pending.push({ value: descriptor.value, path: `${item.path}[${JSON.stringify(key)}]` });
    }
  }
};

/** Validate raw DDS/image/index containers without cloning or compiling facts.
 * Unknown JSON fields and existing mixed-index aliases are retained. Optional
 * undefined object properties are permitted for in-memory producer records;
 * accessors, functions, Symbols, BigInts, cycles and non-finite numbers are not.
 * Fact geometry/CSS/identity proof remains the responsibility of each rule.
 */
export const validateConversionSource = (data: unknown, imageData: unknown, layerDataIndex: unknown): void => {
  validateGraph(data, 'data');
  validateGraph(imageData, 'imageData');
  validateGraph(layerDataIndex, 'layerDataIndex');
  if (imageData != null && !record(imageData)) fail('imageData', 'object');
  if (layerDataIndex != null && !record(layerDataIndex)) fail('layerDataIndex', 'index');
  if (record(layerDataIndex)) {
    for (const key of ['textEffects', 'frameEffects']) {
      const effects = layerDataIndex[key];
      if (effects != null && !Array.isArray(effects)) fail(`layerDataIndex.${key}`, 'array');
    }
  }
  if (data == null) return;
  const pending = [{ value: data, path: 'data' }];
  const seen = new WeakSet<object>();
  while (pending.length) {
    const item = pending.pop();
    if (!item) break;
    if (!record(item.value)) fail(item.path, 'object');
    const node = item.value;
    if (seen.has(node)) continue;
    seen.add(node);
    for (const key of ['style', 'props', 'data', 'rowDims']) {
      if (node[key] !== undefined && !record(node[key])) fail(`${item.path}.${key}`, 'object');
    }
    if (record(node.props) && node.props.style !== undefined && !record(node.props.style))
      fail(`${item.path}.props.style`, 'object');
    if (node.children !== undefined) {
      if (!Array.isArray(node.children)) fail(`${item.path}.children`, 'array');
      for (let index = node.children.length - 1; index >= 0; index--)
        pending.push({ value: node.children[index], path: `${item.path}.children[${index}]` });
    }
  }
};
