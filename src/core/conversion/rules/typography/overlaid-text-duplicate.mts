import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';
import type { ConvertedNode } from '../../converted-node.mts';

type Style = Record<string, unknown>;
const POSITION_KEYS = new Set(['position', 'left', 'top', 'right', 'bottom', 'zIndex']);
const BORDER_KEYS = [
  'border',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'borderWidth',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
];

const isNone = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && value.trim() === 'none');
const isNormal = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && value.trim() === 'normal');
const zeroOrNone = (value: unknown): boolean =>
  value === undefined ||
  value === 0 ||
  (typeof value === 'string' && /^(?:0(?:px)?|none)(?:\s+(?:none|0(?:px)?))?$/.test(value.trim()));
const zeroGap = (value: unknown): boolean => value === undefined || readSignedPixelLength(value) === 0;
const parseNumber = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(value.trim())) return Number(value.trim());
  return null;
};
const isOutOfFlow = (style: Style): boolean => style.position === 'absolute' || style.position === 'fixed';
const boxLengths = (style: Style, key: 'margin' | 'padding'): [number, number, number, number] | null => {
  const values = readBoxLengths(style, key);
  return values?.every((value): value is number => value !== null)
    ? [values[0], values[1], values[2], values[3]]
    : null;
};
const sameTextStyle = (a: Style, b: Style): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (POSITION_KEYS.has(key)) continue;
    if (!Object.is(a[key], b[key])) return false;
  }
  return true;
};
const safeTextPaint = (style: Style): boolean =>
  isNone(style.transform) &&
  (style.transformOrigin === undefined ||
    ['center', 'center center', '50% 50%'].includes(String(style.transformOrigin).trim())) &&
  isNone(style.perspective) &&
  isNone(style.filter) &&
  isNone(style.backdropFilter) &&
  isNone(style.clipPath) &&
  isNone(style.mask) &&
  isNone(style.maskImage) &&
  isNormal(style.mixBlendMode) &&
  (style.visibility === undefined || style.visibility === 'visible') &&
  (style.opacity === undefined || parseNumber(style.opacity) === 1);
const safeParentPaint = (style: Style): boolean =>
  isNone(style.transform) &&
  (style.transformOrigin === undefined ||
    ['center', 'center center', '50% 50%'].includes(String(style.transformOrigin).trim())) &&
  isNone(style.perspective) &&
  isNone(style.filter) &&
  isNone(style.backdropFilter) &&
  isNone(style.clipPath) &&
  isNone(style.mask) &&
  isNone(style.maskImage) &&
  isNormal(style.mixBlendMode);
const zeroBorder = (style: Style): boolean => BORDER_KEYS.every((key) => zeroOrNone(style[key]));
const fixedContentWidth = (node: ConvertedNode): number | null => {
  const own = readSignedPixelLength(node.style.width);
  if (own !== null) return own > 0 ? own : null;
  const children = node.children.filter((child) => !isOutOfFlow(child.style));
  if (children.length !== 1) return null;
  const child = children[0];
  const margin = boxLengths(child.style, 'margin');
  if (!margin || margin[1] !== 0 || margin[3] !== 0) return null;
  return fixedContentWidth(child);
};
const fixedContentHeight = (node: ConvertedNode): number | null => {
  const own = readSignedPixelLength(node.style.height);
  if (own !== null) return own > 0 ? own : null;
  const children = node.children.filter((child) => !isOutOfFlow(child.style));
  if (children.length !== 1) return null;
  const child = children[0];
  const margin = boxLengths(child.style, 'margin');
  if (!margin) return null;
  const height = fixedContentHeight(child);
  return height === null ? null : height + margin[0] + margin[2];
};
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.5;

