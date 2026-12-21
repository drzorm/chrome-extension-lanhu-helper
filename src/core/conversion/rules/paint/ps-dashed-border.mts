import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import type { ConvertedNode } from '../../converted-node.mts';

const pixels = (value: unknown) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())
      ? Number(value.trim().replace(/px$/, ''))
      : Number.NaN;
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const encodeSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
const dashedBorder = /^(\d+(?:\.\d+)?)px\s+dashed\s+(rgba?\(([^)]*)\))$/i;
const parseColor = (channels: string): { rgb: [number, number, number]; alpha: number } | null => {
  const parts = channels.split(',').map((part) => part.trim());
  const numeric = parts.every((part) => /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(part));
  if (!numeric || (parts.length !== 3 && parts.length !== 4)) return null;
  const values = parts.map(Number);
  if (!values.every(finite)) return null;
  if (!values.slice(0, 3).every((value) => value >= 0 && value <= 255)) return null;
  const alpha = values.length === 4 ? values[3] : 1;
  if (alpha < 0 || alpha > 1) return null;
  return { rgb: [Math.round(values[0]), Math.round(values[1]), Math.round(values[2])], alpha };
};
const conflictKeys = new Set([
  'background',
  'backgroundColor',
  'backgroundImage',
  'boxShadow',
  'outline',
  'transform',
  'filter',
  'backdropFilter',
  'clipPath',
  'mask',
  'mixBlendMode',
]);
const zeroRadius = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === 0 ||
  value === '0' ||
  ['0px', '0px 0px', '0px 0px 0px', '0px 0px 0px 0px'].includes(String(value).trim());

// PS inside dashed rectangle strokes cannot be reproduced by CSS `border:
// dashed`: the browser picks its own dash lengths and phase, and the schema
// border already dropped the source blendOptions fillOpacity. Draw the exact
// source dash array as a clipped inside SVG stroke in the border box while a
// transparent border preserves the original box model.
export const applyPsDashedBorder = (
  node: SourceNode,
  rendered: ConvertedNode,
  index: VectorFactIndex<'dashedBorder'> | null | undefined
): void => {
  if (rendered.type !== 'block' || rendered.convertedFrom) return;
  const entry = readVectorFact(index, 'dashedBorder', node.layerId);
  if (!entry) return;
  if (
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return;
  const style = rendered.style;
  if (style.boxSizing !== 'border-box') return;
  if (style.opacity !== undefined && style.opacity !== 1 && style.opacity !== '1') return;
  if (Object.keys(style).some((key) => conflictKeys.has(key))) return;
  if (Object.keys(style).some((key) => /^border(?:Top|Right|Bottom|Left|Width|Style|Color)/.test(key))) return;
  if (!zeroRadius(style.borderRadius)) return;
  if (typeof style.border !== 'string') return;
  const match = dashedBorder.exec(style.border.trim());
  if (!match) return;
  if (Math.abs(Number(match[1]) - entry.lineWidth) > 1e-6) return;
  const parsed = parseColor(match[3]);
  if (!parsed) return;
  if (parsed.rgb[0] !== entry.color[0] || parsed.rgb[1] !== entry.color[1] || parsed.rgb[2] !== entry.color[2]) return;
  const width = pixels(style.width);
  const height = pixels(style.height);
  if (!finite(width) || !finite(height)) return;
  if (Math.abs(width - entry.frame.width) > 0.5 || Math.abs(height - entry.frame.height) > 0.5) return;
  if (!finite(entry.lineWidth) || entry.lineWidth <= 0) return;
  if (!Array.isArray(entry.dash) || entry.dash.length < 2 || entry.dash.length % 2 !== 0) return;
  if (!entry.dash.every((value) => finite(value) && value > 0)) return;
  if (!Array.isArray(entry.color) || !entry.color.every((value) => finite(value) && value >= 0 && value <= 255)) return;
  if (!finite(entry.alpha) || entry.alpha <= 0 || entry.alpha > 1) return;
  const boxWidth = round6(entry.frame.width);
  const boxHeight = round6(entry.frame.height);
  if (!(boxWidth > 0) || !(boxHeight > 0)) return;
  const strokeWidth = round6(entry.lineWidth * 2);
  const borderWidth = round6(entry.lineWidth);
  // CSS clamps a border-box box to at least top+bottom border width. For a
  // 2px-high dashed line with a 2px inside stroke, keeping the transparent
  // placeholder would inflate the used height to 4px and shrink flex siblings.
  // The SVG already covers the full border-box and clips its own stroke, so
  // use a zero-width transparent placeholder when the requested border cannot
  // fit inside both box axes.
  const borderFits = boxWidth + 1e-9 >= strokeWidth && boxHeight + 1e-9 >= strokeWidth;
  const dash = entry.dash.map((value) => round6(value * entry.lineWidth)).join(' ');
  const [r, g, b] = entry.color.map((value) => Math.round(value));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${boxWidth}" height="${boxHeight}" viewBox="0 0 ${boxWidth} ${boxHeight}"><path d="M${boxWidth} ${boxHeight} H0 V0 H${boxWidth} Z" fill="none" stroke="rgb(${r},${g},${b})" stroke-opacity="${round6(entry.alpha)}" stroke-width="${strokeWidth}" stroke-dasharray="${dash}"/></svg>`;
  style.border = borderFits ? `${borderWidth}px solid transparent` : '0px solid transparent';
  style.backgroundImage = `url("data:image/svg+xml,${encodeSvg(svg)}")`;
  style.backgroundSize = '100% 100%';
  style.backgroundRepeat = 'no-repeat';
  style.backgroundOrigin = 'border-box';
  style.backgroundClip = 'border-box';
};
