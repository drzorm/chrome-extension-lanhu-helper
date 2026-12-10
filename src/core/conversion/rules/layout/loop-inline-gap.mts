import { findVectorAlias } from '../../../source/vector-aliases.mts';
import { readVectorFact, scanVectorFacts, type VectorAliasIndex } from '../../../source/vector-index.mts';
import { readSignedPixelLength } from '../../../style/box-lengths.mts';
import type { ConvertedNode } from '../../converted-node.mts';

// A loop instance can override only the arrow image of a row while the schema
// keeps the template's text slot width and arrow margin. Remember the source
// export frame of a bound image so the row can place it from source geometry.
type SourceFrame = { x: number; y: number; width: number; height: number };
export interface LoopPaddedDecoration {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  pointerEvents: 'none';
  background: string;
}
type LayerIndex = VectorAliasIndex | null | undefined;
interface ExportedLayer {
  id?: unknown;
  type?: unknown;
  exportable?: unknown;
  isVisible?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  layerOriginFrame?: unknown;
  ddsImage?: { imageUrl?: unknown };
  image?: { imageUrl?: unknown };
}
interface InlineTextRecord {
  frame: SourceFrame;
}
interface SourceRecord {
  frame: SourceFrame;
  paint?: SourceFrame;
  exportImage?: string;
}
const sourceFrames = new WeakMap<ConvertedNode, SourceRecord>();
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const neutralGaps: readonly unknown[] = [0, '0', '0px', 'normal'];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const cleanUrl = (url: string): string => url.split(/[?#]/)[0];
const urlKeys = (url: string): string[] => {
  const clean = cleanUrl(url);
  const pathname = clean.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '');
  const basename = clean.split('/').pop() || '';
  return [...new Set([url, clean, pathname, basename])].filter(Boolean);
};
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object';
const readFrame = (frame: unknown): SourceFrame | null => {
  if (!isRecord(frame)) return null;
  const box = frame;
  if (!frameKeys.every((key) => finite(box[key]))) return null;
  if ((box.width as number) <= 0 || (box.height as number) <= 0) return null;
  return { x: box.x as number, y: box.y as number, width: box.width as number, height: box.height as number };
};

const exportedSource = (url: string, index: LayerIndex): SourceRecord | null => {
  if (!index) return null;
  const layer = findVectorAlias(index, urlKeys(url));
  if (!isRecord(layer)) return null;
  const candidate: ExportedLayer = layer;
  const frame = readFrame(candidate.layerOriginFrame);
  const source = typeof candidate.ddsImage?.imageUrl === 'string' ? cleanUrl(candidate.ddsImage.imageUrl) : null;
  if (
    !frame ||
    candidate.exportable !== true ||
    candidate.isVisible === false ||
    candidate.rotation ||
    candidate.isFlippedHorizontal ||
    candidate.isFlippedVertical ||
    candidate.hasClippingMask ||
    !['layer-group', 'shape', 'bitmap'].some((type) => type === candidate.type) ||
    source !== cleanUrl(url)
  )
    return null;
  // A complete export plus a larger source paint frame is the padded-image proof:
  // the layout box stays logical and a 32px export is drawn as an absolute decoration.
  const evidence = typeof candidate.id === 'string' ? readVectorFact(index, 'image', candidate.id) : null;
  const paint = evidence && typeof evidence === 'object' ? readFrame(evidence.paint) : null;
  const exportImage = typeof candidate.image?.imageUrl === 'string' ? cleanUrl(candidate.image.imageUrl) : undefined;
  const padded =
    paint &&
    exportImage &&
    (paint.width > frame.width || paint.height > frame.height) &&
    paint.x <= frame.x + 1e-6 &&
    paint.y <= frame.y + 1e-6 &&
    paint.x + paint.width >= frame.x + frame.width - 1e-6 &&
    paint.y + paint.height >= frame.y + frame.height - 1e-6
      ? { paint, exportImage }
      : null;
  return { frame, ...(padded || {}) };
};

// Called only for a loop-bound image; static images keep their own schema node.
export const rememberLoopImageSource = (node: ConvertedNode, url: unknown, index: LayerIndex): void => {
  if (typeof url !== 'string' || !url) return;
  const record = exportedSource(url, index);
  if (record) sourceFrames.set(node, record);
};

const findInlineText = (index: LayerIndex, text: string): InlineTextRecord | null => {
  if (!index) return null;
  const hits: SourceFrame[] = [];
  scanVectorFacts(index, 'inline', (_key, entry) => {
    if (!entry || entry.kind !== 'text' || entry.text !== text) return;
    const frame = readFrame(entry.frame);
    if (frame) hits.push(frame);
  });
  return hits.length === 1 ? { frame: hits[0] } : null;
};

const shiftedMargin = (style: Record<string, unknown>, delta: number, textWidth: number): string | null => {
  if (style.boxSizing !== undefined && style.boxSizing !== 'border-box') return null;
  if (style.position !== undefined && style.position !== 'static') return null;
  if (style.transform !== undefined) return null;
  if (
    ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'order', 'minWidth', 'maxWidth', 'alignSelf'].some(
      (key) => style[key] !== undefined
    )
  )
    return null;
  if (style.marginLeft !== undefined || style.marginRight !== undefined) return null;
  if (typeof style.margin !== 'string') return null;
  const tokens = style.margin.trim().split(/\s+/);
  if (tokens.length !== 4) return null;
  const [top, right, bottom, left] = tokens.map(readSignedPixelLength);
  if (!finite(top) || !finite(right) || !finite(bottom) || !finite(left)) return null;
  const nextLeft = left + delta;
  const nextRight = right - delta;
  if (Math.abs(nextLeft) > textWidth + 64 || Math.abs(nextRight) > textWidth + 64) return null;
  return [tokens[0], `${nextRight}px`, tokens[2], `${nextLeft}px`].join(' ');
};

