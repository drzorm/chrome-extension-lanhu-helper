import type { LoopItemCell, LoopItemLayoutEvidence } from '../../../source/loop-item-layout.mts';
import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';

type Style = Record<string, unknown>;
interface LoopNode {
  type?: unknown;
  layerId?: unknown;
  loop?: unknown;
  children?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
interface LoopContext {
  index?: unknown;
  item?: unknown;
  scoped?: unknown;
}
interface ParentStyle {
  display?: unknown;
  flexDirection?: unknown;
  flexWrap?: unknown;
  justifyContent?: unknown;
  gap?: unknown;
  rowGap?: unknown;
  columnGap?: unknown;
  [property: string]: unknown;
}
const near = (left: number, right: number, tolerance = 0.5) => Math.abs(left - right) <= tolerance;
const neutral = (value: unknown) =>
  value === undefined || value === null || value === '' || value === 'none' || value === 'transparent';
const zero = (value: unknown) => value === undefined || value === null || readSignedPixelLength(value) === 0;
const noBorder = (style: Style) =>
  Object.keys(style).every((key) => !/^border/.test(key) || zero(style[key]) || neutral(style[key]));
const noEffect = (style: Style) =>
  ['transform', 'filter', 'backdropFilter', 'clipPath', 'mask', 'maskImage'].every((key) => neutral(style[key])) &&
  (style.opacity === undefined || readSignedPixelLength(style.opacity) === 1);
const boxSafe = (style: Style) =>
  (style.boxSizing === undefined || style.boxSizing === 'border-box') &&
  (style.position === undefined || style.position === 'static' || style.position === 'relative') &&
  noBorder(style) &&
  noEffect(style);
const noPadding = (style: Style) => {
  const padding = readBoxLengths(style, 'padding');
  return padding?.every((value) => value === 0) ?? false;
};
const marginsOf = (style: Style): [number, number, number, number] | null => {
  const values = readBoxLengths(style, 'margin');
  return values?.every((value): value is number => value !== null)
    ? [values[0], values[1], values[2], values[3]]
    : null;
};
const styleValue = (item: unknown, expected: string) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.values(item as Record<string, unknown>).includes(expected)
    : false;
const itemMatchesCell = (item: unknown, cell: LoopItemCell) =>
  styleValue(item, cell.image.image) && styleValue(item, cell.text.text);
const loopMatchesCells = (loop: unknown, cells: LoopItemCell[]): loop is unknown[] =>
  Array.isArray(loop) &&
  loop.length === cells.length &&
  cells.every((cell, index) => itemMatchesCell(loop[index], cell));
const factFor = (
  node: LoopNode,
  index: VectorFactIndex<'loopItem'> | null | undefined
): LoopItemLayoutEvidence | null => {
  if (typeof node.layerId === 'string' && node.layerId) {
    const fact = readVectorFact(index, 'loopItem', node.layerId);
    if (fact?.cells?.length) return fact;
  }
  if (!Array.isArray(node.children)) return null;
  for (const child of node.children) {
    const id = child && typeof child === 'object' ? (child as { layerId?: unknown }).layerId : undefined;
    if (typeof id !== 'string' || !id) continue;
    const fact = readVectorFact(index, 'loopItem', id);
    if (fact?.cells?.length) return fact;
  }
  return null;
};
const childIds = (node: LoopNode): string[] =>
  Array.isArray(node.children)
    ? node.children
        .map((child) => (child && typeof child === 'object' ? (child as { layerId?: unknown }).layerId : undefined))
        .filter((id): id is string => typeof id === 'string' && Boolean(id))
    : [];
const rowGutters = (cells: LoopItemCell[]) =>
  cells.map((cell, index) =>
    index === 0 ? 0 : cell.frame.x - (cells[index - 1].frame.x + cells[index - 1].frame.width)
  );
const approvedRows = new WeakSet<object>();

// Restore per-item horizontal layout when the schema loop collapsed a source row
// whose sibling cells have different widths/slots. Only the first cell may serve
// as the template, the loop bindings must match every cell in order, and the row
// must remain a static column stack; vertical layout and all paint stay untouched.
export const applyLoopItemLayout = (
  node: LoopNode,
  loopContext: LoopContext | null,
  style: Style,
  index: VectorFactIndex<'loopItem'> | null | undefined,
  parentStyle?: ParentStyle
): void => {
  if (
    !node ||
    !loopContext ||
    loopContext.scoped !== true ||
    !Number.isInteger(loopContext.index) ||
    (loopContext.index as number) < 0 ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return;
  const current = loopContext.index as number;
  const fact = factFor(node, index);
  if (!fact || fact.cells.length < 2 || current >= fact.cells.length) return;
  const template = fact.cells[0];
  const target = fact.cells[current];
  const ids = childIds(node);
  const isContainer =
    node.type === 'lanhublock' &&
    ids.length === 2 &&
    ids.includes(template.image.layerId) &&
    ids.includes(template.text.layerId);
  if (isContainer) {
    if (
      !loopMatchesCells(node.loop, fact.cells) ||
      !itemMatchesCell(loopContext.item, target) ||
      !parentStyle ||
      !['flex', 'inline-flex'].includes(parentStyle.display as string) ||
      (parentStyle.flexDirection !== undefined && parentStyle.flexDirection !== 'row') ||
      !neutral(parentStyle.flexWrap) ||
      !neutral(parentStyle.gap) ||
      !neutral(parentStyle.rowGap) ||
      !neutral(parentStyle.columnGap) ||
      (parentStyle.justifyContent !== undefined &&
        parentStyle.justifyContent !== 'normal' &&
        parentStyle.justifyContent !== 'start' &&
        parentStyle.justifyContent !== 'flex-start')
    )
      return;
    if (
      !boxSafe(style) ||
      (style.display !== 'flex' && style.display !== 'inline-flex') ||
      style.flexDirection !== 'column' ||
      style.justifyContent !== 'space-between' ||
      !noPadding(style) ||
      Object.hasOwn(style, 'margin') ||
      ['flex', 'flexGrow', 'flexBasis', 'minWidth', 'maxWidth'].some((key) => style[key] !== undefined)
    )
      return;
    const width = readSignedPixelLength(style.width);
    const height = readSignedPixelLength(style.height);
    const margin = marginsOf(style);
    const gutters = rowGutters(fact.cells);
    if (
      width === null ||
      height === null ||
      !near(width, template.frame.width) ||
      !near(height, template.frame.height) ||
      !margin ||
      !near(margin[0], 0) ||
      !near(margin[2], 0) ||
      !near(margin[3], 0) ||
      !near(margin[1], fact.cells[1].frame.x - (template.frame.x + template.frame.width))
    )
      return;
    style.width = target.frame.width;
    style.height = target.frame.height;
    style.marginLeft = gutters[current];
    style.marginRight = 0;
    approvedRows.add(loopContext);
    return;
  }
  if (!approvedRows.has(loopContext)) return;
  if (node.type === 'lanhutext' && node.layerId === template.text.layerId) {
    if (
      !itemMatchesCell(loopContext.item, target) ||
      (Array.isArray(node.loop) && !loopMatchesCells(node.loop, fact.cells)) ||
      !boxSafe(style) ||
      !noPadding(style) ||
      Object.hasOwn(style, 'margin') ||
      style.whiteSpace !== 'nowrap' ||
      style.textAlign !== 'center'
    )
      return;
    const width = readSignedPixelLength(style.width);
    const height = readSignedPixelLength(style.height);
    const margin = marginsOf(style);
    if (
      width === null ||
      height === null ||
      !near(width, template.text.frame.width) ||
      !near(height, template.text.frame.height) ||
      !margin ||
      !near(margin[1], 0) ||
      !near(margin[2], 0) ||
      !near(margin[3], 0)
    )
      return;
    style.width = target.text.frame.width;
    style.height = target.text.frame.height;
    style.marginLeft = target.text.frame.x - target.frame.x;
    return;
  }
  if (node.type === 'lanhuimage' && node.layerId === template.image.layerId) {
    if (
      !itemMatchesCell(loopContext.item, target) ||
      (Array.isArray(node.loop) && !loopMatchesCells(node.loop, fact.cells)) ||
      !boxSafe(style) ||
      !noPadding(style) ||
      Object.hasOwn(style, 'margin')
    )
      return;
    const width = readSignedPixelLength(style.width);
    const height = readSignedPixelLength(style.height);
    const margin = marginsOf(style);
    if (
      width === null ||
      height === null ||
      !near(width, template.image.frame.width) ||
      !near(height, template.image.frame.height) ||
      !margin ||
      !near(margin[0], 0) ||
      !near(margin[1], 0) ||
      !near(margin[2], 0) ||
      !near(margin[3], template.image.frame.x - template.frame.x)
    )
      return;
    style.width = target.image.frame.width;
    style.height = target.image.frame.height;
    style.marginLeft = target.image.frame.x - target.frame.x;
  }
};
