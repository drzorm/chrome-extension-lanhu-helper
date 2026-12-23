import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface RoundedImageSource {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  loop?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  rowDims?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
  props?: { styleObj?: unknown };
}
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
type FrameView = { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
type ShapeLayer = {
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  image?: { imageUrl?: unknown };
  layerOriginFrame?: FrameView;
  ddsOriginFrame?: FrameView;
  roundedCornersVerified?: unknown;
};
type PanelBorder = {
  position?: unknown;
  thickness?: unknown;
  color?: unknown;
  sides?: readonly unknown[];
};
type ShapeFact = {
  kind?: string;
  mask?: boolean;
  layer?: ShapeLayer;
  color?: string;
  background?: string;
  boxShadow?: string;
  radius?: number | null;
  radii?: readonly number[];
  visibleRadii?: readonly number[];
  circle?: boolean;
  box?: FrameView;
  placement?: unknown;
  clippedEdges?: readonly unknown[];
  border?: PanelBorder;
  panel?: { color?: unknown; radius?: unknown; effectiveRadius?: unknown };
  accent?: {
    x?: unknown;
    y?: unknown;
    width?: unknown;
    height?: unknown;
    color?: unknown;
    radius?: unknown;
    effectiveRadius?: unknown;
  };
};
const close = (value: unknown, expected: unknown) => finite(expected) && Math.abs(css_pixels(value) - expected) <= 1;
const rejectedStyleKey =
  /^(?:background(?:Color|Image|Position|Repeat|BlendMode|Clip|Origin)?|border(?:[A-Z]|$)|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|opacity|mixBlendMode|isolation)/;
const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
// `border-radius` keeps the CSS corner order: top-left, top-right, bottom-right,
// bottom-left. A single value still covers all four corners.
const cornerList = (fact: ShapeFact) => {
  if (Array.isArray(fact.radii)) {
    const radii = fact.radii.filter((value): value is number => finite(value));
    return radii.length === 4 && radii.length === fact.radii.length ? radii : null;
  }
  return finite(fact.radius) ? [fact.radius] : null;
};
const frameOf = (layer: ShapeLayer) => layer.ddsOriginFrame ?? layer.layerOriginFrame;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const panelSides = new Set<unknown>(['top', 'right', 'bottom', 'left']);
const closeDimension = (left: unknown, right: unknown) =>
  finite(left) && finite(right) && Math.abs(left - right) <= 0.5;
const newPanelKinds = new Set(['solidPanel', 'diamond', 'solidPanelGroup']);
const isNewPanelFact = (fact: ShapeFact | null | undefined) => Boolean(fact?.kind && newPanelKinds.has(fact.kind));
const urlPattern = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const number = (value: number) => {
  const rounded = round6(value);
  return Object.is(rounded, -0) ? '0' : String(rounded);
};
const encodeSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
const repeatPattern = new Set(['no-repeat', 'repeat', 'repeat-x', 'repeat-y', 'space', 'round']);
const positionWords = new Set(['left', 'right', 'top', 'bottom', 'center']);
const neutralLonghand = new Set<unknown>([undefined, null, '', 'none']);
const styleNumber = (value: unknown) => {
  if (finite(value)) return value;
  if (typeof value !== 'string') return null;
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|%)?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  return Number.isFinite(amount)
    ? match[2] === '%'
      ? amount
      : match[2] === 'px' || amount === 0
        ? amount
        : null
    : null;
};
const resolveSize = (
  value: string,
  box: { width: number; height: number },
  natural: { width: number; height: number }
): { width: number; height: number } | null => {
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length || tokens.length > 2) return null;
  const lower = tokens.map((token) => token.toLowerCase());
  if (lower.some((token) => token === 'cover' || token === 'contain')) {
    if (tokens.length !== 1) return null;
    const scale =
      lower[0] === 'cover'
        ? Math.max(box.width / natural.width, box.height / natural.height)
        : Math.min(box.width / natural.width, box.height / natural.height);
    return { width: natural.width * scale, height: natural.height * scale };
  }
  const resolveToken = (token: string, axis: 'width' | 'height') => {
    if (token.toLowerCase() === 'auto') return null;
    const amount = styleNumber(token);
    if (amount === null) return Number.NaN;
    if (token.trim().endsWith('%')) return amount < 0 ? Number.NaN : (box[axis] * amount) / 100;
    return amount < 0 ? Number.NaN : amount;
  };
  if (tokens.length === 1) {
    if (lower[0] === 'auto') return { width: natural.width, height: natural.height };
    const width = resolveToken(tokens[0], 'width');
    if (width === null || !Number.isFinite(width) || width < 0) return null;
    return { width, height: natural.width > 0 ? (natural.height * width) / natural.width : Number.NaN };
  }
  const [widthToken, heightToken] = tokens;
  for (const token of [widthToken, heightToken]) {
    if (token.toLowerCase() !== 'auto' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:px|%)?$/.test(token) && token !== '0')
      return null;
  }
  const widthValue = lower[0] === 'auto' ? null : resolveToken(widthToken, 'width');
  const heightValue = lower[1] === 'auto' ? null : resolveToken(heightToken, 'height');
  if (
    (widthValue !== null && (!Number.isFinite(widthValue) || widthValue < 0)) ||
    (heightValue !== null && (!Number.isFinite(heightValue) || heightValue < 0))
  )
    return null;
  if (widthValue === null && heightValue === null) return { width: natural.width, height: natural.height };
  if (widthValue === null && heightValue !== null)
    return { width: (natural.width * heightValue) / natural.height, height: heightValue };
  if (heightValue === null && widthValue !== null)
    return { width: widthValue, height: (natural.height * widthValue) / natural.width };
  return { width: widthValue as number, height: heightValue as number };
};
const resolvePosition = (
  tokens: readonly string[],
  box: { width: number; height: number },
  size: { width: number; height: number }
): { x: number; y: number } | null => {
  let xToken = '0%';
  let yToken = '0%';
  if (tokens.length === 1) {
    const lower = tokens[0].toLowerCase();
    if (lower === 'top' || lower === 'bottom') {
      xToken = 'center';
      yToken = tokens[0];
    } else {
      xToken = tokens[0];
      yToken = 'center';
    }
  } else if (tokens.length === 2) {
    const first = tokens[0].toLowerCase();
    const second = tokens[1].toLowerCase();
    if ((first === 'top' || first === 'bottom') && ['left', 'right', 'center'].includes(second)) {
      xToken = tokens[1];
      yToken = tokens[0];
    } else {
      xToken = tokens[0];
      yToken = tokens[1];
    }
  } else if (tokens.length) return null;
  const valid = (token: string) => {
    const lower = token.toLowerCase();
    return positionWords.has(lower) || styleNumber(token) !== null;
  };
  if (!valid(xToken) || !valid(yToken)) return null;
  const resolve = (token: string, boxSize: number, imageSize: number) => {
    const lower = token.toLowerCase();
    if (lower === 'left' || lower === 'top') return 0;
    if (lower === 'right' || lower === 'bottom') return boxSize - imageSize;
    if (lower === 'center') return (boxSize - imageSize) / 2;
    const amount = styleNumber(token);
    if (amount === null) return null;
    return token.trim().endsWith('%') ? ((boxSize - imageSize) * amount) / 100 : amount;
  };
  const x = resolve(xToken, box.width, size.width);
  const y = resolve(yToken, box.height, size.height);
  return x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
};
const parsePanelBackground = (style: Style, key: string, fact: ShapeFact, box: FrameView, source: string) => {
  const value = style[key];
  if (typeof value !== 'string') return null;
  const matches = [...value.matchAll(urlPattern)];
  if (matches.length !== 1 || matches[0][2] !== source) return null;
  const remainder = value.replace(matches[0][0], ' ').trim();
  if (remainder.includes('(') || remainder.includes(')')) return null;
  const rawTokens = remainder
    .replace(/\s*\/\s*/g, ' / ')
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
    if (repeatPattern.has(lower)) {
      repeatTokens.push(lower);
      continue;
    }
    if (['scroll', 'fixed', 'local', 'border-box', 'padding-box', 'content-box'].includes(lower)) return null;
    if (afterSlash) sizeTokens.push(token);
    else positionTokens.push(token);
  }
  if (slashSeen && (!positionTokens.length || !sizeTokens.length)) return null;
  if (positionTokens.length > 2 || sizeTokens.length > 2 || repeatTokens.length > 2) return null;
  if (repeatTokens.some((token) => token === 'space' || token === 'round')) return null;
  if (repeatTokens.length === 2 && !repeatTokens.every((token) => token === 'repeat' || token === 'no-repeat'))
    return null;
  if (style.backgroundPosition !== undefined && !neutralLonghand.has(style.backgroundPosition)) return null;
  if (style.backgroundRepeat !== undefined && !neutralLonghand.has(style.backgroundRepeat)) return null;
  const longSize = style.backgroundSize;
  if (sizeTokens.length && longSize !== undefined && longSize !== null && longSize !== '') return null;
  const sizeText = sizeTokens.length ? sizeTokens.join(' ') : typeof longSize === 'string' ? longSize.trim() : null;
  if (!sizeText || !finite(box.width) || !finite(box.height) || box.width <= 0 || box.height <= 0) return null;
  const exported = fact.layer?.ddsOriginFrame;
  const naturalWidth = finite(fact.layer?.ddsImage?.size?.width)
    ? (fact.layer?.ddsImage?.size?.width as number)
    : finite(exported?.width)
      ? (exported?.width as number)
      : null;
  const naturalHeight = finite(fact.layer?.ddsImage?.size?.height)
    ? (fact.layer?.ddsImage?.size?.height as number)
    : finite(exported?.height)
      ? (exported?.height as number)
      : null;
  if (!naturalWidth || !naturalHeight || naturalWidth <= 0 || naturalHeight <= 0) return null;
  const checkedBox = {
    width: box.width as number,
    height: box.height as number,
    x: box.x as number,
    y: box.y as number,
  };
  const size = resolveSize(sizeText, checkedBox, {
    width: naturalWidth,
    height: naturalHeight,
  });
  if (!size) return null;
  const position = resolvePosition(positionTokens, checkedBox, size);
  if (!position) return null;
  const placement = fact.kind === 'diamond' || fact.kind === 'solidPanelGroup' ? 'cover' : fact.placement;
  if (placement === 'expanded') {
    if (!exported || !finite(exported.x) || !finite(exported.y) || !finite(exported.width) || !finite(exported.height))
      return null;
    if (
      Math.abs(size.width - (exported.width as number)) > 0.01 ||
      Math.abs(size.height - (exported.height as number)) > 0.01
    )
      return null;
    if (
      Math.abs(position.x - ((exported.x as number) - checkedBox.x)) > 0.01 ||
      Math.abs(position.y - ((exported.y as number) - checkedBox.y)) > 0.01
    )
      return null;
  } else if (placement === 'cover') {
    if (
      Math.abs(size.width - (box.width as number)) > 0.01 ||
      Math.abs(size.height - (box.height as number)) > 0.01 ||
      Math.abs(position.x) > 0.01 ||
      Math.abs(position.y) > 0.01
    )
      return null;
  } else return null;
  if (
    position.x > 0.01 ||
    position.y > 0.01 ||
    position.x + size.width < (box.width as number) - 0.01 ||
    position.y + size.height < (box.height as number) - 0.01
  )
    return null;
  return true;
};
const selectShapeEntry = (index: ShapeIndex, node: RoundedImageSource, source: string): ShapeFact | undefined => {
  const direct = node.layerId ? (readVectorFact(index, 'shape', node.layerId) as ShapeFact | null | undefined) : null;
  const matchesUrl = (fact: ShapeFact) =>
    fact.layer?.ddsImage?.imageUrl === source || (isNewPanelFact(fact) && fact.layer?.image?.imageUrl === source);
  if (direct && (!isNewPanelFact(direct) || matchesUrl(direct))) return direct;
  const facts = Object.entries(index)
    .filter(([keyName]) => keyName.startsWith('shape:'))
    .map(([, fact]) => fact as ShapeFact | null | undefined)
    .filter((fact): fact is ShapeFact => Boolean(fact));
  const newMatches = facts.filter((fact) => isNewPanelFact(fact) && matchesUrl(fact));
  if (newMatches.length) {
    const signature = (fact: ShapeFact) => {
      const { layer, ...rest } = fact;
      void layer;
      return JSON.stringify({
        ...rest,
        box: fact.box ? { width: fact.box.width, height: fact.box.height } : undefined,
      });
    };
    const first = signature(newMatches[0]);
    return newMatches.every((fact) => signature(fact) === first) ? newMatches[0] : undefined;
  }
  if (direct) return direct;
  return facts.find((fact) => fact.layer?.ddsImage?.imageUrl === source);
};
const resolvePanelStyle = (
  node: RoundedImageSource,
  fact: ShapeFact,
  style: Style,
  key: string,
  source: string
): Style | null => {
  const layer = fact.layer;
  const box = fact.box;
  if (!layer || !box || !frameKeys.every((name) => finite(box[name]))) return null;
  if (layer.ddsImage?.imageUrl !== source && layer.image?.imageUrl !== source) return null;
  if (node.loopType || node.condition || !box || !layer.layerOriginFrame || !layer.ddsOriginFrame) return null;
  const loopScoped =
    Array.isArray(node.loop) &&
    node.loop.length > 0 &&
    [node.styleObj, node.props?.styleObj].every((value) => {
      if (value === undefined || value === null) return true;
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
      return Object.keys(value).every((name) => ['background', 'backgroundColor', 'color'].includes(name));
    });
  if (!loopScoped && (Object.keys(node.styleObj || {}).length || Object.keys(node.props?.styleObj || {}).length))
    return null;
  const dimensionsMatch = (value: unknown, expected: number, fallback: unknown) =>
    value === undefined || value === 'auto'
      ? finite(fallback) && closeDimension(fallback, expected)
      : finite(css_pixels(value)) && closeDimension(css_pixels(value), expected);
  const widthMatch = dimensionsMatch(style.width, box.width as number, node.rowDims?.width);
  const heightMatch = dimensionsMatch(style.height, box.height as number, node.rowDims?.height);
  if (!widthMatch || !heightMatch) return null;
  if (node.rowDims) {
    const rowKeys: readonly ('left' | 'top' | 'width' | 'height')[] = ['left', 'top', 'width', 'height'];
    const expected = [box.x, box.y, box.width, box.height] as const;
    if (
      !rowKeys.every((name, index) => {
        if (!finite(node.rowDims?.[name])) return false;
        if (loopScoped && (name === 'left' || name === 'top')) return true;
        return closeDimension(node.rowDims?.[name] as number, expected[index] as number);
      })
    )
      return null;
  } else if (!loopScoped) return null;
  for (const [name, item] of Object.entries(style)) {
    if (name === key || name === 'backgroundSize' || name === 'width' || name === 'height') continue;
    if (name === 'opacity' && (item === 1 || item === '1')) continue;
    if (rejectedStyleKey.test(name) && !neutral.has(item)) return null;
  }
  if (!parsePanelBackground(style, key, fact, box, source)) return null;
  if (fact.kind === 'solidPanelGroup') {
    const panel = fact.panel;
    const accent = fact.accent;
    if (
      !panel ||
      !accent ||
      typeof panel.color !== 'string' ||
      !finite(panel.effectiveRadius) ||
      (panel.effectiveRadius as number) <= 0 ||
      typeof accent.color !== 'string' ||
      !finite(accent.x) ||
      !finite(accent.y) ||
      !finite(accent.width) ||
      !finite(accent.height) ||
      !finite(accent.effectiveRadius) ||
      (accent.effectiveRadius as number) <= 0 ||
      (accent.width as number) <= 0 ||
      (accent.height as number) <= 0
    )
      return null;
    const width = number(box.width as number);
    const height = number(box.height as number);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><rect x="0" y="0" width="${width}" height="${height}" rx="${number(panel.effectiveRadius as number)}" ry="${number(panel.effectiveRadius as number)}" fill="${panel.color}"/><rect x="${number(accent.x as number)}" y="${number(accent.y as number)}" width="${number(accent.width as number)}" height="${number(accent.height as number)}" rx="${number(accent.effectiveRadius as number)}" ry="${number(accent.effectiveRadius as number)}" fill="${accent.color}"/></svg>`;
    return {
      backgroundImage: `url("data:image/svg+xml,${encodeSvg(svg)}")`,
      backgroundSize: '100% 100%',
      backgroundPosition: '0% 0%',
      backgroundRepeat: 'no-repeat',
    };
  }
  if (fact.kind === 'diamond') {
    if (typeof fact.color !== 'string') return null;
    const frame = layer.layerOriginFrame;
    const exported = layer.ddsOriginFrame;
    if (
      !frame ||
      !exported ||
      !finite(frame.x) ||
      !finite(frame.y) ||
      !finite(frame.width) ||
      !finite(frame.height) ||
      !finite(exported.x) ||
      !finite(exported.y) ||
      !finite(exported.width) ||
      !finite(exported.height) ||
      Math.abs((frame.width as number) - (frame.height as number)) > 1e-6
    )
      return null;
    const radius = (frame.width as number) / 2;
    const cx = (frame.x as number) + radius - (exported.x as number);
    const cy = (frame.y as number) + radius - (exported.y as number);
    const outer = [
      [cx, cy - radius],
      [cx + radius, cy],
      [cx, cy + radius],
      [cx - radius, cy],
    ]
      .map(([x, y]) => `${number(x)},${number(y)}`)
      .join(' ');
    let borderMarkup = '';
    if (fact.border) {
      if (typeof fact.border.color !== 'string' || !finite(fact.border.thickness) || fact.border.thickness <= 0)
        return null;
      const innerRadius = radius - fact.border.thickness * Math.SQRT2;
      if (innerRadius <= 0) return null;
      const inner = [
        [cx, cy - innerRadius],
        [cx + innerRadius, cy],
        [cx, cy + innerRadius],
        [cx - innerRadius, cy],
      ]
        .map(([x, y]) => `${number(x)},${number(y)}`)
        .join(' ');
      borderMarkup = `<path d="M${outer.replace(/ /g, ' L').replace(/,/g, ' ')} Z M${inner.replace(/ /g, ' L').replace(/,/g, ' ')} Z" fill="${fact.border.color}" fill-rule="evenodd"/>`;
    }
    const width = number(exported.width as number);
    const height = number(exported.height as number);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><polygon points="${outer}" fill="${fact.color}"/>${borderMarkup}</svg>`;
    return {
      backgroundImage: `url("data:image/svg+xml,${encodeSvg(svg)}")`,
      backgroundSize: '100% 100%',
      backgroundPosition: '0% 0%',
      backgroundRepeat: 'no-repeat',
    };
  }
  if (fact.kind !== 'solidPanel' || typeof fact.color !== 'string') return null;
  const radii = fact.visibleRadii;
  if (!Array.isArray(radii) || radii.length !== 4 || !radii.every((radius) => finite(radius) && radius >= 0))
    return null;
  if (radii.some((radius) => radius > 0) && layer.roundedCornersVerified !== true) return null;
  const borderRadius = radii.some((radius) => radius > 0)
    ? radii.map((radius) => `${number(radius)}px`).join(' ')
    : undefined;
  const result: Style = { backgroundColor: fact.color };
  if (borderRadius) result.borderRadius = borderRadius;
  if (fact.border) {
    const border = fact.border;
    if (
      !finite(border.thickness) ||
      border.thickness <= 0 ||
      typeof border.color !== 'string' ||
      (border.position !== 'inside' && border.position !== 'center')
    )
      return null;
    if (border.position === 'center') {
      if (fact.clippedEdges?.length) return null;
      const half = number(border.thickness / 2);
      result.boxShadow = `inset 0 0 0 ${half}px ${border.color}, 0 0 0 ${half}px ${border.color}`;
    } else if (fact.clippedEdges?.length) {
      const sides = Array.isArray(border.sides) ? border.sides : [];
      const clipped = Array.isArray(fact.clippedEdges) ? fact.clippedEdges : [];
      if (
        !sides.every((side) => panelSides.has(side) && !clipped.includes(side)) ||
        new Set(sides).size !== sides.length
      )
        return null;
      if (sides.length) {
        const gradients: string[] = [];
        const sizes: string[] = [];
        const positions: string[] = [];
        const thickness = number(border.thickness);
        for (const side of sides) {
          gradients.push(`linear-gradient(${border.color}, ${border.color})`);
          if (side === 'top') {
            sizes.push(`100% ${thickness}px`);
            positions.push('0% 0%');
          } else if (side === 'bottom') {
            sizes.push(`100% ${thickness}px`);
            positions.push('0% 100%');
          } else if (side === 'left') {
            sizes.push(`${thickness}px 100%`);
            positions.push('0% 0%');
          } else {
            sizes.push(`${thickness}px 100%`);
            positions.push('100% 0%');
          }
        }
        result.backgroundImage = gradients.join(', ');
        result.backgroundSize = sizes.join(', ');
        result.backgroundPosition = positions.join(', ');
        result.backgroundRepeat = 'no-repeat';
      }
    } else {
      result.boxShadow = `inset 0 0 0 ${number(border.thickness)}px ${border.color}`;
    }
  }
  return result;
};

