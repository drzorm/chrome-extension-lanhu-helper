// Composition-only entry for the vector rules. All algorithms live in Core;
// this module binds the host URL parser and the explicit analyzer ports the index
// builder and the tree converter require. It contains no conversion logic.
import { resolveMergedStyles } from '../core/conversion/merged-styles.mts';
import { resolveClippedCardRow } from '../core/conversion/rules/layout/clipped-card-row.mts';
import {
  createDividerStylesResolver,
  createImageStylesResolver,
  type PaintLookupPorts,
  resolvePaddedImage,
} from '../core/conversion/rules/layout/image-consumption.mts';
import { resolveSourceBox } from '../core/conversion/rules/layout/match-source-box.mts';
import { resolveOmittedDividers } from '../core/conversion/rules/layout/omitted-dividers.mts';
import { resolvePageBand } from '../core/conversion/rules/layout/page-band.mts';
import { createPlainShapeImageResolver } from '../core/conversion/rules/layout/plain-shape-image.mts';
import { createProgressImageResolver } from '../core/conversion/rules/layout/progress-image.mts';
import { createThinLineImageResolver } from '../core/conversion/rules/layout/thin-line-image.mts';
import { resolveExportedMaskGroup } from '../core/conversion/rules/paint/export-consumption.mts';
import { resolveFlippedRadius as resolveSourceRadius } from '../core/conversion/rules/paint/flipped-radius.mts';
import {
  createShapeSlicePaintResolver,
  createUnpaintedBackgroundResolver,
} from '../core/conversion/rules/paint/slice-proof-resolvers.mts';
import { resolveSourceBackground } from '../core/conversion/rules/paint/source-background.mts';
import {
  resolveFrameBorder,
  resolveOutsetTextFrame,
  resolveTextEffects,
} from '../core/conversion/rules/paint/text-frame-effects.mts';
import { createVectorPaintResolver } from '../core/conversion/rules/paint/vector-paint.mts';
import { buildVectorIndex } from '../core/source/build-vector-index.mts';
import { resolveSourceOverflowOffset } from '../core/source/dds/overflow-offset.mts';
import { resolvePlacedImage } from '../core/source/ps/placed-image.mts';
import { findVectorAlias } from '../core/source/vector-aliases.mts';
import { createVectorUrlKeys } from '../core/source/vector-url-keys.mts';
import { createVectorAnalyzers } from './vector-analyzers.mts';

const url_keys = createVectorUrlKeys((value) => new URL(value));
const resolveVectorStyles = /* @__PURE__ */ createVectorPaintResolver({ urlKeys: url_keys });
const findLayer: PaintLookupPorts['findLayer'] = (index, url) => findVectorAlias(index, url_keys(url));
const resolveUnpaintedBackground = /* @__PURE__ */ createUnpaintedBackgroundResolver({
  urlKeys: url_keys,
  resolveVectorStyles,
});
const resolveShapeSlicePaint = /* @__PURE__ */ createShapeSlicePaintResolver({ urlKeys: url_keys });
const resolveImageStyles = /* @__PURE__ */ createImageStylesResolver({ findLayer, resolveVectorStyles });
const resolveDividerStyles = /* @__PURE__ */ createDividerStylesResolver({ findLayer, resolveVectorStyles });
const resolvePlainShapeImage = /* @__PURE__ */ createPlainShapeImageResolver({ urlKeys: url_keys });
const resolveProgressImage = /* @__PURE__ */ createProgressImageResolver({ findLayer, urlKeys: url_keys });
const resolveThinLineImage = /* @__PURE__ */ createThinLineImageResolver({ urlKeys: url_keys });

const buildLayerDataIndex = (data: unknown) =>
  // One analyzer table per build keeps the wiring lazy: the table is created only when
  // the Background entry builds an index, never at module load. The tree converter
  // binds the resolvers separately and does not reach the index-only analyzers.
  buildVectorIndex(data, createVectorAnalyzers({ urlKeys: url_keys, resolveVectorStyles }));

export {
  buildLayerDataIndex,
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
};
