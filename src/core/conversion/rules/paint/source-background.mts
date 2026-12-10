import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import type { ExportNode } from './export-consumption.mts';

type BackgroundIndex = VectorFactIndex<'background'>;
const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const dimensions = ['width', 'height'] as const;

export const resolveSourceBackground = (
  node: ExportNode,
  index: BackgroundIndex | null | undefined,
  sourceSchema: ExportNode
) => {
  const entry = index?.[`background:${node.layerId}`];
  const style = node.props?.style || node.style || {};
  const pixels = (v: unknown) =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^[+-]?\d+(?:\.\d+)?(?:px)?$/.test(v)
        ? Number(v.replace(/px$/, ''))
        : NaN;
  const close = (a: unknown, b: unknown) => finite(a) && finite(b) && Math.abs(a - b) < 1e-6;
  if (
    !entry ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    !rowKeys.every((key, i) => close(node.rowDims?.[key], entry.frame[frameKeys[i]])) ||
    [
      'transform',
      'filter',
      'backdropFilter',
      'mask',
      'maskImage',
      'clipPath',
      'mixBlendMode',
      'backgroundBlendMode',
      'backgroundClip',
      'backgroundOrigin',
    ].some((key) => style[key] !== undefined)
  )
    return null;
  let represented = false;
  const visit = (n: ExportNode): void => {
    if (n !== node && (entry.kind === 'bitmap' ? n.layerId === entry.bitmapId : entry.layerIds.includes(n.layerId)))
      represented = true;
    (n.children || []).forEach(visit);
  };
  visit(sourceSchema);
  if (represented) return null;
  if (entry.kind === 'bitmap') {
    if (
      !dimensions.every((key) => close(pixels(style[key]), entry.frame[key])) ||
      ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'].some(
        (key) => style[key] !== undefined
      )
    )
      return null;
    return {
      style: {
        backgroundImage: `url("${entry.image}")`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${entry.paint.width}px ${entry.paint.height}px`,
        backgroundPosition: `${entry.paint.left - entry.frame.x}px ${entry.paint.top - entry.frame.y}px`,
      },
      sourceImage: entry.image,
    };
  }
  const match: RegExpExecArray | null = Reflect.apply(
    RegExp.prototype.exec,
    /^url\(\s*(['"]?)(.*?)\1\s*\)\s+100%\s+no-repeat$/,
    [style.background || '']
  );
  if (
    !match ||
    style.background !== node.style?.background ||
    style.backgroundSize !== '100% 100%' ||
    ['backgroundColor', 'backgroundImage', 'backgroundPosition', 'backgroundRepeat'].some(
      (key) => style[key] !== undefined
    ) ||
    !dimensions.every(
      (key) =>
        close(pixels(node.style?.[key]), entry.frame[key]) &&
        (style[key] === undefined || close(pixels(style[key]), entry.frame[key]))
    )
  )
    return null;
  return { image: entry.image, frame: entry.frame, exportLayerId: entry.exportLayerId, sourceImage: match[2] };
};
