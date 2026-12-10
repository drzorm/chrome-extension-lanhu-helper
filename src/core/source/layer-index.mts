// A structural view of raw records: unknown source fields and original object
// identity are retained, not projected into a lossy normalized layer model.
export interface RawLayer {
  id?: unknown;
  parentID?: unknown;
  layers?: unknown;
}
export interface RawLayerDocument {
  info?: unknown;
}
export interface RawLayerIndex {
  nodes: RawLayer[];
  childrenByParent: Map<unknown, RawLayer[]>;
  idCounts: Map<unknown, number>;
  layersById: Map<unknown, RawLayer | null>;
}
export type LayerIdentityMatch =
  | { kind: 'missing' }
  | { kind: 'unique'; layer: RawLayer }
  | { kind: 'ambiguous'; count: number };

const rawLayer = (value: unknown): value is RawLayer => value !== null && typeof value === 'object';

// No URL aliases, paint features, geometry heuristics or validation state live
// here. Falsy identities keep their existing non-addressable semantics.
export const indexRawLayers = (data: RawLayerDocument | null | undefined): RawLayerIndex => {
  const nodes: RawLayer[] = [];
  const seen = new Set<RawLayer>();
  const collect = (node: unknown): void => {
    if (!rawLayer(node) || seen.has(node)) return;
    seen.add(node);
    nodes.push(node);
    if (Array.isArray(node.layers)) node.layers.forEach(collect);
  };
  if (Array.isArray(data?.info)) data.info.forEach(collect);
  const childrenByParent = new Map<unknown, RawLayer[]>();
  const idCounts = new Map<unknown, number>();
  const layersById = new Map<unknown, RawLayer | null>();
  for (const node of nodes) if (node.id) idCounts.set(node.id, (idCounts.get(node.id) || 0) + 1);
  for (const node of nodes) {
    if (!node.id) continue;
    layersById.set(node.id, layersById.has(node.id) ? null : node);
  }
  for (const node of nodes) {
    if (!node.parentID) continue;
    // Keep the has → set/get sequence and its repeated parentID reads;
    // a changing getter must observe the same calls, not a cached value.
    if (!childrenByParent.has(node.parentID)) childrenByParent.set(node.parentID, []);
    // biome-ignore lint/style/noNonNullAssertion: preserve the get().push native failure
    childrenByParent.get(node.parentID)!.push(node);
  }
  return { nodes, childrenByParent, idCounts, layersById };
};

// Runtime-only query: this index is not a Chrome message or persistence snapshot.
export const matchLayerIdentity = (index: RawLayerIndex, id: unknown): LayerIdentityMatch => {
  const layer = index.layersById.get(id);
  if (layer === undefined) return { kind: 'missing' };
  if (layer === null) return { kind: 'ambiguous', count: index.idCounts.get(id) ?? 0 };
  return { kind: 'unique', layer };
};
