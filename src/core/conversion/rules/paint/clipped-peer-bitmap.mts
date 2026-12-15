import { appendImageProcess } from '../../../assets/image-url.mts';
import type { DdsNode } from '../../../source/adapters/dds-conversion.mts';
import { readNodeImageSource } from '../../../source/dds/node-fields.mts';
import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';

type Style = Record<string, unknown>;
type Options = {
  layerDataIndex?: VectorFactIndex<'clippedPeer'> | null;
  imageScale?: number;
  imageFormat?: string;
};
const urlKey = (value: unknown) => (typeof value === 'string' ? value.split(/[?#]/)[0] : null);
const number = (value: unknown) => {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
};
const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;

// The paint may already be represented anywhere in the schema subtree; never
// duplicate an image the design already draws as a child.
const subtreeHasImage = (node: DdsNode, url: string) => {
  const stack = [...(node.children ?? [])];
  while (stack.length) {
    const child = stack.pop();
    if (!child) continue;
    if (urlKey(readNodeImageSource(child)) === url) return true;
    if (child.children?.length) stack.push(...child.children);
  }
  return false;
};

// A schema block for a PS clipping mask owns no image, while the clipped sibling
// bitmap is the only paint of the pair. Recover that bitmap as the block's own
// background only when the schema does not draw the same URL anywhere below it.
export const applyClippedPeerBitmap = (node: DdsNode, style: Style, options: Options): boolean => {
  if (node.type !== 'lanhublock' || node.layerId === undefined) return false;
  if (style.background !== undefined || style.backgroundImage !== undefined) return false;
  const fact = readVectorFact(options.layerDataIndex, 'clippedPeer', node.layerId);
  if (!fact || typeof fact.image !== 'string' || !fact.image) return false;
  const dims = node.rowDims;
  const left = number(dims?.left);
  const top = number(dims?.top);
  const width = number(dims?.width);
  const height = number(dims?.height);
  if (
    left === null ||
    top === null ||
    width === null ||
    height === null ||
    !near(left, fact.frame.x) ||
    !near(top, fact.frame.y) ||
    !near(width, fact.frame.width) ||
    !near(height, fact.frame.height)
  )
    return false;
  const url = urlKey(fact.image);
  if (!url || subtreeHasImage(node, url)) return false;
  const image =
    options.imageScale === 1
      ? fact.image
      : appendImageProcess(fact.image, fact.frame, options.imageScale ?? 1, options.imageFormat ?? 'png');
  style.backgroundImage = `url("${image}")`;
  style.backgroundSize = '100% 100%';
  style.backgroundPosition = '0 0';
  style.backgroundRepeat = 'no-repeat';
  return true;
};
