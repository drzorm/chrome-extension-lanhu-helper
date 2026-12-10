import { expect, expectTypeOf, it } from 'vitest';
import type {
  ConversionInput,
  NodeStyleResult,
  ParseOptions,
  PreparedSourceTree,
  StyleOptions,
} from '../../src/core/conversion/ir.mts';
import type { resolveInlineRowWidths } from '../../src/core/conversion/rules/layout/inline-row-widths.mts';
import type { applyNthConfig } from '../../src/core/conversion/rules/layout/loop-gutters.mts';
import type { separateReparentedBitmapPaint } from '../../src/core/conversion/rules/paint/reparented-bitmap.mts';
import type { applySourceNoWrap } from '../../src/core/conversion/rules/typography/source-nowrap.mts';
import type { isSourceSplitText } from '../../src/core/conversion/rules/typography/split-text.mts';
import { restoreSplitTextSpacing } from '../../src/core/conversion/rules/typography/split-text.mts';
import {
  adaptDdsConversionInput,
  type DdsNode,
  type SourceValue,
} from '../../src/core/source/adapters/dds-conversion.mts';
import type { readNodeBounds, readNodeImageSource } from '../../src/core/source/dds/node-fields.mts';

it('owns the raw schema shared by adapters, IR and rule-local read views', () => {
  expectTypeOf<ConversionInput['schema']>().toEqualTypeOf<DdsNode | null | undefined>();
  expectTypeOf<StyleOptions['sourceSchema']>().toExtend<ConversionInput['schema']>();
  expectTypeOf<ParseOptions['sourceSchema']>().toEqualTypeOf<StyleOptions['sourceSchema']>();
  expectTypeOf<Extract<StyleOptions['sourceSchema'], null>>().toEqualTypeOf<null>();
  expectTypeOf<Parameters<PreparedSourceTree['completeExports']['get']>[0]>().toEqualTypeOf<DdsNode>();
  expectTypeOf<DdsNode>().toExtend<Parameters<typeof resolveInlineRowWidths>[0]>();
  expectTypeOf<DdsNode>().toExtend<Parameters<typeof isSourceSplitText>[0]>();
  expectTypeOf<DdsNode>().toExtend<Parameters<typeof applySourceNoWrap>[0]>();
  expectTypeOf<DdsNode>().toExtend<Parameters<typeof separateReparentedBitmapPaint>[0]>();
  expectTypeOf<DdsNode>().toExtend<Parameters<typeof applyNthConfig>[0]>();
  expectTypeOf<DdsNode>().toExtend<Parameters<typeof readNodeBounds>[0]>();
  expectTypeOf<DdsNode>().toExtend<Parameters<typeof readNodeImageSource>[0]>();
  expectTypeOf<DdsNode['children']>().toEqualTypeOf<DdsNode[] | undefined>();
  expectTypeOf<DdsNode['id']>().toEqualTypeOf<SourceValue | undefined>();
  expectTypeOf<DdsNode['style']>().toEqualTypeOf<Readonly<Record<string, SourceValue>> | undefined>();
  expectTypeOf<DdsNode['styleObj']>().toEqualTypeOf<SourceValue | undefined>();
  expectTypeOf<DdsNode['data']>().toEqualTypeOf<{ value?: SourceValue } | undefined>();
  expectTypeOf<DdsNode['rowDims']>().toExtend<Parameters<typeof resolveInlineRowWidths>[0]['rowDims']>();
});

it('keeps restored text runs in the recursive source model without an array assertion', () => {
  expectTypeOf<NodeStyleResult['restoredChildren']>().toEqualTypeOf<DdsNode[] | undefined>();
  expectTypeOf<NonNullable<ReturnType<typeof restoreSplitTextSpacing>>>().toExtend<DdsNode[]>();
  const rowDims = { left: 0, top: 0, width: 100, height: 20 };
  const metadata = { retained: true };
  const first = { type: 'lanhutext', rowDims, data: { value: 'A' }, metadata };
  const second = { type: 'lanhutext', rowDims, data: { value: 'B' }, metadata };
  const node = { type: 'lanhublock', rowDims, data: { value: 'A B' }, children: [first, second] };
  const restored: DdsNode[] | null = restoreSplitTextSpacing(node, {}, { parentStyle: { display: 'flex' } });
  expect(restored).toEqual([first, { ...second, data: { value: '&nbsp;B' } }]);
  expect(restored?.[0]).toBe(first);
  expect(restored?.[1]).not.toBe(second);
  expect(restored?.[1]).toHaveProperty('metadata', metadata);
  expect(second.data.value).toBe('B');
});

it('does not read, clone or normalize raw schema fields when adapting', () => {
  const unknownMetadata = { preserved: true };
  const schema = new Proxy(
    { id: 'raw', children: [], rowDims: { left: 'not-normalized' }, unknownMetadata },
    {
      get() {
        throw new Error('adapter must not inspect schema fields');
      },
      ownKeys() {
        throw new Error('adapter must not enumerate schema fields');
      },
    }
  );
  const options = { layerDataIndex: { untouched: unknownMetadata } };
  const adapted = adaptDdsConversionInput({ schema, imageData: unknownMetadata, options });
  expect(adapted.schema === schema).toBe(true);
  expect(adapted.imageData === unknownMetadata).toBe(true);
  expect(adapted.options === options).toBe(true);
});
