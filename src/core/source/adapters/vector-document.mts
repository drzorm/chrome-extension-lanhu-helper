import type { RawLayer, RawLayerDocument, RawLayerIndex } from '../layer-index.mts';
import { indexRawLayers } from '../layer-index.mts';
import type { PsSourceBounds } from '../ps/placed-image.mts';

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}
// A structural view of the raw vector document. Fields remain unknown until a
// rule's own gate reads them; the adapter does not clone or normalize layers.
export interface VectorLayer extends RawLayer {
  [key: string]: unknown;
  layers?: VectorLayer[];
  type?: string;
  ddsType?: unknown;
  _orgBounds?: PsSourceBounds | null;
  textInfo?: { text?: unknown };
  ddsOriginFrame?: Frame;
  layerOriginFrame: Frame;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  image?: { imageUrl?: unknown };
  isVisible?: unknown;
  isPage?: unknown;
  gradientCard?: unknown;
  cssSideBar?: unknown;
  cssLayerPaint?: unknown;
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface VectorDocument extends RawLayerDocument {
  board?: VectorLayer;
  ArtboardID?: unknown;
}
export type VectorChildren = Map<unknown, VectorLayer[]>;
export type VectorCounts = RawLayerIndex['idCounts'];
export interface AdaptedVectorDocument {
  document: VectorDocument | null | undefined;
  rawIndex: RawLayerIndex;
  nodes: VectorLayer[];
  childrenByParent: VectorChildren;
  counts: VectorCounts;
}

// The raw document stays by reference. Collection and identity indexes are the
// existing raw-layer facts; this is the source adapter, not a runtime validator.
export const adaptVectorDocument = (value: unknown): AdaptedVectorDocument => {
  const document = value as VectorDocument | null | undefined;
  const rawIndex = indexRawLayers(document);
  return {
    document,
    rawIndex,
    nodes: rawIndex.nodes as VectorLayer[],
    childrenByParent: rawIndex.childrenByParent as VectorChildren,
    counts: rawIndex.idCounts,
  };
};
