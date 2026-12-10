import { expect, expectTypeOf, it } from 'vitest';
import type { ImageResolvers } from '../../src/core/conversion/convert-node-image.mts';
import type { ChildResolvers } from '../../src/core/conversion/finish-node-children.mts';
import type {
  DecorationIR,
  NodeStyleEvidence,
  NodeStyleResult,
  PreparedSourceTree,
  StyleOptions,
} from '../../src/core/conversion/ir.mts';
import type { NodeResolvers } from '../../src/core/conversion/parse-node.mts';
import type { PaintResolvers, resolveNodeStyle } from '../../src/core/conversion/resolve-node-style.mts';
import type { resolvePaddedImage } from '../../src/core/conversion/rules/layout/image-consumption.mts';
import type { resolveSourceBox } from '../../src/core/conversion/rules/layout/match-source-box.mts';
import type { resolveOmittedDividers } from '../../src/core/conversion/rules/layout/omitted-dividers.mts';
import {
  type ExportEvidence,
  resolveExportedMaskGroup,
} from '../../src/core/conversion/rules/paint/export-consumption.mts';
import type { resolveFlippedRadius } from '../../src/core/conversion/rules/paint/flipped-radius.mts';
import type { resolveSourceBackground } from '../../src/core/conversion/rules/paint/source-background.mts';
import type {
  resolveFrameBorder,
  resolveOutsetTextFrame,
  resolveTextEffects,
} from '../../src/core/conversion/rules/paint/text-frame-effects.mts';
import type { DdsNode } from '../../src/core/source/adapters/dds-conversion.mts';
import type { resolvePlacedImage } from '../../src/core/source/ps/placed-image.mts';

it('shares the matching producers with prepared IR and style/image resolver ports', () => {
  expectTypeOf<ReturnType<typeof resolveNodeStyle>>().toEqualTypeOf<NodeStyleResult>();
  expectTypeOf<NodeStyleEvidence['decorations']>().toEqualTypeOf<DecorationIR | undefined>();
  expectTypeOf<ReturnType<PaintResolvers['resolveExportedMaskGroup']>>().toEqualTypeOf<
    ReturnType<typeof resolveExportedMaskGroup>
  >();
  expectTypeOf<ReturnType<PaintResolvers['resolveSourceBackground']>>().toEqualTypeOf<
    ReturnType<typeof resolveSourceBackground>
  >();
  expectTypeOf<ReturnType<ImageResolvers['resolvePlacedImage']>>().toEqualTypeOf<
    ReturnType<typeof resolvePlacedImage>
  >();
  expectTypeOf<PreparedSourceTree['completeExports']>().toEqualTypeOf<Map<DdsNode, ExportEvidence>>();
  expectTypeOf<NonNullable<StyleOptions['completeExports']>>().toEqualTypeOf<ReadonlyMap<DdsNode, ExportEvidence>>();
});

it('keeps text, box, radius, divider and padded-image proof results owned by their rules', () => {
  expectTypeOf<ReturnType<NodeResolvers['resolveTextEffects']>>().toEqualTypeOf<
    ReturnType<typeof resolveTextEffects>
  >();
  expectTypeOf<ReturnType<NodeResolvers['resolveOutsetTextFrame']>>().toEqualTypeOf<
    ReturnType<typeof resolveOutsetTextFrame>
  >();
  expectTypeOf<ReturnType<NodeResolvers['resolveSourceRadius']>>().toEqualTypeOf<
    ReturnType<typeof resolveFlippedRadius>
  >();
  expectTypeOf<ReturnType<ChildResolvers['resolveFrameBorder']>>().toEqualTypeOf<
    ReturnType<typeof resolveFrameBorder>
  >();
  expectTypeOf<ReturnType<ChildResolvers['resolveSourceBox']>>().toEqualTypeOf<ReturnType<typeof resolveSourceBox>>();
  expectTypeOf<ReturnType<ChildResolvers['resolveOmittedDividers']>>().toEqualTypeOf<
    ReturnType<typeof resolveOmittedDividers>
  >();
  expectTypeOf<ReturnType<ImageResolvers['resolvePaddedImage']>>().toEqualTypeOf<
    ReturnType<typeof resolvePaddedImage>
  >();
});

it('keeps mask evidence and source frame references without materializing optional branch fields', () => {
  const frame = { x: 0, y: 0, width: 20, height: 10 };
  const proof = {
    maskId: 'mask',
    exportLayerId: 'group',
    image: 'https://assets.test/group.png',
    sourceImage: 'https://assets.test/mask.png',
    frame,
    layerIds: ['group', 'drawing'],
  };
  const node = {
    type: 'lanhublock',
    layerId: 'group',
    rowDims: { left: 0, top: 0, width: 20, height: 10 },
    style: {
      width: 20,
      height: 10,
      background: 'url("https://assets.test/mask.png") 100% no-repeat',
      backgroundSize: '100% 100%',
    },
    children: [{ type: 'lanhuimage', layerId: 'drawing' }],
  };
  const matched = resolveExportedMaskGroup(node, { 'slice:group': proof }, null);
  expect(matched).toBe(proof);
  expect(matched?.frame).toBe(frame);
  expect(Object.keys(matched || {})).toEqual(Object.keys(proof));
  expect(Object.hasOwn(matched || {}, 'paintFrame')).toBe(false);
  expect(Object.hasOwn(matched || {}, 'direct')).toBe(false);
  expect(Object.hasOwn(matched || {}, 'consumedNodes')).toBe(false);
});
