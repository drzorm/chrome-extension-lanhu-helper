import type { ConvertedNode } from '../../converted-node.mts';

const length = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
    if (match) return Number(match[1]);
  }
  return null;
};

// DDS split text runs can each carry the parent's full width even though the
// runs are inline siblings. When every child is an inline text run at the
// parent width, the parent line is the source line: keep it unwrapped (hard
// `<br>` remains a forced break) instead of letting fallback glyph width split
// the runs onto extra lines.
export const applySplitTextNowrap = (nextNode: ConvertedNode): void => {
  if (nextNode.type !== 'block' || nextNode.style.whiteSpace !== undefined) return;
  const width = length(nextNode.style.width);
  if (width === null) return;
  const children = nextNode.children;
  if (children.length < 2 || !children.every((child) => child.type === 'text')) return;
  if (!children.every((child) => child.style.display === 'inline' && length(child.style.width) === width)) return;
  nextNode.style.whiteSpace = 'nowrap';
};
