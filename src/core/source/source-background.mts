import { isFiniteNumber as finite } from '../style/css-values.mts';
import { isRectangle as is_rectangle, type RectangleSource } from './rectangle.mts';
import { enabledSourceEffects as enabled, type SourceFrame } from './shape-facts.mts';

interface Point {
  x: number;
  y: number;
}
interface Vertex {
  point?: Point;
  cornerRadius?: unknown;
  curveFrom?: Point;
  curveTo?: Point;
}
interface PathComponent {
  shapeOperation?: unknown;
  origin?: { type?: unknown };
  subpathListKey: {
    closedSubpath?: unknown;
    points?: { anchor?: Partial<Point>; forward?: unknown; backward?: unknown }[];
  }[];
}
interface BackgroundLayer extends RectangleSource {
  id?: unknown;
  layers?: BackgroundLayer[];
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  isVisible?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  fills?: unknown;
  borders?: unknown;
  shadow?: unknown;
  blur?: { isEnabled?: unknown };
  points?: Vertex[];
  exportable?: unknown;
  image?: { imageUrl?: unknown; size?: { width?: unknown; height?: unknown } };
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  strokeStyle?: { strokeEnabled?: unknown; strokeStyleContent?: object };
  isClippingMask?: unknown;
  visible?: unknown;
  clipped?: unknown;
  layerEffects?: unknown;
  fill?: { class?: unknown };
  blendOptions?: { mode?: unknown };
  left?: number;
  top?: number;
  width?: number;
  height?: number;
  path?: { pathComponents?: PathComponent[] };
  smartObject?: unknown;
  ddsImages?: { orgUrl?: string; base?: unknown };
  realFrame?: { left: number; top: number; width: number; height: number };
  beforeClippedFrame?: { left: number; top: number; right: number; bottom: number };
}
export type BackgroundEvidence =
  | {
      kind: 'export';
      anchorId: unknown;
      exportLayerId: unknown;
      image: unknown;
      frame: SourceFrame;
      layerIds: unknown[];
    }
  | {
      kind: 'bitmap';
      anchorId: unknown;
      bitmapId: unknown;
      image: unknown;
      frame: SourceFrame;
      paint: { left: number; top: number; width: number; height: number };
    };