// A background-layer shape with a solid fill or a linear gradient can be
// represented by CSS paint + border-radius once the exported corners are proven.
// Solid shapes without a radius are handled by the uniform-pixel plainColor rule;
// gradient masks keep their child-clipping role. The corner fact is produced by
// the host bitmap verification; a radius declared in the source alone is not
// enough (opaque-corner badges must stay bitmaps).
export const resolveRoundedBackgroundImage = (
  node: RoundedImageSource | null | undefined,
  index: ShapeIndex | null | undefined,
  style: Style | null | undefined,
  key: string
): Style | null => {
  if (!node || !index || !style || node.type !== 'lanhublock' || node.loopType || node.condition) return null;
  const value = style[key];
  if (typeof value !== 'string') return null;
  const match = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(value);
  if (!match) return null;
  const source = match[2];
  const entry = selectShapeEntry(index, node, source);
  if (!entry) return null;
  if (isNewPanelFact(entry)) {
    const resolved = resolvePanelStyle(node, entry, style, key, source);
    if (resolved) return resolved;
    return null;
  }
  if (Object.keys(node.styleObj || {}).length || Object.keys(node.props?.styleObj || {}).length) return null;
  const gradient = entry.kind === 'gradient' && entry.mask !== true;
  if (entry.kind !== undefined && !gradient) return null;
  const layer = entry.layer;
  const circle = entry.circle === true;
  const cornerValues = circle ? null : cornerList(entry);
  const corners = cornerValues ?? [];
  if (
    !layer ||
    (!circle && !cornerValues) ||
    typeof layer.ddsImage?.imageUrl !== 'string' ||
    layer.ddsImage.imageUrl !== source
  )
    return null;
  const anyRadius = circle || corners.some((corner) => corner > 0);
  if (!gradient && !anyRadius) return null;
  if (anyRadius && layer.roundedCornersVerified !== true) return null;
  const frame = frameOf(layer);
  const dimensionMatches = (value: unknown, expected: unknown, fallback: unknown) =>
    finite(expected) &&
    (value === undefined || value === 'auto'
      ? finite(fallback) && Math.abs(fallback - expected) <= 1
      : close(value, expected));
  if (
    !frame ||
    !dimensionMatches(style.width, frame.width, node.rowDims?.width) ||
    !dimensionMatches(style.height, frame.height, node.rowDims?.height)
  )
    return null;
  let circleBackground = false;
  if (circle) {
    const sourceFrame = layer.layerOriginFrame;
    const exported = layer.ddsOriginFrame;
    const box = node.rowDims;
    if (
      !sourceFrame ||
      !exported ||
      !box ||
      !finite(sourceFrame.x) ||
      !finite(sourceFrame.y) ||
      !finite(sourceFrame.width) ||
      !finite(sourceFrame.height) ||
      !finite(exported.x) ||
      !finite(exported.y) ||
      !finite(exported.width) ||
      !finite(exported.height) ||
      !finite(box.left) ||
      !finite(box.top) ||
      !finite(box.width) ||
      !finite(box.height) ||
      !close(style.width, sourceFrame.width) ||
      !close(style.height, sourceFrame.height) ||
      !close(box.width, sourceFrame.width) ||
      !close(box.height, sourceFrame.height) ||
      Math.abs((box.left as number) - (sourceFrame.x as number)) > 0.5 ||
      Math.abs((box.top as number) - (sourceFrame.y as number)) > 0.5
    )
      return null;
    const rest = value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/, '').trim();
    if (style.backgroundSize === '100% 100%') {
      if (!/^(?:100%\s+)?no-repeat$/.test(rest)) return null;
      circleBackground = true;
    } else if (style.backgroundSize === `${exported.width}px ${exported.height}px`) {
      const dx = (exported.x as number) - (box.left as number);
      const dy = (exported.y as number) - (box.top as number);
      const expected = `${dx}px ${dy}px no-repeat`;
      if (rest !== expected) return null;
      if (typeof style.backgroundPosition === 'string' || typeof style.backgroundRepeat === 'string') return null;
      circleBackground = true;
    } else return null;
  } else if (style.backgroundSize !== '100% 100%') return null;
  for (const [name, item] of Object.entries(style)) {
    if (name === key || name === 'backgroundSize' || name === 'width' || name === 'height') continue;
    if (circleBackground && (name === 'backgroundPosition' || name === 'backgroundRepeat')) {
      if (item === undefined) continue;
    }
    if (name === 'opacity' && (item === 1 || item === '1')) continue;
    if (name === 'background' && key === 'backgroundImage' && typeof item === 'string') {
      const urls = [...item.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)].map((match) => match[2]);
      if (urls.every((url) => url === source)) continue;
    }
    if (rejectedStyleKey.test(name) && !neutral.has(item)) return null;
  }
  const borderRadius = circle ? '50%' : anyRadius ? corners.map((corner) => `${corner}px`).join(' ') : undefined;
  if (gradient) {
    if (typeof entry.background !== 'string') return null;
    return {
      background: entry.background,
      ...(entry.boxShadow ? { boxShadow: entry.boxShadow } : {}),
      ...(borderRadius ? { borderRadius } : {}),
    };
  }
  if (typeof entry.color !== 'string') return null;
  return {
    backgroundColor: entry.color,
    ...(entry.boxShadow ? { boxShadow: entry.boxShadow } : {}),
    ...(borderRadius ? { borderRadius } : {}),
  };
};
