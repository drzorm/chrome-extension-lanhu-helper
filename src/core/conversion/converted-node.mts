import type { DesignNodeType } from '../source/dds/node-fields.mts';

// Compiled conversion provenance. Unknown fields and raw source values are not
// projected away; this describes existing writes, not a serialized allowlist.
export interface ConversionProvenance extends Record<string, unknown> {
  sourceImage?: unknown;
  sourceBackgroundSize?: unknown;
  sourceStyle?: Record<string, unknown>;
  exportLayerId?: unknown;
  rasterizedText?: readonly unknown[];
}

// Internal conversion shape, not a serializer or a public field allowlist.
export interface ConvertedBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface ConvertedNode {
  treeKey: string;
  id: string;
  type: DesignNodeType;
  // Parsed DDS nodes carry this field; recovered source page bands do not.
  className?: unknown;
  style: Record<string, unknown>;
  children: ConvertedNode[];
  bounds?: ConvertedBounds;
  layerId?: string;
  convertedFrom?: ConversionProvenance;
  loopExpandedFrom?: unknown;
  loopItemCount?: number;
  loopTemplate?: true;
  text?: unknown;
  textFormat?: 'html';
  src?: unknown;
}
