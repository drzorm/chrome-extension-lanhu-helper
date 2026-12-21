import { describe, expect, it } from 'vitest';
import type { FlexSizingNode } from '../../src/core/conversion/passes/flex-sizing.mts';
import { preserveFlexItemSizes } from '../../src/core/conversion/passes/flex-sizing.mts';
import type { TextLineBoxNode } from '../../src/core/conversion/passes/text-line-boxes.mts';
import { reconcileTextLineBoxes } from '../../src/core/conversion/passes/text-line-boxes.mts';
import type { BorderSpacingNode } from '../../src/core/conversion/rules/layout/border-spacing.mts';
import { normalizeBorderSpacing } from '../../src/core/conversion/rules/layout/border-spacing.mts';

const flex = (width: number): FlexSizingNode[] => [
  { style: { display: 'flex', width }, children: [{ style: { width: 20 } }, { style: { width: 20 } }] },
];
const row = (top: number): TextLineBoxNode[] => [
  {
    style: { display: 'flex', flexDirection: 'row' },
    children: [
      {
        type: 'text',
        text: 'gradient',
        style: { whiteSpace: 'nowrap', height: 14, lineHeight: 15, fontSize: 14, WebkitBackgroundClip: 'text' },
        bounds: { top: 10, height: 14 },
      },
      {
        type: 'text',
        text: 'follower',
        style: { whiteSpace: 'nowrap', height: 14, lineHeight: 15, fontSize: 14 },
        bounds: { top, height: 14 },
      },
    ],
  },
];

describe('layout pass proof thresholds', () => {
  it('corrects proven border-origin spacing only within the requested first-child scope', () => {
    const node: BorderSpacingNode = {
      style: { display: 'flex', border: '2px solid red', boxSizing: 'border-box', width: 100, height: 20 },
      bounds: { left: 0, top: 0, width: 100, height: 20 },
      children: [0, 80].map((left) => ({
        style: { margin: 0 },
        bounds: { left, top: 0, width: 20, height: 20 },
        children: [],
      })),
    };
    normalizeBorderSpacing(node, true);
    expect(node.children[0].style.marginLeft).toBe(-2);
    expect(node.children[1].style.marginRight).toBeUndefined();
    normalizeBorderSpacing(node);
    expect(node.children[0].style.marginLeft).toBe(-2);
    expect(node.children[1].style.marginRight).toBe(-2);
  });

  it('compensates unoffset relative flow children but keeps relative offsets untouched', () => {
    const node: BorderSpacingNode = {
      style: { display: 'flex', border: '2px solid red', boxSizing: 'border-box', width: 100, height: 40 },
      bounds: { left: 0, top: 0, width: 100, height: 40 },
      children: [
        {
          style: { position: 'relative', marginTop: 2, marginLeft: 4 },
          bounds: { left: 4, top: 2, width: 40, height: 20 },
          children: [],
        },
        {
          style: { position: 'relative', top: 5, marginTop: 2 },
          bounds: { left: 50, top: 2, width: 40, height: 20 },
          children: [],
        },
      ],
    };
    normalizeBorderSpacing(node);
    expect(node.children[0].style.marginTop).toBe(0);
    expect(node.children[1].style.marginTop).toBe(2);
  });

  it('requires overflow strictly greater than 0.5px', () => {
    const at = flex(39.5),
      above = flex(39.499);
    preserveFlexItemSizes(at);
    preserveFlexItemSizes(above);
    expect(at[0].children?.map((node) => node.style.flexShrink)).toEqual([undefined, undefined]);
    expect(above[0].children?.map((node) => node.style.flexShrink)).toEqual([0, 0]);
  });

  it('does not cross the proven same-row boundary for ordinary text', () => {
    const within = row(10.5),
      outside = row(10.50001);
    expect(reconcileTextLineBoxes(within)).toBe(within);
    reconcileTextLineBoxes(outside);
    expect(within[0].children?.[1].style.lineHeight).toBe(14);
    expect(outside[0].children?.[1].style.lineHeight).toBe(15);
  });
});
