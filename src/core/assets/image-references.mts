import type { AssetIndex } from '../source/asset-index.mts';
import { matchImageReference } from '../source/asset-index.mts';
import { appendImageProcess } from './image-url.mts';

export const resolveImageReference = (value: unknown, index: AssetIndex, scale: number, format: string): unknown => {
  if (typeof value !== 'string') return value;
  const result = matchImageReference(index, value);
  if (result.kind !== 'unique' || !result.asset.image) return value;
  return appendImageProcess(result.asset.image, result.asset, scale, format);
};
// Recursive core of the style rewriter; not part of the module's public surface.
const resolveStyleImageUrls = (value: unknown, index: AssetIndex, scale: number, format: string): unknown => {
  if (typeof value !== 'string' || !value.includes('url(')) return value;
  return value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, (match, quote: string, url: string) => {
    const next = resolveImageReference(url, index, scale, format);
    return next === url ? match : `url(${quote}${next}${quote})`;
  });
};
// CSS maps are intentionally open property bags; values and key order are not
// normalized here. Non-map inputs keep their existing pass-through semantics.
export function resolveStyleImageReferences(
  style: Record<string, unknown>,
  index: AssetIndex,
  scale: number,
  format: string
): Record<string, unknown>;
export function resolveStyleImageReferences(style: unknown, index: AssetIndex, scale: number, format: string): unknown;
export function resolveStyleImageReferences(style: unknown, index: AssetIndex, scale: number, format: string): unknown {
  if (!style || typeof style !== 'object' || Array.isArray(style)) return style;
  return Object.entries(style).reduce<Record<string, unknown>>((result, [key, value]) => {
    result[key] = resolveStyleImageUrls(value, index, scale, format);
    return result;
  }, {});
}
