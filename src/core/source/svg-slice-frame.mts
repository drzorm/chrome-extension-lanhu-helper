import { isFiniteNumber as finite } from '../style/css-values.mts';

// Raw frame reported by the schema/PS layer and the parent group frame used by
// the design export. A slice section can carry a stale frame outside its parent
// group; only the explicit source geometry below proves the parent slot target.
export interface SvgSliceFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SvgSliceFrameEvidence {
  svgUrl: string;
  image: string;
  width: number;
  height: number;
  offset: { x: number; y: number };
  sourceFrame: SvgSliceFrame;
  parentFrame: SvgSliceFrame;
}

export interface SvgSliceFrameSource {
  layerId: string | number;
  evidence: SvgSliceFrameEvidence;
}

interface SliceLayer {
  id?: unknown;
  type?: unknown;
  visible?: unknown;
  clipped?: unknown;
  opacity?: unknown;
  isSlice?: unknown;
  blendOptions?: { mode?: unknown } | null;
  layers?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  images?: { svg?: unknown } | null;
  ddsImages?: { orgUrl?: unknown } | null;
}

const record = (value: unknown): value is SliceLayer =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const frameOf = (value: unknown): SvgSliceFrame | null => {
  if (!record(value)) return null;
  const { left, top, width, height } = value;
  if (![left, top, width, height].every(finite)) return null;
  if ((width as number) <= 0 || (height as number) <= 0) return null;
  return { x: left as number, y: top as number, width: width as number, height: height as number };
};

const inside = (inner: SvgSliceFrame, outer: SvgSliceFrame) =>
  inner.x >= outer.x - 0.001 &&
  inner.y >= outer.y - 0.001 &&
  inner.x + inner.width <= outer.x + outer.width + 0.001 &&
  inner.y + inner.height <= outer.y + outer.height + 0.001;

const separated = (left: SvgSliceFrame, right: SvgSliceFrame) =>
  left.x + left.width <= right.x + 0.001 ||
  left.x >= right.x + right.width - 0.001 ||
  left.y + left.height <= right.y + 0.001 ||
  left.y >= right.y + right.height - 0.001;

const overlaps = (left: SvgSliceFrame, right: SvgSliceFrame) =>
  left.x < right.x + right.width - 0.001 &&
  left.x + left.width > right.x + 0.001 &&
  left.y < right.y + right.height - 0.001 &&
  left.y + left.height > right.y + 0.001;

const neutralParent = (parent: SliceLayer) => {
  if (parent.type !== 'layerSection' && parent.type !== 'layer-group') return false;
  if (parent.visible === false || parent.clipped === true) return false;
  if (parent.opacity !== undefined && parent.opacity !== 100) return false;
  const blend = parent.blendOptions;
  if (blend !== undefined && blend !== null) {
    if (!record(blend)) return false;
    if (blend.mode !== undefined && blend.mode !== 'passThrough' && blend.mode !== 'normal') return false;
  }
  return true;
};

// A visible slice section whose own frame lies completely outside a visible
// parent group cannot paint in the design. When the parent group also contains
// a visible sibling inside its own frame and the slice's dimensions fit a free
// slot at the group's top-left corner without overlapping any visible sibling,
// the parent group frame is the only source-owned placement for the slice.
export const compileSvgSliceFrames = (document: unknown): SvgSliceFrameSource[] => {
  const data = document as { board?: unknown } | null | undefined;
  const board = data?.board;
  if (!record(board) || !Array.isArray(board.layers)) return [];
  const found = new Map<string, SvgSliceFrameSource>();
  const conflicts = new Set<string>();
  const seen = new Set<object>();
  const visit = (value: unknown, parent: SliceLayer | null) => {
    if (!record(value) || seen.has(value)) return;
    seen.add(value);
    if (
      Array.isArray(value.layers) &&
      value.type === 'layerSection' &&
      value.isSlice === true &&
      value.visible !== false &&
      value.clipped !== true &&
      (value.opacity === undefined || value.opacity === 100) &&
      (value.blendOptions == null ||
        value.blendOptions.mode === undefined ||
        value.blendOptions.mode === 'passThrough' ||
        value.blendOptions.mode === 'normal') &&
      (typeof value.id === 'string' || typeof value.id === 'number') &&
      String(value.id) !== ''
    ) {
      const candidate = value;
      const parentFrame = parent ? frameOf(parent) : null;
      const sourceFrame = frameOf(candidate);
      const svgUrl = candidate.images?.svg;
      const image = candidate.ddsImages?.orgUrl;
      if (
        parent &&
        parentFrame &&
        sourceFrame &&
        neutralParent(parent) &&
        typeof svgUrl === 'string' &&
        svgUrl &&
        typeof image === 'string' &&
        image &&
        Array.isArray(candidate.layers) &&
        candidate.layers.length === 0 &&
        separated(sourceFrame, parentFrame)
      ) {
        const parentChildren = Array.isArray(parent.layers) ? parent.layers : [];
        const visibleSiblings = parentChildren
          .filter((sibling) => sibling !== candidate && record(sibling) && sibling.visible !== false)
          .map((sibling) => frameOf(sibling))
          .filter((frame): frame is SvgSliceFrame => frame !== null);
        if (visibleSiblings.some((frame) => inside(frame, parentFrame))) {
          const target: SvgSliceFrame = {
            x: parentFrame.x,
            y: parentFrame.y,
            width: sourceFrame.width,
            height: sourceFrame.height,
          };
          if (inside(target, parentFrame) && !visibleSiblings.some((frame) => overlaps(target, frame))) {
            const offset = {
              x: parentFrame.x - sourceFrame.x,
              y: parentFrame.y - sourceFrame.y,
            };
            if (finite(offset.x) && finite(offset.y) && (offset.x !== 0 || offset.y !== 0)) {
              const evidence: SvgSliceFrameEvidence = {
                svgUrl,
                image,
                width: sourceFrame.width,
                height: sourceFrame.height,
                offset,
                sourceFrame,
                parentFrame,
              };
              const key = String(candidate.id);
              const existing = found.get(key);
              if (existing && JSON.stringify(existing.evidence) !== JSON.stringify(evidence)) conflicts.add(key);
              else if (!existing) found.set(key, { layerId: candidate.id as string | number, evidence });
            }
          }
        }
      }
    }
    if (!Array.isArray(value.layers)) return;
    for (const child of value.layers) visit(child, value);
  };
  visit(board, null);
  return [...found.entries()].filter(([key]) => !conflicts.has(key)).map(([, source]) => source);
};
