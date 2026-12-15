import type { LabelLayerEvidence } from '../../../source/label-layer.mts';
import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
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
const textOf = (value: unknown) =>
  typeof value === 'string'
    ? value
        .replace(/<br\s*\/?>/gi, '')
        .replace(/<[^>]*>/g, '')
        .trim()
    : '';
const frameMatches = (node: ConvertedNode, fact: LabelLayerEvidence) => {
  const bounds = node.bounds;
  return Boolean(
    bounds &&
      fact.frame.width < bounds.width - 0.5 &&
      fact.frame.height <= bounds.height + 0.5 &&
      Math.abs(fact.frame.x - bounds.left - (bounds.width - fact.frame.width)) <= 0.5
  );
};
const signature = (fact: LabelLayerEvidence) =>
  JSON.stringify({
    fill: fact.fill,
    radius: fact.radius,
    width: fact.frame.width,
    height: fact.frame.height,
    x: fact.frame.x,
    text: {
      content: fact.text.content,
      fontSize: fact.text.fontSize,
      lineHeight: fact.text.lineHeight,
      fontFamily: fact.text.fontFamily,
      color: fact.text.color,
      align: fact.text.align,
      width: fact.text.frame.width,
      height: fact.text.frame.height,
      x: fact.text.frame.x,
    },
  });
const labelStyle = (style: Style, fact: LabelLayerEvidence, bounds: NonNullable<ConvertedNode['bounds']>) => {
  style.width = fact.frame.width;
  style.height = fact.frame.height;
  style.backgroundColor = fact.fill;
  style.borderRadius = `${fact.radius}px`;
  style.padding = 0;
  style.display = 'flex';
  style.alignItems = 'center';
  style.justifyContent = 'center';
  style.boxSizing = 'border-box';
  for (const key of [
    'border',
    'borderLeft',
    'borderRight',
    'borderTop',
    'borderBottom',
    'background',
    'backgroundImage',
    'backgroundSize',
    'backgroundPosition',
    'backgroundRepeat',
  ])
    delete style[key];
  const currentMargin = px(style.marginLeft);
  const deltaX = bounds.width - fact.frame.width;
  if (currentMargin !== null) style.marginLeft = currentMargin + deltaX;
  else if (style.margin === undefined) style.marginLeft = deltaX;
  const currentTop = px(style.marginTop);
  const deltaY = (bounds.height - fact.frame.height) / 2;
  if (currentTop !== null) style.marginTop = currentTop + deltaY;
  else if (style.margin === undefined) style.marginTop = deltaY;
};
const childStyle = (style: Style, fact: LabelLayerEvidence) => {
  style.width = fact.text.frame.width;
  style.height = fact.text.frame.height;
  style.fontSize = fact.text.fontSize;
  style.lineHeight = fact.text.lineHeight;
  style.fontFamily = fact.text.fontFamily;
  style.color = fact.text.color;
  style.textAlign = 'center';
  style.whiteSpace = 'nowrap';
  style.display = 'inline';
  style.margin = 0;
  style.boxSizing = 'border-box';
  for (const key of ['marginTop', 'marginRight', 'marginBottom', 'marginLeft']) delete style[key];
};

// The schema may point at the outer bordered button while the source proves a
// smaller right-aligned label with its own solid fill, radius and centered text.
// Only a single matching text child with the source content selects the label.
export const applyLabelLayer = (
  nextNode: ConvertedNode,
  decoratedCount: number,
  index: VectorFactIndex<'labelLayer'> | null | undefined
): void => {
  const children = nextNode.children.slice(decoratedCount);
  if (children.length !== 1 || children[0].type !== 'text') return;
  const content = textOf(children[0].text);
  const candidates: LabelLayerEvidence[] = [];
  for (const key of Object.keys(index ?? {})) {
    if (!key.startsWith('labelLayer:')) continue;
    const fact = readVectorFact(index, 'labelLayer', key.slice('labelLayer:'.length));
    if (fact && frameMatches(nextNode, fact) && textOf(fact.text.content) === content) candidates.push(fact);
  }
  if (!candidates.length) return;
  const first = candidates[0];
  if (candidates.some((fact) => signature(fact) !== signature(first))) return;
  if (!nextNode.bounds) return;
  labelStyle(nextNode.style, first, nextNode.bounds);
  childStyle(children[0].style, first);
};