// A DDS schema can carry the same visible text twice under one flex row: an
// earlier in-flow copy at the content origin and a later, higher z-index
// absolute copy at the parent frame origin. Keep the absolute overlay and drop
// the in-flow duplicate only when typography, bounds, source identity and the
// fixed flex-end layout of the remaining flow children prove that no other child
// moves. This is a conversion gate, not a case/name/text allowlist.
export const deduplicateOverlaidText = (node: SourceNode, nextNode: ConvertedNode, decoratedCount: number): void => {
  if (node.type !== 'lanhublock' || nextNode.type !== 'block' || !nextNode.bounds) return;
  const rawChildren = node.children;
  if (!rawChildren?.length || rawChildren.length < 2) return;
  if (node.loopType || node.condition) return;
  if (Object.keys(node.styleObj || {}).length || Object.keys(node.props?.styleObj || {}).length) return;
  if (nextNode.loopTemplate || nextNode.loopExpandedFrom) return;
  const parent = nextNode.bounds;
  const style = nextNode.style;
  if (
    !Number.isFinite(parent.left) ||
    !Number.isFinite(parent.top) ||
    !(parent.width > 0) ||
    !(parent.height > 0) ||
    (style.position !== 'relative' && style.position !== 'absolute') ||
    (style.display !== 'flex' && style.display !== 'inline-flex') ||
    (style.flexDirection !== undefined && style.flexDirection !== 'row') ||
    (style.flexWrap !== undefined && style.flexWrap !== 'nowrap') ||
    (style.justifyContent !== 'end' && style.justifyContent !== 'flex-end') ||
    (style.direction !== undefined && style.direction !== 'ltr') ||
    style.flexFlow !== undefined ||
    style.boxSizing !== 'border-box' ||
    !zeroGap(style.gap) ||
    !zeroGap(style.rowGap) ||
    !zeroGap(style.columnGap) ||
    !zeroBorder(style) ||
    !safeParentPaint(style)
  )
    return;
  const width = readSignedPixelLength(style.width);
  if (width === null || width <= 0 || !near(width, parent.width)) return;
  const height = style.height === undefined ? null : readSignedPixelLength(style.height);
  if (style.height !== undefined && (height === null || height <= 0 || !near(height, parent.height))) return;
  const padding = boxLengths(style, 'padding');
  if (!padding) return;
  const [padTop, padRight, padBottom, padLeft] = padding;
  const contentWidth = parent.width - padLeft - padRight;
  const contentHeight = parent.height - padTop - padBottom;
  if (!(contentWidth > 0) || !(contentHeight > 0)) return;

  const mapped: { raw: SourceNode; child: ConvertedNode; index: number }[] = [];
  for (let index = 0; index < rawChildren.length; index += 1) {
    const raw = rawChildren[index];
    const child = nextNode.children[decoratedCount + index];
    if (!raw || !child || typeof raw.layerId !== 'string' || !raw.layerId || child.layerId !== raw.layerId) return;
    if (raw.loopType || raw.condition) return;
    if (Object.keys(raw.styleObj || {}).length || Object.keys(raw.props?.styleObj || {}).length) return;
    if (child.loopTemplate || child.loopExpandedFrom) return;
    mapped.push({ raw, child, index });
  }
  if (!mapped.length) return;

  const isText = (entry: { raw: SourceNode; child: ConvertedNode }): boolean =>
    entry.raw.type === 'lanhutext' &&
    entry.child.type === 'text' &&
    !entry.child.children.length &&
    entry.child.textFormat === 'html' &&
    typeof entry.child.text === 'string' &&
    entry.child.text.length > 0 &&
    !entry.child.convertedFrom &&
    safeTextPaint(entry.child.style);
  const rawPosition = (raw: SourceNode): unknown => raw.style?.position;
  const isAllowedChildPosition = (raw: SourceNode, child: ConvertedNode): boolean =>
    child.style.position === undefined ||
    child.style.position === 'static' ||
    child.style.position === 'relative' ||
    (child.style.position === 'absolute' && (rawPosition(raw) === 'absolute' || rawPosition(raw) === undefined));

  const candidates: { abs: (typeof mapped)[number]; stat: (typeof mapped)[number] }[] = [];
  for (let i = 0; i < mapped.length; i += 1) {
    const left = mapped[i];
    if (!isText(left) || !isAllowedChildPosition(left.raw, left.child)) continue;
    for (let j = i + 1; j < mapped.length; j += 1) {
      const right = mapped[j];
      if (!isText(right) || !isAllowedChildPosition(right.raw, right.child)) continue;
      if (left.child.text !== right.child.text) continue;
      if (!sameTextStyle(left.child.style, right.child.style)) continue;
      const leftStyle = left.child.style;
      const rightStyle = right.child.style;
      const leftStatic = leftStyle.position === undefined || leftStyle.position === 'static';
      const rightStatic = rightStyle.position === undefined || rightStyle.position === 'static';
      const leftAbs =
        leftStyle.position === 'absolute' &&
        readSignedPixelLength(leftStyle.left) === 0 &&
        readSignedPixelLength(leftStyle.top) === 0;
      const rightAbs =
        rightStyle.position === 'absolute' &&
        readSignedPixelLength(rightStyle.left) === 0 &&
        readSignedPixelLength(rightStyle.top) === 0;
      if (leftStatic && rightAbs) candidates.push({ stat: left, abs: right });
      else if (rightStatic && leftAbs) candidates.push({ stat: right, abs: left });
    }
  }
  if (candidates.length !== 1) return;
  const { stat, abs } = candidates[0];
  if (!stat.child.bounds || !abs.child.bounds) return;
  const statZ = parseNumber(stat.child.style.zIndex);
  const absZ = parseNumber(abs.child.style.zIndex);
  if (statZ === null || absZ === null || absZ <= statZ) return;
  if (abs.index <= stat.index) return;
  const statBounds = stat.child.bounds;
  const absBounds = abs.child.bounds;
  if (
    !(statBounds.width > 0) ||
    !(statBounds.height > 0) ||
    !near(statBounds.width, absBounds.width) ||
    !near(statBounds.height, absBounds.height) ||
    !near(absBounds.left, parent.left) ||
    !near(absBounds.top, parent.top) ||
    !near(statBounds.left, parent.left + padLeft) ||
    !near(statBounds.top, parent.top + padTop) ||
    statBounds.left < parent.left - 0.5 ||
    statBounds.top < parent.top - 0.5 ||
    statBounds.left + statBounds.width > parent.left + parent.width + 0.5 ||
    statBounds.top + statBounds.height > parent.top + parent.height + 0.5
  )
    return;
  const absMargin = boxLengths(abs.child.style, 'margin');
  if (!absMargin || absMargin.some((value) => value !== 0)) return;

  const positions = mapped.map((entry) => entry.child.style.position);
  if (positions.some((value) => value !== undefined && !['static', 'relative', 'absolute'].includes(String(value))))
    return;
  const firstFlow = mapped.find((entry) => !isOutOfFlow(entry.child.style));
  if (!firstFlow || firstFlow.index !== stat.index) return;
  const staticMargin = boxLengths(stat.child.style, 'margin');
  if (!staticMargin) return;
  if (!near(statBounds.height + staticMargin[0] + staticMargin[2], contentHeight)) return;

  const remaining = mapped.filter(
    (entry) => entry.index !== stat.index && entry.index !== abs.index && !isOutOfFlow(entry.child.style)
  );
  if (!remaining.length) return;
  let remainingWidth = 0;
  for (const entry of remaining) {
    const child = entry.child;
    const childStyle = child.style;
    if (!child.bounds || !(child.bounds.width > 0) || !(child.bounds.height > 0)) return;
    if (childStyle.flexGrow !== undefined && parseNumber(childStyle.flexGrow) !== 0) return;
    if (childStyle.flex !== undefined && String(childStyle.flex).trim() !== 'none') return;
    if (childStyle.order !== undefined && parseNumber(childStyle.order) !== 0) return;
    const margin = boxLengths(childStyle, 'margin');
    if (!margin) return;
    const fixedWidth = fixedContentWidth(child);
    if (fixedWidth === null || !near(fixedWidth, child.bounds.width)) return;
    const fixedHeight = fixedContentHeight(child);
    if (fixedHeight === null || !near(fixedHeight, child.bounds.height)) return;
    if (!near(child.bounds.height + margin[0] + margin[2], contentHeight)) return;
    remainingWidth += child.bounds.width + margin[1] + margin[3];
  }
  if (remainingWidth > contentWidth + 0.5) return;

  const position = decoratedCount + stat.index;
  if (nextNode.children[position] !== stat.child) return;
  nextNode.children.splice(position, 1);
};
