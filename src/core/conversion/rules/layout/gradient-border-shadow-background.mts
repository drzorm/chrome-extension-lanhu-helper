import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface GradientBorderShadowSource {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
export interface GradientBorderShadowDecoration extends Style {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  zIndex: -1;
  pointerEvents: 'none';
  background: string;
  border: string;
  borderRadius?: string;
  boxSizing: 'border-box';
  boxShadow: string;
}
export interface GradientBorderShadowConversion {
  style: Style;
  convertedFrom: { sourceImage: string; sourceStyle: Style };
  decoration: GradientBorderShadowDecoration;
}
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const neutralBorders = new Set<unknown>([undefined, null, '', 'none', '0', '0px']);
const neutralOverflow = new Set<unknown>([undefined, null, '', 'visible']);
const radiusLonghands = [
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
] as const;
const positioned: readonly unknown[] = ['relative', 'absolute', 'fixed', 'sticky'];
const closeBox = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;
const closePaint = (value: unknown, expected: number) => finite(value) && Math.abs(value - expected) <= 0.01;
const expandRadii = (values: readonly number[]): number[] =>
  values.length === 1
    ? [values[0], values[0], values[0], values[0]]
    : values.length === 2
      ? [values[0], values[1], values[0], values[1]]
      : values.length === 3
        ? [values[0], values[1], values[2], values[1]]
        : [values[0], values[1], values[2], values[3]];
const declaredRadiiMatch = (value: unknown, radii: readonly number[]) => {
  if (value === undefined || value === null || value === '' || value === 'none') return true;
  let values: number[];
  if (typeof value === 'number') {
    if (!finite(value) || value < 0) return false;
    values = [value];
  } else if (typeof value === 'string') {
    if (value.includes('/') || value.includes('%')) return false;
    const tokens = value.trim().split(/\s+/);
    if (!tokens.length || tokens.length > 4) return false;
    values = [];
    for (const token of tokens) {
      if (token === '0') {
        values.push(0);
        continue;
      }
      const match = /^(\d+(?:\.\d+)?)px$/.exec(token);
      if (!match) return false;
      values.push(Number(match[1]));
    }
  } else return false;
  return expandRadii(values).every((radius, index) => Math.abs(radius - radii[index]) <= 0.5);
};
const neutralValue = (value: unknown) => neutral.has(value) || ['none', ''].includes(String(value ?? '').trim());
const zeroLength = (value: unknown) => {
  if (value === undefined || value === null || value === '' || value === 'none') return true;
  if (typeof value === 'number') return value === 0;
  if (typeof value !== 'string') return false;
  return value
    .trim()
    .split(/\s+/)
    .every((token) => token === '0' || token === '0px');
};

const NUMBER = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const UNSIGNED = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const lengthPattern = new RegExp(`^(${NUMBER})(px)?$`);
const percentPattern = new RegExp(`^(${NUMBER})%$`);
const sizeLengthPattern = new RegExp(`^(${UNSIGNED})(px)?$`);
const sizePercentPattern = new RegExp(`^(${UNSIGNED})%$`);
const repeatWords = new Set(['no-repeat', 'repeat', 'repeat-x', 'repeat-y', 'space', 'round']);
const attachmentWords = new Set(['scroll', 'fixed', 'local']);
const boxWords = new Set(['border-box', 'padding-box', 'content-box']);
const positionWords = new Set(['left', 'right', 'top', 'bottom', 'center']);
const parseLength = (token: string): number | null => {
  const match = lengthPattern.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  return match[2] || value === 0 ? value : null;
};
const parsePercent = (token: string): number | null => {
  const match = percentPattern.exec(token);
  return match ? Number(match[1]) : null;
};
const isPositionToken = (token: string) => {
  const lower = token.toLowerCase();
  return positionWords.has(lower) || parseLength(token) !== null || parsePercent(token) !== null;
};
const isSizeToken = (token: string) => {
  const lower = token.toLowerCase();
  return (
    lower === 'auto' ||
    lower === 'cover' ||
    lower === 'contain' ||
    sizeLengthPattern.test(token) ||
    sizePercentPattern.test(token)
  );
};

interface BackgroundShorthand {
  position?: string[];
  size?: string[];
  repeat?: string[];
}
const parseBackgroundShorthand = (value: string, source: string): BackgroundShorthand | null => {
  const urls = [...value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((match) => match[2]);
  if (urls.length !== 1 || urls[0] !== source) return null;
  const remainder = value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, ' ');
  if (/[(),]/.test(remainder)) return null;
  const tokens = remainder
    .replace(/\s*\/\s*/g, ' / ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const position: string[] = [];
  let size: string[] | undefined;
  let repeat: string[] | undefined;
  let afterSlash = false;
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (token === '/') {
      if (afterSlash) return null;
      afterSlash = true;
      size = [];
      continue;
    }
    if (repeatWords.has(lower)) {
      if (repeat && repeat.length >= 2) return null;
      repeat = [...(repeat || []), lower];
      continue;
    }
    if (attachmentWords.has(lower)) {
      if (lower !== 'scroll') return null;
      continue;
    }
    if (boxWords.has(lower)) {
      if (lower === 'content-box') return null;
      continue;
    }
    if (afterSlash && (size as string[]).length < 2 && isSizeToken(token)) {
      (size as string[]).push(token);
      continue;
    }
    if (!afterSlash && isPositionToken(token)) {
      position.push(token);
      continue;
    }
    return null;
  }
  if (afterSlash && (!size || !size.length)) return null;
  return {
    ...(position.length ? { position } : {}),
    ...(size ? { size } : {}),
    ...(repeat ? { repeat } : {}),
  };
};

type PositionToken =
  | { kind: 'keyword'; axis: 'x' | 'y' | 'both' }
  | { kind: 'length'; value: number }
  | { kind: 'percent'; value: number };
const positionTokenKind = (token: string): PositionToken | null => {
  const lower = token.toLowerCase();
  if (lower === 'left' || lower === 'right') return { kind: 'keyword', axis: 'x' };
  if (lower === 'top' || lower === 'bottom') return { kind: 'keyword', axis: 'y' };
  if (lower === 'center') return { kind: 'keyword', axis: 'both' };
  const length = parseLength(token);
  if (length !== null) return { kind: 'length', value: length };
  const percent = parsePercent(token);
  if (percent !== null) return { kind: 'percent', value: percent };
  return null;
};
const resolvePositionToken = (token: string, boxSize: number, imageSize: number): number | null => {
  const parsed = positionTokenKind(token);
  if (!parsed) return null;
  if (parsed.kind === 'length') return parsed.value;
  if (parsed.kind === 'percent') return ((boxSize - imageSize) * parsed.value) / 100;
  const lower = token.toLowerCase();
  if (lower === 'left' || lower === 'top') return 0;
  if (lower === 'right' || lower === 'bottom') return boxSize - imageSize;
  if (lower === 'center') return (boxSize - imageSize) / 2;
  return null;
};
const parsePosition = (
  value: string,
  boxWidth: number,
  boxHeight: number,
  imageWidth: number,
  imageHeight: number
): { x: number; y: number } | null => {
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 4) return null;
  if (tokens.length === 4) {
    const edgeA = tokens[0].toLowerCase();
    const edgeB = tokens[2].toLowerCase();
    const offsetA =
      parseLength(tokens[1]) ??
      (() => {
        const percent = parsePercent(tokens[1]);
        if (percent === null) return null;
        return (percent * (edgeA === 'left' || edgeA === 'right' ? boxWidth : boxHeight)) / 100;
      })();
    const offsetB =
      parseLength(tokens[3]) ??
      (() => {
        const percent = parsePercent(tokens[3]);
        if (percent === null) return null;
        return (percent * (edgeB === 'left' || edgeB === 'right' ? boxWidth : boxHeight)) / 100;
      })();
    if (offsetA === null || offsetB === null) return null;
    const horizontal = ['left', 'right'].includes(edgeA) && ['top', 'bottom'].includes(edgeB);
    const vertical = ['top', 'bottom'].includes(edgeA) && ['left', 'right'].includes(edgeB);
    if (!horizontal && !vertical) return null;
    const [xEdge, xOffset, yEdge, yOffset] = horizontal
      ? [edgeA, offsetA, edgeB, offsetB]
      : [edgeB, offsetB, edgeA, offsetA];
    return {
      x: xEdge === 'left' ? xOffset : boxWidth - imageWidth - xOffset,
      y: yEdge === 'top' ? yOffset : boxHeight - imageHeight - yOffset,
    };
  }
  if (tokens.length === 3) {
    const keywords = tokens.map((token) => token.toLowerCase());
    const pairEdgeIndex = keywords.findIndex(
      (token, index) =>
        ['left', 'right', 'top', 'bottom'].includes(token) &&
        index + 1 < tokens.length &&
        (parseLength(tokens[index + 1]) !== null || parsePercent(tokens[index + 1]) !== null)
    );
    if (pairEdgeIndex < 0) return null;
    const edge = keywords[pairEdgeIndex];
    const offsetToken = tokens[pairEdgeIndex + 1];
    const offset =
      parseLength(offsetToken) ??
      (() => {
        const percent = parsePercent(offsetToken);
        if (percent === null) return null;
        return (percent * (edge === 'left' || edge === 'right' ? boxWidth : boxHeight)) / 100;
      })();
    if (offset === null) return null;
    const other = keywords.find((_, index) => index !== pairEdgeIndex && index !== pairEdgeIndex + 1);
    if (!other || !positionWords.has(other)) return null;
    const horizontal = edge === 'left' || edge === 'right';
    if (horizontal) {
      const x = edge === 'left' ? offset : boxWidth - imageWidth - offset;
      if (other === 'left' || other === 'right') return null;
      const y = resolvePositionToken(other, boxHeight, imageHeight);
      return y === null ? null : { x, y };
    }
    const y = edge === 'top' ? offset : boxHeight - imageHeight - offset;
    if (other === 'top' || other === 'bottom') return null;
    const x = resolvePositionToken(other, boxWidth, imageWidth);
    return x === null ? null : { x, y };
  }
  if (tokens.length === 1) {
    const token = tokens[0];
    const lower = token.toLowerCase();
    if (lower === 'top' || lower === 'bottom') {
      const y = resolvePositionToken(token, boxHeight, imageHeight);
      const x = resolvePositionToken('center', boxWidth, imageWidth);
      return y === null || x === null ? null : { x, y };
    }
    const x = resolvePositionToken(token, boxWidth, imageWidth);
    const y = resolvePositionToken('center', boxHeight, imageHeight);
    return x === null || y === null ? null : { x, y };
  }
  let first = tokens[0];
  let second = tokens[1];
  const firstKind = positionTokenKind(first);
  const secondKind = positionTokenKind(second);
  if (!firstKind || !secondKind) return null;
  const secondLower = second.toLowerCase();
  if (
    (firstKind.kind === 'keyword' &&
      firstKind.axis === 'y' &&
      (secondLower === 'center' || (secondKind.kind === 'keyword' && secondKind.axis === 'x'))) ||
    (firstKind.kind === 'keyword' &&
      firstKind.axis === 'both' &&
      secondKind.kind === 'keyword' &&
      secondKind.axis === 'x')
  ) {
    [first, second] = [second, first];
  }
  const fitsAxis = (token: string, axis: 'x' | 'y') => {
    const parsed = positionTokenKind(token);
    return Boolean(
      parsed &&
        (parsed.kind === 'length' || parsed.kind === 'percent' || parsed.axis === axis || parsed.axis === 'both')
    );
  };
  if (!fitsAxis(first, 'x') || !fitsAxis(second, 'y')) return null;
  const x = resolvePositionToken(first, boxWidth, imageWidth);
  const y = resolvePositionToken(second, boxHeight, imageHeight);
  return x === null || y === null ? null : { x, y };
};

