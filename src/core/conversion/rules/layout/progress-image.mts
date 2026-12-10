import type { VectorAliasIndex, VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
export interface ProgressDecoration {
  position: 'absolute';
  left: 0;
  top: 0;
  width: number;
  height: number;
  backgroundColor: string;
  borderRadius: string;
  pointerEvents: 'none';
}
interface ProgressImageNode {
  type?: unknown;
  layerId?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  loopType?: unknown;
  condition?: unknown;
}
interface ProgressImagePorts {
  urlKeys(value: string): readonly string[];
  findLayer(index: ShapeIndex, url: string): unknown;
}
const dimensions = ['width', 'height'] as const;
const neutralValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', 'transparent', 'visible'];
const neutralLengths: readonly unknown[] = [undefined, 0, '0', '0px', 'none'];
const close = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;

// A progress group is a complete two-shape vector export. Its CSS form keeps the
// opaque track as the container background and places the opaque fill as one
// absolute child, so the fill's rounded cap and fractional width stay intact.
export const createProgressImageResolver = ({ urlKeys, findLayer }: ProgressImagePorts) => {
  const resolveProgressImage = (
    node: ProgressImageNode | null | undefined,
    index: ShapeIndex | null | undefined,
    src: unknown,
    style: Style | null | undefined
  ): { style: Style; decoration: ProgressDecoration } | null => {
    if (!node || !index || !style || node.type !== 'lanhuimage' || node.loopType || node.condition) return null;
    if (
      Object.keys(node.styleObj || {}).length ||
      Object.keys(node.props?.styleObj || {}).length ||
      typeof src !== 'string' ||
      !src
    )
      return null;
    const group = findLayer(index, src) as { id?: unknown } | null | undefined;
    const entry = readVectorFact(index, 'shape', group?.id) ?? null;
    if (!entry || !('kind' in entry) || entry.kind !== 'progress') return null;
    const layerUrl = entry.layer.ddsImage?.imageUrl;
    if (
      typeof layerUrl !== 'string' ||
      JSON.stringify(urlKeys(src)) !== JSON.stringify(urlKeys(layerUrl)) ||
      ['background', 'backgroundImage', 'backgroundColor', 'border', 'boxShadow', 'borderRadius'].some(
        (key) => style[key] !== undefined && !neutralValues.includes(style[key])
      ) ||
      (style.objectFit !== undefined && style.objectFit !== 'fill') ||
      (style.objectPosition !== undefined && style.objectPosition !== '50% 50%') ||
      ['transform', 'filter', 'backdropFilter', 'mask', 'maskImage', 'clipPath', 'clip', 'outline'].some(
        (key) => style[key] !== undefined && !['none', ''].includes(String(style[key]).trim())
      ) ||
      Object.keys(style).some(
        (key) =>
          /^(?:border(?:Top|Right|Bottom|Left|Width|Style|Color)|padding)/.test(key) &&
          !neutralLengths.includes(style[key])
      ) ||
      dimensions.some((key) => !close(style[key], entry[key]))
    )
      return null;
    const radius = `${entry.radius}px`;
    return {
      style: {
        position: style.position === undefined || style.position === 'static' ? 'relative' : style.position,
        backgroundColor: entry.trackColor,
        borderRadius: radius,
        overflow: 'hidden',
      },
      decoration: {
        position: 'absolute',
        left: 0,
        top: 0,
        width: entry.fillWidth,
        height: entry.height,
        backgroundColor: entry.fillColor,
        borderRadius: radius,
        pointerEvents: 'none',
      },
    };
  };
  return resolveProgressImage;
};
