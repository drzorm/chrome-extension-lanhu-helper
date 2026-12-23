import {
  compileVectorFill as fill_css,
  supportsVectorEffect as supported_effect,
} from '../conversion/rules/paint/vector-fill.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import {
  isStandardEllipse as is_standard_ellipse,
  isStandardEllipseContour as is_standard_ellipse_contour,
  readUniformCornerRadii as uniform_corner_radii,
} from './curve-shapes.mts';
import { compileGradientBorderShadow, type GradientBorderShadowEvidence } from './gradient-border-shadow.mts';
import type { PaintLayer } from './paint-normalization.mts';
import { compileProgressBar, type ProgressBarEvidence } from './progress-bar.mts';
import { isRectangle as is_rectangle } from './rectangle.mts';
import { enabledSourceEffects as enabled, type SourceFrame, validSourceFrame } from './shape-facts.mts';

const valid_page_box = (box: SourceFrame | undefined): box is SourceFrame => Boolean(validSourceFrame(box));
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const solidTypes: readonly unknown[] = ['color', undefined];
const fillTypes: readonly unknown[] = [0, undefined];
const centeredPositions: readonly unknown[] = ['center', '中心边框'];
const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
const panelEdges: readonly PanelEdge[] = ['top', 'right', 'bottom', 'left'];
type GradientPaint = NonNullable<PaintLayer['fills']>[number] & {
  noiseIntensity?: unknown;
  noiseIndex?: unknown;
};
interface SourceLinearGradient {
  type?: unknown;
  gradientType?: unknown;
  from?: { x?: unknown; y?: unknown };
  to?: { x?: unknown; y?: unknown };
}
const cornerRadiiFit = (radii: readonly number[], frame: SourceFrame) =>
  radii.length === 4 &&
  radii.every((radius) => finite(radius) && radius >= 0) &&
  // CSS normalizes adjacent corners when their sum exceeds the side. Refuse that
  // proof instead of letting the browser shrink a source radius silently.
  radii[0] + radii[1] <= frame.width &&
  radii[3] + radii[2] <= frame.width &&
  radii[0] + radii[3] <= frame.height &&
  radii[1] + radii[2] <= frame.height;

// CSS expands one to four declared radii over the four corners; the source may
// declare fewer values than the path carries, so compare the expanded form.
const declaredRadii = (value: unknown): number[] | null => {
  const list = Array.isArray(value) ? value : [value];
  if (!list.length || !list.every((radius) => finite(radius))) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = list as number[];
  return [topLeft, topRight ?? topLeft, bottomRight ?? topLeft, bottomLeft ?? topRight ?? topLeft];
};

// Sketch stores a rounded rectangle as a four-vertex unit square whose corners carry
// per-corner `cornerRadius`; with curveMode 4 the Bezier handles still sit on their
// anchors. A solid fill names each corner through `border-radius`, so unequal corners
// stay CSS whenever every corner is expressible and no side is normalized; a gradient
// clipping mask keeps its own role-specific evidence.

// The transparent corners of one uniform rounded rectangle (or a circle) are fully
// explained by the source radius, so that slice may be painted instead of stretched.
// A clipping mask or a zero-radius rectangle is also a flat plate only when every
// other source effect is absent; consumers must opt in by role (mask plate /
// divider line) because the same evidence is not a generic complete export.
// Anything that could paint outside that silhouette — strokes, effects, extra
// fills, children, a cropped or effect-expanded export — keeps the bitmap.
export interface GradientShapeEvidence {
  kind: 'gradient';
  layer: PaintLayer & { layerOriginFrame: SourceFrame };
  background: string;
  radii: [number, number, number, number];
  mask: boolean;
  boxShadow?: string;
}
export interface GradientBorderShapeEvidence {
  kind: 'gradientBorder';
  layer: PaintLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame };
  image: string;
  fill: string;
  stroke: string;
  thickness: number;
  radii: [number, number, number, number];
  borderRadius?: string;
}
export interface CircleBorderShapeEvidence {
  kind: 'circleBorder';
  layer: PaintLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame };
  color: string;
  thickness: number;
}
export interface OuterGradientBorderShapeEvidence {
  kind: 'outerGradientBorder';
  layer: PaintLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame };
  fill: string;
  stroke: string;
  thickness: number;
  radius: number;
}
// Transparent, rounded rectangle painted only by one inside solid border.
// Used to restore a radius that DDS omitted when the schema only kept border paint.
export interface RoundedBorderShapeEvidence {
  kind: 'roundedBorder';
  layer: PaintLayer & { layerOriginFrame: SourceFrame };
  color: string;
  thickness: number;
  radius: number;
}
export type PanelEdge = 'top' | 'right' | 'bottom' | 'left';
export interface PanelBorderEvidence {
  position: 'inside' | 'center';
  thickness: number;
  color: string;
  sides: readonly PanelEdge[];
}
// An upright solid panel whose centered/expanded export, clipped export or
// inside border still paints only the source rectangle. The node box is the
// published box; consumers must not infer it from the source frame again.
export interface SolidPanelShapeEvidence {
  kind: 'solidPanel';
  layer: PaintLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame };
  color: string;
  radii: [number, number, number, number];
  visibleRadii: [number, number, number, number];
  box: SourceFrame;
  placement: 'cover' | 'expanded';
  clippedEdges?: readonly PanelEdge[];
  border?: PanelBorderEvidence;
}
// A square rotated to a 45-degree diamond (its exported bounds are the
// source frame rounded outward to whole pixels). SVG carries the exact diamond
// and inside border without rotating the node or its children.
export interface DiamondShapeEvidence {
  kind: 'diamond';
  layer: PaintLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame };
  color: string;
  border?: { thickness: number; color: string };
  box: SourceFrame;
}
// A group export whose complete paint is one translucent rounded panel plus one
// rounded accent bar. Children are proven leaf shapes, so the group can be
// repainted as SVG without touching the real DOM children.
export interface SolidPanelGroupShapeEvidence {
  kind: 'solidPanelGroup';
  layer: PaintLayer & { layerOriginFrame: SourceFrame; ddsOriginFrame: SourceFrame };
  box: SourceFrame;
  panel: { color: string; radius: number; effectiveRadius: number };
  accent: {
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
    radius: number;
    effectiveRadius: number;
  };
}

