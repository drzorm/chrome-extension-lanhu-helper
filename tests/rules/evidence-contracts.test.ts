import { describe, expect, it } from 'vitest';
import type { ConvertedNode } from '../../src/core/conversion/converted-node.mts';
import type { TreeResolvers } from '../../src/core/conversion/pipeline.mts';
import { resolveNodeStyle } from '../../src/core/conversion/resolve-node-style.mts';
import {
  createDividerStylesResolver,
  createImageStylesResolver,
  type PaintLookupPorts,
} from '../../src/core/conversion/rules/layout/image-consumption.mts';
import { resolveSourceBox } from '../../src/core/conversion/rules/layout/match-source-box.mts';
import { resolvePageBand } from '../../src/core/conversion/rules/layout/page-band.mts';
import { applySourceBoxPatch } from '../../src/core/conversion/rules/layout/source-box-patch.mts';
import { resolveSourceBackground } from '../../src/core/conversion/rules/paint/source-background.mts';
import { createVectorPaintResolver } from '../../src/core/conversion/rules/paint/vector-paint.mts';
import { createAssetIndex } from '../../src/core/source/asset-index.mts';
import { resolveSourceOverflowOffset } from '../../src/core/source/dds/overflow-offset.mts';
import type { SourceBandNode } from '../../src/core/source/page-band.mts';
import { compilePlacedImage, resolvePlacedImage } from '../../src/core/source/ps/placed-image.mts';
import { createVectorUrlKeys } from '../../src/core/source/vector-url-keys.mts';

// Check the actual Core functions, not the handwritten composition declaration.
const paintPorts = {
  findLayer: () => null,
  resolveVectorStyles: createVectorPaintResolver({ urlKeys: createVectorUrlKeys((value) => new URL(value)) }),
} satisfies PaintLookupPorts;
const evidenceResolvers = {
  resolveDividerStyles: createDividerStylesResolver(paintPorts),
  resolveImageStyles: createImageStylesResolver(paintPorts),
  resolveSourceOverflowOffset,
  resolveSourceBackground,
  resolveSourceBox,
  resolvePageBand,
  resolvePlacedImage,
} satisfies Pick<
  TreeResolvers,
  | 'resolveSourceBackground'
  | 'resolveSourceBox'
  | 'resolvePageBand'
  | 'resolvePlacedImage'
  | 'resolveDividerStyles'
  | 'resolveImageStyles'
  | 'resolveSourceOverflowOffset'
>;

const backgroundFixture = () => {
  const node = {
    type: 'lanhublock',
    layerId: 'mask',
    rowDims: { left: 0, top: 0, width: 80, height: 40 },
    props: { style: { width: 80, height: 40 } },
    children: [],
  };
  const entry = {
    kind: 'bitmap' as const,
    frame: { x: 0, y: 0, width: 80, height: 40 },
    image: 'https://assets.test/full.png',
    anchorId: 'mask',
    bitmapId: 'bitmap',
    paint: { left: -10, top: 0, width: 100, height: 40 },
    layerIds: ['bitmap'],
    exportLayerId: 'export',
  };
  return { node, index: { 'background:mask': entry } };
};

