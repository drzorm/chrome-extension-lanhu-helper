// Source-proven image facts shared between the background verification pass and
// the conversion consumers. Fetching, decoding and canvas access stay in the
// host verification module; this file is pure and platform free.

export interface PlainColorImageEvidence {
  image: string;
  color: string;
  width: number;
  height: number;
}

// A rounded-rectangle slice can be painted without the source SVG: the border
// ring becomes a layout-neutral inset shadow and the translucent fill a colour.
// Only proven corner geometry and solid colours reach this record.
export interface SvgSliceCssPaint {
  backgroundColor: string;
  borderRadius: string;
  boxShadow: string;
}

export interface SvgSliceEvidence {
  image: string;
  svgUrl: string;
  background: string;
  width: number;
  height: number;
  viewBox: string;
  css?: SvgSliceCssPaint;
  offset?: { x: number; y: number };
}

// RGBA8 pixels, non-premultiplied. A uniform image must be fully opaque and use
// one exact color across every pixel; near-white or translucent images keep the
// original bitmap.
export const uniformOpaqueColor = (pixels: ArrayLike<number>): string | null => {
  if (pixels.length === 0 || pixels.length % 4 !== 0 || pixels[3] !== 255) return null;
  const red = pixels[0];
  const green = pixels[1];
  const blue = pixels[2];
  for (let index = 4; index < pixels.length; index += 4) {
    if (pixels[index] !== red || pixels[index + 1] !== green || pixels[index + 2] !== blue || pixels[index + 3] !== 255)
      return null;
  }
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  return `#${hex(red)}${hex(green)}${hex(blue)}`;
};

// Sample the central span of each leading edge to skip rounded corners.
export const hasDashedBorder = (pixels: ArrayLike<number>, width: number, height: number): boolean => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    Math.min(width, height) < 2 ||
    pixels.length !== width * height * 4
  )
    return false;
  return hasEdgeGaps(pixels, width, 1) || hasEdgeGaps(pixels, height, width);
};

const hasEdgeGaps = (pixels: ArrayLike<number>, length: number, stride: number) => {
  const start = Math.floor(length * 0.15);
  const end = Math.ceil(length * 0.85);
  if (end - start < 8) return false;
  let transparent = 0;
  let opaque = 0;
  let gaps = 0;
  let inGap = false;
  for (let x = start; x < end; x++) {
    const alpha = pixels[x * stride * 4 + 3];
    if (alpha <= 8) {
      transparent++;
      if (!inGap) gaps++;
      inGap = true;
    } else {
      opaque++;
      inGap = false;
    }
  }
  const ratio = transparent / (end - start);
  return transparent >= 4 && opaque >= 4 && gaps >= 4 && ratio >= 0.1 && ratio <= 0.9;
};

// A centered 1px stroke can be exported as a two-row strip where both rows are
// translucent rather than one opaque row. Replacing that strip with an opaque CSS
// 1px line would change its composited colour, so the bitmap must stay until a
// coverage-aware rule exists. Sampling skips the rounded corners.
export const hasTranslucentStrokeEdge = (pixels: ArrayLike<number>, width: number, height: number): boolean => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    Math.min(width, height) !== 2 ||
    pixels.length !== width * height * 4
  )
    return false;
  const vertical = width === 2;
  const length = Math.max(width, height);
  const start = Math.floor(length * 0.15);
  const end = Math.ceil(length * 0.85);
  if (end - start < 8) return false;
  let translucent = 0;
  for (let i = start; i < end; i++) {
    const first = pixels[(vertical ? i * width : i) * 4 + 3];
    const second = pixels[(vertical ? i * width + 1 : i + width) * 4 + 3];
    if (first > 8 && first < 250 && second > 8 && second < 250) translucent++;
  }
  return translucent / (end - start) >= 0.7;
};

// A rounded CSS replacement is safe only when the exported bitmap actually has
// transparent corners. Opaque-corner badges must stay bitmaps even if the source
// layer declares a radius. Antialiased radius4 can leave alpha ~28 at a corner,
// so accept up to 64 while rejecting opaque badges (alpha 255).
export const hasTransparentCorners = (pixels: ArrayLike<number>, width: number, height: number): boolean => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 2 ||
    height < 2 ||
    pixels.length !== width * height * 4
  )
    return false;
  const at = (x: number, y: number) => pixels[(y * width + x) * 4 + 3];
  const center = at(Math.floor(width / 2), Math.floor(height / 2));
  return (
    center >= 250 &&
    [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)].every((alpha) => alpha <= 64)
  );
};

