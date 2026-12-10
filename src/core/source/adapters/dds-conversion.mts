import type { ImageLookupKeys } from '../../assets/image-url.mts';
import type { ConversionInput, ParseOptions } from '../../conversion/ir.mts';
import type { AssetIndex } from '../asset-index.mts';
import { createDdsImageReaders } from '../dds/image-assets.mts';

// Shared raw JSON source view. Values remain a recursive, unvalidated view;
// rules keep their own gates, coercions and native failures.
export type SourceValue =
  | null
  | boolean
  | number
  | string
  | readonly SourceValue[]
  | { readonly [key: string]: SourceValue | undefined };
export type SourceStyle = Readonly<Record<string, SourceValue>>;
export type SourceRowDims = Partial<Record<'left' | 'top' | 'width' | 'height', SourceValue>>;

export interface DdsNode {
  id?: SourceValue;
  layerId?: SourceValue;
  type?: SourceValue;
  eleName?: SourceValue;
  value?: SourceValue;
  data?: { value?: SourceValue };
  style?: SourceStyle;
  styleObj?: SourceValue;
  props?: {
    className?: SourceValue;
    text?: SourceValue;
    src?: SourceValue;
    lines?: SourceValue;
    style?: SourceStyle;
    styleObj?: SourceValue;
  };
  rowDims?: SourceRowDims;
  loopType?: SourceValue;
  loop?: SourceValue;
  loopData?: SourceValue;
  condition?: SourceValue;
  nthConfig?: SourceValue;
  children?: DdsNode[];
}

export interface DdsConversionPayload {
  schema: DdsNode | null | undefined;
  imageData?: unknown;
  options?: ParseOptions;
}

// The adapter only names the boundary and supplies the parser default. It must not
// enumerate the schema or image/index payloads; downstream rules keep their own
// gates, getter reads and native failures.
export const adaptDdsConversionInput = ({
  schema,
  imageData,
  options = {},
}: DdsConversionPayload): ConversionInput => ({
  schema,
  imageData,
  options,
});

export interface DdsSourceAdapter {
  normalizeImageData(value: unknown): AssetIndex;
  readImageMappings(value: unknown): AssetIndex;
  adaptConversionInput(payload: DdsConversionPayload): ConversionInput;
}

// One boundary owns the host URL lookup keys and the raw DDS payload views.
// Image mappings remain the existing ranked AssetIndex adapter.
export const createDdsSourceAdapter = (lookupKeys: ImageLookupKeys): DdsSourceAdapter => {
  const { normalizeImageData, readImageMappings } = createDdsImageReaders(lookupKeys);
  return { normalizeImageData, readImageMappings, adaptConversionInput: adaptDdsConversionInput };
};
