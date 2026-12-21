import { appliedGroupOpacityOn, markGroupOpacityApplied } from '../../../source/group-opacity.mts';
import { type EffectFactIndex, matchTextLayerOpacity } from '../../../source/ps/effect-match.mts';
import { isOpaqueSolidColor } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface OpacitySourceNode {
  rowDims?: Partial<Record<'left' | 'top' | 'width' | 'height', unknown>>;
  data?: { value?: unknown };
  props?: { text?: unknown; styleObj?: unknown };
  value?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
}
const hasDynamicStyle = (value: unknown): boolean => {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'object' || Array.isArray(value)) return true;
  return Object.keys(value).length > 0;
};
interface OpacityTextNode {
  type?: unknown;
  style?: Style;
}

// PS text layers keep their layer opacity in the raw blendOptions tree while
// DDS schema leaves opaque rgb text colors. Apply it only to plain opaque text
// whose schema-local frame and normalized text uniquely match the source layer;
// an explicit CSS opacity or non-opaque/gradient paint wins, and an already
// applied ancestor group-opacity product is multiplied rather than overwritten.
export const applyTextLayerOpacity = (
  raw: OpacitySourceNode | null | undefined,
  node: OpacityTextNode | null | undefined,
  loopScoped: unknown,
  index: EffectFactIndex | null | undefined
): void => {
  if (!raw || !node || node.type !== 'text' || loopScoped) return;
  if (raw.loopType || raw.condition || hasDynamicStyle(raw.styleObj) || hasDynamicStyle(raw.props?.styleObj)) return;
  const style = node.style;
  if (!style) return;
  const opacity = matchTextLayerOpacity(raw, index);
  if (typeof opacity !== 'number' || !(opacity > 0 && opacity < 1)) return;
  if (
    style.WebkitBackgroundClip === 'text' ||
    style.WebkitTextFillColor !== undefined ||
    style.backgroundImage !== undefined ||
    style.backgroundClip !== undefined ||
    !isOpaqueSolidColor(style.color)
  )
    return;
  if (style.opacity !== undefined) {
    const groupProduct = appliedGroupOpacityOn(style);
    if (groupProduct === undefined) return;
    const combined = Number((groupProduct * opacity).toFixed(6));
    if (!(combined > 0 && combined < 1)) return;
    style.opacity = combined;
    markGroupOpacityApplied(style, combined);
    return;
  }
  style.opacity = opacity;
};
