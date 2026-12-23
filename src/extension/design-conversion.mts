import { createImageLookupKeys } from '../core/assets/image-url.mts';
import { countImageRewrites } from '../core/assets/image-usage.mts';
import { createTreeConverter } from '../core/conversion/pipeline.mts';
import { createDdsSourceAdapter } from '../core/source/adapters/dds-conversion.mts';
import {
  resolveClippedCardRow,
  resolveDividerStyles,
  resolveExportedMaskGroup,
  resolveFrameBorder,
  resolveImageStyles,
  resolveMergedStyles,
  resolveOmittedDividers,
  resolveOutsetTextFrame,
  resolvePaddedImage,
  resolvePageBand,
  resolvePlacedImage,
  resolvePlainShapeImage,
  resolveProgressImage,
  resolveShapeSlicePaint,
  resolveSourceBackground,
  resolveSourceBox,
  resolveSourceOverflowOffset,
  resolveSourceRadius,
  resolveTextEffects,
  resolveThinLineImage,
  resolveUnpaintedBackground,
  resolveVectorStyles,
} from './vector-composition.mts';

const lookupKeys = createImageLookupKeys(URL);
const { normalizeImageData, readImageMappings } = createDdsSourceAdapter(lookupKeys);
export { normalizeImageData };
export const { buildTreeData, parseNode } = createTreeConverter(readImageMappings, {
  resolveClippedCardRow,
  resolveSourceBackground,
  resolveUnpaintedBackground,
  resolveShapeSlicePaint,
  resolveSourceRadius,
  resolveOmittedDividers,
  resolveSourceBox,
  resolveExportedMaskGroup,
  resolveVectorStyles,
  resolveMergedStyles,
  resolveDividerStyles,
  resolveImageStyles,
  resolvePlainShapeImage,
  resolveThinLineImage,
  resolveProgressImage,
  resolvePaddedImage,
  resolvePageBand,
  resolveSourceOverflowOffset,
  resolvePlacedImage,
  resolveTextEffects,
  resolveOutsetTextFrame,
  resolveFrameBorder,
});

export const getImageRewriteStats = (
  tree: Parameters<typeof countImageRewrites>[0],
  imageData: unknown,
  options?: Parameters<typeof countImageRewrites>[3]
) => countImageRewrites(tree, readImageMappings(imageData), lookupKeys, options);
