// WHATWG URL is provided by the host, so Core does not require DOM/Node globals.
export interface ImageUrlParts {
  search: string;
  hash: string;
  pathname: string;
  toString(): string;
}
export interface ImageUrlConstructor {
  new (value: string): ImageUrlParts;
}
export type ImageLookupKeys = (value: unknown) => string[];
const scales = new Set([1, 2, 3]);
const formats = new Set(['png', 'jpg', 'webp', 'svg']);
export const normalizeImageScale = (value: unknown): number => {
  const scale = Number(value);
  return scales.has(scale) ? scale : 1;
};
export const normalizeImageFormat = (value: unknown): string => {
  const format = typeof value === 'string' ? value.toLowerCase() : '';
  return formats.has(format) ? format : 'png';
};
export const removeImageProcess = (value: string): string => {
  const hashIndex = value.indexOf('#');
  const fragment = hashIndex < 0 ? '' : value.slice(hashIndex);
  const base = hashIndex < 0 ? value : value.slice(0, hashIndex);
  const queryIndex = base.indexOf('?');
  if (queryIndex < 0) return value;
  // Work on raw query components: URL reserialization would change unrelated
  // parameter encoding, and processing-like text inside a fragment is not a query.
  const parameters = base.slice(queryIndex + 1).split('&');
  const remaining = parameters.filter((parameter) => !parameter.startsWith('x-oss-process='));
  if (remaining.length === parameters.length) return value;
  const query = remaining.join('&');
  return `${base.slice(0, queryIndex)}${query ? `?${query}` : ''}${fragment}`;
};

export const createImageLookupKeys =
  (Url: ImageUrlConstructor): ImageLookupKeys =>
  (value) => {
    if (typeof value !== 'string' || !value) return [];
    const keys = new Set([value, removeImageProcess(value)]);
    try {
      const parsed = new Url(value);
      parsed.search = '';
      parsed.hash = '';
      keys.add(parsed.toString());
      keys.add(parsed.pathname);
      keys.add(parsed.pathname.split('/').filter(Boolean).pop() || '');
    } catch {
      const withoutQuery = value.split('?')[0].split('#')[0];
      keys.add(withoutQuery);
      keys.add(withoutQuery.split('/').filter(Boolean).pop() || '');
    }
    return Array.from(keys).filter(Boolean);
  };
export interface ImageDimensions {
  width?: unknown;
  height?: unknown;
}
export const appendImageProcess = (
  url: unknown,
  info: ImageDimensions | null | undefined,
  scale: number,
  format: string
): unknown => {
  if (typeof url !== 'string' || !url) return url;
  const width = Number(info?.width),
    height = Number(info?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return url;
  const cleaned = removeImageProcess(url);
  const hashIndex = cleaned.indexOf('#');
  const fragment = hashIndex < 0 ? '' : cleaned.slice(hashIndex);
  const base = hashIndex < 0 ? cleaned : cleaned.slice(0, hashIndex);
  return `${base}${base.includes('?') ? '&' : '?'}x-oss-process=image/resize,w_${Math.round(width * scale)},h_${Math.round(height * scale)}/format,${format}${fragment}`;
};