// Move a proven bound image to its source offset while keeping the row's margin
// box width: the left margin absorbs the delta and the trailing margin gives it back.
export const applyLoopInlineGaps = (row: ConvertedNode, index: LayerIndex): void => {
  const children = Array.isArray(row.children) ? row.children : [];
  if (children.length < 2) return;
  const style = row.style || {};
  if (style.display !== 'flex' || style.flexDirection !== 'row') return;
  if (style.flexWrap !== undefined && style.flexWrap !== 'nowrap') return;
  if (['gap', 'rowGap', 'columnGap'].some((key) => style[key] !== undefined && !neutralGaps.includes(style[key])))
    return;
  for (let i = 1; i < children.length; i += 1) {
    const image = children[i];
    const text = children[i - 1];
    const source = sourceFrames.get(image);
    if (!source || image.type !== 'image' || text.type !== 'text') continue;
    if (typeof text.text !== 'string' || !text.text) continue;
    if (text.style?.whiteSpace !== 'nowrap') continue;
    const textWidth = readSignedPixelLength(text.style?.width);
    const imageWidth = readSignedPixelLength(image.style?.width);
    const imageHeight = readSignedPixelLength(image.style?.height);
    if (textWidth === null || !(textWidth > 0) || imageWidth === null || imageHeight === null) continue;
    if (!text.bounds || !image.bounds) continue;
    const boundsGap = (image.bounds.left as number) - (text.bounds.left as number);
    if (!finite(boundsGap) || !(boundsGap > 0)) continue;
    const record = findInlineText(index, text.text);
    if (!record) continue;
    const gap = source.frame.x - record.frame.x;
    if (!(gap > 0) || gap > textWidth + 64) continue;
    if (Math.abs(source.frame.y - record.frame.y) > 8) continue;
    if (Math.abs(source.frame.width - imageWidth) > 1e-6 || Math.abs(source.frame.height - imageHeight) > 1e-6)
      continue;
    const delta = gap - boundsGap;
    if (!finite(delta) || Math.abs(delta) < 1e-6 || Math.abs(delta) > 64) continue;
    const margin = shiftedMargin(image.style, delta, textWidth);
    if (margin) image.style.margin = margin;
  }
  for (const image of children) {
    const source = sourceFrames.get(image);
    if (!source?.paint || !source.exportImage || image.type !== 'image' || image.children?.length) continue;
    if (typeof image.src !== 'string' || cleanUrl(image.src) !== source.exportImage) continue;
    const style = image.style;
    if (style.boxSizing !== undefined && style.boxSizing !== 'border-box') continue;
    if (style.transform !== undefined) continue;
    if (['background', 'backgroundImage', 'overflow', 'overflowX', 'overflowY'].some((key) => style[key] !== undefined))
      continue;
    if (style.position !== undefined && style.position !== 'static') continue;
    if (style.display !== undefined && style.display !== 'block') continue;
    if (['minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'flexBasis'].some((key) => style[key] !== undefined))
      continue;
    const width = readSignedPixelLength(style.width),
      height = readSignedPixelLength(style.height);
    const { frame, paint } = source;
    if (width === null || height === null) continue;
    if (Math.abs(width - frame.width) > 1e-6 || Math.abs(height - frame.height) > 1e-6) continue;
    if (!(paint.width > frame.width) && !(paint.height > frame.height)) continue;
    const pad = Math.max(
      frame.x - paint.x,
      frame.y - paint.y,
      paint.x + paint.width - frame.x - frame.width,
      paint.y + paint.height - frame.y - frame.height
    );
    if (!(pad > 0) || pad > 16) continue;
    const src = image.src;
    image.type = 'block';
    delete image.src;
    style.position = 'relative';
    style.minWidth = width;
    image.children = [
      {
        treeKey: `${image.treeKey}/pad0`,
        id: '',
        type: 'block',
        className: 'background-decoration_1',
        style: {
          position: 'absolute',
          left: paint.x - frame.x,
          top: paint.y - frame.y,
          width: paint.width,
          height: paint.height,
          pointerEvents: 'none',
          background: `url(${JSON.stringify(src)}) 0 0 / 100% 100% no-repeat`,
        } satisfies LoopPaddedDecoration,
        children: [],
      },
    ];
  }
};
