import { readVectorFact, type VectorFactIndex } from '../../source/vector-index.mts';
import type { WrapperShadowEvidence } from '../../source/wrapper-shadow.mts';
import type { ConvertedNode } from '../converted-node.mts';

type ShadowIndex = VectorFactIndex<'wrapperShadow'>;
const frameKeys = ['left', 'top', 'width', 'height'] as const;
const frameValues = ['x', 'y', 'width', 'height'] as const;

// An identical CSS shadow may already belong to the plate. Track our own
// application without leaking provenance into the serialized style.
const appliedGroups = new WeakMap<ConvertedNode, unknown>();

// A wrapper shadow is painted by the omitted group, not by the terminal shape.
// Apply it only when the schema terminal is unique, same-frame and already has a
// reported shape shadow; the group itself must not be represented separately.
export const applyWrapperShadows = (root: ConvertedNode, index: ShadowIndex | null | undefined): number => {
  if (!index) return 0;
  const byLayer = new Map<string, ConvertedNode[]>();
  const represented = new Set<string>();
  const walk = (node: ConvertedNode) => {
    if (node.layerId) {
      represented.add(node.layerId);
      const list = byLayer.get(node.layerId) || [];
      list.push(node);
      byLayer.set(node.layerId, list);
    }
    const children = Array.isArray(node.children) ? node.children : [];
    for (const child of children) walk(child);
  };
  walk(root);
  let applied = 0;
  for (const key of Object.keys(index)) {
    if (!key.startsWith('wrapperShadow:')) continue;
    const fact = readVectorFact(index, 'wrapperShadow', key.slice('wrapperShadow:'.length)) as
      | WrapperShadowEvidence
      | null
      | undefined;
    if (!fact || represented.has(String(fact.groupId))) continue;
    const nodes = byLayer.get(String(fact.terminalId)) || [];
    if (nodes.length !== 1) continue;
    const node = nodes[0];
    const bounds = node.bounds;
    if (
      node.type !== 'block' ||
      !bounds ||
      !frameKeys.every((key, i) => Math.abs(bounds[key] - fact.frame[frameValues[i]]) <= 1e-6) ||
      typeof node.style.boxShadow !== 'string' ||
      !node.style.boxShadow ||
      node.style.boxShadow.trim() === 'none' ||
      appliedGroups.get(node) === fact.groupId
    )
      continue;
    node.style.boxShadow = `${node.style.boxShadow}, ${fact.boxShadow}`;
    appliedGroups.set(node, fact.groupId);
    applied += 1;
  }
  return applied;
};
