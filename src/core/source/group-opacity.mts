// Ancestor group opacity of the raw DDS layer tree. Some design exports carry
// 0.99 x 0.99 x 0.99 on nested groups instead of flattening it into the leaf
// paint; the product is installed for the synchronous tree build (Worker only,
// never serialized) and consumed by the style stage when the source style does
// not declare its own opacity. Artboards/pages are excluded because the design
// canvas itself is not a group; very light fills skip a near-1 product where
// 8-bit rounding could flip a channel with no visible change (97% retains them).
// Cycles are bounded by the visited depth.

interface RawColor {
  r?: unknown;
  g?: unknown;
  b?: unknown;
  red?: unknown;
  green?: unknown;
  blue?: unknown;
}
interface RawGroupLayer {
  id?: unknown;
  parentID?: unknown;
  opacity?: unknown;
  blendOptions?: { opacity?: { value?: unknown; units?: unknown } | null } | null;
  isPage?: unknown;
  ddsType?: unknown;
  type?: unknown;
  fills?: unknown;
  fill?: { color?: RawColor | null } | null;
  layers?: unknown;
  font?: { content?: unknown };
  textInfo?: { text?: unknown } | null;
}

const isArtboard = (layer: RawGroupLayer): boolean => layer.isPage === true || layer.ddsType === 'artboard-group';
const lightColor = (color: unknown): boolean => {
  if (!color || typeof color !== 'object') return false;
  const value = color as RawColor;
  const r = typeof value.r === 'number' ? value.r : value.red;
  const g = typeof value.g === 'number' ? value.g : value.green;
  const b = typeof value.b === 'number' ? value.b : value.blue;
  return typeof r === 'number' && r >= 200 && typeof g === 'number' && g >= 200 && typeof b === 'number' && b >= 200;
};
const light = (layer: RawGroupLayer): boolean => {
  const fillColor = Array.isArray(layer.fills)
    ? (layer.fills[0] as { color?: unknown } | null | undefined)?.color
    : undefined;
  return lightColor(fillColor) || lightColor(layer.fill?.color);
};
const readGroupOpacity = (layer: RawGroupLayer): number => {
  if (typeof layer.opacity === 'number' && Number.isFinite(layer.opacity)) return layer.opacity;
  const blend = layer.blendOptions;
  if (!blend || typeof blend !== 'object' || Array.isArray(blend)) return 100;
  const opacity = blend.opacity;
  if (!opacity || typeof opacity !== 'object' || Array.isArray(opacity)) return 100;
  const { value, units } = opacity;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 100;
  if (units !== undefined && units !== 'percentUnit') return 100;
  return value;
};
const groupFactor = (layer: RawGroupLayer): number => {
  if (isArtboard(layer)) return 1;
  const value = readGroupOpacity(layer);
  return value > 0 && value < 100 ? value / 100 : 1;
};
const layerKey = (id: unknown): string | null => {
  if (typeof id === 'string' && id) return id;
  if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  return null;
};
const textContent = (layer: RawGroupLayer): string => {
  if (layer.type === 'text' && typeof layer.font?.content === 'string') return layer.font.content;
  if (layer.type === 'textLayer' && typeof layer.textInfo?.text === 'string') return layer.textInfo.text;
  return '';
};

