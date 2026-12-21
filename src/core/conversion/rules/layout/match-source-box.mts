import type { SourceBoxEvidence } from '../../../source/box-evidence.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite, isOpaqueSolidColor } from '../../../style/css-values.mts';

type BoxEvidence = SourceBoxEvidence;
interface SourceBoxNode {
  layerId?: unknown;
  type?: unknown;
  style: Record<string, unknown>;
  bounds?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
  children?: { bounds?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown } }[];
}
type BoxIndex = VectorFactIndex<'box'>;
type Style = Record<string, unknown>;
const dimensions = ['width', 'height'] as const;
const hasOutside = (box: BoxEvidence): box is BoxEvidence & { outside: NonNullable<BoxEvidence['outside']> } =>
  Boolean(box.outside);

// A mask that clips nothing visible must not add corner clipping to an unrelated
// plate. Only the new covering-image fallback uses this proof; an already declared
// radius keeps the original clip gate.
const parseUniformRadius = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value === 'number') return finite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string' || /[%/]/.test(value)) return null;
  const tokens = value.trim().split(/\s+/);
  if (!tokens.length || tokens.length > 4) return null;
  const values: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)(?:px)?$/.exec(token);
    if (!match) return null;
    const radius = Number(match[1]);
    if (!finite(radius) || radius < 0) return null;
    values.push(radius);
  }
  return values.every((radius) => Math.abs(radius - values[0]) <= 1e-6) ? values[0] : null;
};
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const noClipping = (style: Style) =>
  [style.overflow, style.overflowX, style.overflowY].every(
    (value) => value === undefined || value === null || value === '' || value === 'visible'
  );
const noShadow = (style: Style) =>
  style.boxShadow === undefined || style.boxShadow === null || style.boxShadow === '' || style.boxShadow === 'none';
const hasNeutralBackground = (style: Style) => {
  const color = style.backgroundColor;
  const transparentColor =
    color === undefined ||
    color === null ||
    color === '' ||
    color === 'transparent' ||
    /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)$/.test(String(color).trim());
  return (
    transparentColor &&
    [style.background, style.backgroundImage].every(
      (value) => value === undefined || value === null || value === '' || value === 'none'
    )
  );
};
const hasCenteredBackground = (style: Style, centered: NonNullable<BoxEvidence['centered']>) =>
  centered.transparent === true ? hasNeutralBackground(style) : isOpaqueSolidColor(style.backgroundColor);

const provesOverflow = (node: SourceBoxNode, bounds: NonNullable<SourceBoxNode['bounds']>) => {
  if (![bounds.left, bounds.top, bounds.width, bounds.height].every(finite)) return false;
  const left = bounds.left as number,
    top = bounds.top as number,
    right = left + (bounds.width as number),
    bottom = top + (bounds.height as number);
  return (node.children || []).some((child) => {
    const box = child.bounds;
    if (!box || ![box.left, box.top, box.width, box.height].every(finite)) return false;
    return (
      (box.left as number) < left - 0.5 ||
      (box.top as number) < top - 0.5 ||
      (box.left as number) + (box.width as number) > right + 0.5 ||
      (box.top as number) + (box.height as number) > bottom + 0.5
    );
  });
};