// Per-corner proof for a shape whose CSS `border-radius` names each corner in
// TL/TR/BR/BL order. Rounded corners must be transparent/antialiased; square
// corners must be opaque. Small radii can leave a higher alpha (~73) at the
// corner pixel, so rounded corners accept up to 128 while opaque corners need
// at least 240 and the interior must still paint.
export const hasVerifiedRoundedCorners = (
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  radii: readonly number[]
): boolean => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 2 ||
    height < 2 ||
    pixels.length !== width * height * 4 ||
    radii.length !== 4
  )
    return false;
  const at = (x: number, y: number) => pixels[(y * width + x) * 4 + 3];
  if (at(Math.floor(width / 2), Math.floor(height / 2)) < 200) return false;
  const corners = [
    [0, 0],
    [width - 1, 0],
    [width - 1, height - 1],
    [0, height - 1],
  ];
  return corners.every(([x, y], index) => {
    const alpha = at(x, y);
    return radii[index] > 0 ? alpha <= 128 : alpha >= 240;
  });
};

export interface SimpleSvgSliceInput {
  width: number;
  height: number;
  // The host owns the encoder so core stays platform free: browsers pass btoa
  // after the ASCII guard below; tests pass the same global.
  encode: (text: string) => string;
}

export interface SimpleSvgSliceResult {
  background: string;
  width: number;
  height: number;
  viewBox: string;
  css?: SvgSliceCssPaint;
}

const round = (value: number) => Math.round(value * 1000) / 1000;
const allowedPathAttributes = new Set([
  'd',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
]);

const ATTRIBUTE = /([A-Za-z][\w:-]*)\s*=\s*"([^"]*)"/g;
const parseAttributes = (source: string): Map<string, string> | null =>
  source.replace(ATTRIBUTE, '').trim() === ''
    ? new Map([...source.matchAll(ATTRIBUTE)].map((match) => [match[1], match[2]]))
    : null;

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const parsePathNumbers = (value: string): number[] | null => {
  const tokens = value
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!tokens.every((token) => NUMBER.test(token))) return null;
  const numbers = tokens.map(Number);
  return numbers.every(Number.isFinite) ? numbers : null;
};

// A single M/L/C/Z path is the only accepted slice. The outer stroke bounds
// become the viewBox and the host frame becomes the rendered width/height;
// vector-effect keeps the source stroke width at exactly one pixel.
interface ParsedSvgSlice {
  attributes: Map<string, string>;
  commands: string;
  segments: number[][];
  bounds: [number, number, number, number];
  hasStroke: boolean;
  strokeWidth: number;
}

