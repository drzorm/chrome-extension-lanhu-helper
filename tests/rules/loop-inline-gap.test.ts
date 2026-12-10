import { describe, expect, it } from 'vitest';
import type { ConvertedNode } from '../../src/core/conversion/converted-node.mts';
import {
  applyLoopInlineGaps,
  rememberLoopImageSource,
} from '../../src/core/conversion/rules/layout/loop-inline-gap.mts';

type Index = Record<string, unknown>;
const image = (margin: string, left = 316): ConvertedNode => ({
  treeKey: 'row/image',
  id: '',
  type: 'image',
  style: { width: 24, height: 24, margin, boxSizing: 'border-box' },
  children: [],
  bounds: { left, top: 396, width: 24, height: 24 },
});
const text = (content: string): ConvertedNode => ({
  treeKey: 'row/text',
  id: '',
  type: 'text',
  text: content,
  style: { width: 52, height: 32, whiteSpace: 'nowrap' },
  children: [],
  bounds: { left: 288, top: 392, width: 52, height: 32 },
});
const row = (children: ConvertedNode[]): ConvertedNode => ({
  treeKey: 'row',
  id: '',
  type: 'block',
  style: { display: 'flex', flexDirection: 'row', width: 88, height: 32 },
  children,
});
const layer = (url: string, frame: { x: number; y: number; width: number; height: number }) => ({
  id: 'arrow',
  type: 'layer-group',
  exportable: true,
  layerOriginFrame: frame,
  ddsImage: { imageUrl: url },
});
const inline = (content: string, x: number, width: number) => ({
  kind: 'text',
  frame: { x, y: 392, width, height: 32 },
  parentId: 'source-row',
  text: content,
});
const url = 'https://assets.example/SketchPngArrow11';

