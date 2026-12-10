import type { DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import type { VectorFactIndex } from '../source/vector-index.mts';
import type { ParseOptions, PreparedSourceTree, SourceLayoutStyle } from './ir.mts';
import type { ExportEvidence } from './rules/paint/export-consumption.mts';

type LayoutStyle = SourceLayoutStyle;
// clipped-card-row reads `crop:` and inline-row-widths reads `inline:`; both stay
// producer-owned slot views rather than an untyped index.
type LayoutIndex = VectorFactIndex<'crop' | 'inline'>;
type ResolveLayout = (
  node: SourceNode,
  index: LayoutIndex | null | undefined
) => readonly (readonly [SourceNode, LayoutStyle])[] | null;
interface SourceResolvers {
  resolveClippedCardRow: ResolveLayout;
  resolveInlineRowWidths: ResolveLayout;
  resolveExportedMaskGroup: (
    node: SourceNode,
    index: VectorFactIndex<'export' | 'artwork' | 'slice'> | null | undefined,
    schema: SourceNode | null | undefined
  ) => ExportEvidence | null;
}
// Pre-order evidence collection, before recursive conversion. Map keys are raw
// object references; source IDs need not be unique. Do not traverse dynamic branches.
export const prepareSourceTree = (
  schema: SourceNode | null | undefined,
  options: Pick<ParseOptions, 'layerDataIndex'>,
  { resolveClippedCardRow, resolveInlineRowWidths, resolveExportedMaskGroup }: SourceResolvers
): PreparedSourceTree => {
  const completeExports = new Map<SourceNode, ExportEvidence>();
  const sourceLayoutStyles = new Map<SourceNode, LayoutStyle>();
  const omittedArtworkNodes = new Set<SourceNode>();
  const collect = (node: SourceNode | null | undefined): void => {
    if (!node || node.loopType || node.condition) return;
    const corrections =
      resolveClippedCardRow(node, options.layerDataIndex) || resolveInlineRowWidths(node, options.layerDataIndex);
    if (corrections)
      corrections.forEach(([raw, style]) => {
        sourceLayoutStyles.set(raw, style);
      });
    const exported = resolveExportedMaskGroup(node, options.layerDataIndex, schema);
    if (exported?.paintFrame || exported?.direct) {
      completeExports.set(node, exported);
      (exported.consumedNodes || []).forEach((peer) => {
        omittedArtworkNodes.add(peer as SourceNode);
      });
    }
    if (Array.isArray(node.children)) node.children.forEach(collect);
  };
  if (options.layerDataIndex) collect(schema);
  return { sourceLayoutStyles, completeExports, omittedArtworkNodes };
};
