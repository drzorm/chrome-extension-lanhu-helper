import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';
import type { ConvertedNode } from '../../converted-node.mts';

type Style = Record<string, unknown>;
interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
const near = (left: number, right: number): boolean => Math.abs(left - right) <= 0.5;
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;
const ownBox = (raw: SourceNode): Box | null => {
  const box = raw.rowDims;
  if (!box) return null;
  const { left, top, width, height } = box;
  return [left, top, width, height].every((value) => typeof value === 'number' && Number.isFinite(value))
    ? { left: left as number, top: top as number, width: width as number, height: height as number }
    : null;
};
const boxLengths = (style: Style, key: 'margin' | 'padding'): [number, number, number, number] | null => {
  const values = readBoxLengths(style, key);
  return values?.every((value): value is number => value !== null)
    ? [values[0], values[1], values[2], values[3]]
    : null;
};
const isPainted = (style: Style): boolean =>
  (typeof style.backgroundColor === 'string' && style.backgroundColor !== 'transparent') ||
  (typeof style.background === 'string' && style.background !== 'none' && style.background !== 'transparent');
const isNone = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && value.trim() === 'none');
const isZero = (value: unknown): boolean => value === undefined || readSignedPixelLength(value) === 0;
const safeStyle = (style: Style): boolean =>
  isNone(style.transform) &&
  isNone(style.filter) &&
  isNone(style.backdropFilter) &&
  isNone(style.clipPath) &&
  isNone(style.mask) &&
  isNone(style.maskImage) &&
  (style.opacity === undefined || readSignedPixelLength(style.opacity) === 1) &&
  (style.position === undefined || style.position === 'static' || style.position === 'relative');
const noBoxOverrides = (style: Style): boolean =>
  [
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
  ].every(
    (key) =>
      style[key] === undefined ||
      style[key] === 0 ||
      (typeof style[key] === 'string' && /^(?:0(?:px)?|none)$/.test(style[key].trim()))
  );

