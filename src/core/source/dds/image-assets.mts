import type { ImageLookupKeys } from '../../assets/image-url.mts';
import type { AssetIndex, ImageAsset } from '../asset-index.mts';
import { addImageAsset, createAssetIndex, isAssetIndex } from '../asset-index.mts';

// Raw boundary views: fields remain unknown until their individual use is
// checked. The referenced raw objects and unknown fields are not rewritten.
interface AssetSource {
  info?: unknown;
  image?: unknown;
  ddsImage?: unknown;
  exportable?: unknown;
  imageUrl?: unknown;
  url?: unknown;
  src?: unknown;
  path?: unknown;
  svgUrl?: unknown;
  width?: unknown;
  height?: unknown;
  size?: unknown;
  image_width?: unknown;
  image_height?: unknown;
  imageWidth?: unknown;
  imageHeight?: unknown;
}
const record = (value: unknown): value is AssetSource =>
  value !== null && (typeof value === 'object' || typeof value === 'function');
const imageUrl = (value: unknown): unknown =>
  typeof value === 'string' ? value : record(value) ? value.imageUrl || value.url || value.src || value.path || '' : '';

// Runtime indexes never cross Chrome messages/storage. Those boundaries retain
// raw JSON; the host supplies URL semantics once to these source readers.
export const createDdsImageReaders = (lookupKeys: ImageLookupKeys) => {
  const readImageMappings = (data: unknown): AssetIndex => {
    if (isAssetIndex(data)) return data;
    const index = createAssetIndex(lookupKeys);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return index;
    for (const [key, value] of Object.entries(data)) {
      if (!record(value)) continue;
      addImageAsset(index, key, value);
      if (typeof value.image === 'string') addImageAsset(index, value.image, value);
    }
    return index;
  };
  const normalizeImageData = (data: unknown): AssetIndex => {
    const info: unknown[] = record(data) && Array.isArray(data.info) ? data.info : [];
    const index: AssetIndex = info.reduce<AssetIndex>((accumulator, item) => {
      if (!record(item)) return accumulator;
      const image = imageUrl(item.image),
        ddsImage = imageUrl(item.ddsImage);
      if (!image || (!ddsImage && item.exportable !== true)) return accumulator;
      const original = record(item.image) ? item.image : undefined;
      const exportSize = item.exportable === true && record(original?.size) ? original.size : undefined;
      const asset: ImageAsset = {
        image,
        svg: original?.svgUrl,
        width: original?.width ?? exportSize?.width ?? item.width ?? item.image_width ?? item.imageWidth,
        height: original?.height ?? exportSize?.height ?? item.height ?? item.image_height ?? item.imageHeight,
      };
      if (ddsImage) addImageAsset(accumulator, ddsImage, asset);
      addImageAsset(accumulator, image, asset);
      return accumulator;
    }, createAssetIndex(lookupKeys));
    return index;
  };
  return { readImageMappings, normalizeImageData };
};