export const resolveSourceBox = (node: SourceBoxNode, index: BoxIndex | null | undefined) => {
  const box = node.layerId ? index?.[`box:${node.layerId}`] : null;
  const style = node.style;
  const bounds = node.bounds;
  const borderKeys = Object.keys(style).filter(
    (key) => /^border(?:Top|Right|Bottom|Left|Width|Style|Color)/.test(key) && !key.endsWith('Radius')
  );
  if (
    !box ||
    !bounds ||
    node.type !== 'block' ||
    style.boxSizing !== 'border-box' ||
    (style.transform && style.transform !== 'none') ||
    (style.filter && style.filter !== 'none') ||
    (style.opacity !== undefined && Number(style.opacity) !== 1) ||
    (borderKeys.length > 0 && !(box.centered && borderKeys.length === 1 && borderKeys[0] === 'border')) ||
    dimensions.some((key) => style[key] !== undefined && !/^(?:\d+(?:\.\d+)?)(?:px)?$/.test(String(style[key])))
  )
    return null;
  const close = (a: unknown, b: unknown) => finite(a) && finite(b) && Math.abs(a - b) < 1e-6;
  if (
    dimensions.some(
      (key) => style[key] !== undefined && !close(Number(String(style[key]).replace(/px$/, '')), bounds[key])
    )
  )
    return null;
  const same =
    close(bounds.left, box.frame.x) &&
    close(bounds.top, box.frame.y) &&
    close(bounds.width, box.frame.width) &&
    close(bounds.height, box.frame.height);
  const width = box.outside?.width;
  // Some generated frames include an outside stroke and negative margins to
  // cancel it. Remove only that proven compensation when the stroke leaves flow.
  const expanded =
    width &&
    close(bounds.left, Math.round(box.frame.x) - width) &&
    close(bounds.top, Math.round(box.frame.y) - width) &&
    close(bounds.width, Math.round(box.frame.width) + width * 2) &&
    close(bounds.height, Math.round(box.frame.height) + width * 2);
  const result: {
    outline?: unknown;
    expandedBorder?: number;
    clip?: true;
    radius?: number;
    centeredBorder?: string;
    centeredOuterShadow?: string;
    centeredDecoration?: Record<string, unknown>;
  } = {};
  const border: RegExpExecArray | null = Reflect.apply(
    RegExp.prototype.exec,
    /^(\d+(?:\.\d+)?)px\s+solid\s+rgba\(([^)]+)\)$/,
    [style.border || '']
  );
  if (
    same &&
    box.centered &&
    border &&
    hasCenteredBackground(style, box.centered) &&
    close(Number(border[1]), box.centered.width)
  ) {
    const tokens = border[2].split(',').map((v) => Number(v.trim()));
    if (
      tokens.length === 4 &&
      tokens.every((v) => Number.isFinite(v)) &&
      tokens.every((v, i) => close(v, box.centered?.color[i]))
    ) {
      const width = box.centered.width;
      const radius = parseUniformRadius(style.borderRadius);
      const bounds = node.bounds;
      if (
        box.centered.imageSize === true &&
        noClipping(style) &&
        noShadow(style) &&
        !box.clip &&
        radius !== null &&
        bounds &&
        finite(bounds.width) &&
        finite(bounds.height) &&
        bounds.width > 0 &&
        bounds.height > 0
      ) {
        const boxWidth = round6(bounds.width);
        const boxHeight = round6(bounds.height);
        const outerWidth = round6(boxWidth + 2 * width);
        const outerHeight = round6(boxHeight + 2 * width);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outerWidth}" height="${outerHeight}" viewBox="0 0 ${outerWidth} ${outerHeight}"><rect x="${width}" y="${width}" width="${boxWidth}" height="${boxHeight}"${radius > 0 ? ` rx="${round6(radius)}"` : ''} fill="none" stroke="rgb(${tokens[0]},${tokens[1]},${tokens[2]})" stroke-width="${width}"/></svg>`;
        result.centeredBorder = `${width}px solid transparent`;
        result.centeredDecoration = {
          position: 'absolute',
          left: -2 * width,
          top: -2 * width,
          width: outerWidth,
          height: outerHeight,
          background: `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg).replace(/\(/g, '%28').replace(/\)/g, '%29')}") 0 0 / 100% 100% no-repeat`,
          backgroundSize: '100% 100%',
          pointerEvents: 'none',
          zIndex: -1,
          boxSizing: 'border-box',
        };
      } else {
        result.centeredBorder = `1px solid rgba(${tokens[0]}, ${tokens[1]}, ${tokens[2]}, 0.5)`;
        result.centeredOuterShadow = `0 0 0 1px rgba(${tokens[0]}, ${tokens[1]}, ${tokens[2]}, 0.5)`;
      }
    }
  }
  if (
    (same || expanded) &&
    hasOutside(box) &&
    style.outline === undefined &&
    style.outlineOffset === undefined &&
    border &&
    close(Number(border[1]), width)
  ) {
    const tokens = border[2].split(',').map((v) => v.trim());
    const color = tokens.map(Number);
    if (
      tokens.every((v) => /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)) &&
      color.length === 4 &&
      color.every((v, i) => close(v, box.outside.color[i]))
    ) {
      result.outline = style.border;
      if (expanded) result.expandedBorder = width;
    }
  }
  if (
    same &&
    box.clip &&
    style.overflow === undefined &&
    style.overflowX === undefined &&
    style.overflowY === undefined &&
    style.clipPath === undefined &&
    style.maskImage === undefined &&
    style.clip === undefined &&
    Object.keys(style).every((key) => !/^border(?:Top|Bottom)(?:Left|Right)Radius$/.test(key))
  ) {
    const radii = String(style.borderRadius ?? '').split(/\s+/);
    if (
      radii.length >= 1 &&
      radii.length <= 4 &&
      radii.every((r) => /^\d+(?:\.\d+)?(?:px)?$/.test(r) && close(Number(r.replace(/px$/, '')), box.clip))
    )
      result.clip = true;
    else if (
      // A mask plate that is already the node's covering export keeps its rounding
      // in the image; restore the same radius so the clip shape stays rounded.
      style.borderRadius === undefined &&
      style.backgroundSize === '100% 100%' &&
      provesOverflow(node, bounds) &&
      ['background', 'backgroundImage'].some(
        (key) => typeof style[key] === 'string' && /^url\(/i.test((style[key] as string).trim())
      )
    ) {
      result.clip = true;
      result.radius = box.clip;
    }
  }
  return Object.keys(result).length ? result : null;
};
