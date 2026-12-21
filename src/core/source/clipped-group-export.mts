import { isFiniteNumber as finite } from '../style/css-values.mts';

// A LayerSection exported as a larger bitmap than its logical frame, with an
// active source mask that clips the exported paint back to exactly that frame.
// The schema image node keeps the logical frame; browsers must draw the export
// at its native frame and let the logical box clip it instead of scaling it.
export interface ClippedGroupExportFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ClippedGroupExportEvidence {
  frame: ClippedGroupExportFrame;
  paint: ClippedGroupExportFrame;
  image: string;
}

export interface ClippedGroupExportSource {
  layerId: string | number;
  evidence: ClippedGroupExportEvidence;
}

interface BoundsLike {
  left?: unknown;
  top?: unknown;
  right?: unknown;
  bottom?: unknown;
}

interface LayerLike {
  [key: string]: unknown;
  id?: unknown;
  type?: unknown;
  visible?: unknown;
  isVisible?: unknown;
  clipped?: unknown;
  opacity?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  isClippingMask?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  hasExportDDSImage?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  _orgBounds?: unknown;
  realFrame?: unknown;
  mask?: unknown;
  layers?: unknown;
  blendOptions?: unknown;
  layerEffects?: unknown;
  ddsImages?: unknown;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const idOf = (value: unknown): string | number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value ? value : null;
  return null;
};

const boundsFrame = (value: unknown): ClippedGroupExportFrame | null => {
  if (!record(value)) return null;
  const { left, top, right, bottom } = value as BoundsLike;
  if (![left, top, right, bottom].every(finite)) return null;
  const width = (right as number) - (left as number);
  const height = (bottom as number) - (top as number);
  if (width <= 0 || height <= 0) return null;
  return { x: left as number, y: top as number, width, height };
};

const rectFrame = (value: unknown): ClippedGroupExportFrame | null => {
  if (!record(value)) return null;
  const { left, top, width, height } = value;
  if (![left, top, width, height].every(finite)) return null;
  if ((width as number) <= 0 || (height as number) <= 0) return null;
  return { x: left as number, y: top as number, width: width as number, height: height as number };
};

const close = (left: number, right: number, tolerance = 0.01) => Math.abs(left - right) <= tolerance;

const neutralBlend = (value: unknown): boolean => {
  if (value === undefined || value === null) return true;
  if (!record(value)) return false;
  const keys = Object.keys(value);
  if (keys.some((key) => key !== 'mode')) return false;
  return value.mode === undefined || value.mode === 'passThrough' || value.mode === 'normal';
};

const neutralLayer = (layer: LayerLike): boolean => {
  if (layer.type !== 'layerSection' || layer.hasExportDDSImage !== true) return false;
  if (layer.visible === false || layer.isVisible === false || layer.clipped === true) return false;
  if (layer.opacity !== undefined && layer.opacity !== 100) return false;
  if (layer.rotation || layer.isFlippedHorizontal === true || layer.isFlippedVertical === true) return false;
  if (layer.isClippingMask === true || layer.hasClippingMask === true || layer.shouldBreakMaskChain === true)
    return false;
  if (!neutralBlend(layer.blendOptions)) return false;
  if (layer.layerEffects !== undefined && layer.layerEffects !== null) {
    if (!record(layer.layerEffects) || Object.keys(layer.layerEffects).length > 0) return false;
  }
  return Array.isArray(layer.layers) && layer.layers.length > 0;
};

const clippedGroup = (layer: LayerLike): ClippedGroupExportEvidence | null => {
  if (!neutralLayer(layer)) return null;
  const frame = boundsFrame(layer._orgBounds);
  if (!frame) return null;
  const { left, top, width, height } = layer;
  if (
    !finite(left) ||
    !finite(top) ||
    !finite(width) ||
    !finite(height) ||
    !close(left, frame.x) ||
    !close(top, frame.y) ||
    !close(width, frame.width) ||
    !close(height, frame.height)
  )
    return null;
  const paint = rectFrame(layer.realFrame);
  const mask = record(layer.mask) ? boundsFrame(layer.mask.bounds) : null;
  const images = layer.ddsImages;
  if (!paint || !mask || !record(images)) return null;
  const image = images.orgUrl;
  if (typeof image !== 'string' || !/^https:\/\//.test(image)) return null;
  if (!(paint.width > frame.width + 1 || paint.height > frame.height + 1)) return null;
  const x0 = Math.max(paint.x, mask.x);
  const y0 = Math.max(paint.y, mask.y);
  const x1 = Math.min(paint.x + paint.width, mask.x + mask.width);
  const y1 = Math.min(paint.y + paint.height, mask.y + mask.height);
  if (!(x1 > x0 && y1 > y0)) return null;
  if (!close(x0, frame.x) || !close(y0, frame.y) || !close(x1 - x0, frame.width) || !close(y1 - y0, frame.height))
    return null;
  return { frame, paint, image };
};

// Flat info aliases repeat the same PS layer object; only the canonical board
// tree identifies a source group, and its id must be unique there.
export const compileClippedGroupExports = (document: unknown): ClippedGroupExportSource[] => {
  const data = document as { board?: unknown } | null | undefined;
  const board = data?.board;
  if (!record(board) || !Array.isArray(board.layers)) return [];
  const counts = new Map<string, number>();
  const seen = new Set<object>();
  const countIds = (value: unknown) => {
    if (!record(value) || seen.has(value)) return;
    seen.add(value);
    const id = idOf(value.id);
    if (id !== null) {
      const key = String(id);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (Array.isArray(value.layers)) for (const child of value.layers) countIds(child);
  };
  countIds(board);
  const found: ClippedGroupExportSource[] = [];
  const visited = new Set<object>();
  const visit = (value: unknown) => {
    if (!record(value) || visited.has(value)) return;
    visited.add(value);
    const layer = value as LayerLike;
    const id = idOf(layer.id);
    if (id !== null && counts.get(String(id)) === 1) {
      const evidence = clippedGroup(layer);
      if (evidence) found.push({ layerId: id, evidence });
    }
    if (Array.isArray(layer.layers)) for (const child of layer.layers) visit(child);
  };
  visit(board);
  return found;
};
