import type { ImageDimensions, ImageLookupKeys } from '../assets/image-url.mts';
import { removeImageProcess } from '../assets/image-url.mts';

export interface ImageAsset extends ImageDimensions {
  image?: unknown;
  svg?: unknown;
}
export type AliasRank = 1 | 2;
export type RankedAsset =
  | { kind: 'unique'; rank: AliasRank; asset: ImageAsset }
  | { kind: 'ambiguous'; rank: AliasRank };
export interface AssetIndex {
  entries: Map<string, RankedAsset>;
  lookupKeys: ImageLookupKeys;
}
export type AssetMatch =
  | { kind: 'missing' }
  | { kind: 'unique'; key: string; rank: AliasRank; asset: ImageAsset }
  | { kind: 'ambiguous'; key: string; rank: AliasRank };
const indexes = new WeakSet<object>();
export const isAssetIndex = (value: unknown): value is AssetIndex =>
  value !== null && typeof value === 'object' && indexes.has(value);
export const createAssetIndex = (lookupKeys: ImageLookupKeys): AssetIndex => {
  const index: AssetIndex = { entries: new Map(), lookupKeys };
  indexes.add(index);
  return index;
};
const equalityKeys: readonly (keyof ImageAsset)[] = ['image', 'svg', 'width', 'height'];
const equivalent = (left: ImageAsset, right: ImageAsset): boolean =>
  equalityKeys.every((key) => left[key] === right[key]);

// Rank belongs to an alias claim, not to conversion/geometry/pixel evidence.
// Equal-rank conflicts are sticky until a stronger exact claim replaces them.
export const addImageAsset = (index: AssetIndex, key: unknown, asset: ImageAsset): void => {
  if (!asset?.image || typeof key !== 'string') return;
  const exact = new Set([key, removeImageProcess(key)]);
  for (const alias of index.lookupKeys(key)) {
    const rank: AliasRank = exact.has(alias) ? 2 : 1;
    const previous = index.entries.get(alias);
    if (!previous || rank > previous.rank) index.entries.set(alias, { kind: 'unique', rank, asset });
    else if (rank === previous.rank && (previous.kind === 'ambiguous' || !equivalent(previous.asset, asset))) {
      index.entries.set(alias, { kind: 'ambiguous', rank });
    }
  }
};
export const matchAssetKey = (index: AssetIndex, key: string): AssetMatch => {
  const entry = index.entries.get(key);
  return entry ? { ...entry, key } : { kind: 'missing' };
};
export const matchImageReference = (index: AssetIndex, value: unknown): AssetMatch => {
  for (const key of index.lookupKeys(value)) {
    const result = matchAssetKey(index, key);
    // An ambiguous stronger alias must not fall through to a filename guess.
    if (result.kind !== 'missing') return result;
  }
  return { kind: 'missing' };
};
