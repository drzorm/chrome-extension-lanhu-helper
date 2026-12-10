import { isFiniteNumber, roundCssLength } from '../../style/css-values.mts';

export interface TextLineBoxStyle {
  whiteSpace?: unknown;
  width?: unknown;
  height?: unknown;
  fontSize?: unknown;
  lineHeight?: unknown;
  display?: unknown;
  flexDirection?: unknown;
  flexWrap?: unknown;
  position?: unknown;
  WebkitBackgroundClip?: unknown;
}
export interface TextLineBoxNode {
  type?: string;
  text?: unknown;
  style: TextLineBoxStyle;
  bounds?: { top?: unknown; height?: unknown };
  children?: TextLineBoxNode[];
}
interface LineMetrics {
  height: number;
  lineHeight: number;
  fontSize: number;
  key: string;
}
const stackedChar = /^[\u2E80-\u9FFF\uF900-\uFAFF\uFF01-\uFF60\u3000-\u303F]$/;
const stackedPitch = (node: TextLineBoxNode): number | null => {
  const style = node.type === 'text' ? node.style : null;
  if (!style || style.whiteSpace === 'nowrap') return null;
  const text = String(node.text ?? '')
    .replace(/<br\s*\/?>/gi, '')
    .replace(/<[^>]*>/g, '');
  const chars = [...text];
  const width = Number(style.width),
    height = Number(style.height);
  const fontSize = Number(style.fontSize),
    lineHeight = Number(style.lineHeight);
  if (
    chars.length < 2 ||
    !chars.every((char) => stackedChar.test(char)) ||
    !isFiniteNumber(width) ||
    !isFiniteNumber(height) ||
    !isFiniteNumber(fontSize) ||
    !isFiniteNumber(lineHeight) ||
    width > fontSize * 1.5
  )
    return null;
  const pitch = height / chars.length;
  if (pitch < fontSize * 0.85 || pitch > fontSize * 1.35 || Math.abs(lineHeight - pitch) <= 0.5) return null;
  return roundCssLength(pitch);
};

// Keep the three existing traversal boundaries: prove same-row followers first,
// reconcile horizontal line boxes second, then handle stacked CJK pitch. This
// pass does not infer layout from bounds or change text/geometry/child order.
export const reconcileTextLineBoxes = <Roots extends TextLineBoxNode[]>(roots: Roots): Roots => {
  const followers = new WeakSet<TextLineBoxNode>();
  const singleLine = (node: TextLineBoxNode): boolean =>
    node.type === 'text' && node.style?.whiteSpace === 'nowrap' && !/<br/i.test(String(node.text ?? ''));
  const metrics = (node: TextLineBoxNode): LineMetrics | null => {
    const height = Number(node.style?.height),
      lineHeight = Number(node.style?.lineHeight);
    const fontSize = Number(node.style?.fontSize);
    if (!isFiniteNumber(height) || !isFiniteNumber(lineHeight) || Math.abs(lineHeight - height) <= 0.5) return null;
    return { height, lineHeight, fontSize, key: `${lineHeight}|${height}` };
  };
  const pushesDown = (box: LineMetrics): boolean =>
    isFiniteNumber(box.fontSize) && box.lineHeight - box.height > 0.5 * box.fontSize;
  const walk = (node: TextLineBoxNode, visit: (node: TextLineBoxNode) => void): void => {
    visit(node);
    (node.children || []).forEach((child) => {
      walk(child, visit);
    });
  };
  for (const root of roots)
    walk(root, (node) => {
      if (
        !(node.style?.display === 'flex' || node.style?.display === 'inline-flex') ||
        node.style.flexDirection !== 'row' ||
        !(node.style.flexWrap === undefined || node.style.flexWrap === 'nowrap')
      )
        return;
      const texts = (node.children || []).filter(
        (child): child is TextLineBoxNode & { bounds: { top: number; height: number } } =>
          singleLine(child) &&
          child.style.position !== 'absolute' &&
          child.style.position !== 'fixed' &&
          isFiniteNumber(child.bounds?.top) &&
          isFiniteNumber(child.bounds?.height)
      );
      const gradients = texts.filter((child) => child.style.WebkitBackgroundClip === 'text' && metrics(child));
      for (const child of texts) {
        const box = metrics(child);
        if (
          box &&
          gradients.some((gradient) => {
            // The pass dereferences the second metrics read directly. Keep
            // that native failure instead of silently skipping a changing getter;
            // the assertion is type-only and still runs the same single read.
            const reference = metrics(gradient) as LineMetrics;
            return (
              reference.key === box.key &&
              Math.abs(gradient.bounds.top - child.bounds.top) <= 0.5 &&
              Math.abs(gradient.bounds.height - child.bounds.height) <= 0.5
            );
          })
        )
          followers.add(child);
      }
    });
  for (const root of roots)
    walk(root, (node) => {
      if (!singleLine(node)) return;
      const box = metrics(node);
      if (!box) return;
      if (node.style.WebkitBackgroundClip !== 'text' && !followers.has(node) && !pushesDown(box)) return;
      node.style.lineHeight = box.height;
    });
  for (const root of roots)
    walk(root, (node) => {
      const pitch = stackedPitch(node);
      if (pitch === null) return;
      node.style.lineHeight = pitch;
    });
  return roots;
};
