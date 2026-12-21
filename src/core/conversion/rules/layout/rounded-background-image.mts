import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface RoundedImageSource {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  rowDims?: { width?: unknown; height?: unknown };
  props?: { styleObj?: unknown };
}
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
type ShapeLayer = {
  ddsImage?: { imageUrl?: unknown };
  layerOriginFrame?: { width?: unknown; height?: unknown };
  ddsOriginFrame?: { width?: unknown; height?: unknown };
  roundedCornersVerified?: unknown;
};
type ShapeFact = {
  kind?: string;
  mask?: boolean;
  layer?: ShapeLayer;
  color?: string;
  background?: string;
  boxShadow?: string;
  radius?: number | null;
  radii?: readonly number[];
  circle?: boolean;
};
const close = (value: unknown, expected: unknown) => finite(expected) && Math.abs(css_pixels(value) - expected) <= 1;
const rejectedStyleKey =
  /^(?:background(?:Color|Image|Position|Repeat|BlendMode|Clip|Origin)?|border(?:[A-Z]|$)|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|opacity|mixBlendMode|isolation)/;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
// `border-radius` keeps the CSS corner order: top-left, top-right, bottom-right,
// bottom-left. A single value still covers all four corners.
const cornerList = (fact: ShapeFact) => {
  if (Array.isArray(fact.radii)) {
    const radii = fact.radii.filter((value): value is number => finite(value));
    return radii.length === 4 && radii.length === fact.radii.length ? radii : null;
  }
  return finite(fact.radius) ? [fact.radius] : null;
};
const frameOf = (layer: ShapeLayer) => layer.ddsOriginFrame ?? layer.layerOriginFrame;

// A background-layer shape with a solid fill or a linear gradient can be
// represented by CSS paint + border-radius once the exported corners are proven.
// Solid shapes without a radius are handled by the uniform-pixel plainColor rule;
// gradient masks keep their child-clipping role. The corner fact is produced by
// the host bitmap verification; a radius declared in the source alone is not
// enough (opaque-corner badges must stay bitmaps).
export const resolveRoundedBackgroundImage = (
  node: RoundedImageSource | null | undefined,
  index: ShapeIndex | null | undefined,
  style: Style | null | undefined,
  key: string
): Style | null => {
  if (
    !node ||
    !index ||
    !style ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return null;
  const value = style[key];
  if (typeof value !== 'string') return null;
  const match = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(value);
  if (!match) return null;
  const source = match[2];
  const direct = node.layerId ? readVectorFact(index, 'shape', node.layerId) : null;
  const entry = (direct ??
    Object.entries(index)
      .filter(([keyName]) => keyName.startsWith('shape:'))
      .map(([, fact]) => fact)
      .find((fact) => (fact as ShapeFact)?.layer?.ddsImage?.imageUrl === source)) as ShapeFact | undefined;
  if (!entry) return null;
  const gradient = entry.kind === 'gradient' && entry.mask !== true;
  if (entry.kind !== undefined && !gradient) return null;
  const layer = entry.layer;
  const corners = cornerList(entry);
  if (
    !layer ||
    !corners ||
    entry.circle === true ||
    typeof layer.ddsImage?.imageUrl !== 'string' ||
    layer.ddsImage.imageUrl !== source
  )
    return null;
  const anyRadius = corners.some((corner) => corner > 0);
  if (!gradient && !anyRadius) return null;
  if (anyRadius && layer.roundedCornersVerified !== true) return null;
  const frame = frameOf(layer);
  const dimensionMatches = (value: unknown, expected: unknown, fallback: unknown) =>
    finite(expected) &&
    (value === undefined || value === 'auto'
      ? finite(fallback) && Math.abs(fallback - expected) <= 1
      : close(value, expected));
  if (
    style.backgroundSize !== '100% 100%' ||
    !frame ||
    !dimensionMatches(style.width, frame.width, node.rowDims?.width) ||
    !dimensionMatches(style.height, frame.height, node.rowDims?.height)
  )
    return null;
  for (const [name, item] of Object.entries(style)) {
    if (name === key || name === 'backgroundSize' || name === 'width' || name === 'height') continue;
    if (name === 'opacity' && (item === 1 || item === '1')) continue;
    if (name === 'background' && key === 'backgroundImage' && typeof item === 'string') {
      const urls = [...item.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((match) => match[2]);
      if (urls.every((url) => url === source)) continue;
    }
    if (rejectedStyleKey.test(name) && !neutral.has(item)) return null;
  }
  const borderRadius = anyRadius ? corners.map((corner) => `${corner}px`).join(' ') : undefined;
  if (gradient) {
    if (typeof entry.background !== 'string') return null;
    return {
      background: entry.background,
      ...(entry.boxShadow ? { boxShadow: entry.boxShadow } : {}),
      ...(borderRadius ? { borderRadius } : {}),
    };
  }
  if (typeof entry.color !== 'string') return null;
  return {
    backgroundColor: entry.color,
    ...(entry.boxShadow ? { boxShadow: entry.boxShadow } : {}),
    ...(borderRadius ? { borderRadius } : {}),
  };
};