describe('real source evidence satisfies conversion ports', () => {
  it('accepts an alias-only paint index without requiring padded-image evidence', () => {
    const index = { 'https://assets.test/line.svg': null };
    expect(evidenceResolvers.resolveDividerStyles('url(https://assets.test/line.svg)', index, {})).toBeNull();
    expect(evidenceResolvers.resolveImageStyles('url(https://assets.test/line.svg)', index, {})).toBeNull();
  });

  it('returns the original typed child after checking unknown DDS dimensions', () => {
    const child = {
      type: 'lanhublock',
      rowDims: { left: 0, top: -10, width: 80, height: 100 },
      children: [],
    };
    const node = {
      rowDims: { left: 0, top: 0, width: 80, height: 100 },
      style: { display: 'flex', flexDirection: 'column' },
      children: [child],
    };
    const result = evidenceResolvers.resolveSourceOverflowOffset(node);
    expect(result?.[0][0]).toBe(child);
    expect(result?.[0][0].type).toBe('lanhublock');
    expect(result?.[0][1]).toEqual({ marginTop: -10 });
    const unverified = { ...node, rowDims: { ...node.rowDims, height: '100' } };
    expect(evidenceResolvers.resolveSourceOverflowOffset(unverified)).toBeNull();
  });

  it('retains the placed-image producer payload by reference without a second validator', () => {
    const placed = compilePlacedImage({
      layerOriginFrame: { x: 10, y: 20, width: 40, height: 30 },
      realFrame: { left: 0, top: -2, width: 400, height: 300 },
      smartObject: { transform: [10, 20, 50, 20, 50, 50, 10, 50] },
      ddsImages: { orgUrl: 'https://assets.test/canvas.png' },
    });
    expect(placed).not.toBeNull();
    const resolved = evidenceResolvers.resolvePlacedImage({ layerId: 'placed' }, { 'placed:placed': placed });
    expect(resolved).toBe(placed);
    expect(resolved?.offset).toEqual({ x: 10, y: 22 });
    expect(resolved?.frame).toEqual({ x: 0, y: -2, width: 400, height: 300 });
  });

  it('copies a source band into the output without adding a DDS className', () => {
    const source: SourceBandNode = {
      id: '',
      type: 'block',
      style: { position: 'absolute', width: 80, height: 10 },
      bounds: { left: 10, top: 20, width: 80, height: 10 },
      children: [],
    };
    const page: ConvertedNode = {
      id: '',
      type: 'page',
      className: 'page',
      layerId: 'board',
      treeKey: '0',
      style: { display: 'flex', flexDirection: 'column', width: 80, height: 100 },
      bounds: { left: 10, top: 20, width: 80, height: 100 },
      children: [
        {
          id: '',
          type: 'block',
          className: 'content',
          treeKey: '0/0',
          style: {},
          bounds: { left: 10, top: 30, width: 80, height: 50 },
          children: [],
        },
      ],
    };
    const band: ConvertedNode | null = evidenceResolvers.resolvePageBand(page, {
      'page:board': {
        frame: { x: 10, y: 20, width: 80, height: 100 },
        candidates: [{ node: source, height: 10, layerIds: ['band'] }],
      },
    });
    expect(band).not.toBeNull();
    expect(band).not.toBe(source);
    expect(band?.treeKey).toBe('0/page-band');
    expect(band).not.toHaveProperty('className');
    expect(source).not.toHaveProperty('treeKey');
  });

  it('consumes a style-only bitmap background without inventing a frame', () => {
    const { node, index } = backgroundFixture();
    const evidence = evidenceResolvers.resolveSourceBackground(node, index, node);
    expect(evidence).not.toBeNull();
    expect(evidence).not.toHaveProperty('frame');
    expect(evidence).not.toHaveProperty('image');
    const unexpected = () => {
      throw new Error('background recovery must short-circuit later paint rules');
    };
    const result = resolveNodeStyle(
      node,
      null,
      {
        sourceSchema: node,
        layerDataIndex: index,
        imageData: createAssetIndex(() => []),
        imageScale: 2,
        imageFormat: 'webp',
      },
      {
        resolveSourceBackground: evidenceResolvers.resolveSourceBackground,
        resolveExportedMaskGroup: unexpected,
        resolveVectorStyles: unexpected,
        resolveMergedStyles: unexpected,
        resolveShapeSlicePaint: unexpected,
        resolveUnpaintedBackground: unexpected,
      }
    );
    expect(result.style).toEqual({ width: 80, height: 40, ...evidence?.style });
    // Only the evidence branch of the union carries provenance.
    expect('convertedFrom' in result).toBe(true);
    if ('convertedFrom' in result) expect(result.convertedFrom.sourceImage).toBe('https://assets.test/full.png');
  });

  it('passes a coerced border declaration from the matcher to the patch by identity', () => {
    const border = ['2px solid rgba(1,2,3,1)'];
    const node = {
      layerId: 'box',
      type: 'block',
      style: { boxSizing: 'border-box', width: 80, height: 40, border },
      bounds: { left: 10, top: 20, width: 80, height: 40 },
      children: [],
    };
    const evidence = evidenceResolvers.resolveSourceBox(node, {
      'box:box': {
        frame: { x: 10, y: 20, width: 80, height: 40 },
        outside: { width: 2, color: [1, 2, 3, 1] },
        centered: null,
        clip: null,
      },
    });
    expect(evidence?.outline).toBe(border);
    const rendered: Parameters<typeof applySourceBoxPatch>[0] = node;
    applySourceBoxPatch(rendered, evidence, null);
    expect(rendered.style.outline).toBe(border);
    expect(rendered.style).not.toHaveProperty('border');
  });
});
