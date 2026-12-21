import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
import { readBoxLengths, readSignedPixelLength } from '../../../style/box-lengths.mts';
import type { ConvertedNode } from '../../converted-node.mts';

type Style = Record<string, unknown>;
const near = (left: number, right: number): boolean => Math.abs(left - right) <= 0.5;
const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;
const isNone = (value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && value.trim() === 'none');
const zeroLength = (value: unknown): boolean => value === undefined || readSignedPixelLength(value) === 0;
const safeStyle = (style: Style): boolean =>
  isNone(style.transform) &&
  isNone(style.filter) &&
  isNone(style.backdropFilter) &&
  isNone(style.clipPath) &&
  isNone(style.mask) &&
  isNone(style.maskImage) &&
  (style.opacity === undefined || readSignedPixelLength(style.opacity) === 1) &&
  (style.position === undefined || style.position === 'static' || style.position === 'relative');
const boxLengths = (style: Style, key: 'margin' | 'padding'): [number, number, number, number] | null => {
  const values = readBoxLengths(style, key);
  return values?.every((value): value is number => value !== null)
    ? [values[0], values[1], values[2], values[3]]
    : null;
};
const noBoxOverride = (style: Style): boolean =>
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

// A conditional loop slot can carry the margin calculated against the shorter
// template frame while the flex row declares the widest title width. The source
// inline-gap fact records the real gap between a sibling title and unit frame;
// only inside loop scope, only for a plain fixed flex row, and only when the
// declared title width matches the fact title frame, reduce an excessive
// margin-left to the source gap. Vertical margins and all other styles remain.
export const applyInlineTextGap = (
  node: SourceNode,
  nextNode: ConvertedNode,
  layerDataIndex: VectorFactIndex<'inlineGap'> | null | undefined,
  loopScoped: boolean
): void => {
  if (!loopScoped || node.type !== 'lanhublock' || nextNode.type !== 'block' || !nextNode.bounds) return;
  if (node.loopType || node.condition) return;
  if (Object.keys(node.styleObj || {}).length || Object.keys(node.props?.styleObj || {}).length) return;
  if (nextNode.loopTemplate || nextNode.loopExpandedFrom) return;
  if (!node.children || node.children.length <= 2 || nextNode.children.length !== 2) return;
  const parent = nextNode.bounds;
  const style = nextNode.style;
  if (
    (style.display !== 'flex' && style.display !== 'inline-flex') ||
    (style.flexDirection !== undefined && style.flexDirection !== 'row') ||
    (style.flexWrap !== undefined && style.flexWrap !== 'nowrap') ||
    (style.justifyContent !== undefined &&
      !['flex-start', 'start', 'left', 'normal'].includes(String(style.justifyContent))) ||
    (style.direction !== undefined && style.direction !== 'ltr') ||
    style.boxSizing !== 'border-box' ||
    style.flexFlow !== undefined ||
    !zeroLength(style.gap) ||
    !zeroLength(style.rowGap) ||
    !zeroLength(style.columnGap) ||
    !noBoxOverride(style) ||
    !safeStyle(style)
  )
    return;
  const width = readSignedPixelLength(style.width);
  const height = readSignedPixelLength(style.height);
  if (
    width === null ||
    height === null ||
    width <= 0 ||
    height <= 0 ||
    !near(width, parent.width) ||
    !near(height, parent.height)
  )
    return;
  const padding = boxLengths(style, 'padding');
  if (!padding || padding.some((value) => value !== 0)) return;
  const [title, unit] = nextNode.children;
  if (
    title.type !== 'text' ||
    unit.type !== 'text' ||
    title.children.length ||
    unit.children.length ||
    typeof title.text !== 'string' ||
    !title.text ||
    typeof unit.text !== 'string' ||
    !unit.text ||
    title.textFormat !== 'html' ||
    unit.textFormat !== 'html' ||
    title.convertedFrom ||
    unit.convertedFrom ||
    title.loopTemplate ||
    title.loopExpandedFrom ||
    unit.loopTemplate ||
    unit.loopExpandedFrom ||
    !safeStyle(title.style) ||
    !safeStyle(unit.style)
  )
    return;
  const rawTitle = node.children.find((child) => child.layerId === title.layerId);
  const rawUnit = node.children.find((child) => child.layerId === unit.layerId);
  if (
    !rawTitle ||
    !rawUnit ||
    rawTitle === rawUnit ||
    rawTitle.condition ||
    typeof rawUnit.condition !== 'string' ||
    !rawUnit.condition.trim() ||
    rawTitle.loopType ||
    rawUnit.loopType ||
    Object.keys(rawTitle.styleObj || {}).length ||
    Object.keys(rawTitle.props?.styleObj || {}).length ||
    Object.keys(rawUnit.styleObj || {}).length ||
    Object.keys(rawUnit.props?.styleObj || {}).length ||
    typeof rawTitle.data?.value !== 'string' ||
    !rawTitle.data.value.includes('this.item.') ||
    typeof rawUnit.data?.value !== 'string' ||
    !rawUnit.data.value.includes('this.item.')
  )
    return;
  const titleWidth = readSignedPixelLength(title.style.width);
  const titleMargin = boxLengths(title.style, 'margin');
  const unitMargin = boxLengths(unit.style, 'margin');
  if (
    title.style.whiteSpace !== 'nowrap' ||
    title.style.display !== 'inline' ||
    titleWidth === null ||
    !(titleWidth > 0) ||
    !titleMargin ||
    titleMargin[1] !== 0 ||
    titleMargin[3] !== 0 ||
    unit.style.whiteSpace !== 'nowrap' ||
    unit.style.display !== 'inline' ||
    !unitMargin ||
    unitMargin[1] !== 0 ||
    !title.bounds ||
    !unit.bounds
  )
    return;
  const fact = readVectorFact(layerDataIndex, 'inlineGap', unit.layerId);
  if (!fact) return;
  const gap = fact.gap;
  const titleFrame = fact.title.frame;
  const unitFrame = fact.unit.frame;
  if (
    !Number.isFinite(gap) ||
    gap < 0 ||
    !Number.isFinite(titleFrame.width) ||
    !Number.isFinite(unitFrame.width) ||
    !Number.isFinite(unitFrame.height) ||
    fact.unit.text !== unit.text ||
    !near(titleWidth, titleFrame.width) ||
    !near(unit.bounds.width, unitFrame.width) ||
    !near(unit.bounds.height, unitFrame.height)
  )
    return;
  if (!(unitMargin[3] > gap + 0.01)) return;
  const rawUnitFrame = rawUnit.rowDims;
  if (
    !rawUnitFrame ||
    typeof rawUnitFrame.width !== 'number' ||
    typeof rawUnitFrame.height !== 'number' ||
    !near(rawUnitFrame.width, unitFrame.width) ||
    !near(rawUnitFrame.height, unitFrame.height)
  )
    return;
  delete unit.style.marginLeft;
  unit.style.marginLeft = round6(gap);
};
