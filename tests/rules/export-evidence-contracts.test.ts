import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  ArtworkEvidence,
  resolveExportedMaskGroup,
  SliceEvidence,
} from '../../src/core/conversion/rules/paint/export-consumption.mts';
import { compileExportedSlice, compileUnpaintedSource } from '../../src/core/source/export-evidence.mts';
import { compileExportedArtwork, compileExportedMaskGroup } from '../../src/core/source/export-groups.mts';
import type { RoundedShapeEvidence } from '../../src/core/source/rounded-shape.mts';
import type { SourceFrame } from '../../src/core/source/shape-facts.mts';

const frame = () => ({ x: 10, y: 20, width: 80, height: 40 });
const image = (url: string, width = 80, height = 40) => ({ imageUrl: url, size: { width, height } });

const maskFixture = () => {
  const mask = {
    id: 'mask',
    type: 'shape',
    ddsType: 'rectangle',
    hasClippingMask: true,
    layerOriginFrame: frame(),
    ddsOriginFrame: frame(),
    ddsImage: image('https://assets.test/mask.png'),
  };
  const drawing = { id: 'drawing', type: 'shape' };
  const group = {
    id: 'group',
    type: 'layer-group',
    exportable: true,
    layerOriginFrame: frame(),
    ddsOriginFrame: frame(),
    image: image('https://assets.test/full.png'),
    layers: [mask, drawing],
  };
  const children = new Map<unknown, unknown[]>([['group', [mask, drawing]]]);
  const counts = new Map<unknown, number>([
    ['group', 1],
    ['mask', 1],
    ['drawing', 1],
  ]);
  return { group, mask, drawing, children, counts };
};

const artworkFixture = () => {
  const anchor = {
    id: 'anchor',
    type: 'shape',
    ddsType: 'rectangle',
    layerOriginFrame: { ...frame(), width: 40 },
    ddsOriginFrame: frame(),
    ddsImage: image('https://assets.test/anchor.png'),
  };
  const label = { id: 'label', type: 'text', font: { styles: [{ content: 'Source' }, { content: ' label' }] } };
  const group = {
    id: 'artwork',
    type: 'layer-group',
    exportable: true,
    layerOriginFrame: frame(),
    ddsOriginFrame: frame(),
    image: image('https://assets.test/full.png', 100, 60),
    influenceLeft: 0,
    influenceTop: 10,
    influenceWidth: 100,
    influenceHeight: 60,
    layers: [anchor, label],
  };
  const children = new Map<unknown, unknown[]>([['artwork', [anchor, label]]]);
  const counts = new Map<unknown, number>([
    ['artwork', 1],
    ['anchor', 1],
    ['label', 1],
  ]);
  return { group, anchor, label, children, counts };
};

describe('export / slice / artwork / unpainted evidence views', () => {
  it('accepts the producer records in the consumer aliases', () => {
    expectTypeOf<NonNullable<ReturnType<typeof compileExportedSlice>>>().toExtend<SliceEvidence>();
    expectTypeOf<NonNullable<ReturnType<typeof compileExportedMaskGroup>>>().toExtend<SliceEvidence>();
    expectTypeOf<ReturnType<typeof compileExportedArtwork>[number]>().toExtend<ArtworkEvidence>();
    expectTypeOf<NonNullable<ReturnType<typeof compileUnpaintedSource>>>().toExtend<{
      layer: unknown;
      frame: SourceFrame;
    }>();
    // The rounded-shape proof is discriminated, so circle/radius/[per-corner] narrow together.
    expectTypeOf<RoundedShapeEvidence>().toExtend<
      | { circle: true; radius: null }
      | { circle: false; radius: number }
      | { circle: false; radii: [number, number, number, number] }
    >();
  });

  it('keeps the artwork paint frame complete after the incremental source reads', () => {
    const f = artworkFixture();
    const [artwork] = compileExportedArtwork(f.group, f.children as never, f.counts);
    expect(artwork?.paintFrame).toEqual({ x: 0, y: 10, width: 100, height: 60 });
    // The decorative anchor keeps its own logical and export frames.
    expect(artwork?.sourceFrame).toBe(f.anchor.ddsOriginFrame);
    expect(artwork?.frame).toBe(f.anchor.layerOriginFrame);
  });

  it('publishes mask-group and direct slices that the consumer accepts', () => {
    const f = maskFixture();
    const slice = compileExportedMaskGroup(f.group, f.children as never);
    expect(slice?.layerIds).toEqual(['group', 'mask', 'drawing']);
    const directLayer = {
      id: 'direct',
      type: 'layer-group',
      exportable: true,
      layerOriginFrame: frame(),
      ddsOriginFrame: frame(),
      image: image('https://assets.test/direct.png'),
      layers: [],
    };
    const direct = compileExportedSlice(directLayer, new Map(), new Map([['direct', 1]]));
    expect(direct?.direct).toBe(true);
    expect(direct?.svgPreview).toBeUndefined();
    const svgDirect = compileExportedSlice(
      {
        ...directLayer,
        image: { ...image('https://assets.test/new.png'), isNew: true, svgUrl: 'https://assets.test/direct.svg' },
        ddsImage: image('https://assets.test/legacy.png'),
      },
      new Map(),
      new Map([['direct', 1]])
    );
    expect(svgDirect?.svgPreview).toBe(true);
    const index: NonNullable<Parameters<typeof resolveExportedMaskGroup>[1]> = {
      'export:direct': direct,
      'slice:mask': slice,
    };
    expect(index['export:direct']).toBe(direct);
  });

  it('keeps the empty-mask proof layer and frame by reference', () => {
    const layer = {
      id: 'mask',
      parentID: 'parent',
      type: 'shape',
      hasClippingMask: true,
      layerOriginFrame: frame(),
      ddsOriginFrame: frame(),
    };
    const parent = { id: 'parent', type: 'layer-group' };
    const sibling = { id: 'sibling', type: 'layer-group', layers: [] };
    const nodes = [parent, layer, sibling];
    const children = new Map<unknown, unknown[]>([['parent', [layer, sibling]]]);
    const proof = compileUnpaintedSource(layer, children as never, nodes);
    expect(proof?.layer).toBe(layer);
    expect(proof?.frame).toBe(layer.layerOriginFrame);
  });
});