export type RoundedShapeEvidence =
  | {
      layer: PaintLayer & { layerOriginFrame: SourceFrame };
      color: string;
      radius: null;
      circle: true;
      boxShadow?: string;
      maskPlate?: true;
    }
  | {
      layer: PaintLayer & { layerOriginFrame: SourceFrame };
      color: string;
      radius: number;
      circle: false;
      boxShadow?: string;
      maskPlate?: true;
    }
  | {
      layer: PaintLayer & { layerOriginFrame: SourceFrame };
      color: string;
      radii: [number, number, number, number];
      circle: false;
      boxShadow?: string;
      maskPlate?: true;
    };
export type ShapeEvidence =
  | RoundedShapeEvidence
  | GradientShapeEvidence
  | GradientBorderShapeEvidence
  | CircleBorderShapeEvidence
  | OuterGradientBorderShapeEvidence
  | GradientBorderShadowEvidence
  | ProgressBarEvidence
  | RoundedBorderShapeEvidence
  | SolidPanelShapeEvidence
  | DiamondShapeEvidence
  | SolidPanelGroupShapeEvidence;

// The proof branches are discriminated, so consumers narrow on `circle` (round vs
// cornered) and on `'radii' in entry` (per-corner values) instead of re-deriving
// which radius form applies.
const imageMatches = (image: { width?: unknown; height?: unknown } | undefined, frame: SourceFrame) =>
  Boolean(
    image &&
      finite(image.width) &&
      finite(image.height) &&
      Math.abs(image.width - frame.width) <= 1 &&
      Math.abs(image.height - frame.height) <= 1
  );
const insideFrame = (exported: SourceFrame, frame: SourceFrame) =>
  exported.x >= frame.x - 1 &&
  exported.y >= frame.y - 1 &&
  exported.x + exported.width <= frame.x + frame.width + 1 &&
  exported.y + exported.height <= frame.y + frame.height + 1;
const symmetricRotation = (rotation: unknown) =>
  rotation === undefined ||
  (finite(rotation) && (Math.abs(rotation) <= 0.001 || Math.abs(Math.abs(rotation) - 180) <= 0.001));
const uprightRotation = (rotation: unknown) =>
  rotation === undefined || (finite(rotation) && Math.abs(rotation) <= 0.001);

const sameFrame = (left: SourceFrame, right: SourceFrame) =>
  frameKeys.every((key) => Math.abs(left[key] - right[key]) <= 1e-6);
const exactImageMatches = (image: { width?: unknown; height?: unknown } | undefined, frame: SourceFrame) =>
  Boolean(
    image &&
      finite(image.width) &&
      finite(image.height) &&
      Math.abs(image.width - frame.width) <= 0.01 &&
      Math.abs(image.height - frame.height) <= 0.01
  );
