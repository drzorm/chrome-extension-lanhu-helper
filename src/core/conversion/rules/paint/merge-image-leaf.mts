import { scanVectorFacts, type VectorFactIndex } from '../../../source/vector-index.mts';
import type { ConvertedNode } from '../../converted-node.mts';

interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
interface Leaf {
  frame: { x: number; y: number; width: number; height: number };
  image: unknown;
  cropped?: true;
}
const inside = (frame: Leaf['frame'], bounds: Bounds) =>
  frame.x >= bounds.left - 0.5 &&
  frame.y >= bounds.top - 0.5 &&
  frame.x + frame.width <= bounds.left + bounds.width + 0.5 &&
  frame.y + frame.height <= bounds.top + bounds.height + 0.5;

// A DDS merge export can include a downscaled QR bitmap while image-data still
// proves the original 116x116 leaf. Only a childless merge_image card with
// exactly one contained full-frame bitmap leaf gets the source leaf overlaid at
// its relative frame; a cropped leaf whose source layer box differs from its
// export frame is already part of the merge image and is not duplicated. The
// card background/border stays untouched.
export const applyMergeImageLeaf = (
  nextNode: ConvertedNode,
  index: VectorFactIndex<'bitmapLeaf'> | null | undefined,
  treePath: string
): void => {
  if (nextNode.type !== 'block' || nextNode.children.length || !nextNode.bounds) return;
  const background = nextNode.style.backgroundImage;
  if (typeof background !== 'string' || !background.includes('/merge_image/')) return;
  const bounds = nextNode.bounds;
  const leaves: Leaf[] = [];
  scanVectorFacts(index, 'bitmapLeaf', (_key, fact) => {
    if (fact && fact.image && inside(fact.frame, bounds)) leaves.push(fact);
  });
  if (leaves.length !== 1) return;
  const leaf = leaves[0];
  if (leaf.cropped) return;
  nextNode.style.position = 'relative';
  nextNode.children.push({
    treeKey: `${treePath}/bitmap-leaf`,
    id: '',
    type: 'block',
    className: 'source-bitmap-leaf',
    style: {
      position: 'absolute',
      left: leaf.frame.x - bounds.left,
      top: leaf.frame.y - bounds.top,
      width: leaf.frame.width,
      height: leaf.frame.height,
      backgroundImage: `url("${String(leaf.image)}")`,
      backgroundSize: '100% 100%',
      backgroundRepeat: 'no-repeat',
      pointerEvents: 'none',
      zIndex: 1,
    },
    children: [],
  });
};
