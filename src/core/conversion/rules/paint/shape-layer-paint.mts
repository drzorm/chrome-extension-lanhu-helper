import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
import { readSignedPixelLength } from '../../../style/box-lengths.mts';

type Style = Record<string, unknown>;
interface ShapeLayerPaintNode {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
export interface ShapeLayerPaintDecoration extends Style {
  position: 'absolute';
  left: 0;
  top: 0;
  width: number;
  height: number;
  zIndex: -1;
  pointerEvents: 'none';
  background: string;
  clipPath: string;
  boxSizing: 'border-box';
}
export interface ShapeLayerPaintConversion {
  style: Style;
  convertedFrom: { sourceImage: string; sourceBackgroundSize?: unknown; sourceStyle: Style };
  decorations?: ShapeLayerPaintDecoration[];
}

const positioned = new Set<unknown>(['relative', 'absolute', 'fixed', 'sticky']);
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const rejectedStyleKey =
  /^(?:background(?:Color|Image|Position|Repeat|BlendMode|Clip|Origin|Attachment)?|border(?:[A-Z]|$)|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|opacity|mixBlendMode|isolation|padding)/;
const URL_PATTERN = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
const NUMBER = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const UNSIGNED = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const lengthPattern = new RegExp(`^(${NUMBER})(px)?$`);
const percentPattern = new RegExp(`^(${NUMBER})%$`);
const sizeLengthPattern = new RegExp(`^(${UNSIGNED})(px)?$`);
const sizePercentPattern = new RegExp(`^(${UNSIGNED})%$`);
const repeatWords = new Set(['no-repeat', 'repeat', 'repeat-x', 'repeat-y', 'space', 'round']);
const positionWords = new Set(['left', 'right', 'top', 'bottom', 'center']);
const attachmentWords = new Set(['scroll', 'fixed', 'local']);
const boxWords = new Set(['border-box', 'padding-box', 'content-box']);
const closeBox = (value: unknown, expected: number) =>
  readSignedPixelLength(value) !== null && Math.abs((readSignedPixelLength(value) as number) - expected) <= 0.5;
const closePaint = (value: number, expected: number) => Math.abs(value - expected) <= 0.01;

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
const parseSizeLength = (token: string): number | null => {
  const match = sizeLengthPattern.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  return match[2] || value === 0 ? value : null;
};
const parseSizePercent = (token: string): number | null => {
  const match = sizePercentPattern.exec(token);
  return match ? Number(match[1]) : null;
};
const parseSize = (
  value: unknown,
  boxWidth: number,
  boxHeight: number,
  intrinsicWidth: number,
  intrinsicHeight: number
): { width: number; height: number } | null => {
  if (typeof value !== 'string') return null;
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
  const resolveToken = (token: string, axis: number) => {
    const tokenLower = token.toLowerCase();
    if (tokenLower === 'auto') return null;
    const length = parseSizeLength(token);
    if (length !== null) return length >= 0 ? length : Number.NaN;
    const percent = parseSizePercent(token);
    if (percent !== null) return percent >= 0 ? (axis * percent) / 100 : Number.NaN;
    return Number.NaN;
  };
  if (tokens.length === 1) {
    if (lower[0] === 'auto') return { width: intrinsicWidth, height: intrinsicHeight };
    if (
      !/^(?:auto|cover|contain)$/i.test(tokens[0]) &&
      !sizeLengthPattern.test(tokens[0]) &&
      !sizePercentPattern.test(tokens[0])
    )
      return null;
    const width = resolveToken(tokens[0], boxWidth);
    if (width === null || !Number.isFinite(width) || width < 0) return null;
    return { width, height: (intrinsicHeight * width) / intrinsicWidth };
  }
  const [widthToken, heightToken] = tokens;
  for (const token of [widthToken, heightToken])
    if (!/^(?:auto|cover|contain)$/i.test(token) && !sizeLengthPattern.test(token) && !sizePercentPattern.test(token))
      return null;
  if (lower.some((token) => token === 'cover' || token === 'contain')) return null;
  const widthValue = lower[0] === 'auto' ? null : resolveToken(widthToken, boxWidth);
  const heightValue = lower[1] === 'auto' ? null : resolveToken(heightToken, boxHeight);
  if (
    (widthValue !== null && (!Number.isFinite(widthValue) || widthValue < 0)) ||
    (heightValue !== null && (!Number.isFinite(heightValue) || heightValue < 0))
  )
    return null;
  if (widthValue !== null && heightValue !== null) return { width: widthValue, height: heightValue };
  if (widthValue === null && heightValue === null) return { width: intrinsicWidth, height: intrinsicHeight };
  if (widthValue === null && heightValue !== null)
    return { width: (intrinsicWidth * heightValue) / intrinsicHeight, height: heightValue };
  return { width: widthValue as number, height: (intrinsicHeight * (widthValue as number)) / intrinsicWidth };
};
const parsePosition = (
  value: unknown,
  boxWidth: number,
  boxHeight: number,
  sizeWidth: number,
  sizeHeight: number
): { x: number; y: number } | null => {
  if (typeof value !== 'string') return null;
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  if (tokens.length > 2) return null;
  let xToken: string;
  let yToken: string;
  if (!tokens.length) {
    xToken = '0%';
    yToken = '0%';
  } else if (tokens.length === 1) {
    const lower = tokens[0].toLowerCase();
    if (lower === 'top' || lower === 'bottom') {
      xToken = 'center';
      yToken = tokens[0];
    } else {
      xToken = tokens[0];
      yToken = 'center';
    }
  } else {
    const first = tokens[0].toLowerCase();
    const second = tokens[1].toLowerCase();
    if ((first === 'top' || first === 'bottom') && (second === 'left' || second === 'right' || second === 'center')) {
      xToken = tokens[1];
      yToken = tokens[0];
    } else {
      xToken = tokens[0];
      yToken = tokens[1];
    }
  }
  const valid = (token: string) => {
    const lower = token.toLowerCase();
    return positionWords.has(lower) || parseLength(token) !== null || parsePercent(token) !== null;
  };
  if (!valid(xToken) || !valid(yToken)) return null;
  const resolve = (token: string, box: number, size: number) => {
    const lower = token.toLowerCase();
    if (lower === 'left' || lower === 'top') return 0;
    if (lower === 'right' || lower === 'bottom') return box - size;
    if (lower === 'center') return (box - size) / 2;
    const length = parseLength(token);
    if (length !== null) return length;
    const percent = parsePercent(token);
    return percent !== null ? ((box - size) * percent) / 100 : null;
  };
  const x = resolve(xToken, boxWidth, sizeWidth);
  const y = resolve(yToken, boxHeight, sizeHeight);
  return x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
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
  if (tokens.every((token) => token === 'repeat' || token === 'no-repeat')) return { x: tokens[0], y: tokens[1] };
  return null;
};
const repeatEquivalent = (repeat: string, start: number, tile: number, boxSize: number) => {
  if (repeat === 'no-repeat') return true;
  if (start > 0.01 || start + tile < boxSize - 0.01) return false;
  const intersects = (from: number, to: number) => from < boxSize - 0.01 && to > 0.01;
  return !intersects(start - tile, start) && !intersects(start + tile, start + 2 * tile);
};
interface BackgroundShorthand {
  positionTokens: string[];
  sizeTokens: string[];
  repeatTokens: string[];
}
const parseBackgroundShorthand = (value: string, source: string): BackgroundShorthand | null => {
  const urls = [...value.matchAll(URL_PATTERN)].map((match) => match[2]);
  if (urls.length !== 1 || urls[0] !== source) return null;
  const remainder = value.replace(URL_PATTERN, ' ').trim();
  if (!remainder) return { positionTokens: [], sizeTokens: [], repeatTokens: [] };
  if (/[(),]/.test(remainder)) return null;
  const rawTokens = remainder
    .replace(/\s*\/\s*/g, ' / ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const positionTokens: string[] = [];
  const sizeTokens: string[] = [];
  const repeatTokens: string[] = [];
  let afterSlash = false;
  let slashSeen = false;
  for (const token of rawTokens) {
    const lower = token.toLowerCase();
    if (token === '/') {
      if (slashSeen) return null;
      slashSeen = true;
      afterSlash = true;
      continue;
    }
    if (repeatWords.has(lower)) {
      repeatTokens.push(token);
      continue;
    }
    if (attachmentWords.has(lower) || boxWords.has(lower)) return null;
    if (afterSlash) sizeTokens.push(token);
    else positionTokens.push(token);
  }
  if (slashSeen && (!positionTokens.length || !sizeTokens.length)) return null;
  if (positionTokens.length > 2 || sizeTokens.length > 2 || repeatTokens.length > 2) return null;
  for (const token of positionTokens) {
    const lower = token.toLowerCase();
    if (!positionWords.has(lower) && parseLength(token) === null && parsePercent(token) === null) return null;
  }
  for (const token of sizeTokens) {
    if (!/^(?:auto|cover|contain)$/i.test(token) && !sizeLengthPattern.test(token) && !sizePercentPattern.test(token))
      return null;
  }
  for (const token of repeatTokens) if (!parseRepeat(token)) return null;
  return { positionTokens, sizeTokens, repeatTokens };
};
const backgroundProof = (
  value: string,
  key: string,
  image: string,
  style: Style,
  fact: { width: number; height: number },
  boxWidth: number,
  boxHeight: number
) => {
  const longhandSize = style.backgroundSize;
  const longhandPosition = style.backgroundPosition;
  const longhandRepeat = style.backgroundRepeat;
  if (
    (longhandSize !== undefined && typeof longhandSize !== 'string') ||
    (longhandPosition !== undefined && typeof longhandPosition !== 'string') ||
    (longhandRepeat !== undefined && typeof longhandRepeat !== 'string')
  )
    return false;
  let shorthand: BackgroundShorthand | null = null;
  if (key === 'background') {
    shorthand = parseBackgroundShorthand(value, image);
    if (!shorthand) return false;
  } else {
    const urls = [...value.matchAll(URL_PATTERN)].map((match) => match[2]);
    if (urls.length !== 1 || urls[0] !== image || value.replace(URL_PATTERN, '').trim()) return false;
  }
  const shorthandSize = shorthand?.sizeTokens.length
    ? parseSize(shorthand.sizeTokens.join(' '), boxWidth, boxHeight, fact.width, fact.height)
    : null;
  if (shorthand?.sizeTokens.length && !shorthandSize) return false;
  const longhandSizeValue =
    longhandSize !== undefined ? parseSize(longhandSize, boxWidth, boxHeight, fact.width, fact.height) : null;
  if (longhandSize !== undefined && !longhandSizeValue) return false;
  const size = longhandSizeValue ?? shorthandSize ?? { width: fact.width, height: fact.height };
  if (
    shorthandSize &&
    longhandSizeValue &&
    (!closePaint(shorthandSize.width, longhandSizeValue.width) ||
      !closePaint(shorthandSize.height, longhandSizeValue.height))
  )
    return false;
  if (!closePaint(size.width, boxWidth) || !closePaint(size.height, boxHeight)) return false;
  const shorthandPosition = shorthand?.positionTokens.length
    ? parsePosition(shorthand.positionTokens.join(' '), boxWidth, boxHeight, size.width, size.height)
    : null;
  const longhandPositionValue =
    longhandPosition !== undefined
      ? parsePosition(longhandPosition, boxWidth, boxHeight, size.width, size.height)
      : null;
  if (shorthand?.positionTokens.length && !shorthandPosition) return false;
  if (longhandPosition !== undefined && !longhandPositionValue) return false;
  if (
    shorthandPosition &&
    longhandPositionValue &&
    (!closePaint(shorthandPosition.x, longhandPositionValue.x) ||
      !closePaint(shorthandPosition.y, longhandPositionValue.y))
  )
    return false;
  const position = longhandPositionValue ?? shorthandPosition ?? { x: 0, y: 0 };
  if (!closePaint(position.x, 0) || !closePaint(position.y, 0)) return false;
  const shorthandRepeat = shorthand?.repeatTokens.length ? parseRepeat(shorthand.repeatTokens.join(' ')) : null;
  const longhandRepeatValue = longhandRepeat !== undefined ? parseRepeat(longhandRepeat) : null;
  if (shorthand?.repeatTokens.length && !shorthandRepeat) return false;
  if (longhandRepeat !== undefined && !longhandRepeatValue) return false;
  if (
    shorthandRepeat &&
    longhandRepeatValue &&
    (shorthandRepeat.x !== longhandRepeatValue.x || shorthandRepeat.y !== longhandRepeatValue.y)
  )
    return false;
  const repeat = longhandRepeatValue ?? shorthandRepeat ?? { x: 'repeat', y: 'repeat' };
  return (
    repeatEquivalent(repeat.x, position.x, size.width, boxWidth) &&
    repeatEquivalent(repeat.y, position.y, size.height, boxHeight)
  );
};

// Standalone PS shape exports keep their own frame and URL. The fill export is
// painted by a clipped CSS gradient decoration so the children keep their own
// rectangular layout/stacking; the inside-stroke export becomes an inline SVG
// path with the same-path clip emulating Photoshop's inside alignment.
export const resolveShapeLayerPaint = (
  node: ShapeLayerPaintNode | null | undefined,
  index: VectorFactIndex<'shapeLayerPaint'> | null | undefined,
  style: Style | null | undefined,
  resolved: Style | null | undefined,
  key: string
): ShapeLayerPaintConversion | null => {
  const fact = readVectorFact(index, 'shapeLayerPaint', node?.layerId);
  if (
    !fact ||
    !node ||
    !style ||
    !resolved ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return null;
  const value = style[key];
  if (typeof value !== 'string') return null;
  const backgroundKeys = ['background', 'backgroundImage'].filter(
    (name) => typeof style[name] === 'string' && (style[name] as string).includes('url(')
  );
  if (backgroundKeys.length !== 1 || backgroundKeys[0] !== key) return null;
  if (!closeBox(style.width, fact.width) || !closeBox(style.height, fact.height)) return null;
  const boxWidth = readSignedPixelLength(style.width) as number;
  const boxHeight = readSignedPixelLength(style.height) as number;
  if (!backgroundProof(value, key, fact.image, style, fact, boxWidth, boxHeight)) return null;
  for (const [name, entry] of Object.entries(style)) {
    if (name === key || ['backgroundSize', 'backgroundPosition', 'backgroundRepeat', 'width', 'height'].includes(name))
      continue;
    if (name === 'opacity' && (entry === 1 || entry === '1')) continue;
    if (name === 'backgroundClip' || name === 'backgroundOrigin') {
      if (typeof entry === 'string' && boxWords.has(entry.trim().toLowerCase())) continue;
    }
    if (
      (name === 'backgroundAttachment' || name === 'backgroundBlendMode' || name === 'mixBlendMode') &&
      typeof entry === 'string' &&
      entry.trim().toLowerCase() === (name === 'backgroundAttachment' ? 'scroll' : 'normal')
    )
      continue;
    if (name === 'isolation' && typeof entry === 'string' && ['auto', 'isolate'].includes(entry.trim().toLowerCase()))
      continue;
    if (rejectedStyleKey.test(name) && !neutral.has(entry)) return null;
  }
  const convertedFrom = {
    sourceImage: fact.image,
    sourceBackgroundSize: style.backgroundSize,
    sourceStyle: { ...style },
  };
  if (fact.kind === 'insideStrokeSvg') {
    const nextStyle = { ...resolved };
    for (const name of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
      delete nextStyle[name];
    nextStyle.background = fact.background;
    return { style: nextStyle, convertedFrom };
  }
  const nextStyle = { ...resolved };
  for (const name of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
    delete nextStyle[name];
  if (!positioned.has(nextStyle.position)) nextStyle.position = 'relative';
  nextStyle.isolation = 'isolate';
  const decoration: ShapeLayerPaintDecoration = {
    position: 'absolute',
    left: 0,
    top: 0,
    width: fact.width,
    height: fact.height,
    zIndex: -1,
    pointerEvents: 'none',
    background: fact.background,
    clipPath: fact.clipPath,
    boxSizing: 'border-box',
  };
  return { style: nextStyle, convertedFrom, decorations: [decoration] };
};
