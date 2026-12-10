import type { AssetIndex } from '../source/asset-index.mts';
import { matchAssetKey } from '../source/asset-index.mts';
import { resolveImageReference } from './image-references.mts';
import type { ImageLookupKeys } from './image-url.mts';
import { normalizeImageFormat, normalizeImageScale } from './image-url.mts';

interface UsageNode {
  type?: unknown;
  src?: unknown;
  style?: { background?: unknown; backgroundImage?: unknown };
  children?: UsageNode[];
}

// Count rendered remote references, not all raw layers or URLs retained as metadata.
export const countImageRewrites = (
  tree: UsageNode | (UsageNode | null | undefined)[] | null | undefined,
  index: AssetIndex,
  lookupKeys: ImageLookupKeys,
  options: { imageScale?: unknown; imageFormat?: unknown } = {}
) => {
  const scale = normalizeImageScale(options.imageScale);
  const format = normalizeImageFormat(options.imageFormat);
  const stats = { total: 0, rewritten: 0 };
  const count = (url: unknown) => {
    if (typeof url !== 'string' || !/^(?:https?:)?\/\//i.test(url)) return;
    stats.total += 1;
    if (
      url.includes('x-oss-process=image/resize,') &&
      resolveImageReference(url, index, scale, format) === url &&
      lookupKeys(url).some((key) => {
        const match = matchAssetKey(index, key);
        return (
          match.kind === 'unique' &&
          match.asset.image &&
          Number.isFinite(Number(match.asset.width)) &&
          Number.isFinite(Number(match.asset.height))
        );
      })
    )
      stats.rewritten += 1;
  };
  const walk = (node: UsageNode): void => {
    if (node.type === 'image') count(node.src);
    for (const key of ['background', 'backgroundImage'] as const) {
      const value = node.style?.[key];
      if (typeof value === 'string') {
        for (const match of value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)) count(match[2]);
      }
    }
    for (const child of node.children || []) walk(child);
  };
  for (const node of Array.isArray(tree) ? tree : [tree]) if (node) walk(node);
  return stats;
};
