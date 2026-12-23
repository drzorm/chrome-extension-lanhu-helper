import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface IconSvgImageNode {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
const dimensions = ['width', 'height'] as const;
const neutral: readonly unknown[] = [undefined, null, '', 'none', 'transparent', 0, '0', '0px'];
const neutralLengths: readonly unknown[] = [undefined, null, '', 'none', 0, '0', '0px'];
const close = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;

// A source-proven vector icon replaces its matching bitmap only when the node
// still owns the exported box and no other paint/effect would be overwritten.
export const resolveIconSvgImage = (
  node: IconSvgImageNode | null | undefined,
  index: VectorFactIndex<'iconSvg'> | null | undefined,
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
  const fact = readVectorFact(index, 'iconSvg', node.layerId);
  if (
    !fact ||
    typeof fact.background !== 'string' ||
    !fact.background.startsWith('url("data:image/svg+xml,') ||
    !finite(fact.width) ||
    !finite(fact.height) ||
    fact.width <= 0 ||
    fact.height <= 0
  )
    return null;
  if (
    dimensions.some((key) => !close(style[key], fact[key])) ||
    (style.objectFit !== undefined && style.objectFit !== 'fill') ||
    (style.objectPosition !== undefined && style.objectPosition !== '50% 50%') ||
    Object.keys(style).some((key) => {
      const value = style[key];
      if (key === 'background' || key === 'backgroundImage') return !neutral.includes(value);
      if (/^background/.test(key)) return !neutral.includes(value);
      if (key === 'opacity') return value !== undefined && value !== 1 && value !== '1';
      if (
        /^(?:border|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|mixBlendMode|isolation)/.test(
          key
        )
      )
        return !neutral.includes(value);
      if (/^(?:padding)/.test(key)) return !neutralLengths.includes(value);
      return false;
    })
  )
    return null;
  return {
    backgroundImage: fact.background,
    backgroundSize: '100% 100%',
    backgroundPosition: '0 0',
    backgroundRepeat: 'no-repeat',
  };
};