describe('loop inline image gap', () => {
  it('uses the bound image source frame and keeps the row margin box width', () => {
    const index: Index = {
      [url]: layer(url, { x: 1119, y: 396, width: 24, height: 24 }),
      'inline:text': inline('11', 1080, 27),
    };
    const imageNode = image('4px 36px 0 -24px');
    rememberLoopImageSource(imageNode, url, index);
    const parent = row([text('11'), imageNode]);
    applyLoopInlineGaps(parent, index);
    // Source gap 39 vs schema gap 28: left -13, right 25 keeps total 88.
    expect(imageNode.style.margin).toBe('4px 25px 0 -13px');
  });

  it('does not touch a row whose source gap already matches the template', () => {
    const index: Index = {
      [url]: layer(url, { x: 352, y: 396, width: 24, height: 24 }),
      'inline:text': inline('126', 288, 52),
    };
    const imageNode = image('4px 0 0 12px', 352);
    rememberLoopImageSource(imageNode, url, index);
    applyLoopInlineGaps(row([text('126'), imageNode]), index);
    expect(imageNode.style.margin).toBe('4px 0 0 12px');
  });

  it('rejects ambiguous text matches, wrong frames and static (unbound) images', () => {
    const ambiguous: Index = {
      [url]: layer(url, { x: 1119, y: 396, width: 24, height: 24 }),
      'inline:a': inline('11', 1080, 27),
      'inline:b': inline('11', 1400, 27),
    };
    const a = image('4px 36px 0 -24px');
    rememberLoopImageSource(a, url, ambiguous);
    applyLoopInlineGaps(row([text('11'), a]), ambiguous);
    expect(a.style.margin).toBe('4px 36px 0 -24px');

    const wrongSize: Index = {
      [url]: layer(url, { x: 1119, y: 396, width: 32, height: 32 }),
      'inline:text': inline('11', 1080, 27),
    };
    const b = image('4px 36px 0 -24px');
    rememberLoopImageSource(b, url, wrongSize);
    applyLoopInlineGaps(row([text('11'), b]), wrongSize);
    expect(b.style.margin).toBe('4px 36px 0 -24px');

    const unbound: Index = {
      [url]: layer(url, { x: 1119, y: 396, width: 24, height: 24 }),
      'inline:text': inline('11', 1080, 27),
    };
    const c = image('4px 36px 0 -24px');
    applyLoopInlineGaps(row([text('11'), c]), unbound);
    expect(c.style.margin).toBe('4px 36px 0 -24px');
  });

  it('draws a padded loop export at its paint size without changing the layout box', () => {
    const exportUrl = 'https://assets.example/SketchPngArrowPad';
    const index: Index = {
      [url]: {
        ...layer(url, { x: 1119, y: 396, width: 24, height: 24 }),
        image: { imageUrl: exportUrl },
      },
      'image:arrow': {
        frame: { x: 1119, y: 396, width: 24, height: 24 },
        paint: { x: 1115, y: 394, width: 32, height: 32 },
        image: url,
      },
      'inline:text': inline('11', 1080, 27),
    };
    const imageNode: ConvertedNode = {
      treeKey: 'row/image',
      id: '',
      type: 'image',
      src: `${exportUrl}?x-oss-process=image/resize,w_32,h_32/format,png`,
      style: { width: 24, height: 24, margin: '4px 36px 0 -24px', boxSizing: 'border-box' },
      children: [],
      bounds: { left: 316, top: 396, width: 24, height: 24 },
    };
    rememberLoopImageSource(imageNode, url, index);
    applyLoopInlineGaps(row([text('11'), imageNode]), index);
    expect(imageNode.type).toBe('block');
    expect(imageNode.src).toBeUndefined();
    expect(imageNode.style.position).toBe('relative');
    expect(imageNode.style.minWidth).toBe(24);
    expect(imageNode.style.margin).toBe('4px 25px 0 -13px');
    expect(imageNode.children).toHaveLength(1);
    const paint = imageNode.children[0].style;
    expect({ left: paint.left, top: paint.top, width: paint.width, height: paint.height }).toEqual({
      left: -4,
      top: -2,
      width: 32,
      height: 32,
    });
    expect(String(paint.background)).toContain(exportUrl);

    // Unpadded evidence, a foreign export URL or a different box keep the image node.
    const unpadded: Index = {
      [url]: { ...layer(url, { x: 1119, y: 396, width: 24, height: 24 }), image: { imageUrl: exportUrl } },
      'image:arrow': {
        frame: { x: 1119, y: 396, width: 24, height: 24 },
        paint: { x: 1119, y: 396, width: 24, height: 24 },
      },
    };
    const a = {
      ...imageNode,
      type: 'image',
      src: `${exportUrl}?x`,
      style: { width: 24, height: 24 },
      children: [],
    } as ConvertedNode;
    rememberLoopImageSource(a, url, unpadded);
    applyLoopInlineGaps(row([text('11'), a]), unpadded);
    expect(a.type).toBe('image');
    expect(a.children).toHaveLength(0);

    const mismatch: Index = {
      [url]: { ...layer(url, { x: 1119, y: 396, width: 24, height: 24 }), image: { imageUrl: exportUrl } },
      'image:arrow': {
        frame: { x: 1119, y: 396, width: 24, height: 24 },
        paint: { x: 1115, y: 394, width: 32, height: 32 },
      },
    };
    const b = {
      ...imageNode,
      type: 'image',
      src: 'https://assets.example/Other?x',
      style: { width: 24, height: 24 },
      children: [],
    } as ConvertedNode;
    rememberLoopImageSource(b, url, mismatch);
    applyLoopInlineGaps(row([text('11'), b]), mismatch);
    expect(b.type).toBe('image');
    expect(b.children).toHaveLength(0);
  });

  it('keeps the image node when background, position or display overrides the padded proof', () => {
    const exportUrl = 'https://assets.example/SketchPngArrowPad';
    const index: Index = {
      [url]: { ...layer(url, { x: 1119, y: 396, width: 24, height: 24 }), image: { imageUrl: exportUrl } },
      'image:arrow': {
        frame: { x: 1119, y: 396, width: 24, height: 24 },
        paint: { x: 1115, y: 394, width: 32, height: 32 },
      },
    };
    const make = (style: Record<string, unknown>) => {
      const node: ConvertedNode = {
        treeKey: 'row/image',
        id: '',
        type: 'image',
        src: `${exportUrl}?x-oss-process=image/resize,w_32,h_32/format,png`,
        style: { width: 24, height: 24, boxSizing: 'border-box', ...style },
        children: [],
        bounds: { left: 316, top: 396, width: 24, height: 24 },
      };
      rememberLoopImageSource(node, url, index);
      applyLoopInlineGaps(row([text('11'), node]), index);
      expect(node.type).toBe('image');
      expect(node.src).toBeTruthy();
      expect(node.children).toHaveLength(0);
    };
    make({ background: 'red' });
    make({ position: 'absolute' });
    make({ display: 'inline' });
  });
});
