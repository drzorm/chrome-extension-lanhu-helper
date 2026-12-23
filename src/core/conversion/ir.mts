import type { DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import type { AssetIndex } from '../source/asset-index.mts';
import type { InlineTextEvidence } from '../source/box-evidence.mts';
import type { SideBarDecoration, StatusLabelDecoration } from '../source/vector-groups.mts';
import type { VectorAliasIndex, VectorFactRecords, VectorFactSlot, VectorFacts } from '../source/vector-index.mts';
import type { ConversionProvenance, ConvertedNode } from './converted-node.mts';
import type { ExpandedExportBackgroundDecoration } from './rules/layout/expanded-export-background.mts';
import type { GradientBorderShadowDecoration } from './rules/layout/gradient-border-shadow-background.mts';
import type { PaddedImageDecoration } from './rules/layout/image-consumption.mts';
import type { GutterStyle, LoopPosition } from './rules/layout/loop-gutters.mts';
import type { LoopPaddedDecoration } from './rules/layout/loop-inline-gap.mts';
import type { OmittedDividerDecoration } from './rules/layout/omitted-dividers.mts';
import type { ProgressDecoration } from './rules/layout/progress-image.mts';
import type { ThinLineDecoration } from './rules/layout/thin-line-image.mts';
import type { ExportEvidence } from './rules/paint/export-consumption.mts';
import type { ReparentedBitmapDecoration } from './rules/paint/reparented-bitmap.mts';
import type { ShapeLayerPaintDecoration } from './rules/paint/shape-layer-paint.mts';
import type { NotchDecoration } from './rules/paint/source-decoration.mts';
import type { LayerPaintDecoration } from './rules/paint/vector-paint.mts';

// Lightweight conversion IR. It names the raw references and per-run evidence
// ownership; it is not a normalized/cloned source model or a wire validator.
export interface ConversionInput {
  schema: SourceNode | null | undefined;
  imageData: unknown;
  options: ParseOptions;
}

export type SourceLayoutStyle = Record<string, unknown>;

// Per-node normalized execution context and raw public parse options share the
// same source/evidence ownership. These are type contracts only: normalizing
// scale/format, image indexing and default objects still happens at the original
// parser read sites, not in the source adapter or IR.
// Fact prefixes the recursive parser, style, image, child-finishing, preparation
// and page-band stages read through `layerDataIndex`, either directly or through
// the resolver ports below. Each prefix names its reader:
//   pointText (source-nowrap), bitmapLeaf (reparented-bitmap), gradientStroke,
//   shapeGroupSvg and notch (source-decoration), innerGlow (inner-glow, style and image stages),
//   innerGlowSvg (inner-glow-svg paint), shapeLayerPaint (shape-layer-paint),
//   plainColor (solid-background-image), svgSlice (inline-svg-slice),
//   iconSvg (icon-svg-image), coveredText and textRotation (parse-node), background (source-background),
//   export/artwork/slice (export-consumption), shape/unpainted (slice proofs,
//   plain-shape and progress images), merge (merged-styles), image (padded image,
//   loop-inline-gap), dividers (omitted-dividers), crop (clipped-card-row),
//   box (match-source-box), page (page-band), radius (flipped-radius) and
//   placed (placed-image), clippedPeer (clipped-peer-bitmap), labelLayer
//   (label-layer), loopRow (loop-item-style), maskedImage (masked-image-border),
//   sourceShadow (source-shadow), adjustedMap (adjusted-map),
//   clippedGroupExport (clipped-group-export-image), centeredTextOverflow
//   (centered-text-overflow), dashedBorder (ps-dashed-border), inlineGap
//   (inline-text-gap), thinLine (thin-line-image). textEffects/frameEffects
//   feed the text effect ports.
export type StageFactPrefix =
  | 'adjustedMap'
  | 'pointText'
  | 'bitmapLeaf'
  | 'gradientStroke'
  | 'shapeGroupSvg'
  | 'innerGlowSvg'
  | 'shapeLayerPaint'
  | 'notch'
  | 'innerGlow'
  | 'plainColor'
  | 'svgSlice'
  | 'iconSvg'
  | 'coveredText'
  | 'textRotation'
  | 'background'
  | 'export'
  | 'artwork'
  | 'slice'
  | 'shape'
  | 'unpainted'
  | 'merge'
  | 'image'
  | 'dividers'
  | 'omittedLine'
  | 'crop'
  | 'box'
  | 'clippedPeer'
  | 'clippedGroupExport'
  | 'centeredTextOverflow'
  | 'dashedBorder'
  | 'inlineGap'
  | 'labelLayer'
  | 'loopItem'
  | 'loopRow'
  | 'maskedImage'
  | 'page'
  | 'radius'
  | 'placed'
  | 'sourceShadow'
  | 'thinLine'
  | 'wrapperShadow';
// The conversion stages' simultaneous read requirements, not the whole producer
// index or a validator for raw wire: URL alias keys are read by the vector paint
// resolver and the alias lookups. In particular nowrap's kind-less fixedLine view
// is deliberately preserved alongside split-text's discriminated producer view.
export type StyleEvidenceIndex = VectorAliasIndex &
  Pick<VectorFacts, VectorFactSlot<StageFactPrefix> | 'textEffects' | 'frameEffects'> &
  Partial<
    Record<
      `inline:${string}`,
      (VectorFactRecords['inline'] & Pick<InlineTextEvidence, 'text' | 'frame' | 'fixedLine'>) | null
    >
  >;

// Owned by the execution IR, rather than reconstructed from rule function
// parameters. Source facts stay producer-owned and rule-local views stay small.
export interface StyleOptions {
  layerDataIndex?: StyleEvidenceIndex;
  imageData: AssetIndex;
  imageScale: number;
  imageFormat: string;
  sourceSchema?: SourceNode | null;
  sourceLayoutStyles?: ReadonlyMap<SourceNode, SourceLayoutStyle>;
  completeExports?: ReadonlyMap<SourceNode, ExportEvidence>;
  parentStyle?: GutterStyle & { display?: unknown; flexDirection?: string };
  loopPosition?: LoopPosition | null;
}
export type ParseOptions = Pick<
  StyleOptions,
  'layerDataIndex' | 'sourceSchema' | 'sourceLayoutStyles' | 'completeExports'
> & {
  imageData?: unknown;
  imageDataIndexed?: boolean;
  imageScale?: unknown;
  imageFormat?: unknown;
  omittedArtworkNodes?: ReadonlySet<object>;
  treePath?: string;
  parentStyle?: GutterStyle & { flexDirection?: string };
  loopPosition?: LoopPosition | null;
};

// The parser establishes these fields at its existing read sites. This is not a
// new normalization pass: no extra defaults, reads or copies happen for this type.
export interface NodeParseContext extends StyleOptions {
  imageDataIndexed: true;
  treePath: string;
  omittedArtworkNodes?: ReadonlySet<object>;
}

// The exported-paint branch compiles this placement in resolve-node-style.
export interface ExportPaintDecoration {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  pointerEvents: 'none';
  background: string;
  backgroundSize: '100% 100%';
}
// Producer-owned style registry used by the runtime batch discriminant below.
// Raw vector decorationNodes keep their existing spread semantics; naming
// their wire variant does not claim CSS or rule-specific evidence validation.
export interface CompiledDecorationStyles {
  exportPaint: ExportPaintDecoration;
  notch: NotchDecoration;
  reparentedBitmap: ReparentedBitmapDecoration;
  progress: ProgressDecoration;
  paddedImage: PaddedImageDecoration;
  omittedDivider: OmittedDividerDecoration;
  loopPadded: LoopPaddedDecoration;
  layerPaint: LayerPaintDecoration;
  gradientBorderShadow: GradientBorderShadowDecoration;
  expandedExportBackground: ExpandedExportBackgroundDecoration;
  shapeLayerPaint: ShapeLayerPaintDecoration;
  sideBar: SideBarDecoration;
  thinLine: ThinLineDecoration;
  statusLabel: StatusLabelDecoration;
}

// Internal runtime IR. Tags belong to wrappers, never to source styles or the
// final output nodes. Raw mixed-wire values use a distinct, unproven variant.
export type CompiledDecorationRule = keyof CompiledDecorationStyles;
export type CompiledDecorationIR = {
  [Rule in CompiledDecorationRule]: {
    readonly kind: 'compiled';
    readonly rule: Rule;
    readonly values: readonly CompiledDecorationStyles[Rule][];
  };
}[CompiledDecorationRule];
export type CompiledDecoration = CompiledDecorationStyles[CompiledDecorationRule];
// Raw wire decorations are intentionally not validated; JSON values and the
// primitive/null spread inputs stay accepted by this view.
export type WireDecoration = object | string | number | boolean | null | undefined;
export type DecorationValue = CompiledDecoration | WireDecoration;
export interface WireDecorationIR {
  readonly kind: 'wire';
  readonly values: readonly WireDecoration[];
}
export type DecorationIR = CompiledDecorationIR | WireDecorationIR;

// Tag the batch, not every style: this preserves array identity, sparse slots,
// custom map/species behavior and the original number/order of element reads.
export const compiledDecorations = <Rule extends CompiledDecorationRule>(
  rule: Rule,
  values: readonly CompiledDecorationStyles[Rule][]
): { readonly kind: 'compiled'; readonly rule: Rule; readonly values: readonly CompiledDecorationStyles[Rule][] } => ({
  kind: 'compiled',
  rule,
  values,
});
export const wireDecorations = (values: readonly WireDecoration[]): WireDecorationIR => ({ kind: 'wire', values });

export interface NodeImageResult {
  imageDecorations: DecorationIR;
  emptyPaint: boolean;
}

// Stage IR between source analysis and recursive conversion. Maps are keyed by
// raw object identity and stay owned by one conversion run.
export interface PreparedSourceTree {
  sourceLayoutStyles: Map<SourceNode, SourceLayoutStyle>;
  completeExports: Map<SourceNode, ExportEvidence>;
  omittedArtworkNodes: Set<SourceNode>;
}

// Result of ordered style/paint matching, before image fallback and recursive
// children. The union is keyed by the existing `convertedFrom` write, which every
// evidence branch produces and the plain paint branch does not; no runtime field is
// added. `convertedFrom` is provenance, not a rule discriminator, so the optional
// flags/decorations do not form a complete per-rule runtime union without a new tag.
// DecorationIR tags the batch separately: raw values are never mutated/tagged,
// and a wire batch is not promoted to compiled proof merely by being JSON data.
export interface NodeStylePlain {
  style: Record<string, unknown>;
}
export interface NodeStyleEvidence {
  style: Record<string, unknown>;
  convertedFrom: ConversionProvenance;
  decorations?: DecorationIR;
  flattened?: true;
  emptyPaint?: boolean;
}
export type NodeStyleResult = (NodeStylePlain | NodeStyleEvidence) & { restoredChildren?: SourceNode[] };

export type ConversionResult = ConvertedNode[];