const resolveSizeToken = (token: string, boxSize: number): number | null => {
  const lower = token.toLowerCase();
  if (lower === 'auto') return null;
  const length = sizeLengthPattern.exec(token);
  if (length) return Number(length[1]);
  const percent = sizePercentPattern.exec(token);
  if (percent) return (Number(percent[1]) * boxSize) / 100;
  return Number.NaN;
};
const parseSize = (
  value: string,
  boxWidth: number,
  boxHeight: number,
  intrinsicWidth: number,
  intrinsicHeight: number
): { width: number; height: number } | null => {
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 2) return null;
  const lower = tokens.map((token) => token.toLowerCase());
  if (lower.some((token) => token === 'cover' || token === 'contain')) {
    if (tokens.length !== 1) return null;
    const scale =
      lower[0] === 'cover'
        ? Math.max(boxWidth / intrinsicWidth, boxHeight / intrinsicHeight)
        : Math.min(boxWidth / intrinsicWidth, boxHeight / intrinsicHeight);
    return { width: intrinsicWidth * scale, height: intrinsicHeight * scale };
  }
  if (tokens.length === 1) {
    if (lower[0] === 'auto') return { width: intrinsicWidth, height: intrinsicHeight };
    const width = resolveSizeToken(tokens[0], boxWidth);
    if (width === null || !finite(width) || width < 0) return null;
    return { width, height: (intrinsicHeight * width) / intrinsicWidth };
  }
  const [widthToken, heightToken] = tokens;
  const widthValue = lower[0] === 'auto' ? null : resolveSizeToken(widthToken, boxWidth);
  const heightValue = lower[1] === 'auto' ? null : resolveSizeToken(heightToken, boxHeight);
  if (
    (widthValue !== null && (!finite(widthValue) || widthValue < 0)) ||
    (heightValue !== null && (!finite(heightValue) || heightValue < 0))
  )
    return null;
  if (widthValue !== null && heightValue !== null) return { width: widthValue, height: heightValue };
  if (widthValue === null && heightValue === null) return { width: intrinsicWidth, height: intrinsicHeight };
  if (widthValue === null && heightValue !== null)
    return { width: (intrinsicWidth * heightValue) / intrinsicHeight, height: heightValue };
  return { width: widthValue as number, height: (intrinsicHeight * (widthValue as number)) / intrinsicWidth };
};

