import type { BoxLengthStyle } from '../../../style/box-lengths.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';

interface Bounds {
  width: number;
  height: number;
  left: number;
}
type Style = BoxLengthStyle & Record<string, unknown>;
interface SourceBoxNode {
  bounds?: Bounds;
  style: Style;
  children: { type?: unknown; src?: unknown; style: Style; bounds?: Bounds }[];
}
interface SourceBoxEvidence {
  // The matcher preserves the original declaration after native RegExp coercion;
  // an accepted array/object is not converted to a string before being assigned.
  outline?: unknown;
  expandedBorder?: number;
  clip?: unknown;
  radius?: number;
  centeredBorder?: string;
  centeredOuterShadow?: string;
  centeredDecoration?: Record<string, unknown>;
}

const staticPosition: readonly unknown[] = [undefined, 'static'];

// Apply only the mutations authorized by the source-box matcher, after children
// have been converted. Keep CSS key insertion order and local tolerances.
export const applySourceBoxPatch = (
  nextNode: SourceBoxNode,
  sourceBox: SourceBoxEvidence | null | undefined,
  scopedLoopContext: unknown
): { style: Record<string, unknown> } | null => {
  if (sourceBox?.outline) {
    delete nextNode.style.border;
    nextNode.style.outline = sourceBox.outline;
    if (sourceBox.expandedBorder) {
      const width = sourceBox.expandedBorder;
      const margin = readBoxLengths(nextNode.style, 'margin');
      for (const [i, side] of ['Top', 'Right', 'Bottom', 'Left'].entries()) {
        if (margin && Math.abs((margin[i] as number) + width) < 1e-6) {
          delete nextNode.style[`margin${side}`];
          nextNode.style[`margin${side}`] = 0;
        }
      }
      for (const key of ['width', 'height'] as const) {
        const size = readSignedPixelLength(nextNode.style[key]);
        if (size !== null && Math.abs(size - (nextNode.bounds as Bounds)[key]) < 1e-6)
          nextNode.style[key] = size - width * 2;
      }
      // An omitted auto width can still grow with fallback digit metrics.
      // Retain a source content width only when a static paint child proves
      // both its full span and origin within this verified expanded frame.
      const style = nextNode.style;
      const padding = readBoxLengths(style, 'padding');
      const contentWidth = (nextNode.bounds as Bounds).width - width * 2;
      if (
        !scopedLoopContext &&
        style.width === undefined &&
        style.display === 'flex' &&
        style.flexDirection === 'column' &&
        padding &&
        padding[1] === 0 &&
        padding[3] === 0 &&
        ['minWidth', 'maxWidth', 'flex', 'flexGrow', 'flexShrink', 'flexBasis'].every(
          (key) => style[key] === undefined
        ) &&
        nextNode.children.some((child) => {
          const s = child.style;
          const margin = readBoxLengths(s, 'margin');
          const paint =
            (child.type === 'image' && child.src) ||
            ['background', 'backgroundImage', 'backgroundColor'].some(
              (key) => typeof s[key] === 'string' && s[key] && !['none', 'transparent'].includes(s[key])
            );
          return (
            child.type !== 'text' &&
            paint &&
            child.bounds &&
            margin &&
            margin[1] === 0 &&
            margin[3] === 0 &&
            !s.transform &&
            staticPosition.includes(s.position) &&
            s.display !== 'none' &&
            s.boxSizing === 'border-box' &&
            ['minWidth', 'maxWidth', 'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'order'].every(
              (key) => s[key] === undefined
            ) &&
            Math.abs((readSignedPixelLength(s.width) as number) - contentWidth) < 1e-6 &&
            Math.abs(child.bounds.width - contentWidth) < 1e-6 &&
            Math.abs(child.bounds.left - (nextNode.bounds as Bounds).left - width) < 1e-6
          );
        })
      )
        style.width = contentWidth;
    }
  }
  if (sourceBox?.clip) {
    nextNode.style.overflow = 'hidden';
    if (sourceBox.radius !== undefined) nextNode.style.borderRadius = sourceBox.radius;
  }
  if (sourceBox?.centeredDecoration) {
    nextNode.style.border = sourceBox.centeredBorder ?? '1px solid transparent';
    if (!['relative', 'absolute', 'fixed', 'sticky'].includes(String(nextNode.style.position ?? ''))) {
      nextNode.style.position = 'relative';
    }
    nextNode.style.isolation = 'isolate';
    return { style: sourceBox.centeredDecoration };
  }
  if (sourceBox?.centeredBorder) {
    nextNode.style.border = sourceBox.centeredBorder;
    if (sourceBox.centeredOuterShadow) {
      const existing = nextNode.style.boxShadow;
      nextNode.style.boxShadow =
        existing && existing !== 'none'
          ? `${existing}, ${sourceBox.centeredOuterShadow}`
          : sourceBox.centeredOuterShadow;
    }
  }
  return null;
};
