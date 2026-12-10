import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';

interface CardSvgNode {
  tag: string;
  attributes: Record<string, string>;
  children: CardSvgNode[];
  parent?: CardSvgNode;
  start: number;
  end: number | null;
}

// Parse only the static card-decoration subset. Source ranges let the caller
// remove the plate without reserializing anything else.
export const parseCardSvg = (source: string) => {
  const allowed = new Set([
    'svg',
    'title',
    'defs',
    'linearGradient',
    'stop',
    'path',
    'rect',
    'polygon',
    'filter',
    'feGaussianBlur',
    'feOffset',
    'feComposite',
    'feColorMatrix',
    'feMorphology',
    'g',
    'mask',
    'use',
  ]);
  if (source.length > 30000 || /<!|&/.test(source)) return null;
  const nodes: CardSvgNode[] = [];
  const stack: CardSvgNode[] = [];
  const ids = new Map<string, CardSvgNode>();
  let root: CardSvgNode | undefined;
  let cursor = 0;
  for (const match of source.matchAll(/<[^>]*>|[^<]+/g)) {
    if (match.index !== cursor) return null;
    const token = match[0];
    cursor += token.length;
    if (/^<\?xml\s[^?]*\?>$/.test(token) && match.index === 0) continue;
    if (!token.startsWith('<')) {
      if (token.trim() && stack.at(-1)?.tag !== 'title') return null;
      continue;
    }
    const closing = token.match(/^<\/([\w:-]+)\s*>$/);
    if (closing) {
      const node = stack.pop();
      if (!node || node.tag !== closing[1]) return null;
      node.end = match.index + token.length;
      continue;
    }
    const opening = token.match(/^<([\w:-]+)([\s\S]*?)(\/?)>$/);
    if (!opening || !allowed.has(opening[1])) return null;
    const attributes: Record<string, string> = Object.create(null);
    let rest = opening[2];
    while (rest.trim()) {
      const attr = rest.match(/^\s+([\w:-]+)\s*=\s*(["'])([^<>]*?)\2/);
      if (!attr || Object.hasOwn(attributes, attr[1]) || /^(?:on\w+|style|xml:base)$/i.test(attr[1])) return null;
      attributes[attr[1]] = attr[3];
      rest = rest.slice(attr[0].length);
    }
    const node: CardSvgNode = {
      tag: opening[1],
      attributes,
      children: [],
      parent: stack.at(-1),
      start: match.index,
      end: opening[3] ? match.index + token.length : null,
    };
    if (stack.length) (stack.at(-1) as CardSvgNode).children.push(node);
    else if (root) return null;
    else root = node;
    if (attributes.id !== undefined) {
      if (!attributes.id || ids.has(attributes.id)) return null;
      ids.set(attributes.id, node);
    }
    nodes.push(node);
    if (!opening[3]) stack.push(node);
  }
  if (
    cursor !== source.length ||
    stack.length ||
    root?.tag !== 'svg' ||
    root.attributes.xmlns !== 'http://www.w3.org/2000/svg' ||
    (root.attributes['xmlns:xlink'] !== undefined &&
      root.attributes['xmlns:xlink'] !== 'http://www.w3.org/1999/xlink') ||
    ['transform', 'filter', 'opacity', 'mask', 'clip-path'].some((key) => root.attributes[key] !== undefined) ||
    nodes.some(
      (node) =>
        node !== root &&
        (node.tag === 'svg' || Object.keys(node.attributes).some((key) => key === 'xmlns' || key.startsWith('xmlns:')))
    )
  )
    return null;
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node.attributes)) {
      if (key === 'href' || key === 'xlink:href') {
        if (!value.startsWith('#') || !ids.has(value.slice(1))) return null;
      }
      if (/url\s*\(/i.test(value)) {
        const reference = value.match(/^url\(\s*(["']?)#([^\s"'()]+)\1\s*\)$/);
        if (!reference || !ids.has(reference[2])) return null;
      }
    }
  }
  return { root, nodes, ids };
};

export const cardPathMatches = (path: unknown, width: number, height: number, radius: number, inset: number) => {
  const tokens = (value: unknown) =>
    typeof value === 'string' &&
    !value.replace(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi, '').replace(/[\s,]/g, '')
      ? value.match(/[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi)
      : null;
  const actual = tokens(path);
  if (!actual || radius < inset) return false;
  const r = radius - inset;
  const centers = [
    [width - radius, radius],
    [width - radius, height - radius],
    [radius, height - radius],
    [radius, radius],
  ];
  for (const segments of [1, 2]) {
    const expected: (string | number)[] = ['M', width - radius, inset];
    for (let corner = 0; corner < 4; corner++) {
      const [x, y] = centers[corner];
      const start = ((corner - 1) * Math.PI) / 2;
      if (corner) expected.push('L', x + r * Math.cos(start), y + r * Math.sin(start));
      const end = start + Math.PI / 2;
      const k = (4 / 3) * Math.tan(Math.PI / 8);
      const points = [
        [x + r * Math.cos(start), y + r * Math.sin(start)],
        [x + r * (Math.cos(start) - k * Math.sin(start)), y + r * (Math.sin(start) + k * Math.cos(start))],
        [x + r * (Math.cos(end) + k * Math.sin(end)), y + r * (Math.sin(end) - k * Math.cos(end))],
        [x + r * Math.cos(end), y + r * Math.sin(end)],
      ];
      if (segments === 1) expected.push('C', ...points.slice(1).flat());
      else {
        // Sketch splits a quarter-circle cubic at t=0.5; it does not fit two new arcs.
        const middle = (a: number[], b: number[]) => a.map((value, i) => (value + b[i]) / 2);
        const a = middle(points[0], points[1]);
        const b = middle(points[1], points[2]);
        const c = middle(points[2], points[3]);
        const d = middle(a, b);
        const e = middle(b, c);
        const center = middle(d, e);
        expected.push('C', ...a, ...d, ...center, 'C', ...e, ...c, ...points[3]);
      }
    }
    expected.push('Z');
    if (
      actual.length === expected.length &&
      actual.every((value, i) => {
        const token = expected[i];
        return typeof token === 'string'
          ? value === token
          : finite(Number(value)) && Math.abs(Number(value) - token) <= 1e-5;
      })
    )
      return true;
  }
  return false;
};

export const cardSvgColorCss = (value: unknown, opacity = 1) => {
  if (typeof value !== 'string' || !finite(opacity) || opacity < 0 || opacity > 1) return null;
  const hex = value.match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  if (hex) {
    const code = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return color_css(
      { r: parseInt(code.slice(0, 2), 16), g: parseInt(code.slice(2, 4), 16), b: parseInt(code.slice(4, 6), 16), a: 1 },
      opacity
    );
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  return rgb
    ? color_css(
        { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) },
        opacity
      )
    : null;
};
