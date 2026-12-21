import type { VectorFactIndex } from '../../../source/vector-index.mts';

interface SourceOverrides {
  layerId?: unknown;
  condition?: unknown;
  loopType?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
type Style = Record<string, unknown>;
const boundsKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
interface RadiusNode {
  layerId?: unknown;
  type?: unknown;
  style: Style;
  bounds?: Record<(typeof boundsKeys)[number], unknown>;
}
type RadiusIndex = VectorFactIndex<'radius'>;

export const resolveFlippedRadius = (raw: SourceOverrides, node: RadiusNode, index: RadiusIndex | null | undefined) => {
  const source = index?.[`radius:${raw.layerId ?? node.layerId}`];
  const style = node.style;
  if (
    !source ||
    node.type !== 'block' ||
    raw.condition ||
    raw.loopType ||
    Object.keys(raw.styleObj || {}).length ||
    Object.keys(raw.props?.styleObj || {}).length ||
    style.transform ||
    style.filter ||
    style.opacity !== undefined ||
    Object.keys(style).some((key) => /^border/.test(key) && key !== 'borderRadius') ||
    style.background ||
    style.backgroundImage ||
    !node.bounds
  )
    return null;
  for (let i = 0; i < boundsKeys.length; i += 1) {
    if (node.bounds[boundsKeys[i]] !== source.frame[frameKeys[i]]) return null;
  }
  const color = (value: unknown) =>
    typeof value === 'string' && /^rgba\([\d.,\s]+\)$/.test(value)
      ? value.slice(5, -1).split(',').map(Number).join(',')
      : null;
  if (!color(source.color) || color(style.backgroundColor) !== color(source.color)) return null;
  const tokens = String(style.borderRadius || '').split(/\s+/);
  if (!tokens.length || tokens.length > 4 || !tokens.every((v) => /^\d+(?:\.\d+)?px$/.test(v))) return null;
  const [a, b = a, c = a, d = b] = tokens.map((v) => Number(v.slice(0, -2)));
  if ([a, b, c, d].some((r, i) => r !== source.radii[i])) return null;
  return source.flipped.map((r) => `${r}px`).join(' ');
};
