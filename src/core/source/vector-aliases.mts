import type { VectorAliasIndex } from './vector-index.mts';

export const VECTOR_CONFLICTS = Symbol.for('lanhuVectorConflicts');

// Equivalent URL claims collapse to one alias, but each layout box needs the bitmap verdict.
export const CENTERED_BOXES = Symbol('centeredBoxes');
export type CenteredBoxes = Map<string, `box:${string}`[]>;

type VectorAliasSlots = VectorAliasIndex;
type Conflicts = Map<string, unknown[]>;

// Keep the alias slots shared with non-resource facts: the runtime index is one
// mixed wire object by decision (its serialized bytes stay stable); only the reading
// side separates facts from aliases. Only caller-supplied paint equivalence can
// accept competing claims; null retains the failed claim.
export const claimVectorAliases = <Layer,>(
  index: VectorAliasSlots,
  conflicts: Conflicts,
  keys: Iterable<string>,
  layer: Layer,
  sameVector: (previous: unknown, layer: Layer) => boolean
): void => {
  for (const key of new Set(keys)) {
    if (!Object.hasOwn(index, key)) index[key] = layer;
    else if (index[key] !== layer && !sameVector(index[key], layer)) {
      const list = conflicts.get(key) || [];
      if (!list.length) list.push(index[key]);
      list.push(layer);
      conflicts.set(key, list);
      index[key] = null;
    }
  }
};

// An own null or undefined slot is authoritative; don't fall back to a weaker key.
export const findVectorAlias = (index: VectorAliasSlots, keys: Iterable<string>): unknown => {
  for (const key of keys) {
    if (Object.hasOwn(index, key)) return index[key];
  }
  return null;
};

export const publishVerifiedVectorAliases = (
  index: VectorAliasSlots,
  layer: unknown,
  candidate: unknown,
  keys: Iterable<string>
): void => {
  for (const key of new Set(keys)) {
    if (index[key] === layer || index[key] === null) index[key] = candidate;
  }
};
