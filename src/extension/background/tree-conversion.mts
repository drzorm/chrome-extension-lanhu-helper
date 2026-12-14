import type { ConvertedNode } from '../../core/conversion/converted-node.mts';
import type { ParseOptions } from '../../core/conversion/ir.mts';
import type { DdsNode } from '../../core/source/adapters/dds-conversion.mts';
import { withGroupOpacity } from '../../core/source/group-opacity.mts';
import { validateConversionSource } from '../../core/source/validate-conversion-source.mts';
import type { VectorIndex } from '../../core/source/vector-index.mts';
import { buildTreeData, getImageRewriteStats, normalizeImageData } from '../design-conversion.mts';

export interface TreeConversionRequest {
  type: 'CONVERT_TREE';
  annotationImageId?: unknown;
  requestId: number;
  imageScale: number;
  imageFormat: string;
}
// The guard validates this unvalidated view at the boundary; the interface above
// only names the accepted message after the guard succeeds.
export type TreeConversionRequestView = { [Key in keyof TreeConversionRequest]?: unknown };
// The Worker owns the in-memory relay snapshot; only the response crosses
// chrome messaging. `data` stays the raw source reference, never a copy.
// This type view does not itself prove validity. The handler checks the source
// graph and containers before conversion; it never clones or projects them.
export interface TreeConversionSnapshot {
  data: DdsNode | null | undefined;
  // Raw JSON image payload, not a runtime AssetIndex; normalization stays at the
  // existing image reader boundary.
  imageData: unknown;
  layerDataIndex: VectorIndex | null | undefined;
  url: string;
  schemaVersion?: string;
}
export type ImageRewriteCount = { total: number; rewritten: number };
export type TreeConversionResponse =
  | {
      status: 'ok';
      requestId: number;
      designKey: string;
      schemaVersion?: string;
      tree: ConvertedNode[];
      imageStatsByKey: Record<string, ImageRewriteCount>;
    }
  | { status: 'empty' | 'error'; requestId: number | null; error?: { name: string; message: string } };

export const isTreeConversionRequest = (value: unknown): value is TreeConversionRequest => {
  if (!value || typeof value !== 'object') return false;
  // This is an unvalidated property view. Only the checks below establish the
  // request contract; do not cache reads or coerce strings to accepted numbers.
  const request = value as TreeConversionRequestView;
  return (
    request.type === 'CONVERT_TREE' &&
    typeof request.requestId === 'number' &&
    Number.isSafeInteger(request.requestId) &&
    request.requestId >= 0 &&
    typeof request.imageScale === 'number' &&
    [1, 2, 3].includes(request.imageScale) &&
    typeof request.imageFormat === 'string' &&
    ['png', 'jpg', 'webp', 'svg'].includes(request.imageFormat)
  );
};

type CachedConversion = {
  designKey: string;
  tree: ConvertedNode[];
  imageStatsByKey: Record<string, ImageRewriteCount>;
};
type SnapshotCache = { d: unknown; i: unknown; u: unknown; e: Record<string, CachedConversion> };

// Select the source by sender tab, never by a caller-supplied tab ID or index.
// Keep this synchronous after relay.ready: one conversion sees one snapshot.
export const createTreeConversionHandler = (
  getSnapshot: (tabId: unknown, annotationImageId?: unknown) => TreeConversionSnapshot | null
) => {
  // Matching frames in one tab carry the same source. Reuse the converted tree
  // across frames; a request without frame identity always validates.
  const cache = new WeakMap<object, SnapshotCache>();
  return (
    message: unknown,
    sender: { tab?: { id?: unknown }; frameId?: unknown } | null | undefined
  ): TreeConversionResponse => {
    if (!isTreeConversionRequest(message)) return { status: 'error', requestId: null };
    const { requestId, imageScale, imageFormat } = message;
    const snapshot = getSnapshot(sender?.tab?.id, message.annotationImageId);
    if (!snapshot) return { status: 'empty', requestId };
    try {
      // Validate the external wire without a JSON round-trip or a projection.
      // Invalid source graphs become the existing correlated conversion error;
      // valid snapshots keep their identities, key order and unknown metadata.
      const { data, imageData: rawImageData, layerDataIndex, url, schemaVersion } = snapshot;
      // Version evidence may arrive after a conversion with identical data and URL.
      const version = schemaVersion ? { schemaVersion } : {};
      const frameId = sender?.frameId != null;
      const cacheKey = data && typeof data === 'object' ? (data as object) : null;
      const settingsKey = imageScale + imageFormat;
      const cached = cacheKey && frameId ? cache.get(cacheKey) : undefined;
      const sameSnapshot = cached && cached.d === rawImageData && cached.i === layerDataIndex && cached.u === url;
      if (sameSnapshot && cached.e[settingsKey])
        return { status: 'ok', requestId, ...version, ...cached.e[settingsKey] };
      sameSnapshot || validateConversionSource(data, rawImageData, layerDataIndex);
      const imageData = rawImageData != null ? normalizeImageData(rawImageData) : {};
      const tree = withGroupOpacity(rawImageData, () =>
        buildTreeData(data, imageData, {
          imageScale,
          imageFormat,
          layerDataIndex: (layerDataIndex || null) as ParseOptions['layerDataIndex'],
        })
      );
      // Own-node counts let Content update warnings after local deletions without
      // sending the edited tree back or importing image mappings / converters.
      const imageStatsByKey: Record<string, ImageRewriteCount> = Object.create(null);
      const visit = (nodes: ConvertedNode[]): void => {
        for (const node of nodes) {
          // Only image nodes and URL backgrounds can contribute references;
          // skip the overwhelmingly common text/layout nodes.
          if (node.type === 'image' || node.style?.background || node.style?.backgroundImage) {
            const stats = getImageRewriteStats({ ...node, children: [] }, imageData, { imageScale, imageFormat });
            if (stats.total) imageStatsByKey[node.treeKey] = stats;
          }
          visit(node.children || []);
        }
      };
      visit(tree);
      const core: CachedConversion = {
        designKey: JSON.stringify([url, data?.layerId || data?.id || '']),
        tree,
        imageStatsByKey,
      };
      if (cacheKey && frameId) {
        const entry = sameSnapshot ? cached : { d: rawImageData, i: layerDataIndex, u: url, e: {} };
        if (!sameSnapshot) cache.set(cacheKey, entry);
        entry.e[settingsKey] = core;
        const keys = Object.keys(entry.e);
        if (keys.length > 3) delete entry.e[keys[0]];
      }
      return { status: 'ok', requestId, ...version, ...core };
    } catch (error) {
      console.error('[蓝湖助手] 转换失败:', error);
      return {
        status: 'error',
        requestId,
        error: {
          name: error instanceof Error ? error.name : 'Error',
          message: String(error instanceof Error ? error.message : error),
        },
      };
    }
  };
};
