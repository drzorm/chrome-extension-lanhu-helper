import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import type { ConvertedNode } from '../../converted-node.mts';

type Style = Record<string, unknown>;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const px = (value: unknown): number | null => {
  if (finite(value)) return value;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '0') return 0;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(text);
  return match ? Number(match[1]) : null;
};
const hasPaint = (style: Style) =>
  (typeof style.backgroundColor === 'string' && style.backgroundColor !== 'transparent') ||
  (typeof style.background === 'string' && style.background !== 'none' && style.background !== 'transparent') ||
  (typeof style.backgroundImage === 'string' && style.backgroundImage !== 'none') ||
  (typeof style.border === 'string' && style.border.trim() !== '');
const fixedBar = (style: Style) => {
  const width = px(style.width);
  const height = px(style.height);
  return width !== null && height !== null && width > 0 && width <= 4 && height > width;
};

// A tiny fixed-size, self-painted vertical bar in a flex row is a decorative
// stroke, not flexible content. CSS defaults to flex-shrink:1, which can collapse
// it to zero when sibling text overflows. Only this proven shape gets shrink 0.
export const applyFixedFlexShrink = (node: SourceNode, nextNode: ConvertedNode, decoratedCount: number): void => {
  const parentStyle = nextNode.style;
  if (parentStyle.display !== 'flex' || parentStyle.flexDirection !== 'row') return;
  const children = nextNode.children.slice(decoratedCount);
  if (!node.children?.length || children.length !== node.children.length) return;
  for (let index = 0; index < node.children.length; index += 1) {
    const raw = node.children[index];
    const child = children[index];
    const style = child.style;
    if (
      child.type !== 'block' ||
      child.children.length ||
      raw.loopType ||
      raw.condition ||
      Object.keys(raw.styleObj || {}).length ||
      Object.keys(raw.props?.styleObj || {}).length ||
      (style.position !== undefined && style.position !== 'static') ||
      style.flexGrow !== undefined ||
      style.flexShrink !== undefined ||
      !fixedBar(style) ||
      !hasPaint(style)
    )
      continue;
    const width = px(style.width);
    const rowWidth = px(raw.rowDims?.width);
    if (width === null || rowWidth === null || Math.abs(width - rowWidth) > 0.5) continue;
    style.flexShrink = 0;
  }
};