const copyFrame = (frame: SourceFrame): SourceFrame => ({
  x: frame.x,
  y: frame.y,
  width: frame.width,
  height: frame.height,
});
const isDiagonalRotation = (rotation: unknown) => finite(rotation) && Math.abs((Math.abs(rotation) % 180) - 45) <= 1e-6;
const neutralPaintNoise = (paint: unknown) => {
  const value = paint as { noiseIntensity?: unknown; noiseIndex?: unknown };
  return (
    (value.noiseIntensity === undefined || value.noiseIntensity === 0) &&
    (value.noiseIndex === undefined || value.noiseIndex === 0)
  );
};
const positiveColor = (color: Parameters<typeof color_css>[0] | undefined, opacity: number) => {
  if (!color || !finite(opacity) || opacity <= 0) return null;
  const result = color_css(color, opacity);
  if (!result) return null;
  const alpha = (color.a as number | undefined) ?? 1;
  return alpha * opacity > 0 ? result : null;
};
const shapeFillColor = (fill: NonNullable<PaintLayer['fills']>[number], layerOpacity: number) => {
  if (
    !supported_effect(fill as never) ||
    !solidTypes.includes(fill.type) ||
    !fillTypes.includes(fill.fillType) ||
    !neutralPaintNoise(fill)
  )
    return null;
  const fillOpacity = fill.opacity ?? 1;
  if (!finite(fillOpacity) || fillOpacity <= 0 || fillOpacity > 1) return null;
  if (!finite(layerOpacity) || layerOpacity <= 0 || layerOpacity > 100) return null;
  return positiveColor(fill.color, fillOpacity * (layerOpacity / 100));
};
const shapeBorderEvidence = (
  border: NonNullable<PaintLayer['borders']>[number] | undefined,
  frame: SourceFrame,
  layerOpacity: number
) => {
  if (!border) return null;
  if (
    !supported_effect(border as never) ||
    border.type !== 'color' ||
    (border.fillType !== undefined && border.fillType !== 0) ||
    !neutralPaintNoise(border) ||
    !finite(border.thickness) ||
    border.thickness <= 0 ||
    border.thickness * 2 >= Math.min(frame.width, frame.height) ||
    !(insidePositions.includes(border.position) || centeredPositions.includes(border.position))
  )
    return null;
  const opacity = border.opacity ?? 1;
  if (!finite(opacity) || opacity <= 0 || opacity > 1) return null;
  const color = positiveColor(border.color, opacity * (layerOpacity / 100));
  if (!color) return null;
  return {
    position: insidePositions.includes(border.position) ? ('inside' as const) : ('center' as const),
    thickness: border.thickness,
    color,
  };
};
const intersectionFrame = (inner: SourceFrame, artboard: SourceFrame): SourceFrame | null => {
  const left = Math.max(inner.x, artboard.x);
  const top = Math.max(inner.y, artboard.y);
  const right = Math.min(inner.x + inner.width, artboard.x + artboard.width);
  const bottom = Math.min(inner.y + inner.height, artboard.y + artboard.height);
  if (!(right > left) || !(bottom > top)) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
};
const clippedPanelEdges = (
  frame: SourceFrame,
  artboard: SourceFrame,
  exported: SourceFrame,
  radii: readonly [number, number, number, number]
) => {
  const edges: PanelEdge[] = [];
  const leftClip = artboard.x - frame.x;
  const topClip = artboard.y - frame.y;
  const rightClip = frame.x + frame.width - (artboard.x + artboard.width);
  const bottomClip = frame.y + frame.height - (artboard.y + artboard.height);
  if (leftClip > 1e-6) edges.push('left');
  if (topClip > 1e-6) edges.push('top');
  if (rightClip > 1e-6) edges.push('right');
  if (bottomClip > 1e-6) edges.push('bottom');
  if (!edges.length) return null;
  const clipped = intersectionFrame(frame, artboard);
  if (!clipped || !sameFrame(clipped, exported)) return null;
  if (
    (leftClip > 1e-6 && leftClip < Math.max(radii[0], radii[3])) ||
    (topClip > 1e-6 && topClip < Math.max(radii[0], radii[1])) ||
    (rightClip > 1e-6 && rightClip < Math.max(radii[1], radii[2])) ||
    (bottomClip > 1e-6 && bottomClip < Math.max(radii[2], radii[3]))
  )
    return null;
  return edges;
};
const visiblePanelRadii = (
  radii: readonly [number, number, number, number],
  clipped: readonly PanelEdge[]
): [number, number, number, number] => [
  clipped.includes('top') || clipped.includes('left') ? 0 : radii[0],
  clipped.includes('top') || clipped.includes('right') ? 0 : radii[1],
  clipped.includes('bottom') || clipped.includes('right') ? 0 : radii[2],
  clipped.includes('bottom') || clipped.includes('left') ? 0 : radii[3],
];
const validPanelRadii = (layer: PaintLayer, requireFit = true): [number, number, number, number] | null => {
  const radii = uniform_corner_radii(layer);
  if (!radii || (requireFit && !cornerRadiiFit(radii, layer.layerOriginFrame as SourceFrame))) return null;
  const corners = radii as [number, number, number, number];
  if (layer.radius !== undefined) {
    const declared = declaredRadii(layer.radius);
    if (!declared || declared.some((radius, index) => Math.abs(radius - corners[index]) > 1e-6)) return null;
  }
  return corners;
};
const trailingMaskPlate = (layer: PaintLayer, childrenByParent?: ReadonlyMap<unknown, readonly PaintLayer[]>) => {
  if (layer.hasClippingMask !== true || (layer.clippingMaskMode !== undefined && layer.clippingMaskMode !== 0))
    return false;
  if (layer.shouldBreakMaskChain || layer.parentID === undefined) return false;
  const siblings = childrenByParent?.get(layer.parentID);
  if (!siblings?.length) return false;
  const visible = siblings.filter((sibling) => sibling.isVisible !== false);
  return (
    visible.length > 0 &&
    visible[visible.length - 1] === layer &&
    visible.filter((sibling) => sibling === layer).length === 1
  );
};

