import type { AdjustedMapEvidence } from './adjusted-map.mts';
import type { BitmapLeafEvidence, PageBandEvidence, VectorAnalyzers } from './build-vector-index.mts';
import type { CenteredTextOverflowEvidence } from './centered-text-overflow.mts';
import type { ClippedGroupExportEvidence } from './clipped-group-export.mts';
import type { ClippedPeerEvidence } from './clipped-peer.mts';
import type { DashedBorderEvidence } from './dashed-border.mts';
import type { IconSvgEvidence } from './icon-svg.mts';
import type { PlainColorImageEvidence, SvgSliceEvidence } from './image-facts.mts';
import type { InlineGapEvidence } from './inline-gap.mts';
import type { InnerGlowEvidence } from './inner-glow.mts';
import type { LabelLayerEvidence } from './label-layer.mts';
import type { LoopItemLayoutEvidence } from './loop-item-layout.mts';
import type { LoopRowEvidence } from './loop-row.mts';
import type { MaskedImageEvidence } from './masked-image.mts';
import type { OmittedLineEvidence } from './omitted-line.mts';
import type { FrameEffectFactRecord, TextEffectFactRecord } from './ps/layer-effects.mts';
import type { SourceShadowEvidence } from './source-shadow.mts';
import type { SvgSliceFrameEvidence } from './svg-slice-frame.mts';
import type { ThinLineEvidence } from './thin-line.mts';
import type { resolveMergedRectangles } from './vector-merge-groups.mts';
import type { WrapperShadowEvidence } from './wrapper-shadow.mts';

// Evidence for a pure rotated text layer (source textInfo._orgTransform).
export interface TextRotationEvidence {
  angle: number;
  scale: number;
  width: number;
  height: number;
  text: string;
}

// A text layer painted before a later clipped/exported group whose mask covers
// the text frame; the group is painted above the text in source order.
export interface CoveredTextEvidence {
  groupId: unknown;
}

// The vector index is one mixed wire object: evidenced facts live under prefixed slots,
// while URL alias entries share the same object and are claimed by the same layer objects.
// Slot names are fixed here so a typo cannot silently disable a rule; the runtime list is
// imported by the wire test only, so it never reaches a bundle.
export const VECTOR_FACT_PREFIXES = [
  'adjustedMap',
  'artwork',
  'background',
  'bitmapLeaf',
  'box',
  'centeredTextOverflow',
  'clippedGroupExport',
  'clippedPeer',
  'coveredText',
  'crop',
  'dashedBorder',
  'dividers',
  'export',
  'gradientStroke',
  'iconSvg',
  'image',
  'inline',
  'inlineGap',
  'innerGlow',
  'innerGlowSvg',
  'labelLayer',
  'loopItem',
  'loopRow',
  'maskedImage',
  'merge',
  'notch',
  'omittedLine',
  'page',
  'placed',
  'plainColor',
  'pointText',
  'radius',
  'shape',
  'shapeGroupSvg',
  'shapeLayerPaint',
  'slice',
  'sourceShadow',
  'svgSlice',
  'svgSliceFrame',
  'textRotation',
  'thinLine',
  'unpainted',
  'wrapperShadow',
] as const;
export type VectorFactPrefix = (typeof VECTOR_FACT_PREFIXES)[number];

// Internal producer model, not a validator for received wire objects. Derive
// records from the actual analyzer ports so facts cannot drift from producers.
type Proof<Port extends keyof VectorAnalyzers> = NonNullable<ReturnType<VectorAnalyzers[Port]>>;
export interface VectorFactRecords {
  adjustedMap: AdjustedMapEvidence;
  artwork: Proof<'compile_exported_artwork'>[number];
  background: Proof<'compile_source_background'>;
  bitmapLeaf: BitmapLeafEvidence;
  box: Proof<'compile_source_box'>;
  centeredTextOverflow: CenteredTextOverflowEvidence;
  clippedGroupExport: ClippedGroupExportEvidence;
  clippedPeer: ClippedPeerEvidence;
  coveredText: CoveredTextEvidence;
  crop: Proof<'compile_clipped_card_row'>;
  dashedBorder: DashedBorderEvidence;
  dividers: Proof<'compile_omitted_dividers'>;
  export: Proof<'compile_exported_slice'>;
  gradientStroke: Proof<'compile_ps_gradient_stroke'>;
  iconSvg: IconSvgEvidence;
  image: Proof<'compile_padded_image'>;
  inline: Proof<'compile_inline_box'>;
  inlineGap: InlineGapEvidence;
  innerGlow: InnerGlowEvidence;
  innerGlowSvg: Proof<'compile_ps_inner_glow_svg'>;
  labelLayer: LabelLayerEvidence;
  loopItem: LoopItemLayoutEvidence;
  loopRow: LoopRowEvidence;
  maskedImage: MaskedImageEvidence;
  merge:
    | NonNullable<ReturnType<typeof resolveMergedRectangles>>
    | Proof<
        | 'resolve_responsive_panel'
        | 'resolve_merged_group'
        | 'resolve_mask_siblings'
        | 'resolve_transparent_menu'
        | 'resolve_mask_paint'
        | 'resolve_merged_plate'
      >;
  notch: Proof<'compile_notch_card'>;
  omittedLine: OmittedLineEvidence;
  page: PageBandEvidence;
  placed: Proof<'compile_placed_image'>;
  plainColor: PlainColorImageEvidence;
  pointText: Proof<'compile_ps_point_text'>;
  radius: Proof<'compile_flipped_radius'>;
  shape: Proof<'compile_rounded_shape'>;
  shapeGroupSvg: Proof<'compile_ps_shape_group_svg'>;
  shapeLayerPaint: Proof<'compile_ps_shape_layer_paint'>;
  slice: Proof<'compile_exported_mask_group'>;
  sourceShadow: SourceShadowEvidence;
  svgSlice: SvgSliceEvidence;
  svgSliceFrame: SvgSliceFrameEvidence;
  textRotation: TextRotationEvidence;
  thinLine: ThinLineEvidence;
  unpainted: Proof<'compile_unpainted_source'>;
  wrapperShadow: WrapperShadowEvidence;
}

