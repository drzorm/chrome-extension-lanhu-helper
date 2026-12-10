import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface SvgSliceSource {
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
  /^(?:background(?:Color|Image|Position|Repeat|BlendMode|Clip|Origin)?|border(?:[A-Z]|$)|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|opacity|mixBlendMode|isolation|padding)/;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);

// A verified simple SVG slice replaces its bitmap only when the bitmap URL,
// node box and source style still match exactly. The exact 180x80 viewBox and
// non-scaling stroke are produced by the background asset pass; this rule does
// not parse or rewrite SVG. A proven rounded rectangle may carry a CSS paint
// instead: the ring stays a layout-neutral inset shadow, so the border box and
// every child keep the geometry the bitmap used.
export const resolveInlineSvgSlice = (
  node: SvgSliceSource | null | undefined,
  index: VectorFactIndex<'svgSlice'> | null | undefined,
  style: Style | null | undefined,
  key: string
): Style | null => {
  const fact = readVectorFact(index, 'svgSlice', node?.layerId);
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
  if (!close(style.width, fact.width) || !close(style.height, fact.height)) return null;
  for (const [name, entry] of Object.entries(style)) {
    if (name === key || name === 'backgroundSize' || name === 'width' || name === 'height') continue;
    if (name === 'opacity' && (entry === 1 || entry === '1')) continue;
    if (rejectedStyleKey.test(name) && !neutral.has(entry)) return null;
  }
  return fact.css ? { ...fact.css } : { background: fact.background, backgroundSize: '100% 100%' };
};
