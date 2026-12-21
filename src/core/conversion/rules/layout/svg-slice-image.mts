import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as cssPixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface SvgSliceImageNode {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}

const close = (value: unknown, expected: number) =>
  finite(cssPixels(value)) && Math.abs(cssPixels(value) - expected) <= 0.5;
const rejectedStyleKey =
  /^(?:background(?:Color|Image|Position|Repeat|BlendMode|Clip|Origin)?|border(?:[A-Z]|$)|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|opacity|mixBlendMode|isolation|padding|left|right|top|bottom)/;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);

// A displaced SVG slice icon whose bitmap export is unusable (a slice frame
// outside its parent group) is restored from the verified SVG plus the
// source-proven parent-slot offset. Layout keeps its existing flex box and
// margins; relative offsets move only the painted icon.
export const resolveSvgSliceImage = (
  node: SvgSliceImageNode | null | undefined,
  index: VectorFactIndex<'svgSlice'> | null | undefined,
  style: Style | null | undefined,
  src: unknown
): Style | null => {
  if (
    !node ||
    !style ||
    node.type !== 'lanhuimage' ||
    node.layerId === undefined ||
    node.layerId === null ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    typeof src !== 'string' ||
    !src
  )
    return null;
  const fact = readVectorFact(index, 'svgSlice', node.layerId);
  if (
    !fact ||
    !fact.offset ||
    !finite(fact.offset.x) ||
    !finite(fact.offset.y) ||
    !finite(fact.width) ||
    !finite(fact.height) ||
    fact.width <= 0 ||
    fact.height <= 0 ||
    typeof fact.background !== 'string' ||
    !fact.background.startsWith('url("data:image/svg+xml;base64,')
  )
    return null;
  if (!close(style.width, fact.width) || !close(style.height, fact.height)) return null;
  if (style.position !== undefined && style.position !== 'static') return null;
  for (const [name, entry] of Object.entries(style)) {
    if (name === 'width' || name === 'height') continue;
    if (name === 'position' && (entry === undefined || entry === 'static')) continue;
    if (rejectedStyleKey.test(name) && !neutral.has(entry)) return null;
  }
  return {
    position: 'relative',
    ...(fact.offset.x !== 0 ? { left: `${fact.offset.x}px` } : {}),
    ...(fact.offset.y !== 0 ? { top: `${fact.offset.y}px` } : {}),
    background: fact.background,
    backgroundSize: '100% 100%',
  };
};