// Conflict tombstones remain null; missing slots remain undefined. URL aliases
// still share the existing string dictionary, without normalizing wire data.
export type VectorFacts = {
  [Prefix in keyof VectorFactRecords as `${Prefix}:${string}`]?: VectorFactRecords[Prefix] | null;
} & {
  textEffects?: TextEffectFactRecord[];
  frameEffects?: FrameEffectFactRecord[];
};

// Alias entries keep the existing string index; the facts stay typed above.
// Runtime remains one object (the wire shape is fixed); these names let a reader state
// which side it consumes instead of implying every key is a typed fact.
export type VectorAliasValue = unknown;
export type VectorAliasIndex = Record<string, VectorAliasValue>;
export type VectorFactSlot<Prefix extends keyof VectorFactRecords> = `${Prefix}:${string}`;
export type VectorFactValue<Prefix extends keyof VectorFactRecords> = VectorFactRecords[Prefix] | null | undefined;
// A consumer can request just its producer-owned fact slots without requiring
// unrelated facts or URL aliases. This is a type view, not wire validation.
export type VectorFactIndex<Prefix extends keyof VectorFactRecords> = Pick<VectorFacts, VectorFactSlot<Prefix>>;
export interface VectorIndex extends VectorAliasIndex, VectorFacts {}

// One property read (including inherited slots) through the template-literal key
// (a Symbol id throws TypeError). Undefined identity returns undefined without touching
// the index, matching the `layerId === undefined` guards at the call sites.
export const readVectorFact = <Prefix extends keyof VectorFactRecords>(
  index: Readonly<Record<string, unknown>> | null | undefined,
  prefix: Prefix,
  id: unknown
): VectorFactValue<Prefix> => {
  if (index == null || id === undefined) return undefined;
  return index[`${prefix}:${id}` as VectorFactSlot<Prefix>] as VectorFactValue<Prefix>;
};

// Alias lookups stay untyped values: they are URL keys, not compiled evidence.
export const readVectorAlias = (
  index: Readonly<Record<string, unknown>> | null | undefined,
  key: string
): VectorAliasValue => (index == null ? undefined : index[key]);

// Iterate own enumerable slots for a fact prefix in Object.keys order. The
// consumer still sees one property read per matching slot; keys outside the
// prefix are skipped without being read. This is a read view, not a validator.
export const scanVectorFacts = <Prefix extends keyof VectorFactRecords>(
  index: Readonly<Record<string, unknown>> | null | undefined,
  prefix: Prefix,
  visit: (key: VectorFactSlot<Prefix>, value: VectorFactValue<Prefix>) => void
): void => {
  if (index == null) return;
  const marker = `${prefix}:`;
  for (const key of Object.keys(index)) {
    if (!key.startsWith(marker)) continue;
    visit(key as VectorFactSlot<Prefix>, index[key] as VectorFactValue<Prefix>);
  }
};

// The index leaves the Worker only as serialized JSON (session storage, or the relay
// push in test harnesses). Symbol-keyed runtime slots (conflict candidate lists) are
// not part of that persisted contract, so they are dropped after verification and
// before the index is stored or sent. Non-objects pass through.
export const stripRuntimeIndexSlots = (index: unknown) => {
  if (!index || typeof index !== 'object') return index;
  for (const symbol of Object.getOwnPropertySymbols(index)) {
    delete (index as Record<PropertyKey, unknown>)[symbol];
  }
  return index;
};