const parseRepeat = (value: string): { x: string; y: string } | null => {
  const tokens = value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 2) return null;
  if (tokens.length === 1) {
    const token = tokens[0];
    if (token === 'repeat-x') return { x: 'repeat', y: 'no-repeat' };
    if (token === 'repeat-y') return { x: 'no-repeat', y: 'repeat' };
    if (token === 'no-repeat' || token === 'repeat') return { x: token, y: token };
    return null;
  }
  if (!['repeat', 'no-repeat'].includes(tokens[0]) || !['repeat', 'no-repeat'].includes(tokens[1])) return null;
  return { x: tokens[0], y: tokens[1] };
};
const repeatEquivalent = (repeat: string, start: number, tile: number, boxSize: number) => {
  if (repeat === 'no-repeat') return true;
  const intersects = (from: number, to: number) => from < boxSize - 0.01 && to > 0.01;
  if (start > 0.01 || start + tile < boxSize - 0.01) return false;
  return !intersects(start - tile, start) && !intersects(start + tile, start + 2 * tile);
};

export const resolveGradientBorderShadowBackground = (
  node: GradientBorderShadowSource | null | undefined,
  index: ShapeIndex | null | undefined,
  style: Style | null | undefined,
  resolved: Style | null | undefined,
  key: string
): GradientBorderShadowConversion | null => {
  if (
    !node ||
    !index ||
    !style ||
    !resolved ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return null;
  const entry = readVectorFact(index, 'shape', node.layerId);
  if (!entry || !('kind' in entry) || entry.kind !== 'gradientBorderShadow') return null;
  const value = style[key];
  if (typeof value !== 'string') return null;
  const urls = [...value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((match) => match[2]);
  if (urls.length !== 1 || urls[0] !== entry.image) return null;
  if (key !== 'background' && key !== 'backgroundImage') return null;
  const otherKey = key === 'background' ? 'backgroundImage' : 'background';
  if (style[otherKey] !== undefined && !neutralValue(style[otherKey])) return null;
  if (style.backgroundColor !== undefined && !neutralValue(style.backgroundColor)) return null;
  const boxWidth = css_pixels(style.width as Parameters<typeof css_pixels>[0]);
  const boxHeight = css_pixels(style.height as Parameters<typeof css_pixels>[0]);
  if (
    !closeBox(boxWidth, entry.frame.width) ||
    !closeBox(boxHeight, entry.frame.height) ||
    !closeBox(style.width, entry.frame.width) ||
    !closeBox(style.height, entry.frame.height)
  )
    return null;
  if (
    style.boxSizing === 'content-box' &&
    ['padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].some(
      (name) => style[name] !== undefined && !zeroLength(style[name])
    )
  )
    return null;
  if (
    !['overflow', 'overflowX', 'overflowY'].every((name) => neutralOverflow.has(style[name])) ||
    (style.opacity !== undefined && style.opacity !== 1 && style.opacity !== '1') ||
    (style.backgroundBlendMode !== undefined && style.backgroundBlendMode !== 'normal') ||
    (style.backgroundAttachment !== undefined && style.backgroundAttachment !== 'scroll') ||
    (style.backgroundClip !== undefined &&
      !['border-box', 'padding-box'].includes(String(style.backgroundClip).trim())) ||
    (style.backgroundOrigin !== undefined &&
      !['border-box', 'padding-box'].includes(String(style.backgroundOrigin).trim())) ||
    (style.mixBlendMode !== undefined && style.mixBlendMode !== 'normal') ||
    (style.isolation !== undefined && style.isolation !== 'isolate' && style.isolation !== 'auto')
  )
    return null;
  if (
    Object.keys(style).some(
      (name) =>
        /^border/.test(name) &&
        name !== 'borderRadius' &&
        !radiusLonghands.includes(name as (typeof radiusLonghands)[number]) &&
        !neutralBorders.has(style[name])
    ) ||
    radiusLonghands.some((name) => style[name] !== undefined) ||
    !declaredRadiiMatch(style.borderRadius, entry.radii) ||
    [
      'boxShadow',
      'transform',
      'transformOrigin',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'clip',
      'outline',
      'outlineOffset',
    ].some((name) => style[name] !== undefined && !neutralValue(style[name]))
  )
    return null;

  const shorthand = key === 'background' ? parseBackgroundShorthand(value, entry.image) : null;
  if (key === 'background' && !shorthand) return null;
  if (key === 'backgroundImage' && /[(),]/.test(value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, ' '))) return null;
  if (key === 'backgroundImage' && value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, ' ').trim()) return null;
  const longhandSize = style.backgroundSize;
  if (longhandSize !== undefined && typeof longhandSize !== 'string') return null;
  const longhandPosition = style.backgroundPosition;
  if (longhandPosition !== undefined && typeof longhandPosition !== 'string') return null;
  const longhandRepeat = style.backgroundRepeat;
  if (longhandRepeat !== undefined && typeof longhandRepeat !== 'string') return null;

  const intrinsicWidth = entry.paint.width;
  const intrinsicHeight = entry.paint.height;
  const boxW = boxWidth;
  const boxH = boxHeight;
  const shorthandSize =
    shorthand?.size !== undefined
      ? parseSize(shorthand.size.join(' '), boxW, boxH, intrinsicWidth, intrinsicHeight)
      : null;
  const longhandSizeValue =
    longhandSize !== undefined ? parseSize(longhandSize, boxW, boxH, intrinsicWidth, intrinsicHeight) : null;
  if (shorthand?.size && !shorthandSize) return null;
  if (longhandSize !== undefined && !longhandSizeValue) return null;
  const size = longhandSizeValue ?? shorthandSize ?? { width: intrinsicWidth, height: intrinsicHeight };
  if (
    shorthandSize &&
    longhandSizeValue &&
    (!closePaint(shorthandSize.width, longhandSizeValue.width) ||
      !closePaint(shorthandSize.height, longhandSizeValue.height))
  )
    return null;
  if (!closePaint(size.width, entry.paint.width) || !closePaint(size.height, entry.paint.height)) return null;

  const defaultPosition = { x: 0, y: 0 };
  const shorthandPosition =
    shorthand?.position !== undefined
      ? parsePosition(shorthand.position.join(' '), boxW, boxH, size.width, size.height)
      : defaultPosition;
  const longhandPositionValue =
    longhandPosition !== undefined ? parsePosition(longhandPosition, boxW, boxH, size.width, size.height) : null;
  if (shorthand?.position) {
    if (!shorthandPosition) return null;
    if (
      longhandPositionValue &&
      (!closePaint(shorthandPosition.x, longhandPositionValue.x) ||
        !closePaint(shorthandPosition.y, longhandPositionValue.y))
    )
      return null;
  }
  if (longhandPosition !== undefined && !longhandPositionValue) return null;
  const position = longhandPositionValue ?? shorthandPosition;
  if (!position) return null;
  const expectedX = entry.paint.x - entry.frame.x;
  const expectedY = entry.paint.y - entry.frame.y;
  if (!closePaint(position.x, expectedX) || !closePaint(position.y, expectedY)) return null;

  const shorthandRepeat =
    shorthand?.repeat !== undefined ? parseRepeat(shorthand.repeat.join(' ')) : { x: 'repeat', y: 'repeat' };
  const longhandRepeatValue = longhandRepeat !== undefined ? parseRepeat(longhandRepeat) : null;
  if (shorthand?.repeat) {
    if (!shorthandRepeat) return null;
    if (
      longhandRepeatValue &&
      (shorthandRepeat.x !== longhandRepeatValue.x || shorthandRepeat.y !== longhandRepeatValue.y)
    )
      return null;
  }
  if (longhandRepeat !== undefined && !longhandRepeatValue) return null;
  const repeat = longhandRepeatValue ?? shorthandRepeat;
  if (!repeat) return null;
  if (
    !repeatEquivalent(repeat.x, position.x, size.width, boxW) ||
    !repeatEquivalent(repeat.y, position.y, size.height, boxH)
  )
    return null;

  const nextStyle = { ...resolved };
  for (const name of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
    delete nextStyle[name];
  if (!positioned.includes(nextStyle.position)) nextStyle.position = 'relative';
  nextStyle.isolation = 'isolate';
  const decoration: GradientBorderShadowDecoration = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: entry.frame.width,
    height: entry.frame.height,
    zIndex: -1,
    pointerEvents: 'none',
    background: entry.background,
    border: entry.border,
    ...(entry.borderRadius ? { borderRadius: entry.borderRadius } : {}),
    boxSizing: 'border-box',
    boxShadow: entry.boxShadow,
  };
  return {
    style: nextStyle,
    convertedFrom: { sourceImage: entry.image, sourceStyle: { ...style } },
    decoration,
  };
};
