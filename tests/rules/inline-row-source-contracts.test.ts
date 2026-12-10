import { expect, expectTypeOf, it } from 'vitest';
import type { TreeResolvers } from '../../src/core/conversion/pipeline.mts';
import type { prepareSourceTree } from '../../src/core/conversion/prepare-source-tree.mts';
import { resolveClippedCardRow } from '../../src/core/conversion/rules/layout/clipped-card-row.mts';
import { resolveInlineRowWidths } from '../../src/core/conversion/rules/layout/inline-row-widths.mts';
import type { DdsNode } from '../../src/core/source/adapters/dds-conversion.mts';

it('connects clipped-card corrections to recursive source nodes without a composition cast', () => {
  const port: TreeResolvers['resolveClippedCardRow'] = resolveClippedCardRow;
  expect(port).toBe(resolveClippedCardRow);
  interface CustomSource extends DdsNode {
    metadata: number;
    children?: CustomSource[];
  }
  const root: CustomSource = { metadata: 1, children: [{ metadata: 2 }] };
  const result = resolveClippedCardRow(root, null);
  expectTypeOf(result).toEqualTypeOf<(readonly [CustomSource, Record<string, unknown>])[] | null>();
  expect(result).toBeNull();
  const source: DdsNode = root;
  const sourceResult = resolveClippedCardRow(source, null);
  expectTypeOf(sourceResult).toEqualTypeOf<(readonly [DdsNode, Record<string, unknown>])[] | null>();
  expect(sourceResult).toBeNull();
});

it('connects inline width corrections to source preparation without an assertion or wrapper', () => {
  const port: Parameters<typeof prepareSourceTree>[2]['resolveInlineRowWidths'] = resolveInlineRowWidths;
  expect(port).toBe(resolveInlineRowWidths);
  const child: DdsNode & { metadata: { source: number } } = { metadata: { source: 7 } };
  const result = resolveInlineRowWidths({ children: [child] }, null);
  expectTypeOf(result).toEqualTypeOf<[typeof child, { width: number }][] | null>();
  expect(result).toBeNull();
  const root: DdsNode = { children: [child] };
  const sourceResult = resolveInlineRowWidths(root, null);
  expectTypeOf(sourceResult).toEqualTypeOf<[DdsNode, { width: number }][] | null>();
  expect(sourceResult).toBeNull();
});
