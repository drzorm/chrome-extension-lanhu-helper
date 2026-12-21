import { isRectangle } from '../../../source/rectangle.mts';
import type { VectorAliasIndex } from '../../../source/vector-index.mts';
import { readVectorAlias } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface Frame {
  x?: unknown;
  y?: unknown;
  width?: unknown;
  height?: unknown;
}
interface RowBox {
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
}
interface PaintSource {
  type?: unknown;
  fillType?: unknown;
  isEnabled?: unknown;
  position?: unknown;
  thickness?: unknown;
  opacity?: unknown;
  gradient?: {
    type?: unknown;
    gradientType?: unknown;
    from?: { x?: unknown; y?: unknown };
    to?: { x?: unknown; y?: unknown };
    colorStops?: unknown;
  };
}
interface SourceLayer {
  id?: unknown;
  type?: unknown;
  isClosed?: unknown;
  booleanOperation?: unknown;
  isVisible?: unknown;
  exportable?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  rotation?: unknown;
  blendMode?: unknown;
  opacity?: unknown;
  blur?: { isEnabled?: unknown };
  shadow?: { isEnabled?: unknown }[];
  layers?: unknown;
  fills?: PaintSource[];
  borders?: PaintSource[];
  points?: unknown;
  layerOriginFrame?: Frame;
  ddsOriginFrame?: Frame;
  ddsImage?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  image?: {
    imageUrl?: unknown;
    isNew?: unknown;
    size?: { width?: unknown; height?: unknown };
  };
  borderOptions?: { dashPattern?: unknown[] };
}
interface Node {
  type?: unknown;
  layerId?: unknown;
  loopType?: unknown;
  loop?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  rowDims?: RowBox;
  children?: unknown;
}
interface ChildNode {
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
  style?: Style;
  children?: unknown;
}

export interface ExpandedExportBackgroundDecoration {
  position: 'absolute';
  left: number;
  top: number;
  width: number;
  height: number;
  zIndex: -1;
  pointerEvents: 'none';
  background: string;
  backgroundSize: '100% 100%';
  boxSizing: 'border-box';
}

