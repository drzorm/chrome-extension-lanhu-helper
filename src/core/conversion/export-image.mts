import { appendImageProcess, type ImageDimensions } from '../assets/image-url.mts';

// Complete source exports already carry their exact pixels. At 1x PNG, a
// same-size service resize only re-encodes edges; keep the source bitmap.
// URLs with existing processing (crop/watermark) keep the explicit pipeline.
export const appendExportProcess = (
  url: unknown,
  info: ImageDimensions | null | undefined,
  scale: number,
  format: string
): unknown => {
  if (typeof url !== 'string' || !url) return url;
  if (
    scale === 1 &&
    format === 'png' &&
    !url.includes('x-oss-process=') &&
    !/\.(?:jpe?g|webp|gif|svg)(?:[?#]|$)/i.test(url)
  )
    return url;
  return appendImageProcess(url, info, scale, format);
};
