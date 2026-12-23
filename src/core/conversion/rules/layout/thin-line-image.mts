import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import {
  colorCss,
  parseUnsignedCssPixels as css_pixels,
  isFiniteNumber as finite,
} from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
type LineIndex = VectorAliasIndex & VectorFactIndex<'thinLine'>;
interface ThinLineImageNode {
  type?: unknown;
  layerId?: unknown;
  rowDims?: Partial<Record<'left' | 'top' | 'width' | 'height', unknown>>;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  loopType?: unknown;
  condition?: unknown;
}
interface ThinLineImagePorts {
  urlKeys(value: string): readonly string[];
}
export interface ThinLineDecoration {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  pointerEvents: 'none';
  background: string;
}
export interface ThinLineImageResult {
  style: Style;
  decorations: ThinLineDecoration[];
}
const neutralValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', 'transparent', 'visible'];
const neutralLengths: readonly unknown[] = [undefined, 0, '0', '0px', 'none'];
const neutralBackgrounds: readonly unknown[] = [undefined, 'none', 'transparent', ''];
const close = (a: unknown, b: unknown, tolerance = 0.5) => finite(a) && finite(b) && Math.abs(a - b) <= tolerance;
const round = (value: number) => Math.round(value * 1e6) / 1e6;
const encodeSvg = (svg: string) =>
  encodeURIComponent(svg).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
const integerValue = (value: unknown): value is number => finite(value) && Math.abs(value - Math.round(value)) <= 1e-6;

