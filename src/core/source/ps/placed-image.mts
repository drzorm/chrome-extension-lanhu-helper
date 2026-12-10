import type { VectorFactIndex } from '../vector-index.mts';

const frameKeys = ['x', 'y', 'width', 'height'] as const;
type OriginFrame = Partial<Record<(typeof frameKeys)[number], unknown>>;
type ValidFrame = Record<(typeof frameKeys)[number], number>;
interface SourceFrame {
  x?: unknown;
  y?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
}
// Shared raw PS bounds view, before either consumer's numeric/geometry gates.
export interface PsSourceBounds {
  left?: unknown;
  top?: unknown;
  right?: unknown;
  bottom?: unknown;
}
interface PlacedLayer {
  smartObject?: { realFrame?: SourceFrame; transform?: unknown };
  realFrame?: SourceFrame;
  layerOriginFrame?: OriginFrame;
  _orgBounds?: PsSourceBounds | null;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  isVisible?: unknown;
  ddsImage?: { imageUrl?: unknown };
  image?: { imageUrl?: unknown };
  ddsImages?: { orgUrl?: unknown };
}

// Read the linked canvas and visible transform quad without changing their
// original coordinate space. A rotated/skewed or insufficiently large asset stays a bitmap.
export const compilePlacedImage = (layer: PlacedLayer) => {
  // biome-ignore lint/complexity/useOptionalChain: retain falsy source behavior
  const so = layer && layer.smartObject;
  // biome-ignore lint/complexity/useOptionalChain: retain falsy source behavior
  const rawFrame = layer.realFrame || (so && so.realFrame);
  const frame = rawFrame
    ? { x: rawFrame.x ?? rawFrame.left, y: rawFrame.y ?? rawFrame.top, width: rawFrame.width, height: rawFrame.height }
    : null;
  // biome-ignore lint/complexity/useOptionalChain: retain falsy source behavior
  const quad = so && so.transform;
  // biome-ignore lint/complexity/useOptionalChain: retain falsy source behavior
  const bounds = layer && layer.layerOriginFrame;
  const finiteBox = (box: OriginFrame | null | undefined): box is ValidFrame =>
    Boolean(
      box &&
        frameKeys.every((key) => Number.isFinite(box[key])) &&
        (box.width as number) > 0 &&
        (box.height as number) > 0
    );
  // PS layers carry _orgBounds/left/top instead of a Sketch-style origin frame.
  const fromOrg = layer._orgBounds
    ? {
        x: layer._orgBounds.left,
        y: layer._orgBounds.top,
        width: (layer._orgBounds.right as number) - (layer._orgBounds.left as number),
        height: (layer._orgBounds.bottom as number) - (layer._orgBounds.top as number),
      }
    : null;
  const fromFlat = { x: layer.left, y: layer.top, width: layer.width, height: layer.height };
  const origin = finiteBox(bounds) ? bounds : finiteBox(fromOrg) ? fromOrg : finiteBox(fromFlat) ? fromFlat : null;
  // The linked frame may start above the artboard origin, so allow negative offsets.
  if (
    !so ||
    !frame ||
    !Array.isArray(quad) ||
    quad.length !== 8 ||
    !quad.every((value): value is number => Number.isFinite(value)) ||
    !finiteBox(frame) ||
    !origin ||
    layer.isVisible === false
  )
    return null;
  const visible: ValidFrame = origin;
  const [x1, y1, x2, y2, x3, y3, x4, y4] = quad;
  const close = (a: number, b: number) => Math.abs(a - b) < 0.75;
  if (
    !close(x1, visible.x) ||
    !close(y1, visible.y) ||
    !close(x2, visible.x + visible.width) ||
    !close(y2, visible.y) ||
    !close(x3, visible.x + visible.width) ||
    !close(y3, visible.y + visible.height) ||
    !close(x4, visible.x) ||
    !close(y4, visible.y + visible.height)
  )
    return null;
  if (frame.width < visible.width * 4 || frame.height < visible.height * 4) return null;
  const image = layer.ddsImage?.imageUrl || layer.image?.imageUrl || layer.ddsImages?.orgUrl;
  if (!image) return null;
  return {
    image,
    frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
    offset: { x: x1 - frame.x, y: y1 - frame.y },
  };
};

// This is the validated producer's wire view, not a new runtime validator. Keep
// the existing object check (and native behavior for malformed snapshots) intact.
type PlacedIndex = VectorFactIndex<'placed'>;

// Placed evidence is index data, not a live resource lookup.
export const resolvePlacedImage = (
  node: { layerId?: unknown } | null | undefined,
  index: PlacedIndex | null | undefined
) => {
  const placed = node?.layerId && index ? index[`placed:${node.layerId}`] : null;
  return placed && typeof placed === 'object' ? placed : null;
};
