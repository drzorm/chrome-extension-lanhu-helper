import type { DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import type { EffectFactIndex } from '../source/ps/effect-match.mts';
import type { VectorFactIndex } from '../source/vector-index.mts';
import type { ConvertedNode } from './converted-node.mts';
import type { NodeParseContext, NodeStyleResult } from './ir.mts';
import { normalizeBorderSpacing } from './rules/layout/border-spacing.mts';
import { applyFixedFlexShrink } from './rules/layout/fixed-flex-shrink.mts';
import { applyLabelLayer } from './rules/layout/label-layer.mts';
import { applyLoopInlineGaps } from './rules/layout/loop-inline-gap.mts';
import type { resolveSourceBox } from './rules/layout/match-source-box.mts';
import type { resolveOmittedDividers } from './rules/layout/omitted-dividers.mts';
import { applySourceBoxPatch } from './rules/layout/source-box-patch.mts';
import { applyWrappedRowIndent } from './rules/layout/wrapped-row-indent.mts';
import { removeEmptyPaintOrder } from './rules/paint/empty-paint-order.mts';
import { applyMergeImageLeaf } from './rules/paint/merge-image-leaf.mts';
import type { resolveFrameBorder } from './rules/paint/text-frame-effects.mts';
import { applyDateTimeBreak } from './rules/typography/date-time-break.mts';
import { applySplitTextNowrap } from './rules/typography/split-text-nowrap.mts';

type Style = ConvertedNode['style'];
export interface ChildResolvers {
  resolveSourceOverflowOffset(node: SourceNode): readonly (readonly [SourceNode, Style])[] | null;
  resolveFrameBorder(
    node: SourceNode,
    rendered: ConvertedNode,
    index: EffectFactIndex | null | undefined
  ): ReturnType<typeof resolveFrameBorder>;
  resolveSourceBox(
    rendered: ConvertedNode,
    index: VectorFactIndex<'box'> | null | undefined
  ): ReturnType<typeof resolveSourceBox>;
  resolveOmittedDividers(
    node: SourceNode,
    rendered: ConvertedNode,
    index: VectorFactIndex<'dividers'> | null | undefined
  ): ReturnType<typeof resolveOmittedDividers>;
}

// Runs after children are built. Source overflow patches are indexed by raw
// child identity; do not match by duplicated layer IDs.
export const finishNodeChildren = (
  node: SourceNode,
  nextNode: ConvertedNode,
  scopedLoopContext: unknown,
  resolvedStyle: NodeStyleResult,
  parseOptions: Pick<NodeParseContext, 'treePath' | 'layerDataIndex' | 'imageScale'>,
  decorations: readonly ConvertedNode[],
  emptyPaint: boolean,
  { resolveSourceOverflowOffset, resolveFrameBorder, resolveSourceBox, resolveOmittedDividers }: ChildResolvers
): void => {
  // `flattened` only exists on the evidence branch; `in` neither invokes getters
  // nor adds a property read beyond the existing optional access.
  const flattened = 'flattened' in resolvedStyle && resolvedStyle.flattened === true; // Restore a source child that overflows before its flex container: the generated
  // margin would otherwise start at the container edge and shift the whole subtree.
  if (!scopedLoopContext && !flattened) {
    const overflow = resolveSourceOverflowOffset(node);
    if (overflow) {
      for (const [raw, style] of overflow) {
        const index = (node.children || []).indexOf(raw);
        const child = index >= 0 ? nextNode.children[decorations.length + index] : null;
        if (child) {
          for (const [key, value] of Object.entries(style)) {
            if (child.style[key] === undefined) child.style[key] = value;
          }
        }
      }
    }
  }
  if (
    !nextNode.convertedFrom &&
    !Object.keys(node.styleObj || {}).length &&
    !Object.keys(node.props?.styleObj || {}).length
  ) {
    if (scopedLoopContext && !flattened) applyLoopInlineGaps(nextNode, parseOptions.layerDataIndex);
    const frameBorder = resolveFrameBorder(node, nextNode, parseOptions.layerDataIndex);
    if (frameBorder) Object.assign(nextNode.style, frameBorder);
    const sourceBox = resolveSourceBox(nextNode, parseOptions.layerDataIndex);
    applySourceBoxPatch(nextNode, sourceBox, scopedLoopContext);
    applyWrappedRowIndent(node, nextNode, decorations.length);
  }
  applyFixedFlexShrink(node, nextNode, decorations.length);
  applyLabelLayer(nextNode, decorations.length, parseOptions.layerDataIndex);
  applyDateTimeBreak(nextNode);
  applySplitTextNowrap(nextNode);
  applyMergeImageLeaf(nextNode, parseOptions.layerDataIndex, parseOptions.treePath);
  // Loop copies share template bounds, but static local border offsets are
  // translation-invariant. Never use bound/conditional geometry as proof.
  const staticLocalBox = (raw: SourceNode) =>
    !raw.condition &&
    !raw.loopType &&
    [raw.styleObj, raw.props?.styleObj].every((style) =>
      Object.keys(style || {}).every((key) => ['background', 'backgroundColor', 'color'].includes(key))
    );
  if (!scopedLoopContext) normalizeBorderSpacing(nextNode);
  else if (
    staticLocalBox(node) &&
    node.children?.[0] &&
    staticLocalBox(node.children[0]) &&
    nextNode.children[0]?.layerId === node.children[0].layerId
  ) {
    // Conditional slots later in the template cannot establish its far edge.
    normalizeBorderSpacing(nextNode, true);
  }
  if (!scopedLoopContext && !flattened) {
    const dividers = resolveOmittedDividers(node, nextNode, parseOptions.layerDataIndex);
    if (dividers.length) {
      nextNode.style.position = 'relative';
      nextNode.children.push(
        ...dividers.map<ConvertedNode>((style, index) => ({
          treeKey: `${parseOptions.treePath}/divider${index}`,
          id: '',
          type: 'block',
          className: `source-divider_${index + 1}`,
          style,
          children: [],
        }))
      );
    }
  }
  if (emptyPaint && nextNode.type === 'block' && decorations.length === 0) {
    removeEmptyPaintOrder(node, nextNode);
  }
};