export const createThinLineImageResolver = ({ urlKeys }: ThinLineImagePorts) => {
  return (
    node: ThinLineImageNode | null | undefined,
    index: LineIndex | null | undefined,
    src: unknown,
    style: Style | null | undefined
  ): ThinLineImageResult | null => {
    if (
      !node ||
      !index ||
      !style ||
      node.type !== 'lanhuimage' ||
      node.loopType ||
      node.condition ||
      Object.keys(node.styleObj || {}).length ||
      Object.keys(node.props?.styleObj || {}).length ||
      typeof src !== 'string' ||
      !src
    )
      return null;
    const fact = readVectorFact(index, 'thinLine', node.layerId);
    if (!fact || !fact.verified || JSON.stringify(urlKeys(src)) !== JSON.stringify(urlKeys(fact.image))) return null;
    const box = node.rowDims;
    if (
      !box ||
      !['left', 'top', 'width', 'height'].every((key) => finite(box[key as 'left' | 'top' | 'width' | 'height']))
    )
      return null;
    const left = box.left as number;
    const top = box.top as number;
    const width = box.width as number;
    const height = box.height as number;
    if (width <= 0 || height <= 0) return null;
    if (
      !close(css_pixels(style.width), width, 0.01) ||
      !close(css_pixels(style.height), height, 0.01) ||
      ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'].some(
        (key) => !neutralBackgrounds.includes(style[key])
      ) ||
      ['backgroundColor', 'border', 'boxShadow', 'borderRadius'].some(
        (key) => style[key] !== undefined && !neutralValues.includes(style[key])
      ) ||
      (style.objectFit !== undefined && style.objectFit !== 'fill') ||
      (style.objectPosition !== undefined && style.objectPosition !== '50% 50%') ||
      (style.opacity !== undefined && style.opacity !== 1 && style.opacity !== '1') ||
      ['transform', 'filter', 'backdropFilter', 'mask', 'maskImage', 'clipPath', 'clip', 'outline'].some(
        (key) => style[key] !== undefined && !['none', ''].includes(String(style[key]).trim())
      ) ||
      Object.keys(style).some(
        (key) =>
          /^(?:border(?:Top|Right|Bottom|Left|Width|Style|Color)|padding)/.test(key) &&
          !neutralLengths.includes(style[key])
      )
    )
      return null;
    const sourceFrame = fact.sourceFrame;
    const exported = fact.exportFrame;
    const dimensionsMatch = (frame: typeof sourceFrame) =>
      close(width, frame.width, 0.5) && close(height, frame.height, 0.5);
    const originMatches = (frame: typeof sourceFrame) =>
      Math.abs(left - frame.x) <= 1.5 && Math.abs(top - frame.y) <= 1.5;
    if (
      !(dimensionsMatch(sourceFrame) || dimensionsMatch(exported)) ||
      !(originMatches(sourceFrame) || originMatches(exported))
    )
      return null;
    const verified = fact.verified;
    if (verified.mode === 'uniform') {
      const uniform = verified.uniform;
      if (
        !uniform ||
        Math.abs(width - exported.width) > 0.01 ||
        Math.abs(height - exported.height) > 0.01 ||
        !originMatches(exported)
      )
        return null;
      const background = colorCss(uniform);
      if (!background) return null;
      return { style: { backgroundColor: background }, decorations: [] };
    }
    const paint = fact.paint;
    if (
      !paint ||
      paint.x < exported.x - 1e-6 ||
      paint.y < exported.y - 1e-6 ||
      paint.x + paint.width > exported.x + exported.width + 1e-6 ||
      paint.y + paint.height > exported.y + exported.height + 1e-6
    )
      return null;
    const color = colorCss(paint.color);
    if (!color) return null;
    const pattern = verified.mode === 'dashed' ? verified.pattern : undefined;
    if (verified.mode === 'dashed') {
      if (
        !pattern ||
        pattern.length !== 2 ||
        !pattern.every((value) => Number.isInteger(value) && value > 0) ||
        !fact.orientation
      )
        return null;
    } else if (verified.mode !== 'solid') return null;
    const relativeLeft = paint.x - left;
    const relativeTop = paint.y - top;
    if (
      verified.mode === 'solid' &&
      Math.abs(relativeLeft) <= 1e-6 &&
      Math.abs(relativeTop) <= 1e-6 &&
      Math.abs(paint.width - width) <= 1e-6 &&
      Math.abs(paint.height - height) <= 1e-6
    ) {
      return { style: { backgroundColor: color }, decorations: [] };
    }
    if (
      !Number.isInteger(left) ||
      !Number.isInteger(top) ||
      !['x', 'y', 'width', 'height'].every((key) => integerValue(exported[key as 'x' | 'y' | 'width' | 'height']))
    )
      return null;
    const svgBox = {
      x: Math.round(exported.x),
      y: Math.round(exported.y),
      width: Math.round(exported.width),
      height: Math.round(exported.height),
    };
    const paintX = round(paint.x - svgBox.x);
    const paintY = round(paint.y - svgBox.y);
    const paintWidth = round(paint.width);
    const paintHeight = round(paint.height);
    const shape =
      fact.kind === 'fill'
        ? `<rect x="${paintX}" y="${paintY}" width="${paintWidth}" height="${paintHeight}" fill="${color}"/>`
        : fact.orientation === 'horizontal'
          ? `<line x1="${paintX}" y1="${round(paintY + paintHeight / 2)}" x2="${round(paintX + paintWidth)}" y2="${round(paintY + paintHeight / 2)}" stroke="${color}" stroke-width="${paintHeight}"${pattern ? ` stroke-dasharray="${pattern[0]} ${pattern[1]}"` : ''}/>`
          : `<line x1="${round(paintX + paintWidth / 2)}" y1="${paintY}" x2="${round(paintX + paintWidth / 2)}" y2="${round(paintY + paintHeight)}" stroke="${color}" stroke-width="${paintWidth}"${pattern ? ` stroke-dasharray="${pattern[0]} ${pattern[1]}"` : ''}/>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgBox.width}" height="${svgBox.height}" viewBox="0 0 ${svgBox.width} ${svgBox.height}">${shape}</svg>`;
    return {
      style: {
        position: style.position === undefined || style.position === 'static' ? 'relative' : style.position,
      },
      decorations: [
        {
          position: 'absolute',
          left: svgBox.x - left,
          top: svgBox.y - top,
          width: svgBox.width,
          height: svgBox.height,
          pointerEvents: 'none',
          background: `url("data:image/svg+xml,${encodeSvg(svg)}") 0 0 / 100% 100% no-repeat`,
        },
      ],
    };
  };
};