type Children = ReadonlyMap<unknown, BackgroundLayer[]>;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const curveKeys = ['curveFrom', 'curveTo'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const drawingTypes: readonly unknown[] = ['layer-group', 'shape', 'bitmap'];
const parentBlendModes: readonly unknown[] = ['normal', 'passThrough'];
const hasExportImage = (
  layer: BackgroundLayer
): layer is BackgroundLayer & { image: NonNullable<BackgroundLayer['image']> } =>
  // Keep the original RegExp coercion and retain the uncoerced payload in evidence.
  /^https:\/\//.test((layer.image?.imageUrl || '') as string);
const hasBitmapImage = (
  layer: BackgroundLayer
): layer is BackgroundLayer & { ddsImages: NonNullable<BackgroundLayer['ddsImages']> } =>
  /^https:\/\//.test(layer.ddsImages?.orgUrl || '');
const hasFourPoints = (layer: BackgroundLayer): layer is BackgroundLayer & { points: Vertex[] } =>
  layer.points?.length === 4;
const unitPoint = (vertex: Vertex): vertex is Vertex & { point: Point } =>
  [vertex.point?.x, vertex.point?.y].every((n) => n === 0 || n === 1);

// Recover only omitted background paint. Unlike complete decorative flattening,
// these schema anchors may contain independent, reparented UI that must survive.
export const compileSourceBackground = (
  node: BackgroundLayer,
  nodes: readonly BackgroundLayer[],
  childrenByParent: Children,
  idCounts: ReadonlyMap<unknown, number>
): BackgroundEvidence | null => {
  const same = (a: SourceFrame | undefined, b: Partial<SourceFrame> | undefined): a is SourceFrame =>
    Boolean(a && b && frameKeys.every((key) => finite(a[key]) && finite(b[key]) && Math.abs(a[key] - b[key]) < 1e-6));
  const neutral = (n: BackgroundLayer) =>
    !n.rotation &&
    !n.isFlippedHorizontal &&
    !n.isFlippedVertical &&
    !n.hasClippingMask &&
    !n.shouldBreakMaskChain &&
    n.isVisible !== false &&
    opacityValues.includes(n.opacity) &&
    blendValues.includes(n.blendMode) &&
    effectKeys.every((key) => !n[key] || (Array.isArray(n[key]) && !enabled(n[key]).length)) &&
    !n.blur?.isEnabled;
  const children = (n: BackgroundLayer) => [
    ...new Set([...(Array.isArray(n.layers) ? n.layers : []), ...(childrenByParent.get(n.id) || [])]),
  ];
  if (node.type === 'layer-group' && node.exportable === true) {
    const frame = node.layerOriginFrame;
    if (
      !neutral(node) ||
      idCounts.get(node.id) !== 1 ||
      !same(frame, node.ddsOriginFrame) ||
      !(frame.width > 0) ||
      !(frame.height > 0) ||
      !hasExportImage(node) ||
      node.image.size?.width !== frame.width ||
      node.image.size?.height !== frame.height
    )
      return null;
    let entries = children(node);
    const ids = new Set([node.id]);
    // Require at least one proven same-frame neutral wrapper. Direct mask groups
    // keep their existing, stricter complete-slice path.
    if (entries.length !== 1) return null;
    while (entries.length === 1 && entries[0].type === 'layer-group') {
      const wrapper = entries[0];
      if (
        ids.has(wrapper.id) ||
        idCounts.get(wrapper.id) !== 1 ||
        !neutral(wrapper) ||
        !same(frame, wrapper.layerOriginFrame) ||
        !same(frame, wrapper.ddsOriginFrame) ||
        (wrapper.layers !== undefined && !Array.isArray(wrapper.layers))
      )
        return null;
      ids.add(wrapper.id);
      entries = children(wrapper);
    }
    const mask = entries[0];
    // Sketch can encode straight rectangle corners with coincident Bezier
    // handles (curveMode 4). Prove those edges locally, without relaxing the
    // general CSS shape converter's stricter path rules.
    const straightMask =
      mask?.type === 'shape' &&
      mask.isClosed === true &&
      hasFourPoints(mask) &&
      mask.points.every((v, i): v is Vertex & { point: Point } => {
        const next = mask.points[(i + 1) % 4]?.point;
        return Boolean(
          unitPoint(v) &&
            !v.cornerRadius &&
            curveKeys.every((key) => !v[key] || (v[key].x === v.point.x && v[key].y === v.point.y)) &&
            next &&
            Math.abs(next.x - v.point.x) + Math.abs(next.y - v.point.y) === 1
        );
      }) &&
      new Set(mask.points.map((v) => `${v.point.x},${v.point.y}`)).size === 4;
    if (
      entries.length < 2 ||
      !mask?.hasClippingMask ||
      !(is_rectangle(mask) || straightMask) ||
      !same(frame, mask.layerOriginFrame) ||
      !same(frame, mask.ddsOriginFrame) ||
      !neutral({ ...mask, hasClippingMask: false, fills: undefined }) ||
      entries.slice(1).some((n) => n.hasClippingMask)
    )
      return null;
    const visit = (n: BackgroundLayer | null | undefined): boolean => {
      if (
        !n?.id ||
        ids.has(n.id) ||
        idCounts.get(n.id) !== 1 ||
        !drawingTypes.includes(n.type) ||
        n.shouldBreakMaskChain ||
        (n.layers !== undefined && !Array.isArray(n.layers))
      )
        return false;
      ids.add(n.id);
      return children(n).every(visit);
    };
    if (!entries.every(visit)) return null;
    return {
      kind: 'export',
      anchorId: mask.id,
      exportLayerId: node.id,
      image: node.image.imageUrl,
      frame,
      layerIds: [...ids],
    };
  }
  // PS retains dormant stroke metadata (including positive widths) when its
  // explicit switch is false. Unknown fields/effects still need a bitmap fallback.
  const disabledStroke =
    node.strokeStyle?.strokeEnabled === false &&
    Object.keys(node.strokeStyle).every((key) =>
      [
        'strokeStyleVersion',
        'strokeEnabled',
        'fillEnabled',
        'strokeStyleLineWidth',
        'strokeStyleLineDashOffset',
        'strokeStyleMiterLimit',
        'strokeStyleLineCapType',
        'strokeStyleLineJoinType',
        'strokeStyleLineAlignment',
        'strokeStyleScaleLock',
        'strokeStyleStrokeAdjust',
        'strokeStyleLineDashSet',
        'strokeStyleBlendMode',
        'strokeStyleOpacity',
        'strokeStyleContent',
        'strokeStyleResolution',
      ].includes(key)
    ) &&
    (!node.strokeStyle.strokeStyleContent ||
      Object.keys(node.strokeStyle.strokeStyleContent).every((key) => key === 'color'));
  if (
    node.type !== 'shapeLayer' ||
    !node.isClippingMask ||
    node.visible !== true ||
    idCounts.get(node.id) !== 1 ||
    node.clipped ||
    node.layerEffects ||
    (node.strokeStyle && !disabledStroke) ||
    node.fill?.class !== 'solidColorLayer' ||
    (node.opacity !== undefined && node.opacity !== 100)
  )
    return null;
  const parent = nodes.find(
    (n): n is BackgroundLayer & { layers: BackgroundLayer[] } => Array.isArray(n.layers) && n.layers.includes(node)
  );
  if (
    !parent ||
    parent.visible === false ||
    parent.layerEffects ||
    (parent.opacity !== undefined && parent.opacity !== 100) ||
    (parent.blendOptions && !parentBlendModes.includes(parent.blendOptions.mode))
  )
    return null;
  const pos = parent.layers.indexOf(node);
  const bitmap = parent.layers[pos - 1];
  const parts = node.path?.pathComponents;
  const points = parts?.[0]?.subpathListKey?.[0];
  // PS coordinates are consumed by the original arithmetic before its same-frame gate.
  const frame = { x: node.left, y: node.top, width: node.width, height: node.height } as SourceFrame;
  const corners = [
    [frame.x, frame.y],
    [frame.x + frame.width, frame.y],
    [frame.x + frame.width, frame.y + frame.height],
    [frame.x, frame.y + frame.height],
  ];
  if (
    !bitmap ||
    bitmap.type !== 'layer' ||
    bitmap.visible !== true ||
    bitmap.clipped !== true ||
    !bitmap.smartObject ||
    idCounts.get(bitmap.id) !== 1 ||
    parent.layers[pos - 2]?.clipped ||
    bitmap.layerEffects ||
    bitmap.rotation ||
    (bitmap.opacity !== undefined && bitmap.opacity !== 100) ||
    (bitmap.blendOptions && bitmap.blendOptions.mode !== 'normal') ||
    !hasBitmapImage(bitmap) ||
    bitmap.ddsImages.base !== 'Web @1x' ||
    !same(frame, { x: bitmap.left, y: bitmap.top, width: bitmap.width, height: bitmap.height }) ||
    parts?.length !== 1 ||
    parts[0].shapeOperation !== 'add' ||
    parts[0].origin?.type !== 'rect' ||
    parts[0].subpathListKey.length !== 1 ||
    !points?.closedSubpath ||
    points.points?.length !== 4 ||
    points.points.some(
      (p, i) => p.forward || p.backward || p.anchor?.x !== corners[i][0] || p.anchor?.y !== corners[i][1]
    )
  )
    return null;
  const paint = bitmap.realFrame;
  const before = bitmap.beforeClippedFrame;
  if (
    !paint ||
    !before ||
    ![paint.left, paint.top, paint.width, paint.height, before.left, before.top, before.right, before.bottom].every(
      finite
    ) ||
    paint.left !== before.left ||
    paint.top !== before.top ||
    paint.width !== before.right - before.left ||
    paint.height !== before.bottom - before.top ||
    !(paint.width > 0) ||
    !(paint.height > 0) ||
    paint.left > frame.x ||
    paint.top > frame.y ||
    paint.left + paint.width < frame.x + frame.width ||
    paint.top + paint.height < frame.y + frame.height
  )
    return null;
  return { kind: 'bitmap', anchorId: node.id, bitmapId: bitmap.id, frame, paint, image: bitmap.ddsImages.orgUrl };
};
