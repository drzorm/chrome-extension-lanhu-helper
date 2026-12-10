import type { VectorFactIndex } from '../../../source/vector-index.mts';

type Style = Record<string, unknown>;
interface BitmapPaintNode {
  layerId?: unknown;
  children?: readonly unknown[];
  loopType?: unknown;
  loop?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface ConvertedBitmap {
  style: Style;
  bounds?: Bounds;
}
export interface BitmapPaintFrame {
  style: Pick<Bounds, 'left' | 'top' | 'width' | 'height'>;
  bounds: Bounds;
}
type Index = VectorFactIndex<'bitmapLeaf'>;

// The export frame may differ from the layer box by DDS export padding/rounding.
// Larger differences are deliberate scaling/cropping and stay with existing rules.
const MAX_FRAME_DELTA = 8;
// Resizing is only safe while the node still has the plain image geometry. Any
// paint/effect declaration keeps the original box instead of being reflowed.
const allowedStyleKeys = new Set(['position', 'left', 'top', 'width', 'height', 'zIndex', 'boxSizing']);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

// A DDS bitmap leaf can export its natural pixels at a frame different from the
// layer box (for example layer 33×33 @ (270,360), export 34×28 @ (269,365)).
// The exported frame is the actual paint; align an out-of-flow <img> to it only
// when the declared box still equals that layer frame and the export is a small
// correction. Flow images and deliberately scaled images keep their layout box.
export const alignBitmapPaintFrame = (
  node: BitmapPaintNode,
  index: Index | null | undefined,
  converted: ConvertedBitmap,
  src: unknown
): BitmapPaintFrame | null => {
  const entry = index?.[`bitmapLeaf:${node.layerId}`];
  const style = converted.style;
  const bounds = converted.bounds;
  const left = style.left;
  const top = style.top;
  const width = style.width;
  const height = style.height;
  if (
    !entry ||
    src !== entry.image ||
    node.children?.length ||
    node.loopType ||
    node.loop ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    style.position !== 'absolute' ||
    Object.keys(style).some((key) => !allowedStyleKeys.has(key)) ||
    !bounds ||
    !finite(bounds.left) ||
    !finite(bounds.top) ||
    !finite(bounds.width) ||
    !finite(bounds.height) ||
    !finite(left) ||
    !finite(top) ||
    !finite(width) ||
    !finite(height) ||
    width !== bounds.width ||
    height !== bounds.height
  )
    return null;
  const frame = entry.frame;
  if (!finite(frame.x) || !finite(frame.y) || !finite(frame.width) || !finite(frame.height)) return null;
  const delta = [frame.x - bounds.left, frame.y - bounds.top, frame.width - bounds.width, frame.height - bounds.height];
  if (!delta.every((value) => Math.abs(value) <= MAX_FRAME_DELTA) || delta.every((value) => value === 0)) return null;
  return {
    style: { left: left + delta[0], top: top + delta[1], width: frame.width, height: frame.height },
    bounds: { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
  };
};
