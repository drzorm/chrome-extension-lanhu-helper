import type { OmittedLineEvidence } from '../../source/omitted-line.mts';
import { readVectorFact, type VectorFactIndex } from '../../source/vector-index.mts';
import type { ConvertedNode } from '../converted-node.mts';

// Source-only border lines have no schema node. This pass attaches one to the
// nearest schema ancestor that represents the omitted group's descendants and
// contains the source group; geometry alone never owns a line.
type OwnerNode = ConvertedNode & { bounds: NonNullable<ConvertedNode['bounds']> };
type LineIndex = VectorFactIndex<'omittedLine'>;
const contains = (box: OwnerNode['bounds'], frame: { x: number; y: number; width: number; height: number }) =>
  frame.x >= box.left - 1e-6 &&
  frame.y >= box.top - 1e-6 &&
  frame.x + frame.width <= box.left + box.width + 1e-6 &&
  frame.y + frame.height <= box.top + box.height + 1e-6;
const overlaps = (box: OwnerNode['bounds'], frame: { x: number; y: number; width: number; height: number }) =>
  box.left < frame.x + frame.width &&
  box.left + box.width > frame.x &&
  box.top < frame.y + frame.height &&
  box.top + box.height > frame.y;
const hasBackground = (node: ConvertedNode) =>
  ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'].some(
    (key) => node.style[key] !== undefined
  );
const withAlpha = (color: string, coverage: number) => {
  const match = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!match) return color;
  const parts = match[1].split(',').map((part) => Number(part.trim()));
  if (parts.length < 3 || parts.some((part) => !Number.isFinite(part))) return color;
  const alpha = (parts.length > 3 ? parts[3] : 1) * coverage;
  return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${Math.round(alpha * 1000) / 1000})`;
};
const isNeutralOwner = (node: ConvertedNode) =>
  !hasBackground(node) &&
  !node.style.transform &&
  !node.style.filter &&
  !node.style.backdropFilter &&
  !node.style.mask &&
  !node.style.maskImage &&
  !node.style.clipPath &&
  !node.style.mixBlendMode &&
  !node.style.isolation &&
  (node.style.opacity === undefined || node.style.opacity === 1);

// Only a schema ancestor covering the source group and the line may own the
// decoration. A child that overlaps the line keeps its own paint.
const applyLine = (owner: OwnerNode, line: OmittedLineEvidence) => {
  if (!line || !isNeutralOwner(owner)) return false;
  const frame = line.line.frame;
  const coverage = line.line.coverage.length ? line.line.coverage : [1];
  const paintHeight = coverage.length;
  if (
    frame.width <= 0 ||
    !contains(owner.bounds, { x: frame.x, y: frame.y, width: frame.width, height: paintHeight }) ||
    !contains(owner.bounds, line.groupFrame) ||
    owner.children.some(
      (child) =>
        child.bounds &&
        overlaps(child.bounds, {
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: paintHeight,
        })
    )
  )
    return false;
  const stops = coverage
    .map((value, index) => {
      const color = withAlpha(line.line.background, value);
      return `${color} ${index}px, ${color} ${index + 1}px`;
    })
    .join(', ');
  owner.style.backgroundImage = `linear-gradient(to bottom, ${stops})`;
  owner.style.backgroundSize = `${frame.width}px ${paintHeight}px`;
  // Source bounds include the border, unlike the CSS default padding-box.
  owner.style.backgroundOrigin = 'border-box';
  owner.style.backgroundPosition = `${frame.x - owner.bounds.left}px ${frame.y - owner.bounds.top}px`;
  owner.style.backgroundRepeat = 'no-repeat';
  return true;
};

export const insertOmittedLines = (root: ConvertedNode, index: LineIndex | null | undefined): number => {
  if (!index) return 0;
  const parents = new Map<ConvertedNode, ConvertedNode | null>();
  const byLayer = new Map<string, ConvertedNode[]>();
  const walk = (node: ConvertedNode, parent: ConvertedNode | null) => {
    parents.set(node, parent);
    if (node.layerId) {
      const list = byLayer.get(node.layerId) || [];
      list.push(node);
      byLayer.set(node.layerId, list);
    }
    const children = Array.isArray(node.children) ? node.children : [];
    children.forEach((child) => {
      walk(child, node);
    });
  };
  walk(root, null);
  let inserted = 0;
  for (const key of Object.keys(index)) {
    if (!key.startsWith('omittedLine:')) continue;
    const groupId = key.slice('omittedLine:'.length);
    const line = readVectorFact(index, 'omittedLine', groupId);
    if (!line || byLayer.has(String(line.groupId)) || byLayer.has(String(line.line.id))) continue;
    const represented = Object.keys(line.owned).flatMap((id) => byLayer.get(id) || []);
    if (!represented.length || represented.some((node) => (byLayer.get(node.layerId as string) || []).length !== 1))
      continue;
    const isAncestor = (ancestor: ConvertedNode, node: ConvertedNode): boolean => {
      for (let cursor: ConvertedNode | null = node; cursor; cursor = parents.get(cursor) || null) {
        if (cursor === ancestor) return true;
      }
      return false;
    };
    let lca: ConvertedNode | null = represented[0];
    for (const node of represented.slice(1)) {
      while (lca && !isAncestor(lca, node)) lca = parents.get(lca) || null;
      if (!lca) break;
    }
    // Climb from the represented subtree to the schema ancestor that covers the
    // whole omitted group; the group frame is the ownership boundary, the line
    // frame only gives the decoration geometry.
    while (lca && (!lca.bounds || !contains(lca.bounds, line.groupFrame) || !contains(lca.bounds, line.line.frame)))
      lca = parents.get(lca) || null;
    if (!lca?.bounds) continue;
    if (applyLine(lca as OwnerNode, line)) inserted += 1;
  }
  return inserted;
};
