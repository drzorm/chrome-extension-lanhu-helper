import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { parseUnsignedCssPixels as css_pixels, isFiniteNumber as finite } from '../../../style/css-values.mts';
import type { ExportNode } from './export-consumption.mts';
import { resolvePlainMaskBackground } from './plain-mask-background.mts';
import { solidSliceCoversBox as solid_slice_covers_box } from './slice-coverage.mts';

type Style = Record<string, unknown>;
type ProofIndex = VectorFactIndex<'shape'> & VectorFactIndex<'unpainted'>;
interface SliceProofPorts {
  urlKeys(value: string): readonly string[];
  resolveVectorStyles(value: string, index: Record<string, unknown>, style: Style): Style | null;
}
const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const dimensions = ['width', 'height'] as const;
const neutralBorderValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', ''];

export const createUnpaintedBackgroundResolver = ({ urlKeys: url_keys, resolveVectorStyles }: SliceProofPorts) => {
  // DDS can emit a merged background for a node whose own source layer paints nothing.
  // That merge URL is not a layer export, so prove the node box, the static style and
  // the paint-free mask through the existing rectangle/mask gate.
  const resolveUnpaintedBackground = (
    node: ExportNode,
    index: ProofIndex | null | undefined,
    sourceSchema: ExportNode | null | undefined
  ) => {
    const entry = index?.[`unpainted:${node.layerId}`];
    const style = node.props?.style || node.style || {};
    const close = (a: unknown, b: unknown) => finite(a) && finite(b) && Math.abs(a - b) <= 1e-6;
    if (
      !entry ||
      !sourceSchema ||
      node.type !== 'lanhublock' ||
      node.loopType ||
      node.condition ||
      Object.keys(node.styleObj || {}).length ||
      Object.keys(node.props?.styleObj || {}).length ||
      !rowKeys.every((key, i) => close(node.rowDims?.[key], entry.frame[frameKeys[i]])) ||
      !dimensions.every(
        (key) =>
          close(css_pixels(node.style?.[key]), entry.frame[key]) &&
          (style[key] === undefined || close(css_pixels(style[key]), entry.frame[key]))
      )
    )
      return null;
    const keys = ['background', 'backgroundImage'].filter(
      (key) => typeof style[key] === 'string' && style[key].includes('url(')
    );
    if (
      keys.length !== 1 ||
      style.backgroundColor !== undefined ||
      [
        'transform',
        'filter',
        'backdropFilter',
        'mask',
        'maskImage',
        'clipPath',
        'mixBlendMode',
        'isolation',
        'boxShadow',
        'border',
        'opacity',
      ].some((key) => style[key] !== undefined)
    )
      return null;
    const match: RegExpExecArray | null = Reflect.apply(RegExp.prototype.exec, /url\(\s*(['"]?)(.*?)\1\s*\)/, [
      style[keys[0]],
    ]);
    const url = match?.[2];
    // Another source layer proves this URL; that path stays authoritative.
    if (!url || url_keys(url).some((key) => Object.hasOwn(index, key))) return null;
    const paint = resolveVectorStyles(
      `url("${url}")`,
      { ...index, ...Object.fromEntries(url_keys(url).map((key) => [key, entry.layer])) },
      style
    );
    if (!paint || Object.keys(paint).length) return null;
    return { sourceImage: url };
  };
  return resolveUnpaintedBackground;
};

export const createShapeSlicePaintResolver = ({ urlKeys: url_keys }: Pick<SliceProofPorts, 'urlKeys'>) => {
  // DDS can merge a node background into a slice that no source layer declares while the
  // node still points at the shape that produced it. Repaint that shape as CSS only when
  // the node box, the slice size and the proven coverage all agree with the source box.
  const resolveShapeSlicePaint = (
    node: ExportNode,
    index: ProofIndex | null | undefined,
    style: Style | null | undefined
  ) => {
    const entry = node?.layerId === undefined ? null : index?.[`shape:${node.layerId}`];
    const close = (value: unknown, expected: number) =>
      finite(css_pixels(value)) && Math.abs(css_pixels(value) - expected) <= 0.5;
    if (!entry || !index || !style) return null;
    if ('kind' in entry) return null;
    if ('boxShadow' in entry && entry.boxShadow) return null;
    // A merged slice is proven against one uniform radius; per-corner evidence keeps the bitmap.
    if ('radii' in entry) return null;
    if (entry.layer.hasClippingMask) return resolvePlainMaskBackground(node, entry, style, url_keys);
    // Zero-radius rectangles are divider-line evidence, not merged rounded slices.
    if (!entry.circle && entry.radius === 0) return null;
    if (
      node.type !== 'lanhublock' ||
      node.loopType ||
      node.condition ||
      Object.keys(node.styleObj || {}).length ||
      Object.keys(node.props?.styleObj || {}).length
    )
      return null;
    const keys = ['background', 'backgroundImage'].filter(
      (key) => typeof style[key] === 'string' && style[key].includes('url(')
    );
    if (keys.length !== 1 || style.backgroundColor !== undefined) return null;
    const match: RegExpExecArray | null = Reflect.apply(RegExp.prototype.exec, /url\(\s*(['"]?)(.*?)\1\s*\)/, [
      style[keys[0]],
    ]);
    const url = match?.[2];
    // A URL that any source layer declares already belongs to the slice rules above (solid,
    // ellipse, rectangle, complete export), including their documented refusals; this rule
    // only covers merged exports whose slice no layer declares.
    if (!url || url_keys(url).some((key) => Object.hasOwn(index, key))) return null;
    if (
      [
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
        'borderTopLeftRadius',
        'borderTopRightRadius',
        'borderBottomRightRadius',
        'borderBottomLeftRadius',
      ].some((key) => style[key] !== undefined && !['none', ''].includes(String(style[key]).trim())) ||
      Object.keys(style).some(
        (key) =>
          /^border(?:Top|Right|Bottom|Left|Width|Style|Color)/.test(key) && !neutralBorderValues.includes(style[key])
      )
    )
      return null;
    const frame = entry.layer.layerOriginFrame;
    const box = node.rowDims;
    if (!box || rowKeys.some((key, i) => !finite(box[key]) || Math.abs(box[key] - frame[frameKeys[i]]) > 0.5))
      return null;
    if (dimensions.some((key) => style[key] !== undefined && !close(style[key], frame[key]))) return null;
    if (!solid_slice_covers_box(entry.layer, style)) return null;
    if (style.borderRadius !== undefined && style.borderRadius !== '') {
      const declaredRadii = String(style.borderRadius).trim().split(/\s+/);
      const expect = entry.circle ? frame.width / 2 : entry.radius;
      if (
        !declaredRadii.length ||
        declaredRadii.length > 4 ||
        !declaredRadii.every((value) => (entry.circle && value === '50%') || close(value, expect))
      )
        return null;
    }
    return { backgroundColor: entry.color, borderRadius: entry.circle ? '50%' : `${entry.radius}px` };
  };

  return resolveShapeSlicePaint;
};