const compileSolidPanelShape = ({
  layer,
  childrenByParent,
  artboard,
  frame,
  exported,
  image,
  color,
  borders,
  rotation,
  flipped,
  clippingMask,
}: {
  layer: PaintLayer;
  childrenByParent?: ReadonlyMap<unknown, readonly PaintLayer[]>;
  artboard: SourceFrame | undefined;
  frame: SourceFrame;
  exported: SourceFrame;
  image: { width?: unknown; height?: unknown } | undefined;
  color: string;
  borders: readonly NonNullable<PaintLayer['borders']>[number][];
  rotation: unknown;
  flipped: boolean;
  clippingMask: unknown;
}): SolidPanelShapeEvidence | DiamondShapeEvidence | null => {
  if (clippingMask === true || flipped || borders.length !== 1) return null;
  if (layer.borderOptions?.dashPattern?.length) return null;
  if (layer.id !== undefined && (childrenByParent?.get(layer.id) || []).some((child) => child?.isVisible !== false))
    return null;
  const validBorder = shapeBorderEvidence(borders[0], frame, 100);
  if (!validBorder) return null;
  const diagonal = isDiagonalRotation(rotation);
  const centerBorder = validBorder.position === 'center';
  const clippedCandidate = validBorder.position === 'inside' && Boolean(artboard && !sameFrame(frame, exported));
  if (!centerBorder && !diagonal && !clippedCandidate) return null;
  const radii = validPanelRadii(layer);
  if (!radii) return null;
  if (diagonal) {
    if (validBorder.position !== 'inside') return null;
    if (!is_rectangle(layer) || !radii.every((radius) => radius === 0)) return null;
    if (Math.abs(frame.width - frame.height) > 1e-6) return null;
    const left = Math.floor(frame.x + 1e-6);
    const top = Math.floor(frame.y + 1e-6);
    const right = Math.ceil(frame.x + frame.width - 1e-6);
    const bottom = Math.ceil(frame.y + frame.height - 1e-6);
    if (
      !sameFrame(exported, { x: left, y: top, width: right - left, height: bottom - top }) ||
      !exactImageMatches(image, exported)
    )
      return null;
    if (
      artboard &&
      (frame.x < artboard.x ||
        frame.y < artboard.y ||
        frame.x + frame.width > artboard.x + artboard.width ||
        frame.y + frame.height > artboard.y + artboard.height)
    )
      return null;
    if (frame.width / 2 - validBorder.thickness * Math.SQRT2 <= 0) return null;
    return {
      kind: 'diamond',
      layer: layer as DiamondShapeEvidence['layer'],
      color,
      border: { thickness: validBorder.thickness, color: validBorder.color },
      box: copyFrame(exported),
    };
  }
  if (centerBorder) {
    if (
      artboard &&
      (frame.x < artboard.x ||
        frame.y < artboard.y ||
        frame.x + frame.width > artboard.x + artboard.width ||
        frame.y + frame.height > artboard.y + artboard.height)
    )
      return null;
    const thickness = validBorder.thickness;
    const left = Math.floor(frame.x - thickness / 2 + 1e-9);
    const top = Math.floor(frame.y - thickness / 2 + 1e-9);
    const right = Math.ceil(frame.x + frame.width + thickness / 2 - 1e-9);
    const bottom = Math.ceil(frame.y + frame.height + thickness / 2 - 1e-9);
    if (
      !sameFrame(exported, { x: left, y: top, width: right - left, height: bottom - top }) ||
      !exactImageMatches(image, exported)
    )
      return null;
    const visibleRadii: [number, number, number, number] = [...radii];
    return {
      kind: 'solidPanel',
      layer: layer as SolidPanelShapeEvidence['layer'],
      color,
      radii,
      visibleRadii,
      box: copyFrame(frame),
      placement: 'expanded',
      border: { ...validBorder, sides: [...panelEdges] },
    };
  }
  const clipped = artboard ? clippedPanelEdges(frame, artboard, exported, radii) : null;
  if (!clipped) return null;
  if (!exactImageMatches(image, exported)) return null;
  const clippedEdges = clipped;
  const visible = visiblePanelRadii(radii, clippedEdges);
  const sides = panelEdges.filter((edge) => !clippedEdges.includes(edge));
  return {
    kind: 'solidPanel',
    layer: layer as SolidPanelShapeEvidence['layer'],
    color,
    radii: visible,
    visibleRadii: visible,
    box: copyFrame(exported),
    placement: 'cover',
    clippedEdges,
    border: { ...validBorder, sides },
  };
};

const compileSolidPanelGroupShape = (
  layer: PaintLayer | null | undefined,
  childrenByParent?: ReadonlyMap<unknown, readonly PaintLayer[]>
): SolidPanelGroupShapeEvidence | null => {
  if (!layer || layer.type !== 'layer-group' || layer.exportable !== true) return null;
  if (
    layer.id === undefined ||
    layer.isVisible === false ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.blur?.isEnabled ||
    !opacityValues.includes(layer.opacity) ||
    !blendValues.includes(layer.blendMode) ||
    effectKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    effectKeys.some((key) => enabled(layer[key]).length) ||
    (layer.layers !== undefined && !Array.isArray(layer.layers))
  )
    return null;
  const frame = layer.layerOriginFrame;
  const exported = layer.ddsOriginFrame;
  const image = layer.ddsImage?.size;
  if (
    !valid_page_box(frame) ||
    !valid_page_box(exported) ||
    !sameFrame(frame, exported) ||
    typeof layer.ddsImage?.imageUrl !== 'string' ||
    !layer.ddsImage.imageUrl ||
    !image ||
    !finite(image.width) ||
    !finite(image.height) ||
    Math.abs(image.width - exported.width) > 0.01 ||
    Math.abs(image.height - exported.height) > 0.01
  )
    return null;
  const rawChildren = [
    ...((Array.isArray(layer.layers) ? layer.layers : []) as PaintLayer[]),
    ...(childrenByParent?.get(layer.id) || []),
  ];
  const seen = new Set<PaintLayer>();
  const children = rawChildren.filter((child) => {
    if (!child || typeof child !== 'object' || seen.has(child) || child.isVisible === false) return false;
    seen.add(child);
    return true;
  });
  if (children.length !== 2) return null;
  const [base, accent] = children;
  const neutralChild = (child: PaintLayer) =>
    child.type === 'shape' &&
    child.isClosed === true &&
    (child.booleanOperation === undefined || child.booleanOperation === -1) &&
    child.isVisible !== false &&
    child.exportable !== true &&
    child.hasClippingMask !== true &&
    !child.shouldBreakMaskChain &&
    !child.rotation &&
    !child.isFlippedHorizontal &&
    !child.isFlippedVertical &&
    !child.blur?.isEnabled &&
    !child.borderOptions?.dashPattern?.length &&
    (child.layers === undefined || (Array.isArray(child.layers) && !child.layers.length)) &&
    !(
      child.id !== undefined &&
      (childrenByParent?.get(child.id) || []).some((grandchild) => grandchild?.isVisible !== false)
    ) &&
    is_rectangle(child);
  const childPaint = (child: PaintLayer) => {
    const fills = enabled(child.fills);
    if (fills.length !== 1 || enabled(child.borders).length || enabled(child.shadow).length) return null;
    const layerOpacity = child.opacity === undefined ? 100 : child.opacity;
    return shapeFillColor(fills[0], layerOpacity as number);
  };
  if (!neutralChild(base) || !neutralChild(accent)) return null;
  const baseFrame = base.layerOriginFrame;
  const accentFrame = accent.layerOriginFrame;
  if (
    !valid_page_box(baseFrame) ||
    !sameFrame(baseFrame, frame) ||
    !valid_page_box(accentFrame) ||
    accentFrame.x < frame.x - 1e-6 ||
    accentFrame.y < frame.y - 1e-6 ||
    accentFrame.x + accentFrame.width > frame.x + frame.width + 1e-6 ||
    accentFrame.y + accentFrame.height > frame.y + frame.height + 1e-6 ||
    accentFrame.width >= frame.width
  )
    return null;
  const baseRadii = validPanelRadii(base);
  const accentRadii = validPanelRadii(accent, false);
  if (!baseRadii || !accentRadii) return null;
  const baseRadius = baseRadii[0];
  const accentRadius = accentRadii[0];
  if (
    baseRadii.some((radius) => radius !== baseRadius) ||
    accentRadii.some((radius) => radius !== accentRadius) ||
    baseRadius <= 0 ||
    accentRadius <= 0
  )
    return null;
  const baseColor = childPaint(base);
  const accentColor = childPaint(accent);
  if (!baseColor || !accentColor) return null;
  const baseOpacity = base.opacity === undefined ? 100 : base.opacity;
  const accentOpacity = accent.opacity === undefined ? 100 : accent.opacity;
  if (
    !finite(baseOpacity) ||
    baseOpacity <= 0 ||
    baseOpacity > 100 ||
    !finite(accentOpacity) ||
    accentOpacity <= 0 ||
    accentOpacity > 100
  )
    return null;
  const effectiveRadius = (radius: number, width: number, height: number) => Math.min(radius, width / 2, height / 2);
  return {
    kind: 'solidPanelGroup',
    layer: layer as SolidPanelGroupShapeEvidence['layer'],
    box: copyFrame(frame),
    panel: {
      color: baseColor,
      radius: baseRadius,
      effectiveRadius: effectiveRadius(baseRadius, frame.width, frame.height),
    },
    accent: {
      x: accentFrame.x - frame.x,
      y: accentFrame.y - frame.y,
      width: accentFrame.width,
      height: accentFrame.height,
      color: accentColor,
      radius: accentRadius,
      effectiveRadius: effectiveRadius(accentRadius, accentFrame.width, accentFrame.height),
    },
  };
};

