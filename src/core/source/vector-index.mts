import type { BitmapLeafEvidence, PageBandEvidence, VectorAnalyzers } from './build-vector-index.mts';
import type { ClippedPeerEvidence } from './clipped-peer.mts';
import type { PlainColorImageEvidence, SvgSliceEvidence } from './image-facts.mts';
import type { InnerGlowEvidence } from './inner-glow.mts';
import type { LabelLayerEvidence } from './label-layer.mts';
import type { OmittedLineEvidence } from './omitted-line.mts';
import type { FrameEffectFactRecord, TextEffectFactRecord } from './ps/layer-effects.mts';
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
  'artwork',
  'background',
  'bitmapLeaf',
  'box',
  'clippedPeer',
  'coveredText',
  'crop',
  'dividers',
  'export',
  'gradientStroke',
  'image',
  'inline',
  'innerGlow',
  'labelLayer',
  'merge',
  'notch',
  'omittedLine',
  'page',
  'placed',
  'plainColor',
  'pointText',
  'radius',
  'shape',
  'slice',
  'svgSlice',
  'textRotation',
  'unpainted',
  'wrapperShadow',
] as const;
export type VectorFactPrefix = (typeof VECTOR_FACT_PREFIXES)[number];

// Internal producer model, not a validator for received wire objects. Derive
// records from the actual analyzer ports so facts cannot drift from producers.
type Proof<Port extends keyof VectorAnalyzers> = NonNullable<ReturnType<VectorAnalyzers[Port]>>;
export interface VectorFactRecords {
  artwork: Proof<'compile_exported_artwork'>[number];
  background: Proof<'compile_source_background'>;
  bitmapLeaf: BitmapLeafEvidence;
  box: Proof<'compile_source_box'>;
  clippedPeer: ClippedPeerEvidence;
  coveredText: CoveredTextEvidence;
  crop: Proof<'compile_clipped_card_row'>;
  dividers: Proof<'compile_omitted_dividers'>;
  export: Proof<'compile_exported_slice'>;
  gradientStroke: Proof<'compile_ps_gradient_stroke'>;
  image: Proof<'compile_padded_image'>;
  inline: Proof<'compile_inline_box'>;
  innerGlow: InnerGlowEvidence;
  labelLayer: LabelLayerEvidence;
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
  slice: Proof<'compile_exported_mask_group'>;
  svgSlice: SvgSliceEvidence;
  textRotation: TextRotationEvidence;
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
