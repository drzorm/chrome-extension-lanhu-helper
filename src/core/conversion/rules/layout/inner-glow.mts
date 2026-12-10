import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';

type Style = Record<string, unknown>;
interface GlowNode {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  children?: unknown[];
  rowDims?: Partial<Record<'left' | 'top' | 'width' | 'height', unknown>>;
  data?: { value?: unknown };
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const boundKeys = ['left', 'top', 'width', 'height'] as const;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const inert = (value: unknown) => value === undefined || value === null || value === '' || value === 'none';

// Only an image node that exactly occupies the source layer frame can receive the
// source inner glow. The source image may be a merged export (the map photo), so
// the rule relies on the source layer identity/frame, not on URL guessing.
export const applyInnerGlow = (
  node: GlowNode,
  index: VectorFactIndex<'innerGlow'> | null | undefined,
  style: Style
): { boxShadow: string; borderRadius?: string } | null => {
  if (
    node.type !== 'lanhuimage' ||
    node.loopType ||
    node.condition ||
    node.children?.length ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return null;
  const fact = readVectorFact(index, 'innerGlow', node.layerId);
  if (!fact || typeof node.data?.value !== 'string' || !/^https:\/\//.test(node.data.value)) return null;
  const bounds = node.rowDims;
  if (!bounds || !boundKeys.every((key) => finite(bounds[key]))) return null;
  if (
    boundKeys.some((key, position) => Math.abs(Number(bounds[key]) - fact.frame[frameKeys[position]]) > 1) ||
    Math.abs(Number(style.width) - fact.frame.width) > 1 ||
    Math.abs(Number(style.height) - fact.frame.height) > 1
  )
    return null;
  if (
    [
      'background',
      'backgroundColor',
      'backgroundImage',
      'border',
      'borderTop',
      'borderRight',
      'borderBottom',
      'borderLeft',
      'borderRadius',
      'boxShadow',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'outline',
      'opacity',
      'transform',
    ].some((key) => !inert(style[key]))
  )
    return null;
  return {
    boxShadow: `inset 0 0 ${fact.blur}px ${fact.choke}px ${fact.color}`,
    ...(fact.radius > 0 ? { borderRadius: `${fact.radius}px` } : {}),
  };
};