const neutral = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);
const neutralValue = (value: unknown) => neutral.has(value) || ['none', ''].includes(String(value ?? '').trim());
const positioned: readonly unknown[] = ['relative', 'absolute', 'fixed', 'sticky'];
const outerPositions: readonly unknown[] = ['outside', '外边框', '外部'];
const conflictKeys = [
  'backgroundColor',
  'border',
  'borderTop',
  'borderRight',
  'borderBottom',
  'borderLeft',
  'borderWidth',
  'borderStyle',
  'borderColor',
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomRightRadius',
  'borderBottomLeftRadius',
  'boxShadow',
  'outline',
  'outlineOffset',
  'transform',
  'transformOrigin',
  'filter',
  'backdropFilter',
  'mask',
  'maskImage',
  'clipPath',
  'clip',
  'opacity',
  'mixBlendMode',
  'isolation',
  'overflow',
  'overflowX',
  'overflowY',
  'backgroundClip',
  'backgroundOrigin',
  'backgroundAttachment',
  'backgroundBlendMode',
] as const;
const paddingKeys = ['padding', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const;

const close = (left: unknown, right: unknown, tolerance = 0.5) =>
  finite(left) && finite(right) && Math.abs(left - right) <= tolerance;
const px = (value: unknown) => {
  if (finite(value)) return value;
  if (typeof value !== 'string') return null;
  const match = /^(-?\d+(?:\.\d+)?)px$/.exec(value.trim());
  return match ? Number(match[1]) : null;
};
const urlOf = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const matches = [...value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/g)];
  return matches.length === 1 ? matches[0][2] : null;
};
const parseBackground = (style: Style, key: string) => {
  const sizeValue = style.backgroundSize;
  const size = typeof sizeValue === 'string' ? /^(\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px$/.exec(sizeValue.trim()) : null;
  if (!size) return null;
  const width = Number(size[1]);
  const height = Number(size[2]);
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return null;
  if (key === 'backgroundImage') {
    const image = String(style.backgroundImage ?? '').trim();
    const match = /^url\(\s*(['"]?)(.*?)\1\s*\)$/.exec(image);
    if (!match || style.background !== undefined) return null;
    const position = String(style.backgroundPosition ?? '').trim();
    const positionMatch = /^(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px$/.exec(position);
    if (!positionMatch || String(style.backgroundRepeat ?? '').trim() !== 'no-repeat') return null;
    return {
      image: match[2],
      x: Number(positionMatch[1]),
      y: Number(positionMatch[2]),
      width,
      height,
      rawBackgroundSize: sizeValue,
    };
  }
  const value = String(style.background ?? '').trim();
  const match = /^url\(\s*(['"]?)(.*?)\1\s*\)\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+no-repeat$/i.exec(value);
  if (!match || style.backgroundImage !== undefined) return null;
  if (!neutralValue(style.backgroundPosition) || !neutralValue(style.backgroundRepeat)) return null;
  return {
    image: match[2],
    x: Number(match[3]),
    y: Number(match[4]),
    width,
    height,
    rawBackgroundSize: sizeValue,
  };
};
const hasNegativeZIndex = (value: unknown): boolean => {
  if (value === undefined) return false;
  if (!Array.isArray(value)) return true;
  const stack = [...value];
  while (stack.length) {
    const raw = stack.pop();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return true;
    const child = raw as ChildNode;
    if (
      child.loopType ||
      child.condition ||
      Object.keys(child.styleObj || {}).length ||
      Object.keys(child.props?.styleObj || {}).length
    )
      return true;
    const zIndex = child.style?.zIndex;
    if (finite(zIndex) && zIndex < 0) return true;
    if (child.children !== undefined) {
      if (!Array.isArray(child.children)) return true;
      stack.push(...child.children);
    }
  }
  return false;
};
const validSource = (raw: SourceLayer | null | undefined) => {
  if (!raw || raw.type !== 'shape' || raw.isClosed !== true) return false;
  if (raw.booleanOperation !== undefined && raw.booleanOperation !== -1) return false;
  if (raw.isVisible === false || raw.exportable === true || raw.hasClippingMask === true || raw.shouldBreakMaskChain)
    return false;
  if (raw.isFlippedHorizontal || raw.isFlippedVertical) return false;
  if (raw.rotation !== undefined && !(finite(raw.rotation) && Math.abs(raw.rotation) <= 0.001)) return false;
  if (raw.blendMode !== undefined && raw.blendMode !== 0) return false;
  if (raw.opacity !== undefined && raw.opacity !== 100) return false;
  if (raw.blur?.isEnabled) return false;
  if (raw.shadow !== undefined && (!Array.isArray(raw.shadow) || raw.shadow.some((item) => item?.isEnabled !== false)))
    return false;
  if (raw.layers !== undefined && (!Array.isArray(raw.layers) || raw.layers.length)) return false;
  if (raw.borderOptions?.dashPattern?.length) return false;
  if (!isRectangle(raw as never)) return false;
  const fills = Array.isArray(raw.fills) ? raw.fills.filter((fill) => fill?.isEnabled !== false) : [];
  const borders = Array.isArray(raw.borders) ? raw.borders.filter((border) => border?.isEnabled !== false) : [];
  if (fills.length !== 1 || borders.length !== 1) return false;
  const fill = fills[0];
  if (fill?.type !== 'color' || (fill.fillType !== undefined && fill.fillType !== 0)) return false;
  const border = borders[0];
  if (
    border?.type !== 'gradient' ||
    border.fillType !== 1 ||
    !outerPositions.includes(border.position) ||
    !finite(border.thickness) ||
    (border.thickness as number) <= 0 ||
    (border.opacity !== undefined && !finite(border.opacity))
  )
    return false;
  const gradient = border.gradient;
  if (!gradient || gradient.type !== 'linear' || (gradient.gradientType !== undefined && gradient.gradientType !== 0))
    return false;
  if (![gradient.from?.x, gradient.from?.y, gradient.to?.x, gradient.to?.y].every(finite)) return false;
  if (!Array.isArray(gradient.colorStops) || gradient.colorStops.length < 2) return false;
  return true;
};

const validExportedGroup = (raw: SourceLayer | null | undefined) => {
  if (!raw || raw.type !== 'layer-group' || raw.exportable !== true) return false;
  if (raw.isVisible === false || raw.hasClippingMask === true || raw.shouldBreakMaskChain) return false;
  if (raw.isFlippedHorizontal || raw.isFlippedVertical) return false;
  if (raw.rotation !== undefined && !(finite(raw.rotation) && Math.abs(raw.rotation) <= 0.001)) return false;
  if (raw.blendMode !== undefined && raw.blendMode !== 0) return false;
  if (raw.opacity !== undefined && raw.opacity !== 100) return false;
  if (raw.blur?.isEnabled) return false;
  if (raw.shadow !== undefined && (!Array.isArray(raw.shadow) || raw.shadow.some((item) => item?.isEnabled !== false)))
    return false;
  if (raw.layers !== undefined && (!Array.isArray(raw.layers) || raw.layers.length)) return false;
  if (raw.borderOptions?.dashPattern?.length) return false;
  const image = raw.image;
  return Boolean(
    image &&
      image.isNew === true &&
      typeof image.imageUrl === 'string' &&
      image.imageUrl &&
      image.size &&
      finite(image.size.width) &&
      finite(image.size.height)
  );
};

const loopScopedBackground = (node: Node) => {
  if (!Array.isArray(node.loop) || !node.loop.length) return false;
  const allowed = ['background', 'backgroundColor', 'color'];
  return [node.styleObj, node.props?.styleObj].every((value) => {
    if (value === undefined || value === null) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return Object.keys(value).every((key) => allowed.includes(key));
  });
};

export const resolveExpandedExportBackground = (
  node: Node | null | undefined,
  index: VectorAliasIndex | null | undefined,
  style: Style | null | undefined,
  resolved: Style | null | undefined,
  key: string
) => {
  if (
    !node ||
    !index ||
    !style ||
    !resolved ||
    (key !== 'background' && key !== 'backgroundImage') ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition
  )
    return null;
  const loopScoped = loopScopedBackground(node);
  if (!loopScoped && (Object.keys(node.styleObj || {}).length || Object.keys(node.props?.styleObj || {}).length))
    return null;
  const box = node.rowDims;
  if (!box || !['left', 'top', 'width', 'height'].every((name) => finite(box[name as keyof RowBox]))) return null;
  if (conflictKeys.some((name) => style[name] !== undefined && !neutralValue(style[name]))) return null;
  if (!loopScoped && paddingKeys.some((name) => style[name] !== undefined && !neutralValue(style[name]))) return null;
  const width = px(style.width);
  const height = px(style.height);
  if (
    !close(width, box.width) ||
    !close(height, box.height) ||
    !finite(width) ||
    !finite(height) ||
    width <= 0 ||
    height <= 0
  )
    return null;
  if (hasNegativeZIndex(node.children)) return null;
  const background = parseBackground(style, key);
  if (!background) return null;
  const raw = readVectorAlias(index, background.image) as SourceLayer | null | undefined;
  const exportedGroup = validExportedGroup(raw);
  if (!validSource(raw) && !exportedGroup) return null;
  // Loop-scoped group exports may keep padding; the shape branch keeps its gate.
  if (
    loopScoped &&
    !exportedGroup &&
    paddingKeys.some((name) => style[name] !== undefined && !neutralValue(style[name]))
  )
    return null;
  if (node.layerId !== undefined && raw?.id !== node.layerId) return null;
  const frame = raw?.layerOriginFrame;
  const exported = raw?.ddsOriginFrame;
  const image = raw?.ddsImage;
  if (
    !frame ||
    !exported ||
    !image ||
    ![frame.x, frame.y, frame.width, frame.height, exported.x, exported.y, exported.width, exported.height].every(
      finite
    ) ||
    !finite(frame.width) ||
    !finite(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0 ||
    !finite(exported.width) ||
    !finite(exported.height) ||
    exported.width <= 0 ||
    exported.height <= 0 ||
    typeof image.imageUrl !== 'string' ||
    !image.imageUrl ||
    !image.size ||
    !close(image.size.width, exported.width) ||
    !close(image.size.height, exported.height) ||
    !close(box.left, frame.x) ||
    !close(box.top, frame.y) ||
    !close(box.width, frame.width) ||
    !close(box.height, frame.height)
  )
    return null;
  const frameX = frame.x as number;
  const frameY = frame.y as number;
  const frameWidth = frame.width as number;
  const frameHeight = frame.height as number;
  const exportedX = exported.x as number;
  const exportedY = exported.y as number;
  const exportedWidth = exported.width as number;
  const exportedHeight = exported.height as number;
  if (
    exportedX > frameX + 1e-6 ||
    exportedY > frameY + 1e-6 ||
    exportedX + exportedWidth < frameX + frameWidth - 1e-6 ||
    exportedY + exportedHeight < frameY + frameHeight - 1e-6 ||
    (Math.abs(exportedX - frameX) <= 1e-6 &&
      Math.abs(exportedY - frameY) <= 1e-6 &&
      Math.abs(exportedWidth - frameWidth) <= 1e-6 &&
      Math.abs(exportedHeight - frameHeight) <= 1e-6)
  )
    return null;
  const offsetX = exportedX - frameX;
  const offsetY = exportedY - frameY;
  if (
    !close(background.x, offsetX, 0.05) ||
    !close(background.y, offsetY, 0.05) ||
    !close(background.width, exportedWidth) ||
    !close(background.height, exportedHeight)
  )
    return null;
  const resolvedBackground = key === 'backgroundImage' ? resolved.backgroundImage : resolved.background;
  const resolvedImage = urlOf(resolvedBackground) ?? urlOf(resolved.backgroundImage) ?? urlOf(resolved.background);
  if (!resolvedImage) return null;
  if (exportedGroup) {
    const image = raw?.image;
    if (
      !image ||
      typeof image.imageUrl !== 'string' ||
      resolvedImage.split('?')[0] !== image.imageUrl ||
      !image.size ||
      !close(image.size.width, exportedWidth) ||
      !close(image.size.height, exportedHeight)
    )
      return null;
  }
  const nextStyle = { ...resolved };
  for (const name of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
    delete nextStyle[name];
  if (!positioned.includes(nextStyle.position)) nextStyle.position = 'relative';
  nextStyle.isolation = 'isolate';
  const sourceExportImage =
    exportedGroup && typeof raw?.ddsImage?.imageUrl === 'string' && raw.ddsImage.imageUrl === background.image
      ? raw.ddsImage.imageUrl
      : resolvedImage;
  const decoration: ExpandedExportBackgroundDecoration = {
    position: 'absolute',
    left: offsetX,
    top: offsetY,
    width: exportedWidth,
    height: exportedHeight,
    zIndex: -1,
    pointerEvents: 'none',
    background: `url("${sourceExportImage}") 100% 100% no-repeat`,
    backgroundSize: '100% 100%',
    boxSizing: 'border-box',
  };
  return {
    style: nextStyle,
    convertedFrom: {
      sourceImage: background.image,
      sourceBackgroundSize: background.rawBackgroundSize,
      sourceStyle: { ...style },
    },
    decoration,
  };
};