const parseSvgSlice = (svg: string): ParsedSvgSlice | null => {
  if (typeof svg !== 'string') return null;
  const root = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/.exec(svg.trim());
  if (!root) return null;
  // Only the generator's own root attributes are allowed; url() paint is refused.
  if (!/^(?:\s*(?:xmlns|xmlns:xlink|width|height|version)="[^"]*")*\s*$/.test(root[1]) || /url\(/i.test(root[1]))
    return null;
  const body = root[2];
  // Exactly one path tag, nothing else (only surrounding whitespace).
  const path = /^\s*<path\b([^>]*)>\s*$/.exec(body);
  if (!path) return null;
  const rawPath = path[1];
  const pathSource = rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath;
  const pathAttributes = parseAttributes(pathSource);
  if (!pathAttributes) return null;
  for (const [key, value] of pathAttributes) {
    if (!allowedPathAttributes.has(key) || /url\(/i.test(value)) return null;
  }
  const d = pathAttributes.get('d')?.trim();
  if (!d) return null;
  const rawSegments = [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)];
  // One leading M, one trailing Z and only path syntax in between; numbers are
  // parsed below, so unknown letters or stray markup never reach the geometry.
  if (!/^M[^MZ]*Z$/.test(d) || /[^MLCZ\s\d,.+eE-]/.test(d)) return null;
  const bounds: [number, number, number, number] = [
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ];
  const segments: number[][] = [];
  let commands = '';
  for (const [index, segment] of rawSegments.entries()) {
    const command = segment[1];
    commands += command;
    if (command === 'Z') {
      if (index !== rawSegments.length - 1 || parsePathNumbers(segment[2])?.length) return null;
      segments.push([]);
      continue;
    }
    const numbers = parsePathNumbers(segment[2]);
    const expected = command === 'C' ? 6 : 2;
    if (!numbers || numbers.length !== expected) return null;
    for (let cursor = 0; cursor < numbers.length; cursor += 2) {
      bounds[0] = Math.min(bounds[0], numbers[cursor]);
      bounds[2] = Math.max(bounds[2], numbers[cursor]);
      bounds[1] = Math.min(bounds[1], numbers[cursor + 1]);
      bounds[3] = Math.max(bounds[3], numbers[cursor + 1]);
    }
    segments.push(numbers);
  }
  if (!bounds.every(Number.isFinite)) return null;
  const stroke = pathAttributes.get('stroke');
  const hasStroke = typeof stroke === 'string' && stroke !== 'none' && stroke !== 'transparent';
  let strokeWidth = 0;
  if (hasStroke) {
    const raw = pathAttributes.get('stroke-width');
    const match = /^(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?:px)?$/.exec(raw ?? '');
    const width = match ? Number(match[1]) : Number.NaN;
    if (!Number.isFinite(width) || width <= 0) return null;
    strokeWidth = width;
  }
  return { attributes: pathAttributes, commands, segments, bounds, hasStroke, strokeWidth };
};

const compileSliceFrame = (parsed: ParsedSvgSlice, width: number, height: number) => {
  const { bounds, strokeWidth } = parsed;
  const outerWidth = bounds[2] - bounds[0] + strokeWidth;
  const outerHeight = bounds[3] - bounds[1] + strokeWidth;
  if (!(outerWidth > 0) || !(outerHeight > 0)) return null;
  if (Math.abs(outerWidth - width) > 1.5 || Math.abs(outerHeight - height) > 1.5) return null;
  return [
    round(bounds[0] - strokeWidth / 2),
    round(bounds[1] - strokeWidth / 2),
    round(outerWidth),
    round(outerHeight),
  ].join(' ');
};

type SliceColor = [number, number, number, number];
// PS writes three decimals, so a 3px radius may appear as 3.000 / 2.999.
const COORDINATE_TOLERANCE = 0.01;
// A quarter-circle cubic uses handles of 0.5523r; keep a narrow band around it.
const SOLID_COLOR = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/;

// Only the exact rgb()/rgba() forms PS emits are read; url(), names, hex and
// percentages keep the SVG slice instead of being normalised here.
const solidColor = (value: string | undefined): SliceColor | null => {
  const match = SOLID_COLOR.exec(value?.trim() ?? '');
  if (!match) return null;
  const color = [match[1], match[2], match[3], match[4] ?? '1'].map(Number) as SliceColor;
  return color.slice(0, 3).every((channel) => channel <= 255) && color[3] <= 1 ? color : null;
};

const svgOpacity = (value: string | undefined) => (value === undefined ? 1 : Number(value));

const near = (value: number, expected: number) => Math.abs(value - expected) <= COORDINATE_TOLERANCE;
// The CSS paint only covers the canonical PS rounded rectangle: clockwise from
// the top-left corner arc, four straight edges and four single cubic corners of
// one radius. The ring is emitted as an inset shadow so the border box and
// every child keep their layout.
const compileSvgSliceCssPaint = (parsed: ParsedSvgSlice): SvgSliceCssPaint | null => {
  const { attributes, commands, segments, hasStroke, strokeWidth } = parsed;
  if (!hasStroke || commands !== 'MLCLCLCLCZ') return null;
  const stroke = solidColor(attributes.get('stroke'));
  const fill = solidColor(attributes.get('fill'));
  if (!stroke || !fill || stroke[3] !== 1 || svgOpacity(attributes.get('stroke-opacity')) !== 1) return null;
  const fillOpacity = svgOpacity(attributes.get('fill-opacity'));
  if (!(fillOpacity > 0 && fillOpacity <= 1)) return null;
  const alpha = round(fill[3] * fillOpacity);
  // A fully transparent fill paints only the ring and an opaque fill belongs to
  // the declared-fill shape rules; this rule keeps the translucent case.
  if (!(alpha > 0) || alpha >= 1) return null;
  const n = segments.flat();
  const [x0, y0, x1, y1] = parsed.bounds;
  const radius = Math.max(Math.abs(n[8] - n[2]), Math.abs(n[9] - n[3]));
  const handle = n[4] - n[2];
  const ratio = handle / radius;
  if (
    !(radius > 0) ||
    ratio < 0.5 ||
    ratio > 0.6 ||
    // A capsule or circle has no straight side left; keep those on the SVG slice.
    !(x1 - x0 > 2 * radius) ||
    !(y1 - y0 > 2 * radius)
  )
    return null;
  const expected = [
    x0 + radius,
    y0,
    x1 - radius,
    y0,
    x1 - radius + handle,
    y0,
    x1,
    y0 + radius - handle,
    x1,
    y0 + radius,
    x1,
    y1 - radius,
    x1,
    y1 - radius + handle,
    x1 - radius + handle,
    y1,
    x1 - radius,
    y1,
    x0 + radius,
    y1,
    x0 + radius - handle,
    y1,
    x0,
    y1 - radius + handle,
    x0,
    y1 - radius,
    x0,
    y0 + radius,
    x0,
    y0 + radius - handle,
    x0 + radius - handle,
    y0,
    x0 + radius,
    y0,
  ];
  if (n.some((value, index) => !near(value, expected[index]))) return null;
  return {
    backgroundColor: `rgba(${fill.slice(0, 3)},${alpha})`,
    borderRadius: `${round(radius + strokeWidth / 2)}px`,
    boxShadow: `inset 0 0 0 ${round(strokeWidth)}px rgba(${stroke.slice(0, 3)},1)`,
  };
};

export const compileSimpleSvgSlice = (
  svg: string,
  { width, height, encode }: SimpleSvgSliceInput
): SimpleSvgSliceResult | null => {
  if (typeof svg !== 'string' || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    return null;
  const parsed = parseSvgSlice(svg);
  if (!parsed) return null;
  const viewBox = compileSliceFrame(parsed, width, height);
  if (!viewBox) return null;
  const attributes = [...parsed.attributes.entries()]
    .filter(([key]) => allowedPathAttributes.has(key))
    .map(([key, value]) => `${key}="${value}"`);
  const pathMarkup = `<path ${attributes.join(' ')}${parsed.hasStroke ? ' vector-effect="non-scaling-stroke"' : ''}/>`;
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" preserveAspectRatio="none">${pathMarkup}</svg>`;
  // The accepted SVG is a single ASCII path; reject other encodings instead of
  // guessing one. The host encodes the ASCII markup into a base64 data URI.
  if (/[\u0080-\uffff]/.test(markup)) return null;
  const css = compileSvgSliceCssPaint(parsed);
  return {
    background: `url("data:image/svg+xml;base64,${encode(markup)}") 100% no-repeat`,
    width,
    height,
    viewBox,
    ...(css ? { css } : {}),
  };
};

const iconPathAttributes = new Set(['d', 'fill', 'fill-rule', 'fill-opacity', 'opacity']);
const iconOpacity = (value: string | undefined): number | null => {
  if (value === undefined) return 1;
  const number = Number(value);
  return value.trim() !== '' && Number.isFinite(number) && number >= 0 && number <= 1 ? number : null;
};
const iconRootLength = (value: string | undefined): number | null => {
  const trimmed = value?.trim() ?? '';
  const match = /^(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.exec(trimmed);
  if (!match) return null;
  const number = Number(trimmed.replace(/px$/, ''));
  return Number.isFinite(number) && number > 0 ? number : null;
};

// Multi-path icon slices (for example PS left/right arrow vector exports) keep
// the source SVG viewport at 1:1 when every path fits inside the node box. Only
// closed M/L/C/Z paths with solid fills, optional opacity and fill-rule are
// accepted; stroked/gradient/transformed/external SVG stays on its bitmap.
export const compileSimpleSvgIcon = (
  svg: string,
  { width, height, encode }: SimpleSvgSliceInput
): SimpleSvgSliceResult | null => {
  if (typeof svg !== 'string' || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    return null;
  const root = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/.exec(svg.trim());
  if (!root) return null;
  if (!/^(?:\s*(?:xmlns|xmlns:xlink|width|height|version)="[^"]*")*\s*$/.test(root[1]) || /url\(/i.test(root[1]))
    return null;
  const rootAttributes = parseAttributes(root[1]);
  if (!rootAttributes || rootAttributes.get('xmlns') !== 'http://www.w3.org/2000/svg') return null;
  const rootWidth = iconRootLength(rootAttributes.get('width'));
  const rootHeight = iconRootLength(rootAttributes.get('height'));
  if (rootWidth === null || rootHeight === null) return null;
  const body = root[2];
  const tags = [...body.matchAll(/<path\b([^>]*?)\/?>/g)];
  if (tags.length < 1 || tags.length > 4) return null;
  if (body.replace(/<path\b([^>]*?)\/?>/g, '').trim() !== '') return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const markupPaths: string[] = [];
  for (const tag of tags) {
    const source = tag[1].endsWith('/') ? tag[1].slice(0, -1) : tag[1];
    const attributes = parseAttributes(source);
    if (!attributes) return null;
    for (const [key, value] of attributes) {
      if (!iconPathAttributes.has(key) || /url\(|</i.test(value)) return null;
    }
    const d = attributes.get('d')?.trim();
    if (!d) return null;
    const rawSegments = [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)];
    if (!/^M[^MZ]*Z$/.test(d) || /[^MLCZ\s\d,.+eE-]/.test(d)) return null;
    for (const [index, segment] of rawSegments.entries()) {
      const command = segment[1];
      if (command === 'Z') {
        if (index !== rawSegments.length - 1 || parsePathNumbers(segment[2])?.length) return null;
        continue;
      }
      const numbers = parsePathNumbers(segment[2]);
      const expected = command === 'C' ? 6 : 2;
      if (!numbers || numbers.length !== expected) return null;
      for (let cursor = 0; cursor < numbers.length; cursor += 2) {
        minX = Math.min(minX, numbers[cursor]);
        maxX = Math.max(maxX, numbers[cursor]);
        minY = Math.min(minY, numbers[cursor + 1]);
        maxY = Math.max(maxY, numbers[cursor + 1]);
      }
    }
    if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
    const fill = attributes.get('fill');
    if (typeof fill !== 'string') return null;
    const color = solidColor(fill);
    const opacity = iconOpacity(attributes.get('opacity'));
    const fillOpacity = iconOpacity(attributes.get('fill-opacity'));
    if (!color || opacity === null || fillOpacity === null || !(color[3] * opacity * fillOpacity > 0)) return null;
    const fillRule = attributes.get('fill-rule');
    if (fillRule !== undefined && fillRule !== 'evenodd' && fillRule !== 'nonzero') return null;
    const parts = [`d="${d}"`, `fill="${fill}"`];
    if (fillRule) parts.push(`fill-rule="${fillRule}"`);
    if (attributes.has('fill-opacity')) parts.push(`fill-opacity="${fillOpacity}"`);
    if (attributes.has('opacity')) parts.push(`opacity="${opacity}"`);
    markupPaths.push(`<path ${parts.join(' ')}/>`);
  }
  if (
    minX < -0.01 ||
    minY < -0.01 ||
    maxX > width + 0.01 ||
    maxY > height + 0.01 ||
    maxX > rootWidth + 0.01 ||
    maxY > rootHeight + 0.01 ||
    !(maxX - minX > 0) ||
    !(maxY - minY > 0)
  )
    return null;
  const viewBox = `0 0 ${width} ${height}`;
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" preserveAspectRatio="none">${markupPaths.join('')}</svg>`;
  if (/[\u0080-\uffff]/.test(markup)) return null;
  return {
    background: `url("data:image/svg+xml;base64,${encode(markup)}") 0 0 / 100% 100% no-repeat`,
    width,
    height,
    viewBox,
  };
};