export const compileRoundedShape = (
  layer: PaintLayer | null | undefined,
  childrenByParent?: ReadonlyMap<unknown, readonly PaintLayer[]>,
  artboard?: SourceFrame | null
): ShapeEvidence | null => {
  const frame = layer?.layerOriginFrame;
  const exported = layer?.ddsOriginFrame;
  const image = layer?.ddsImage?.size;
  if (!layer) return null;
  const type = layer.type;
  if (type !== 'shape') {
    if (type !== 'layer-group') return null;
    return (
      compileSolidPanelGroupShape(layer, childrenByParent) ||
      compileProgressBar(layer, childrenByParent) ||
      compileGradientBorderShadow(layer, childrenByParent)
    );
  }
  if (
    layer.isClosed !== true ||
    (layer.booleanOperation !== undefined && layer.booleanOperation !== -1) ||
    layer.exportable === true ||
    layer.isVisible === false
  )
    return null;
  // Preserve the original getter observation even though a clipping mask is now
  // admissible as role-specific plain-plate evidence.
  const clippingMask = layer.hasClippingMask;
  void clippingMask;
  if (
    layer.shouldBreakMaskChain ||
    layer.blur?.isEnabled ||
    !blendValues.includes(layer.blendMode) ||
    effectKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    enabled(layer.shadow).length ||
    (layer.layers !== undefined && (!Array.isArray(layer.layers) || layer.layers.length)) ||
    !valid_page_box(frame) ||
    !valid_page_box(exported) ||
    !image ||
    !finite(image.width) ||
    !finite(image.height)
  )
    return null;
  const exactExport = frameKeys.every((key) => Math.abs(frame[key] - exported[key]) <= 1) && imageMatches(image, frame);
  const strictExport =
    frameKeys.every((key) => Math.abs(frame[key] - exported[key]) <= 0.01) &&
    Boolean(
      image &&
        finite(image.width) &&
        finite(image.height) &&
        Math.abs(image.width - exported.width) <= 0.01 &&
        Math.abs(image.height - exported.height) <= 0.01
    );
  const containedExport = insideFrame(exported, frame) && imageMatches(image, exported);
  const flipped = Boolean(layer.isFlippedHorizontal || layer.isFlippedVertical);
  const rotation = layer.rotation;
  const fills = enabled(layer.fills);
  const solidCandidate =
    fills.length === 1 &&
    supported_effect(fills[0]) &&
    solidTypes.includes(fills[0].type) &&
    fillTypes.includes(fills[0].fillType);
  const outerBorders = enabled(layer.borders);
  const outerBorder = outerBorders[0] as
    | {
        type?: unknown;
        fillType?: unknown;
        position?: unknown;
        thickness?: unknown;
        gradient?: SourceLinearGradient;
        noiseIntensity?: unknown;
        noiseIndex?: unknown;
      }
    | undefined;
  const outerPositions: readonly unknown[] = ['outside', '外边框', '外部'];
  const neutralOuterNoise = (paint: unknown) => {
    const value = paint as { noiseIntensity?: unknown; noiseIndex?: unknown };
    return (
      (value.noiseIntensity === undefined || value.noiseIntensity === 0) &&
      (value.noiseIndex === undefined || value.noiseIndex === 0)
    );
  };
  const fullSpanLinearGradient = (gradient: SourceLinearGradient | undefined) => {
    if (!gradient || (gradient.type !== 'linear' && !(gradient.type === undefined && gradient.gradientType === 0)))
      return false;
    if (gradient.gradientType !== undefined && gradient.gradientType !== 0) return false;
    const from = gradient.from;
    const to = gradient.to;
    if (!from || !to || ![from.x, from.y, to.x, to.y].every(finite)) return false;
    const near = (value: unknown, expected: number) => finite(value) && Math.abs(value - expected) <= 1e-6;
    const dx = (to.x as number) - (from.x as number);
    const dy = (to.y as number) - (from.y as number);
    return (
      (Math.abs(dx) <= 1e-9 && ((near(from.y, 0) && near(to.y, 1)) || (near(from.y, 1) && near(to.y, 0)))) ||
      (Math.abs(dy) <= 1e-9 && ((near(from.x, 0) && near(to.x, 1)) || (near(from.x, 1) && near(to.x, 0))))
    );
  };
  if (
    solidCandidate &&
    clippingMask !== true &&
    opacityValues.includes(layer.opacity) &&
    !flipped &&
    uprightRotation(rotation) &&
    outerBorders.length === 1 &&
    outerBorder &&
    supported_effect(outerBorder as never) &&
    outerBorder.type === 'gradient' &&
    outerBorder.fillType === 1 &&
    outerPositions.includes(outerBorder.position) &&
    finite(outerBorder.thickness) &&
    outerBorder.thickness > 0 &&
    !layer.borderOptions?.dashPattern?.length &&
    neutralOuterNoise(fills[0]) &&
    neutralOuterNoise(outerBorder) &&
    fullSpanLinearGradient(outerBorder.gradient)
  ) {
    const fill = color_css(fills[0].color, fills[0].opacity as number | undefined);
    const stroke = fill_css(outerBorder as never, frame);
    const thickness = outerBorder.thickness as number;
    const radii = uniform_corner_radii(layer);
    if (
      !fill ||
      !stroke?.startsWith('linear-gradient(') ||
      !radii ||
      !radii.every((radius) => radius === radii[0]) ||
      radii[0] < 0 ||
      !cornerRadiiFit(radii, frame) ||
      (layer.radius !== undefined &&
        (() => {
          const declared = declaredRadii(layer.radius);
          return !declared || declared.some((radius, index) => Math.abs(radius - radii[index]) > 1e-6);
        })()) ||
      Math.abs(exported.x - (frame.x - thickness)) > 0.5 ||
      Math.abs(exported.y - (frame.y - thickness)) > 0.5 ||
      Math.abs(exported.width - (frame.width + 2 * thickness)) > 0.5 ||
      Math.abs(exported.height - (frame.height + 2 * thickness)) > 0.5 ||
      !image ||
      !finite(image.width) ||
      !finite(image.height) ||
      Math.abs(image.width - exported.width) > 0.5 ||
      Math.abs(image.height - exported.height) > 0.5
    )
      return null;
    return {
      kind: 'outerGradientBorder',
      layer: layer as OuterGradientBorderShapeEvidence['layer'],
      fill,
      stroke,
      thickness,
      radius: radii[0],
    };
  }
  if (solidCandidate) {
    if (!opacityValues.includes(layer.opacity) || (fills[0].opacity ?? 1) !== 1 || fills[0].color?.a !== 1) return null;
    const color = color_css(fills[0].color);
    if (!color) return null;
    let boxShadow: string | undefined;
    const borders = enabled(layer.borders);
    const border = borders[0] as
      | {
          type?: unknown;
          fillType?: unknown;
          position?: unknown;
          thickness?: unknown;
          color?: Parameters<typeof color_css>[0];
          opacity?: unknown;
          noiseIntensity?: unknown;
          noiseIndex?: unknown;
        }
      | undefined;
    if (valid_page_box(frame) && valid_page_box(exported)) {
      const panelShape = compileSolidPanelShape({
        layer,
        childrenByParent,
        artboard: artboard && valid_page_box(artboard) ? artboard : undefined,
        frame: frame as SourceFrame,
        exported: exported as SourceFrame,
        image,
        color,
        borders: borders as NonNullable<PaintLayer['borders']>,
        rotation,
        flipped,
        clippingMask,
      });
      if (panelShape) return panelShape;
    }
    const neutralNoise = neutralPaintNoise;
    if (borders.length && (border?.type === 'gradient' || border?.fillType === 1)) {
      if (
        clippingMask === true ||
        !strictExport ||
        flipped ||
        !uprightRotation(rotation) ||
        borders.length !== 1 ||
        !border ||
        !supported_effect(border as never) ||
        !['inside', '内边框', '内部'].includes(border.position as string) ||
        !finite(border.thickness) ||
        border.thickness <= 0 ||
        border.thickness * 2 >= Math.min(frame.width, frame.height) ||
        layer.borderOptions?.dashPattern?.length ||
        !neutralNoise(fills[0]) ||
        !neutralNoise(border)
      )
        return null;
      const stroke = fill_css(border, frame);
      if (!stroke?.startsWith('linear-gradient(')) return null;
      const radii = uniform_corner_radii(layer);
      if (!radii || !cornerRadiiFit(radii, frame)) return null;
      if (layer.radius !== undefined) {
        const declared = declaredRadii(layer.radius);
        if (!declared || declared.some((radius, index) => Math.abs(radius - radii[index]) > 1e-6)) return null;
      }
      const imageUrl = layer.ddsImage?.imageUrl;
      if (typeof imageUrl !== 'string' || !imageUrl) return null;
      const [topLeft, topRight, bottomRight, bottomLeft] = radii;
      const borderRadius = radii.every((radius) => radius === radii[0])
        ? radii[0] > 0
          ? `${radii[0]}px`
          : undefined
        : radii.map((radius) => `${radius}px`).join(' ');
      return {
        kind: 'gradientBorder',
        layer: layer as GradientBorderShapeEvidence['layer'],
        image: imageUrl,
        fill: color,
        stroke,
        thickness: border.thickness,
        radii: [topLeft, topRight, bottomRight, bottomLeft],
        ...(borderRadius ? { borderRadius } : {}),
      };
    }
    if (borders.length) {
      if (
        clippingMask === true ||
        borders.length !== 1 ||
        !border ||
        !supported_effect(border as never) ||
        border.type !== 'color' ||
        !insidePositions.includes(border.position) ||
        !finite(border.thickness) ||
        border.thickness <= 0 ||
        border.thickness * 2 >= Math.min(frame.width, frame.height) ||
        layer.borderOptions?.dashPattern?.length
      )
        return null;
      const borderColor = color_css(border.color, border.opacity as number | undefined);
      if (!borderColor) return null;
      boxShadow = `inset 0 0 0 ${border.thickness}px ${borderColor}`;
    }
    if (!symmetricRotation(rotation)) return null;
    if (is_standard_ellipse(layer)) {
      // `50%` reproduces only a circle; an elliptical box would need elliptical radii.
      if (boxShadow || Math.abs(frame.width - frame.height) > 0.5 || !exactExport) return null;
      // valid_page_box above gated this captured frame; the read is unchanged.
      return {
        layer: layer as RoundedShapeEvidence['layer'],
        color,
        radius: null,
        circle: true,
        ...(clippingMask === true && trailingMaskPlate(layer, childrenByParent) ? { maskPlate: true as const } : {}),
      };
    }
    const radii = uniform_corner_radii(layer);
    if (!radii || !cornerRadiiFit(radii, frame)) return null;
    if (layer.radius !== undefined) {
      const declared = declaredRadii(layer.radius);
      if (!declared || declared.some((radius, index) => Math.abs(radius - radii[index]) > 1e-6)) return null;
    }
    const uniformCorners = radii.every((radius) => radius === radii[0]);
    const squareCorners = radii.every((radius) => radius === 0);
    // A 180° turn or flip leaves a square rectangle/circle unchanged. Unequal or
    // rounded corners move under the same transform, so they keep the upright-only proof.
    if ((flipped || !uprightRotation(rotation)) && !squareCorners) return null;
    const cropped = containedExport && squareCorners;
    if (!exactExport && !cropped) return null;
    if (uniformCorners) {
      // A capsule (one edge exactly 2x the radius) would need an elliptical CSS radius.
      if (!(frame.width > 2 * radii[0]) || !(frame.height > 2 * radii[0])) return null;
      return {
        layer: layer as RoundedShapeEvidence['layer'],
        color,
        radius: radii[0],
        circle: false,
        ...(boxShadow ? { boxShadow } : {}),
        ...(clippingMask === true && trailingMaskPlate(layer, childrenByParent) ? { maskPlate: true as const } : {}),
      };
    }
    const [topLeft, topRight, bottomRight, bottomLeft] = radii;
    return {
      layer: layer as RoundedShapeEvidence['layer'],
      color,
      radii: [topLeft, topRight, bottomRight, bottomLeft],
      circle: false,
      ...(boxShadow ? { boxShadow } : {}),
      ...(clippingMask === true && trailingMaskPlate(layer, childrenByParent) ? { maskPlate: true as const } : {}),
    };
  }
  // A border-only standard ellipse exports as an inner ring. Preserve the
  // source paint and exact thickness so the style stage can paint it with an
  // inset box-shadow instead of a CSS border (which browsers truncate to whole
  // CSS pixels, losing fractional stroke width and shifting child origins).
  if (fills.length === 0) {
    const borders = enabled(layer.borders);
    const border = borders[0] as
      | {
          type?: unknown;
          fillType?: unknown;
          position?: unknown;
          thickness?: unknown;
          color?: Parameters<typeof color_css>[0];
          opacity?: unknown;
          noiseIntensity?: unknown;
          noiseIndex?: unknown;
        }
      | undefined;
    const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
    if (
      borders.length === 1 &&
      border &&
      clippingMask !== true &&
      opacityValues.includes(layer.opacity) &&
      symmetricRotation(rotation) &&
      exactExport &&
      imageMatches(image, exported) &&
      Math.abs(exported.width - exported.height) <= 1e-6 &&
      Math.abs(frame.width - frame.height) <= 1e-6 &&
      is_standard_ellipse_contour(layer) &&
      border.type === 'color' &&
      fillTypes.includes(border.fillType) &&
      supported_effect(border as never) &&
      insidePositions.includes(border.position) &&
      finite(border.thickness) &&
      border.thickness > 0 &&
      border.thickness * 2 < Math.min(exported.width, exported.height) &&
      !layer.borderOptions?.dashPattern?.length &&
      (border.noiseIntensity === undefined || border.noiseIntensity === 0) &&
      (border.noiseIndex === undefined || border.noiseIndex === 0)
    ) {
      const color = color_css(border.color, border.opacity as number | undefined);
      if (!color) return null;
      return {
        kind: 'circleBorder',
        layer: layer as CircleBorderShapeEvidence['layer'],
        color,
        thickness: border.thickness,
      };
    }
    const declared = declaredRadii(layer.radius);
    const uniformRadius = declared?.every((radius) => radius > 0 && Math.abs(radius - (declared[0] as number)) <= 1e-6)
      ? (declared[0] as number)
      : null;
    if (
      borders.length === 1 &&
      border &&
      clippingMask !== true &&
      opacityValues.includes(layer.opacity) &&
      symmetricRotation(rotation) &&
      frameKeys.every((key) => Math.abs(frame[key] - exported[key]) <= 1e-6) &&
      imageMatches(image, exported) &&
      uniformRadius !== null &&
      is_rectangle(layer) &&
      cornerRadiiFit([uniformRadius, uniformRadius, uniformRadius, uniformRadius], frame) &&
      border.type === 'color' &&
      fillTypes.includes(border.fillType) &&
      supported_effect(border as never) &&
      insidePositions.includes(border.position) &&
      (border.opacity ?? 1) === 1 &&
      finite(border.thickness) &&
      border.thickness > 0 &&
      border.thickness * 2 < Math.min(exported.width, exported.height) &&
      !layer.borderOptions?.dashPattern?.length &&
      (border.noiseIntensity === undefined || border.noiseIntensity === 0) &&
      (border.noiseIndex === undefined || border.noiseIndex === 0)
    ) {
      const color = color_css(border.color, border.opacity as number | undefined);
      if (color) {
        return {
          kind: 'roundedBorder',
          layer: layer as RoundedBorderShapeEvidence['layer'],
          color,
          thickness: border.thickness,
          radius: uniformRadius,
        };
      }
    }
    return null;
  }
  // Gradient evidence is role-specific. A clipping mask may be repainted as
  // a CSS background while its children keep the same rounded clip; a plain
  // background shape uses the same source fill proof in export orientation.
  if (fills.length !== 1) return null;
  const paint = fills[0] as GradientPaint;
  const stops = paint.gradient?.colorStops;
  const clippingMode = layer.clippingMaskMode;
  const gradientMask = clippingMask === true;
  const borders = enabled(layer.borders);
  const layerOpacity = layer.opacity;
  const fillOpacity = paint.opacity ?? 1;
  if (
    !supported_effect(paint) ||
    !(paint.type === 'gradient' || paint.fillType === 1) ||
    !finite(fillOpacity) ||
    fillOpacity <= 0 ||
    fillOpacity > 1 ||
    (gradientMask && fillOpacity !== 1) ||
    (gradientMask && !opacityValues.includes(layerOpacity)) ||
    (!gradientMask && (!finite(layerOpacity) || layerOpacity <= 0 || layerOpacity > 100)) ||
    !Array.isArray(stops) ||
    stops.length < 2 ||
    !stops.every((stop) => {
      const alpha = stop?.color?.a;
      return finite(alpha) && alpha >= 0 && alpha <= 1 && (gradientMask ? alpha === 1 : true);
    }) ||
    (paint.noiseIntensity !== undefined && paint.noiseIntensity !== 0) ||
    (paint.noiseIndex !== undefined && paint.noiseIndex !== 0) ||
    (gradientMask && clippingMode !== undefined && clippingMode !== 0) ||
    (gradientMask && borders.length) ||
    (!gradientMask && borders.length > 1) ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    !symmetricRotation(layer.rotation) ||
    (gradientMask && !uprightRotation(layer.rotation)) ||
    (gradientMask ? !exactExport : !strictExport) ||
    !is_rectangle(layer)
  )
    return null;
  let boxShadow: string | undefined;
  const opacityFactor = gradientMask ? 1 : (layerOpacity as number) / 100;
  if (!gradientMask && borders.length === 1) {
    const border = borders[0] as GradientPaint;
    const insidePositions: readonly unknown[] = ['inside', '内边框', '内部'];
    if (
      !supported_effect(border) ||
      !insidePositions.includes(border.position) ||
      !finite(border.thickness) ||
      border.thickness <= 0 ||
      border.thickness * 2 >= Math.min(frame.width, frame.height) ||
      layer.borderOptions?.dashPattern?.length ||
      (border.noiseIntensity !== undefined && border.noiseIntensity !== 0) ||
      (border.noiseIndex !== undefined && border.noiseIndex !== 0)
    )
      return null;
    const borderOpacity = (border.opacity ?? 1) * opacityFactor;
    const borderColor =
      border.type === 'color' || border.fillType === 0
        ? color_css(border.color, borderOpacity)
        : border.type === 'gradient' || border.fillType === 1
          ? (() => {
              const borderStops = border.gradient?.colorStops;
              if (
                !border.gradient ||
                !(border.gradient.type === 'linear' || border.gradient.gradientType === 0) ||
                !Array.isArray(borderStops) ||
                borderStops.length < 2
              )
                return null;
              const colors = borderStops.map((stop) => (stop ? color_css(stop.color, borderOpacity) : null));
              return colors.every((color) => color && color === colors[0]) ? colors[0] : null;
            })()
          : null;
    if (!borderColor) return null;
    boxShadow = `inset 0 0 0 ${border.thickness}px ${borderColor}`;
  }
  const radii = uniform_corner_radii(layer);
  if (!radii || !cornerRadiiFit(radii, frame)) return null;
  let cssPaint = paint;
  if (opacityFactor !== 1) cssPaint = { ...cssPaint, opacity: fillOpacity * opacityFactor };
  if (!uprightRotation(layer.rotation)) {
    const gradient = cssPaint.gradient;
    const from = gradient?.from;
    const to = gradient?.to;
    if (!gradient || !finite(from?.x) || !finite(from?.y) || !finite(to?.x) || !finite(to?.y)) return null;
    cssPaint = {
      ...cssPaint,
      gradient: {
        ...gradient,
        from: { x: 1 - from.x, y: 1 - from.y },
        to: { x: 1 - to.x, y: 1 - to.y },
      },
    };
  }
  const background = fill_css(cssPaint, frame);
  if (!background?.startsWith('linear-gradient(')) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = radii;
  return {
    kind: 'gradient',
    layer: layer as GradientShapeEvidence['layer'],
    background,
    radii: [topLeft, topRight, bottomRight, bottomLeft],
    mask: gradientMask,
    ...(boxShadow ? { boxShadow } : {}),
  };
};