const collectFacts = (
  imageData: unknown
): {
  opacity: Map<unknown, number>;
  text: Map<string, number>;
} => {
  const opacity = new Map<unknown, number>();
  const textProducts = new Map<string, number | null>();
  if (!imageData || typeof imageData !== 'object') return { opacity, text: new Map<string, number>() };
  const info = (imageData as { info?: unknown }).info;
  if (!Array.isArray(info)) return { opacity, text: new Map<string, number>() };
  const layers = info.filter((layer): layer is RawGroupLayer => Boolean(layer) && typeof layer === 'object');
  const recordText = (content: string, value: number) => {
    if (!content) return;
    const previous = textProducts.get(content);
    if (previous === undefined) textProducts.set(content, value);
    else if (previous === null || Math.abs(previous - value) > 1e-9) textProducts.set(content, null);
  };
  const byId = new Map<unknown, RawGroupLayer>();
  for (const layer of layers) if (typeof layer.id === 'string' && !byId.has(layer.id)) byId.set(layer.id, layer);
  for (const layer of layers) {
    const key = layerKey(layer.id);
    if (!key || typeof layer.id !== 'string') continue;
    let product = 1;
    let cursor = typeof layer.parentID === 'string' ? byId.get(layer.parentID) : undefined;
    for (let depth = 0; cursor && depth <= layers.length; depth += 1) {
      // A layer cannot be its own ancestor.
      if (cursor === layer) break;
      product *= groupFactor(cursor);
      cursor = typeof cursor.parentID === 'string' ? byId.get(cursor.parentID) : undefined;
    }
    // Very light fills are skipped only when the product is close to 1 (e.g. 97%),
    // where 8-bit rounding can flip a channel with no visible design change. A
    // stronger group opacity (50%) still dims them and must be published.
    const published = product < 1 && !(product >= 0.9 && light(layer));
    if (published) opacity.set(key, product);
    recordText(textContent(layer), published ? product : 1);
  }
  // DDS raw documents can keep the hierarchy only in nested `layers` trees
  // (often under a page root) while carrying opacity on `blendOptions.opacity`.
  // Walk only the canonical page/root tree so flattened top-level copies do not
  // compete with the real ancestor chain; conflicting duplicate ids are omitted.
  const nestedRoots = layers.filter((layer) => layer.isPage === true);
  const nestedSeed = nestedRoots.length
    ? nestedRoots
    : layers.filter((layer) => !layer.parentID && Array.isArray(layer.layers) && layer.layers.length > 0);
  if (nestedSeed.length) {
    const visited = new Set<RawGroupLayer>();
    const conflicts = new Set<string>();
    const visit = (layer: RawGroupLayer, parentProduct: number, depth: number) => {
      if (depth > layers.length + 1 || visited.has(layer)) return;
      visited.add(layer);
      const key = layerKey(layer.id);
      const content = textContent(layer);
      const published = parentProduct < 1 && !(parentProduct >= 0.9 && light(layer));
      if (key) {
        if (published && !conflicts.has(key)) {
          const previous = opacity.get(key);
          if (previous === undefined) opacity.set(key, parentProduct);
          else if (Math.abs(previous - parentProduct) > 1e-9) {
            opacity.delete(key);
            conflicts.add(key);
          }
        }
        recordText(content, published ? parentProduct : 1);
      }
      const childProduct = parentProduct * groupFactor(layer);
      if (!Array.isArray(layer.layers)) return;
      for (const child of layer.layers)
        if (child && typeof child === 'object') visit(child as RawGroupLayer, childProduct, depth + 1);
    };
    for (const root of nestedSeed) visit(root, 1, 0);
  }
  const text = new Map<string, number>();
  for (const [content, value] of textProducts)
    if (typeof value === 'number' && value > 0 && value < 1) text.set(content, value);
  // The old flat pass only used string ids; numeric DDS ids are normalized to
  // strings by layerKey, so no extra conversion is needed at the consumer.
  return { opacity, text };
};

export const collectGroupOpacityFacts = (imageData: unknown) => collectFacts(imageData);
export const collectGroupOpacity = (imageData: unknown): ReadonlyMap<unknown, number> =>
  collectFacts(imageData).opacity;

let active: ReadonlyMap<unknown, number> | null = null;
let activeText: ReadonlyMap<string, number> | null = null;
export { active as activeGroupOpacity, activeText as activeGroupOpacityText };

// Runtime-only product map for builds that receive normalized image data but
// still carry a layer index built from the raw tree. The symbol is stripped at
// persistence/message boundaries; Worker builds retain the active raw map.
export const GROUP_OPACITY_FACTS = Symbol('groupOpacityFacts');
export const GROUP_OPACITY_TEXT_FACTS = Symbol('groupOpacityTextFacts');
export interface GroupOpacityFacts {
  [GROUP_OPACITY_FACTS]?: ReadonlyMap<unknown, number>;
  [GROUP_OPACITY_TEXT_FACTS]?: ReadonlyMap<string, number>;
}

// Styles that already carry (or inherit) the group-opacity product. This keeps
// flattened schema subtrees from re-applying the same ancestor product when the
// source group node itself is absent from the schema.
const appliedGroupOpacity = new WeakMap<object, number>();
export const appliedGroupOpacityOn = (style: unknown): number | undefined =>
  style !== null && typeof style === 'object' ? appliedGroupOpacity.get(style) : undefined;
export const markGroupOpacityApplied = (style: object, product: number): void => {
  appliedGroupOpacity.set(style, product);
};

export const withGroupOpacity = <T,>(imageData: unknown, run: () => T): T => {
  const { opacity: map, text } = collectFacts(imageData);
  const previous = active;
  const previousText = activeText;
  if (map.size) active = map;
  if (text.size) activeText = text;
  try {
    return run();
  } finally {
    active = previous;
    activeText = previousText;
  }
};
