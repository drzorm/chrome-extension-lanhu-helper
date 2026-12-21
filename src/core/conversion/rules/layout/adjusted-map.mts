import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import type { AdjustedMapEvidence } from '../../../source/adjusted-map.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import type { ConvertedNode } from '../../converted-node.mts';

type Style = Record<string, unknown>;
interface ParsedBackground {
  url: string;
}
interface RowFrame {
  left: number;
  top: number;
  width: number;
  height: number;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

const readPixel = (value: unknown): number | null => {
  if (finite(value)) return value;
  if (typeof value !== 'string') return null;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  return match ? Number(match[1]) : null;
};

const readRowFrame = (value: unknown): RowFrame | null => {
  if (!record(value)) return null;
  const { left, top, width, height } = value;
  if (![left, top, width, height].every(finite)) return null;
  return { left: left as number, top: top as number, width: width as number, height: height as number };
};

const backgroundUrl = (value: unknown): ParsedBackground | null => {
  if (typeof value !== 'string') return null;
  const match =
    /^\s*url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+no-repeat\s*$/i.exec(
      value
    );
  if (!match) return null;
  const url = match[1] || match[2] || match[3];
  if (!url || /[()"'\s]/.test(url)) return null;
  return { url };
};

const backgroundSize = (value: unknown): { width: number; height: number } | null => {
  if (typeof value !== 'string') return null;
  const match = /^\s*(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s*$/.exec(value);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return finite(width) && finite(height) ? { width, height } : null;
};

const close = (left: number, right: number, tolerance = 0.5) => Math.abs(left - right) <= tolerance;

const stylePaintNeutral = (style: Style): boolean => {
  for (const key of [
    'backgroundColor',
    'backgroundImage',
    'backgroundPosition',
    'backgroundRepeat',
    'backgroundClip',
    'backgroundOrigin',
    'backgroundAttachment',
  ]) {
    if (style[key] !== undefined) return false;
  }
  return true;
};

const styleBoxNeutral = (style: Style): boolean => {
  for (const key of [
    'border',
    'borderWidth',
    'borderStyle',
    'borderColor',
    'borderTop',
    'borderRight',
    'borderBottom',
    'borderLeft',
    'outline',
    'boxShadow',
    'padding',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'transform',
    'transformOrigin',
    'filter',
    'backdropFilter',
    'clipPath',
    'mask',
    'maskImage',
    'contain',
    'isolation',
    'willChange',
  ]) {
    if (style[key] !== undefined) return false;
  }
  for (const key of ['clip', 'overflow', 'overflowX', 'overflowY']) {
    const value = style[key];
    if (value !== undefined && value !== 'visible' && value !== 'auto') return false;
  }
  return true;
};

const dynamicNeutral = (node: SourceNode): boolean =>
  !node.loopType &&
  !node.condition &&
  !node.styleObj &&
  !node.props?.styleObj &&
  Object.keys((node.styleObj as Record<string, unknown> | undefined) || {}).length === 0 &&
  Object.keys((node.props?.styleObj as Record<string, unknown> | undefined) || {}).length === 0;

// The calibrated source color transform: non-legacy brightness/contrast
// (center 0) followed by a hue rotation. Hue rotation splits the sorted RGB
// sectors into two linear branches per sector so SVG filters can express it
// without a CSS hue-rotate approximation; the source frameFX ring is preserved
// from the original pixels because clipped adjustments do not repaint it.
const SECTORS = [
  { max: 0, mid: 1, min: 2, rise: true },
  { max: 1, mid: 0, min: 2, rise: false },
  { max: 1, mid: 2, min: 0, rise: true },
  { max: 2, mid: 1, min: 0, rise: false },
  { max: 2, mid: 0, min: 1, rise: true },
  { max: 0, mid: 2, min: 1, rise: false },
] as const;

const sectorMatrix = (sectorIndex: number, delta: number, outSector: number): number[][] => {
  const sector = SECTORS[sectorIndex];
  const deltaMid = sector.rise ? [0, 1, -1] : [1, -1, 0];
  const deltaMax = [1, 0, -1];
  const output = SECTORS[outSector];
  const newMid = output.rise
    ? [0, 0, 1].map((value, index) => value + deltaMid[index] + delta * deltaMax[index])
    : [1, 0, 0].map((value, index) => value - deltaMid[index] - delta * deltaMax[index]);
  const basis: (number[] | null)[] = [null, null, null];
  basis[output.max] = [1, 0, 0];
  basis[output.min] = [0, 0, 1];
  basis[output.mid] = newMid;
  const rows: number[][] = [[], [], []];
  for (let channel = 0; channel < 3; channel += 1) {
    const coefficients = basis[channel] as number[];
    const rgb = [0, 0, 0];
    rgb[sector.max] += coefficients[0];
    rgb[sector.mid] += coefficients[1];
    rgb[sector.min] += coefficients[2];
    rows[channel] = rgb;
  }
  return rows;
};

const maskFilterIn = (input: string, id: string, coefficients: number[]): string => {
  const maxAbs = coefficients.reduce((sum, value) => sum + Math.abs(value), 0) || 1;
  const scale = 0.45 / maxAbs;
  const c = coefficients.map((value) => value * scale);
  const matrix = `0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${c[0]} ${c[1]} ${c[2]} 0 0.5`;
  return `<feColorMatrix in="${input}" type="matrix" values="${matrix}" result="${id}raw"/><feComponentTransfer in="${id}raw" result="${id}"><feFuncA type="discrete" tableValues="0 1"/></feComponentTransfer>`;
};

const combineMask = (left: string, right: string, result: string): string =>
  `<feComposite in="${left}" in2="${right}" operator="in" result="${result}"/>`;

export const buildAdjustedMapFilter = (brightness: number, hue: number, preserve: number): string => {
  const brightnessCurve = Array.from({ length: 256 }, (_, value) => {
    const x = value / 255;
    const curve = value + brightness * (1.725955626627439 * (x - x ** 3) + 1.563672970086018 * (x ** 2 - x ** 3));
    return Math.max(0, Math.min(255, curve));
  });
  const tableValues = brightnessCurve.map((value) => (value / 255).toFixed(6)).join(' ');
  const c = (60 - hue) / 60;
  const deltaLow = hue / 60;
  const deltaHigh = -c;
  const pairs: Record<string, number[]> = {
    RG: [1, -1, 0],
    GR: [-1, 1, 0],
    GB: [0, 1, -1],
    BG: [0, -1, 1],
    RB: [1, 0, -1],
    BR: [-1, 0, 1],
  };
  const sectorPairs = [
    ['RG', 'GB'],
    ['GR', 'RB'],
    ['GB', 'BR'],
    ['BG', 'GR'],
    ['BR', 'RG'],
    ['RB', 'BG'],
  ] as const;
  let defs = `<feComponentTransfer in="SourceGraphic" result="tone"><feFuncR type="table" tableValues="${tableValues}"/><feFuncG type="table" tableValues="${tableValues}"/><feFuncB type="table" tableValues="${tableValues}"/></feComponentTransfer>`;
  for (const [name, coefficients] of Object.entries(pairs)) defs += maskFilterIn('tone', `cmp${name}`, coefficients);
  for (let sector = 0; sector < 6; sector += 1) {
    defs += combineMask(`cmp${sectorPairs[sector][0]}`, `cmp${sectorPairs[sector][1]}`, `sec${sector}0`);
    defs += combineMask(`sec${sector}0`, 'SourceAlpha', `sec${sector}mask`);
    const current = SECTORS[sector];
    const deltaMax = [1, 0, -1];
    const deltaMid = current.rise ? [0, 1, -1] : [1, -1, 0];
    const formBasis = deltaMax.map((value, index) => c * value - deltaMid[index]);
    const rgb = [0, 0, 0];
    rgb[current.max] += formBasis[0];
    rgb[current.mid] += formBasis[1];
    rgb[current.min] += formBasis[2];
    defs += maskFilterIn('tone', `split${sector}`, rgb);
    defs += combineMask(`sec${sector}mask`, `split${sector}`, `lowMask${sector}`);
    defs += `<feComposite in="sec${sector}mask" in2="split${sector}" operator="out" result="highRaw${sector}"/><feComposite in="highRaw${sector}" in2="SourceAlpha" operator="in" result="highMask${sector}"/>`;
    const low = sectorMatrix(sector, deltaLow, sector);
    const high = sectorMatrix(sector, deltaHigh, (sector + 1) % 6);
    const full = (rows: number[][]) =>
      `${rows.map((row) => [row[0], row[1], row[2], 0, 0].join(' ')).join(' ')} 0 0 0 1 0`;
    defs += `<feColorMatrix in="tone" type="matrix" values="${full(low)}" result="branchL${sector}color"/><feComposite in="branchL${sector}color" in2="lowMask${sector}" operator="in" result="branchL${sector}"/>`;
    defs += `<feColorMatrix in="tone" type="matrix" values="${full(high)}" result="branchH${sector}color"/><feComposite in="branchH${sector}color" in2="highMask${sector}" operator="in" result="branchH${sector}"/>`;
  }
  defs += `<feMerge result="hue">${Array.from({ length: 6 }, (_, sector) => `<feMergeNode in="branchL${sector}"/><feMergeNode in="branchH${sector}"/>`).join('')}</feMerge>`;
  defs += `<feMorphology in="SourceAlpha" operator="erode" radius="${preserve}" result="eroded"/><feComposite in="SourceAlpha" in2="eroded" operator="out" result="ringAlpha"/><feComposite in="SourceGraphic" in2="ringAlpha" operator="in" result="ring"/><feMerge><feMergeNode in="hue"/><feMergeNode in="ring"/></feMerge>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="f" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">${defs}</filter></svg>`;
  const encoded = encodeURIComponent(svg).replace(/\(/g, '%28').replace(/\)/g, '%29');
  return `url("data:image/svg+xml;utf8,${encoded}#f")`;
};

const neutralPlacement = (style: Style, node: SourceNode): boolean => {
  if (!dynamicNeutral(node)) return false;
  const position = style.position;
  if (position !== undefined && position !== 'static') return false;
  if (typeof style.zIndex !== 'number' || !finite(style.zIndex)) return false;
  return stylePaintNeutral(style) && styleBoxNeutral(style);
};

const boxMatches = (style: Style, row: RowFrame): boolean => {
  const width = readPixel(style.width);
  const height = readPixel(style.height);
  return (
    width !== null && height !== null && close(width, row.width) && close(height, row.height) && width > 0 && height > 0
  );
};

const sourceBackgroundFits = (
  style: Style,
  realFrame: AdjustedMapEvidence['target']['realFrame']
): ParsedBackground | null => {
  const parsed = backgroundUrl(style.background);
  const size = backgroundSize(style.backgroundSize);
  if (!parsed || !size) return null;
  if (!close(size.width, realFrame.width) || !close(size.height, realFrame.height)) return null;
  return parsed;
};

const decorationStyle = (
  left: number,
  top: number,
  width: number,
  height: number,
  url: string,
  filter?: string
): Style => ({
  position: 'absolute',
  left: round6(left),
  top: round6(top),
  width: round6(width),
  height: round6(height),
  background: `url(${url}) 0px 0px no-repeat`,
  backgroundSize: '100% 100%',
  backgroundRepeat: 'no-repeat',
  zIndex: -1,
  pointerEvents: 'none',
  boxSizing: 'border-box',
  ...(filter ? { filter } : {}),
});

export const applyAdjustedMap = (
  raw: SourceNode,
  rendered: ConvertedNode,
  decorations: readonly ConvertedNode[],
  index: VectorFactIndex<'adjustedMap'> | null | undefined
): void => {
  if (!raw || !rendered || rendered.type !== 'block' || rendered.convertedFrom) return;
  const evidence = readVectorFact(index, 'adjustedMap', raw.layerId);
  if (!evidence) return;
  const fact = evidence;
  if (!dynamicNeutral(raw)) return;
  const row = readRowFrame(raw.rowDims);
  if (!row || !boxMatches(rendered.style, row)) return;
  if (!neutralPlacement(rendered.style, raw)) return;
  const parentStyle = rendered.style;
  const parentBackground = sourceBackgroundFits(parentStyle, fact.backdrop.realFrame);
  if (!parentBackground) return;
  if (!Array.isArray(raw.children)) return;
  const rawChildren = raw.children;
  if (!rawChildren.length || rendered.children.length !== decorations.length + rawChildren.length) return;
  const rawIndex = rawChildren.findIndex((child) => String(child.layerId) === String(fact.targetLayerId));
  if (rawIndex < 0 || rawChildren.filter((child) => String(child.layerId) === String(fact.targetLayerId)).length !== 1)
    return;
  const rawChild = rawChildren[rawIndex];
  if (!dynamicNeutral(rawChild)) return;
  const child = rendered.children[decorations.length + rawIndex];
  if (!child || child.type !== 'block' || child.convertedFrom) return;
  const childRow = readRowFrame(rawChild.rowDims);
  if (!childRow || !boxMatches(child.style, childRow)) return;
  if (!neutralPlacement(child.style, rawChild)) return;
  const childStyle = child.style;
  const childBackground = sourceBackgroundFits(childStyle, fact.target.realFrame);
  if (!childBackground) return;
  const childZ = childStyle.zIndex;
  if (typeof childZ !== 'number' || !finite(childZ) || childZ < 0) return;
  if (typeof parentStyle.zIndex !== 'number' || !finite(parentStyle.zIndex)) return;
  const filter = buildAdjustedMapFilter(fact.adjustments.brightness, fact.adjustments.hue, fact.target.strokeWidth);
  const parentLeft = fact.backdrop.realFrame.x - row.left;
  const parentTop = fact.backdrop.realFrame.y - row.top;
  const childLeft = fact.target.realFrame.x - childRow.left;
  const childTop = fact.target.realFrame.y - childRow.top;
  if (![parentLeft, parentTop, childLeft, childTop].every(finite)) return;
  const parentSource = { ...parentStyle };
  const childSource = { ...childStyle };
  delete parentStyle.background;
  delete parentStyle.backgroundSize;
  parentStyle.position = 'relative';
  rendered.convertedFrom = {
    sourceImage: parentBackground.url,
    sourceBackgroundSize: parentSource.backgroundSize,
    sourceStyle: parentSource,
  };
  rendered.children.push({
    treeKey: `${rendered.treeKey}/mapBackdrop`,
    id: '',
    type: 'block',
    className: 'source-map-backdrop_1',
    style: decorationStyle(
      parentLeft,
      parentTop,
      fact.backdrop.realFrame.width,
      fact.backdrop.realFrame.height,
      parentBackground.url
    ),
    children: [],
  });
  delete childStyle.background;
  delete childStyle.backgroundSize;
  childStyle.position = 'relative';
  child.convertedFrom = {
    sourceImage: childBackground.url,
    sourceBackgroundSize: childSource.backgroundSize,
    sourceStyle: childSource,
  };
  child.children.push({
    treeKey: `${child.treeKey}/mapAdjusted`,
    id: '',
    type: 'block',
    className: 'source-map-adjusted_1',
    style: decorationStyle(
      childLeft,
      childTop,
      fact.target.realFrame.width,
      fact.target.realFrame.height,
      childBackground.url,
      filter
    ),
    children: [],
  });
};
