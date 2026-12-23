import type { SourceShadowEvidence } from '../../../source/source-shadow.mts';
import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface ShadowNode {
  type?: unknown;
  layerId?: unknown;
  rowDims?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
}
const frameKeys = ['left', 'top', 'width', 'height'] as const;
const sourceKeys = ['x', 'y', 'width', 'height'] as const;
const near = (left: unknown, right: unknown) => finite(left) && finite(right) && Math.abs(left - right) <= 0.5;
const parseInsetShadow = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const match =
    /^inset\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+rgba?\(([^)]+)\)$/i.exec(
      value.trim()
    );
  if (!match) return null;
  const channels = match[5].split(',').map((part) => Number(part.trim()));
  if (channels.length < 3 || channels.length > 4 || !channels.every(finite)) return null;
  const [r, g, b, a = 1] = channels;
  if (![r, g, b].every((channel) => channel >= 0 && channel <= 255) || a < 0 || a > 1) return null;
  return {
    offsets: [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])] as const,
    color: [r, g, b, a] as const,
  };
};
const frameMatches = (node: ShadowNode, fact: SourceShadowEvidence) => {
  const dims = node.rowDims;
  return Boolean(dims && sourceKeys.every((key, index) => near(dims[frameKeys[index]], fact.frame[key])));
};
const applyShadow = (node: ShadowNode, style: Style, fact: SourceShadowEvidence | null | undefined): boolean => {
  if (!node || node.type !== 'lanhublock' || !style || !fact) return false;
  if (!frameMatches(node, fact)) return false;
  const current = parseInsetShadow(style.boxShadow);
  const expected = parseInsetShadow(fact.boxShadow);
  if (!current || !expected) return false;
  if (
    current.offsets[0] !== Math.round(fact.offsetX) ||
    current.offsets[1] !== Math.round(fact.offsetY) ||
    current.offsets[2] !== 0 ||
    current.offsets[3] !== 0 ||
    current.color.some((value, index) => Math.abs(value - expected.color[index]) > 1e-6)
  )
    return false;
  if (
    [style.border, style.background, style.backgroundImage].some(
      (value) => value !== undefined && value !== null && value !== '' && value !== 'none' && value !== 'transparent'
    )
  )
    return false;
  style.boxShadow = fact.boxShadow;
  return true;
};

export const applySourceShadow = (
  node: ShadowNode | null | undefined,
  style: Style | null | undefined,
  index: VectorFactIndex<'sourceShadow'> | null | undefined
): boolean => {
  if (!node || node.layerId === undefined) return false;
  return applyShadow(node, style as Style, readVectorFact(index, 'sourceShadow', node.layerId));
};
