const thisItem = /^this\.item\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)$/;
const item = /^item\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)$/;
const plainBindingObject = (value: unknown): value is object =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Some source-evidence guards intentionally check the original, untrimmed
// this.item form only. Do not replace them with the broader binding resolver.
export const isThisItemBinding = (value: string): boolean => thisItem.test(value);
export const readLoopArray = (node: { loop?: unknown; loopData?: unknown } | null | undefined): unknown[] => {
  const array = node?.loop || node?.loopData;
  return Array.isArray(array) ? array : [];
};
const ownLoopValue = (loopItem: unknown, path: string): unknown => {
  let value = loopItem;
  for (const key of path.split('.')) {
    if (
      ['__proto__', 'prototype', 'constructor'].includes(key) ||
      !plainBindingObject(value) ||
      !Object.hasOwn(value, key)
    )
      return undefined;
    value = Reflect.get(value, key);
  }
  return value;
};

// Only the existing strict literal dialect is recognized. Unknown conditions
// keep their true fallback, not arbitrary JS evaluation or coercion.
export const loopConditionMatches = (condition: unknown, loopItem: unknown): boolean => {
  if (typeof condition !== 'string' || !plainBindingObject(loopItem)) return true;
  const match =
    /^((?:this\.)?item\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)\s*(===|!==)\s*("(?:[^"\\]|\\.)*"|'[^'\\]*'|-?\d+(?:\.\d+)?|true|false|null)$/.exec(
      condition.trim()
    );
  if (!match) return true;
  const binding = thisItem.exec(match[1]) || item.exec(match[1]);
  if (!binding) return true;
  const literal = match[3];
  let expected: unknown;
  try {
    expected = literal.startsWith("'") ? literal.slice(1, -1) : JSON.parse(literal);
  } catch {
    return true;
  }
  const equal = ownLoopValue(loopItem, binding[1]) === expected;
  return match[2] === '===' ? equal : !equal;
};
export const resolveLoopBinding = (value: unknown, loopItem: unknown): unknown => {
  if (typeof value !== 'string' || !plainBindingObject(loopItem)) return value;
  const trimmed = value.trim();
  const match = thisItem.exec(trimmed) || item.exec(trimmed);
  return match ? (ownLoopValue(loopItem, match[1]) ?? value) : value;
};
export const resolveNestedBindings = (value: unknown, loopItem: unknown): unknown => {
  if (Array.isArray(value)) return value.map((entry: unknown) => resolveNestedBindings(entry, loopItem));
  if (plainBindingObject(value)) {
    // This is a recursive template property bag, not a source/node model.
    // Retain Object.entries ordering and ordinary-object semantics.
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) next[key] = resolveNestedBindings(entry, loopItem);
    return next;
  }
  return resolveLoopBinding(value, loopItem);
};
