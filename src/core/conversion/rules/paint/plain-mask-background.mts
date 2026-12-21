import type { compileRoundedShape } from '../../../source/rounded-shape.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';
import type { ExportNode } from './export-consumption.mts';
import { solidSliceCoversBox as solid_slice_covers_box } from './slice-coverage.mts';

type Style = Record<string, unknown>;
type ShapeEvidence = NonNullable<ReturnType<typeof compileRoundedShape>>;
type UrlKeys = (value: string) => readonly string[];
const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const dimensions = ['width', 'height'] as const;
const neutralBorderValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', ''];
const rejectedPaintKeys = [
  'transform',
  'filter',
  'backdropFilter',
  'mask',
  'maskImage',
  'clipPath',
  'outline',
  'outlineOffset',
  'border',
  'borderImage',
  'boxShadow',
  'backgroundBlendMode',
  'backgroundClip',
  'backgroundOrigin',
  'mixBlendMode',
  'isolation',
] as const;
const close = (value: unknown, expected: number) =>
  finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;

// A plain clipping-mask plate carries only a solid fill and one uniform radius.
// Paint its CSS box from the proven shape instead of stretching the mask bitmap.
// The node's own layer must be the mask, the background URL must be that mask's
// export, and the mask must cover the full node box.
export const resolvePlainMaskBackground = (
  node: ExportNode | null | undefined,
  entry: ShapeEvidence | null | undefined,
  style: Style | null | undefined,
  urlKeys: UrlKeys
): Style | null => {
  if (
    !node ||
    !entry ||
    !style ||
    'kind' in entry ||
    ('boxShadow' in entry && entry.boxShadow) ||
    // The mask plate carries one uniform radius; per-corner evidence keeps the bitmap.
    'radii' in entry ||
    entry.circle ||
    entry.radius <= 0 ||
    entry.color !== 'rgba(255,255,255,1)' ||
    entry.layer.hasClippingMask !== true ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return null;
  const keys = ['background', 'backgroundImage'].filter(
    (key) => typeof style[key] === 'string' && /url\(/i.test(style[key] as string)
  );
  if (keys.length !== 1 || style.backgroundColor !== undefined) return null;
  const match: RegExpExecArray | null = Reflect.apply(RegExp.prototype.exec, /url\(\s*(['"]?)(.*?)\1\s*\)/, [
    style[keys[0]],
  ]);
  const url = match?.[2];
  const layerUrl = entry.layer.ddsImage?.imageUrl;
  if (
    !url ||
    typeof layerUrl !== 'string' ||
    JSON.stringify(urlKeys(url)) !== JSON.stringify(urlKeys(layerUrl)) ||
    rejectedPaintKeys.some((key) => style[key] !== undefined && !['none', ''].includes(String(style[key]).trim())) ||
    Object.keys(style).some(
      (key) =>
        /^border/.test(key) && !['border', 'borderRadius'].includes(key) && !neutralBorderValues.includes(style[key])
    )
  )
    return null;
  const frame = entry.layer.layerOriginFrame;
  const box = node.rowDims;
  if (
    !box ||
    !rowKeys.every(
      (key, i) =>
        finite(box[key]) && finite(frame[frameKeys[i]]) && Math.abs((box[key] as number) - frame[frameKeys[i]]) <= 0.5
    ) ||
    dimensions.some((key) => style[key] !== undefined && !close(style[key], frame[key])) ||
    !solid_slice_covers_box(entry.layer, style)
  )
    return null;
  const declaredRadii = String(style.borderRadius ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (
    declaredRadii.length > 4 ||
    (declaredRadii.length > 0 && !declaredRadii.every((value) => close(value, entry.radius)))
  )
    return null;
  const autoSized =
    style.width === undefined || style.width === 'auto' || style.height === undefined || style.height === 'auto';
  return {
    backgroundColor: entry.color,
    borderRadius: `${entry.radius}px`,
    overflow: 'hidden',
    // Clipping a flex item changes its automatic minimum size; auto-sized plates
    // previously kept their content height/width, so pin that shrink behavior.
    ...(autoSized ? { flexShrink: 0 } : {}),
  };
};
