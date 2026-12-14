import { adaptDdsConversionInput, type DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import type { AssetIndex } from '../source/asset-index.mts';
import { withGroupOpacity } from '../source/group-opacity.mts';
import type { VectorFactIndex } from '../source/vector-index.mts';
import type { ConvertedNode } from './converted-node.mts';
import { finishOutputTree } from './finalize-output.mts';
import type { ConversionInput, ConversionResult, ParseOptions, PreparedSourceTree } from './ir.mts';
import type { NodeResolvers } from './parse-node.mts';
import { createNodeParser } from './parse-node.mts';
import { insertOmittedLines } from './passes/omitted-lines.mts';
import { applyWrapperShadows } from './passes/wrapper-shadow.mts';
import { prepareSourceTree } from './prepare-source-tree.mts';
import { resolveInlineRowWidths } from './rules/layout/inline-row-widths.mts';

export type TreeResolvers = NodeResolvers & {
  resolveClippedCardRow(
    node: SourceNode,
    index: VectorFactIndex<'crop'> | null | undefined
  ): readonly (readonly [SourceNode, Record<string, unknown>])[] | null;
  resolvePageBand(node: ConvertedNode, index: VectorFactIndex<'page'> | null | undefined): ConvertedNode | null;
};

// Ordered conversion stages. Keeping them as data makes the order explicit
// and testable without reimplementing the pipeline in a fixture.
export interface ConversionStages {
  prepare(input: ConversionInput): PreparedSourceTree;
  parse(input: ConversionInput, prepared: PreparedSourceTree): ConvertedNode | null;
  insertPageBand(root: ConvertedNode, layerDataIndex: VectorFactIndex<'page'> | null | undefined): void;
  insertOmittedLines(root: ConvertedNode, layerDataIndex: VectorFactIndex<'omittedLine'> | null | undefined): void;
  applyWrapperShadows(root: ConvertedNode, layerDataIndex: VectorFactIndex<'wrapperShadow'> | null | undefined): void;
  finish(root: ConvertedNode): void;
}

// Fixed order: source facts -> recursive conversion -> page band -> output passes.
// A null root short-circuits before page-band insertion and post-processing.
export const runConversionPipeline = (input: ConversionInput, stages: ConversionStages): ConversionResult => {
  const prepared = stages.prepare(input);
  const root = stages.parse(input, prepared);
  if (!root) return [];
  const layerDataIndex = input.options.layerDataIndex;
  stages.insertPageBand(root, layerDataIndex);
  stages.insertOmittedLines(root, layerDataIndex);
  stages.applyWrapperShadows(root, layerDataIndex);
  stages.finish(root);
  return [root];
};

export const createTreeConverter = (readImageMappings: (value: unknown) => AssetIndex, resolvers: TreeResolvers) => {
  const parseNode = createNodeParser(readImageMappings, resolvers);
  const { resolveClippedCardRow, resolveExportedMaskGroup, resolvePageBand } = resolvers;
  const stages: ConversionStages = {
    prepare: (input) =>
      prepareSourceTree(input.schema, input.options, {
        resolveClippedCardRow,
        resolveInlineRowWidths,
        resolveExportedMaskGroup,
      }),
    parse: (input, prepared) =>
      parseNode(input.schema, null, {
        ...input.options,
        ...prepared,
        sourceSchema: input.schema,
        imageData: readImageMappings(input.imageData),
        imageDataIndexed: true,
      }),
    insertPageBand: (root, layerDataIndex) => {
      const band = resolvePageBand(root, layerDataIndex);
      if (band) root.children.unshift(band);
    },
    insertOmittedLines: (root, layerDataIndex) => {
      insertOmittedLines(root, layerDataIndex);
    },
    applyWrapperShadows: (root, layerDataIndex) => {
      applyWrapperShadows(root, layerDataIndex);
    },
    finish: (root) => finishOutputTree(root),
  };
  const buildTreeData = (
    schema: SourceNode | null | undefined,
    imageData?: unknown,
    options: ParseOptions = {}
  ): ConversionResult =>
    // Group opacity is read once per synchronous build from the raw layer tree. It
    // is not an option: the parser's option read order is fixed by the tests.
    withGroupOpacity(imageData, () =>
      runConversionPipeline(adaptDdsConversionInput({ schema, imageData, options }), stages)
    );
  return { parseNode, buildTreeData };
};
