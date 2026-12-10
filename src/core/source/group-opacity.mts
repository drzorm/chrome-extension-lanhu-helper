// Ancestor group opacity of the raw DDS layer tree. Some design exports carry
// 0.99 x 0.99 x 0.99 on nested groups instead of flattening it into the leaf
// paint; the product is installed for the synchronous tree build (Worker only,
// never serialized) and consumed by the style stage when the source style does
// not declare its own opacity. Artboards/pages are excluded because the design
// canvas itself is not a group; very light fills skip a near-1 product where
// 8-bit rounding could flip a channel with no visible change (97% retains them).
// Cycles are bounded by the visited depth.

interface RawGroupLayer {
  id?: unknown;
  parentID?: unknown;
  opacity?: unknown;
  isPage?: unknown;
  ddsType?: unknown;
  fills?: unknown;
}

const isArtboard = (layer: RawGroupLayer): boolean => layer.isPage === true || layer.ddsType === 'artboard-group';
const light = (fills: unknown): boolean => {
  const color = Array.isArray(fills)
    ? (fills[0] as { color?: { r?: unknown; g?: unknown; b?: unknown } } | null)?.color
    : null;
  return (
    !!color &&
    typeof color.r === 'number' &&
    color.r >= 200 &&
    typeof color.g === 'number' &&
    color.g >= 200 &&
    typeof color.b === 'number' &&
    color.b >= 200
  );
};

export const collectGroupOpacity = (imageData: unknown): ReadonlyMap<unknown, number> => {
  const result = new Map<unknown, number>();
  if (!imageData || typeof imageData !== 'object') return result;
  const info = (imageData as { info?: unknown }).info;
  if (!Array.isArray(info)) return result;
  const layers = info.filter((layer): layer is RawGroupLayer => Boolean(layer) && typeof layer === 'object');
  const byId = new Map<unknown, RawGroupLayer>();
  for (const layer of layers) if (typeof layer.id === 'string' && !byId.has(layer.id)) byId.set(layer.id, layer);
  for (const layer of layers) {
    if (typeof layer.id !== 'string') continue;
    let product = 1;
    let cursor = typeof layer.parentID === 'string' ? byId.get(layer.parentID) : undefined;
    for (let depth = 0; cursor && depth <= layers.length; depth += 1) {
      // A layer cannot be its own ancestor.
      if (cursor === layer) break;
      if (!isArtboard(cursor) && typeof cursor.opacity === 'number' && cursor.opacity > 0 && cursor.opacity < 100)
        product *= cursor.opacity / 100;
      cursor = typeof cursor.parentID === 'string' ? byId.get(cursor.parentID) : undefined;
    }
    // Very light fills are skipped only when the product is close to 1 (e.g. 97%),
    // where 8-bit rounding can flip a channel with no visible design change. A
    // stronger group opacity (50%) still dims them and must be published.
    if (product < 1 && !(product >= 0.9 && light(layer.fills))) result.set(layer.id, product);
  }
  return result;
};

let active: ReadonlyMap<unknown, number> | null = null;
export { active as activeGroupOpacity };

export const withGroupOpacity = <T,>(imageData: unknown, run: () => T): T => {
  const map = collectGroupOpacity(imageData);
  const previous = active;
  if (map.size) active = map;
  try {
    return run();
  } finally {
    active = previous;
  }
};
