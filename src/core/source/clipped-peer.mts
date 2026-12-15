import { isFiniteNumber as finite } from '../style/css-values.mts';

// A PS clipping mask can own a sibling bitmap: the mask is the schema node, the
// bitmap is the paint. LaHu exports the pair as separate layers, so the schema
// block for the mask has no image of its own while the bitmap is only visible
// through it. This evidence records that unique peer and its paint frame.
export interface ClippedPeerEvidence {
  maskId: unknown;
  image: string;
  frame: { x: number; y: number; width: number; height: number };
}

interface ClippedLayer {
  id?: unknown;
  layers?: unknown;
  clipped?: unknown;
  isClippingMask?: unknown;
  ddsImages?: { orgUrl?: unknown } | null;
  ddsImage?: { imageUrl?: unknown } | null;
  layerOriginFrame?: { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null;
  realFrame?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown } | null;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
}

const isLayer = (value: unknown): value is ClippedLayer => value !== null && typeof value === 'object';
const frame = (layer: ClippedLayer): { x: number; y: number; width: number; height: number } | null => {
  const origin = layer.layerOriginFrame;
  if (origin && finite(origin.x) && finite(origin.y) && finite(origin.width) && finite(origin.height))
    return { x: origin.x, y: origin.y, width: origin.width, height: origin.height };
  const real = layer.realFrame;
  if (real && finite(real.left) && finite(real.top) && finite(real.width) && finite(real.height))
    return { x: real.left, y: real.top, width: real.width, height: real.height };
  if (finite(layer.left) && finite(layer.top) && finite(layer.width) && finite(layer.height))
    return { x: layer.left, y: layer.top, width: layer.width, height: layer.height };
  return null;
};
const sameFrame = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
) =>
  Math.abs(a.x - b.x) <= 0.5 &&
  Math.abs(a.y - b.y) <= 0.5 &&
  Math.abs(a.width - b.width) <= 0.5 &&
  Math.abs(a.height - b.height) <= 0.5;
const imageOf = (layer: ClippedLayer) => {
  const image = layer.ddsImages?.orgUrl ?? layer.ddsImage?.imageUrl;
  return typeof image === 'string' && image ? image : null;
};

// Only a group with exactly one clipping mask and one clipped bitmap sibling can
// prove the pairing; PS aliases repeat the same group, so the publisher compares
// copies instead of requiring a globally unique id.
export const compileClippedPeer = (node: ClippedLayer): ClippedPeerEvidence | null => {
  if (!Array.isArray(node.layers) || node.layers.length < 2) return null;
  const layers = node.layers.filter(isLayer);
  const peers = layers.filter((layer) => layer.clipped === true);
  const masks = layers.filter((layer) => layer.isClippingMask === true);
  if (peers.length !== 1 || masks.length !== 1) return null;
  const peer = peers[0];
  const mask = masks[0];
  if (peer === mask || !mask.id || !peer.id) return null;
  const peerFrame = frame(peer);
  const maskFrame = frame(mask);
  const image = imageOf(peer);
  if (!peerFrame || !maskFrame || !image || !sameFrame(peerFrame, maskFrame)) return null;
  return { maskId: mask.id, image, frame: peerFrame };
};
