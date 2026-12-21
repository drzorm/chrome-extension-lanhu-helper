import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface SolidImageSource {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
const close = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;
const rejectedStyleKey =
  /^(?:background(?:Color|Image|Position|Repeat|BlendMode|Clip|Origin)?|border(?:[A-Z]|$)|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|opacity|mixBlendMode|isolation)/;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);

// A background-layer or solid-shape export whose pixels were verified to be one
// exact opaque color becomes a solid CSS background, without any corner radius:
// a uniform opaque slice proves the whole box is painted, so a source radius is
// not painted and must not be invented here. The fact is produced by the
// background verification pass; the node must be a single full-cover background
// with no independent paint, border, radius, effect or explicit style override.
export const resolveSolidBackgroundImage = (
  node: SolidImageSource | null | undefined,
  index: VectorFactIndex<'plainColor'> | null | undefined,
  style: Style | null | undefined,
  key: string
): Style | null => {
  const fact = readVectorFact(index, 'plainColor', node?.layerId);
  if (
    !fact ||
    !node ||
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
  if (!match || match[2] !== fact.image) return null;
  const backgroundKeys = ['background', 'backgroundImage'].filter(
    (name) => typeof style[name] === 'string' && (style[name] as string).includes('url(')
  );
  if (backgroundKeys.length !== 1 || backgroundKeys[0] !== key) return null;
  if (style.backgroundSize !== '100% 100%') return null;
  const dimensionMatches = (value: unknown, expected: number) =>
    value === undefined || value === 'auto' || close(value, expected);
  if (!dimensionMatches(style.width, fact.width) || !dimensionMatches(style.height, fact.height)) return null;
  for (const [name, entry] of Object.entries(style)) {
    if (name === key || name === 'backgroundSize' || name === 'width' || name === 'height') continue;
    if (name === 'opacity' && (entry === 1 || entry === '1')) continue;
    if (rejectedStyleKey.test(name) && !neutral.has(entry)) return null;
  }
  return { backgroundColor: fact.color };
};
