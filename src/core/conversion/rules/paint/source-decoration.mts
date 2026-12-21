import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
import { readSignedPixelLength } from '../../../style/box-lengths.mts';

type Style = Record<string, unknown>;
interface SourceLayer {
  type?: unknown;
  layerId?: unknown;
}
interface ShapeGroupSvgNode extends SourceLayer {
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
// Read producer-owned facts through the shared type view, without loading source analysis.
interface SourceDecorationOptions {
  layerDataIndex?: VectorFactIndex<'gradientStroke' | 'shapeGroupSvg' | 'notch'>;
}
// Compiled only by the notch rule below; raw decorationNodes in vector wire
// are not instances of this evidence type.
export interface NotchDecoration {
  position: 'absolute';
  left: '50%';
  bottom: number;
  width: number;
  height: number;
  pointerEvents: 'none';
  transform: string;
  clipPath: string;
  borderRight: string;
  borderBottom: string;
}
const positioned: readonly unknown[] = ['relative', 'absolute', 'fixed', 'sticky'];
const rejectedSvgStyleKey =
  /^(?:background(?:Color|Image|Position|Repeat|BlendMode|Clip|Origin)?|border(?:[A-Z]|$)|boxShadow|transform|transformOrigin|filter|backdropFilter|mask|maskImage|clipPath|clip|outline|outlineOffset|opacity|mixBlendMode|isolation|padding)/;
const neutralSvgStyle = new Set<unknown>([undefined, null, '', 'none', 'transparent', 0, '0', '0px']);

// A proven PS shape-group export carries its complete vector paint. Replace the
// matching bitmap background only when the node still owns the same box and URL.
export const resolveShapeGroupSvg = (
  node: ShapeGroupSvgNode | null | undefined,
  index: VectorFactIndex<'shapeGroupSvg'> | null | undefined,
  style: Style,
  key: string
): Style | null => {
  const fact = readVectorFact(index, 'shapeGroupSvg', node?.layerId);
  if (
    !fact ||
    !node ||
    node.type !== 'lanhublock' ||
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return null;
  const value = style[key];
  if (typeof value !== 'string') return null;
  const source = /url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(value);
  if (!source || source[2] !== fact.image) return null;
  const backgroundKeys = ['background', 'backgroundImage'].filter(
    (name) => typeof style[name] === 'string' && (style[name] as string).includes('url(')
  );
  if (backgroundKeys.length !== 1 || backgroundKeys[0] !== key) return null;
  if (style.backgroundSize !== undefined && style.backgroundSize !== '100% 100%') return null;
  const close = (value: unknown, expected: number) =>
    readSignedPixelLength(value) !== null && Math.abs((readSignedPixelLength(value) as number) - expected) <= 0.5;
  if (!close(style.width, fact.width) || !close(style.height, fact.height)) return null;
  for (const [name, entry] of Object.entries(style)) {
    if (name === key || name === 'backgroundSize' || name === 'width' || name === 'height') continue;
    if (name === 'opacity' && (entry === 1 || entry === '1')) continue;
    if (rejectedSvgStyleKey.test(name) && !neutralSvgStyle.has(entry)) return null;
  }
  return { background: fact.background };
};

// Keep the border declaration for the existing spacing rules.
export const restoreGradientStroke = (node: SourceLayer, style: Style, options: SourceDecorationOptions) => {
  const stroke = node.type === 'lanhublock' && options.layerDataIndex?.[`gradientStroke:${node.layerId}`];
  if (!stroke) return null;
  const border = /^(\d+(?:\.\d+)?)px\s+solid\s+(?:#[\da-f]{3,8}|rgba?\([^()]*\)|transparent|currentColor)$/i.exec(
    String(style.border ?? '').trim()
  );
  if (!border || Math.abs(Number(border[1]) - stroke.width) > 0.001) return null;
  if (
    Object.keys(style).some((key) =>
      /^border(?:Image|TopWidth|RightWidth|BottomWidth|LeftWidth|TopStyle|RightStyle|BottomStyle|LeftStyle|Radius|TopLeftRadius|TopRightRadius|BottomLeftRadius|BottomRightRadius|Top|Right|Bottom|Left)$/.test(
        key
      )
    )
  )
    return null;
  const close = (value: unknown, expected: number) =>
    readSignedPixelLength(value) !== null && Math.abs((readSignedPixelLength(value) as number) - expected) < 0.001;
  if (!close(style.width, stroke.frame.width) || !close(style.height, stroke.frame.height)) return null;
  return { ...style, borderImage: `${stroke.paint} 1` };
};

export const restoreNotchCard = (
  node: SourceLayer,
  style: Style,
  resolvedStyle: Style,
  options: SourceDecorationOptions
) => {
  const card = node.type === 'lanhublock' && options.layerDataIndex?.[`notch:${node.layerId}`];
  if (!card) return null;
  const source = /url\(\s*(['"]?)(.*?)\1\s*\)/i.exec(String(style.background ?? style.backgroundImage ?? ''));
  if (!source || source[2] !== card.image) return null;
  const conflicts = [
    'backgroundImage',
    'backgroundColor',
    'border',
    'borderImage',
    'borderRadius',
    'borderTopLeftRadius',
    'borderTopRightRadius',
    'borderBottomLeftRadius',
    'borderBottomRightRadius',
    'outline',
    'outlineOffset',
    'boxShadow',
    'clipPath',
    'mask',
    'maskImage',
    'overflow',
    'opacity',
    'transform',
    'filter',
    'backdropFilter',
  ];
  if (
    Object.keys(style).some(
      (key) =>
        conflicts.includes(key) &&
        style[key] !== undefined &&
        !['none', 'transparent', '', 'visible'].includes(String(style[key]).trim())
    )
  )
    return null;
  const close = (value: unknown, expected: number) =>
    readSignedPixelLength(value) !== null && Math.abs((readSignedPixelLength(value) as number) - expected) <= 0.5;
  if (!close(style.width, card.box.width) || !close(style.height, card.box.height)) return null;
  // The pointer band is whatever the box has below the source body, so the drawn edge
  // lands on the declared box instead of the rounded export extent.
  const depth = Number(((readSignedPixelLength(style.height) as number) - card.body).toFixed(6));
  if (!(depth > 1) || depth > card.body / 2) return null;
  const spread = `${depth}px`;
  const silhouette =
    'polygon(0 0, 100% 0, ' +
    `100% calc(100% - ${spread}), calc(50% + ${spread}) calc(100% - ${spread}), 50% 100%, ` +
    `calc(50% - ${spread}) calc(100% - ${spread}), 0 calc(100% - ${spread}))`;
  const border = `${card.border}px`;
  const nextStyle = { ...resolvedStyle };
  for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
    delete nextStyle[key];
  if (!positioned.includes(nextStyle.position)) nextStyle.position = 'relative';
  // The card paints its own translucent fill inside the silhouette; the ring is three
  // inset shadows (no bottom line) plus a bottom edge whose middle is open for the
  // pointer, and the pointer arms are borders of a rotated square.
  Object.assign(nextStyle, {
    backgroundColor: card.fill,
    clipPath: silhouette,
    boxShadow: [
      `inset 0 ${border} 0 0 ${card.stroke}`,
      `inset ${border} 0 0 0 ${card.stroke}`,
      `inset -${border} 0 0 0 ${card.stroke}`,
    ].join(', '),
    backgroundImage:
      `linear-gradient(to right, ${card.stroke} 0 calc(50% - ${spread}), ` +
      `transparent calc(50% - ${spread}) calc(50% + ${spread}), ${card.stroke} calc(50% + ${spread}) 100%)`,
    backgroundSize: '100% 1px',
    backgroundPosition: `left calc(100% - ${spread})`,
    backgroundRepeat: 'no-repeat',
  });
  const side = Number((depth * Math.SQRT2).toFixed(6));
  return {
    style: nextStyle,
    convertedFrom: { sourceImage: card.image, sourceBackgroundSize: style.backgroundSize, sourceStyle: { ...style } },
    decorations: [
      {
        position: 'absolute',
        left: '50%',
        bottom: depth,
        width: side,
        height: side,
        pointerEvents: 'none',
        transform: 'translate(-50%, 50%) rotate(45deg)',
        clipPath: 'polygon(100% 0, 100% 100%, 0 100%)',
        borderRight: `${border} solid ${card.stroke}`,
        borderBottom: `${border} solid ${card.stroke}`,
      } satisfies NotchDecoration,
    ],
  };
};
