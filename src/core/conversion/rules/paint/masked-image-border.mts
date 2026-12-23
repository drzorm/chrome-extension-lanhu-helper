import type { MaskedImageEvidence } from '../../../source/masked-image.mts';
import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface MaskImageNode {
  type?: unknown;
  layerId?: unknown;
  rowDims?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
}
const frameKeys = ['left', 'top', 'width', 'height'] as const;
const sourceKeys = ['x', 'y', 'width', 'height'] as const;
const mergeImage = /\/merge_image\/imgs\/[^/?#]+_mergeImage\.png(?:[?#]|$)/;
const near = (left: unknown, right: unknown) => finite(left) && finite(right) && Math.abs(left - right) <= 0.5;
const neutral = (value: unknown) =>
  value === undefined || value === null || value === '' || value === 'none' || value === 'transparent';
const frameMatches = (node: MaskImageNode, fact: MaskedImageEvidence) => {
  const dims = node.rowDims;
  return Boolean(dims && sourceKeys.every((key, index) => near(dims[frameKeys[index]], fact.frame[key])));
};
const rgbaChannels = (value: string) => {
  const match = /^rgba?\(([^)]+)\)$/i.exec(value.trim());
  if (!match) return null;
  const channels = match[1].split(',').map((part) => Number(part.trim()));
  if (channels.length < 3 || channels.length > 4 || !channels.every(finite)) return null;
  const [r, g, b, a = 1] = channels;
  if (![r, g, b].every((channel) => channel >= 0 && channel <= 255) || a < 0 || a > 1) return null;
  return [r, g, b, a];
};
const sameColor = (left: string, right: string) => {
  const a = rgbaChannels(left),
    b = rgbaChannels(right);
  return Boolean(a && b && a.every((value, index) => Math.abs(value - b[index]) <= 1e-6));
};
const borderMatches = (style: Style, fact: MaskedImageEvidence) => {
  if (typeof style.border !== 'string') return false;
  const match = /^(\d+(?:\.\d+)?)px\s+solid\s+(.+)$/i.exec(style.border.trim());
  if (!match) return false;
  const thickness = Number(match[1]);
  return (
    Math.abs(thickness - fact.border.thickness) <= 1e-6 &&
    sameColor(match[2].trim(), fact.border.color) &&
    Object.keys(style).every((key) => key === 'border' || key === 'borderRadius' || !/^border/.test(key))
  );
};
const radiiMatch = (style: Style, fact: MaskedImageEvidence) => {
  if (typeof style.borderRadius !== 'string') return false;
  const tokens = style.borderRadius.trim().split(/\s+/);
  if (!tokens.length || tokens.length > 4) return false;
  const radii: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)px$/.exec(token);
    if (!match) return false;
    radii.push(Number(match[1]));
  }
  const [tl, tr = tl, br = tl, bl = tr] = radii;
  const expanded = [tl, tr, br, bl];
  return expanded.every((radius, index) => Math.abs(radius - fact.radii[index]) <= 1e-6);
};
const urlsOf = (value: unknown) =>
  typeof value === 'string' ? [...value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((match) => match[2]) : [];
const applyBorder = (node: MaskImageNode, style: Style, fact: MaskedImageEvidence | null | undefined): boolean => {
  if (!node || node.type !== 'lanhublock' || !style || !fact) return false;
  if (!frameMatches(node, fact) || !borderMatches(style, fact) || !radiiMatch(style, fact)) return false;
  if (style.background !== undefined || style.backgroundColor !== undefined) return false;
  if (
    [
      'backgroundSize',
      'backgroundPosition',
      'backgroundRepeat',
      'backgroundOrigin',
      'backgroundClip',
      'backgroundAttachment',
      'backgroundBlendMode',
    ].some((key) => style[key] !== undefined)
  )
    return false;
  const urls = urlsOf(style.backgroundImage);
  if (urls.length !== 1 || !mergeImage.test(urls[0])) return false;
  if (
    [
      'boxShadow',
      'outline',
      'outlineOffset',
      'transform',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'clip',
      'mixBlendMode',
      'isolation',
    ].some((key) => !neutral(style[key])) ||
    (style.opacity !== undefined && Number(style.opacity) !== 1) ||
    Object.keys(style).some((key) => /^padding/.test(key))
  )
    return false;
  delete style.border;
  return true;
};

export const applyMaskedImageBorder = (
  node: MaskImageNode | null | undefined,
  style: Style | null | undefined,
  index: VectorFactIndex<'maskedImage'> | null | undefined
): boolean => {
  if (!node || node.layerId === undefined) return false;
  return applyBorder(node, style as Style, readVectorFact(index, 'maskedImage', node.layerId));
};