// A loop-expanded fixed row can declare a text width from the widest item while
// its icon margin was derived from the shorter template frame. With
// justify-content:center, the overflow shifts the row's leading painted bar and
// all children away from their source frames. Restore only the icon margin when
// source rowDims prove both row edges and the current margin was computed from
// the template text frame width; preserve all other layout styles.
export const applyLoopRowAnchor = (node: SourceNode, nextNode: ConvertedNode, loopScoped: boolean): void => {
  if (!loopScoped || node.type !== 'lanhublock' || nextNode.type !== 'block' || !nextNode.bounds) return;
  if (!Array.isArray(node.loop) || node.loop.length < 2) return;
  if (node.loopType || node.condition) return;
  if (Object.keys(node.styleObj || {}).length || Object.keys(node.props?.styleObj || {}).length) return;
  if (nextNode.loopTemplate || nextNode.loopExpandedFrom) return;
  const parentRaw = ownBox(node);
  const parent = nextNode.bounds;
  if (
    !parentRaw ||
    !near(parentRaw.left, parent.left) ||
    !near(parentRaw.top, parent.top) ||
    !near(parentRaw.width, parent.width) ||
    !near(parentRaw.height, parent.height)
  )
    return;
  const style = nextNode.style;
  if (
    (style.display !== 'flex' && style.display !== 'inline-flex') ||
    (style.flexDirection !== undefined && style.flexDirection !== 'row') ||
    (style.flexWrap !== undefined && style.flexWrap !== 'nowrap') ||
    style.justifyContent !== 'center' ||
    (style.direction !== undefined && style.direction !== 'ltr') ||
    style.boxSizing !== 'border-box' ||
    style.flexFlow !== undefined ||
    !isZero(style.gap) ||
    !isZero(style.rowGap) ||
    !isZero(style.columnGap) ||
    !noBoxOverrides(style) ||
    !safeStyle(style)
  )
    return;
  const width = readSignedPixelLength(style.width);
  if (width === null || width <= 0 || !near(width, parent.width)) return;
  if (style.height !== undefined) {
    const height = readSignedPixelLength(style.height);
    if (height === null || height <= 0 || !near(height, parent.height)) return;
  }
  const padding = boxLengths(style, 'padding');
  if (!padding) return;
  const [, padRight, , padLeft] = padding;
  const contentLeft = parentRaw.left + padLeft;
  const contentRight = parentRaw.left + parentRaw.width - padRight;
  const contentWidth = contentRight - contentLeft;
  if (!(contentWidth > 0)) return;
  const rawChildren = node.children;
  if (!rawChildren || rawChildren.length !== 3 || nextNode.children.length !== 3) return;
  for (let index = 0; index < 3; index += 1) {
    const raw = rawChildren[index];
    const rendered = nextNode.children[index];
    if (
      !raw ||
      !rendered ||
      typeof raw.layerId !== 'string' ||
      !raw.layerId ||
      rendered.layerId !== raw.layerId ||
      raw.loopType ||
      raw.condition ||
      Object.keys(raw.styleObj || {}).length ||
      Object.keys(raw.props?.styleObj || {}).length
    )
      return;
    if (!safeStyle(rendered.style)) return;
  }
  const [barRawNode, textRawNode, iconRawNode] = rawChildren;
  const [bar, text, icon] = nextNode.children;
  const barRaw = ownBox(barRawNode);
  const textRaw = ownBox(textRawNode);
  const iconRaw = ownBox(iconRawNode);
  if (!barRaw || !textRaw || !iconRaw) return;
  const barStyle = bar.style;
  const barWidth = readSignedPixelLength(barStyle.width);
  const barHeight = readSignedPixelLength(barStyle.height);
  const barMargin = boxLengths(barStyle, 'margin');
  if (
    bar.type !== 'block' ||
    bar.children.length ||
    barStyle.flexShrink !== 0 ||
    (barStyle.flexGrow !== undefined && readSignedPixelLength(barStyle.flexGrow) !== 0) ||
    !isPainted(barStyle) ||
    barWidth === null ||
    barHeight === null ||
    !(barWidth > 0) ||
    !(barWidth <= 4) ||
    !(barHeight > barWidth) ||
    !barMargin ||
    barMargin[1] !== 0 ||
    barMargin[3] !== 0 ||
    !bar.bounds ||
    !near(bar.bounds.width, barWidth) ||
    !near(bar.bounds.height, barHeight) ||
    !near(barRaw.left, contentLeft) ||
    !near(barRaw.width, barWidth) ||
    !near(barRaw.height, barHeight)
  )
    return;
  const textStyle = text.style;
  const textWidth = readSignedPixelLength(textStyle.width);
  const textMargin = boxLengths(textStyle, 'margin');
  const textBinding = textRawNode.data?.value;
  if (
    text.type !== 'text' ||
    text.children.length ||
    typeof text.text !== 'string' ||
    !text.text ||
    text.textFormat !== 'html' ||
    text.convertedFrom ||
    textStyle.whiteSpace !== 'nowrap' ||
    textStyle.display !== 'inline' ||
    (textStyle.flexGrow !== undefined && readSignedPixelLength(textStyle.flexGrow) !== 0) ||
    (textStyle.flexShrink !== undefined && readSignedPixelLength(textStyle.flexShrink) !== 1) ||
    !textMargin ||
    textMargin[1] !== 0 ||
    textWidth === null ||
    !(textWidth > 0) ||
    typeof textBinding !== 'string' ||
    !textBinding.includes('this.item.') ||
    !text.bounds ||
    !near(text.bounds.width, textRaw.width)
  )
    return;
  if (!near(textRaw.left, barRaw.left + barRaw.width + textMargin[3])) return;
  if (!(textWidth > textRaw.width + 0.5)) return;
  const iconStyle = icon.style;
  const iconWidth = readSignedPixelLength(iconStyle.width);
  const iconHeight = readSignedPixelLength(iconStyle.height);
  const iconMargin = boxLengths(iconStyle, 'margin');
  if (
    icon.type !== 'image' ||
    icon.children.length ||
    (iconStyle.flexGrow !== undefined && readSignedPixelLength(iconStyle.flexGrow) !== 0) ||
    iconWidth === null ||
    iconHeight === null ||
    !(iconWidth > 0) ||
    !(iconHeight > 0) ||
    !iconMargin ||
    iconMargin[1] !== 0 ||
    !near(iconRaw.left + iconRaw.width, contentRight) ||
    !near(iconRaw.width, iconWidth) ||
    !near(iconRaw.height, iconHeight) ||
    !near(iconRaw.left, textRaw.left + textRaw.width + iconMargin[3])
  )
    return;
  const newMargin = round6(iconRaw.left - (textRaw.left + textWidth));
  if (!Number.isFinite(newMargin) || newMargin < 0) return;
  if (Math.abs(newMargin - iconMargin[3]) <= 0.01) return;
  const total = barWidth + textMargin[3] + textWidth + newMargin + iconWidth;
  if (!near(total, contentWidth)) return;
  delete iconStyle.marginLeft;
  iconStyle.marginLeft = newMargin;
};
