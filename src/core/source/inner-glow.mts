import { type SourceFrame, validSourceFrame } from './shape-facts.mts';

interface PsPoint {
  anchor?: { x?: unknown; y?: unknown };
}
interface PsSubpath {
  closedSubpath?: unknown;
  points?: unknown;
}
interface PsComponent {
  shapeOperation?: unknown;
  subpathListKey?: unknown;
}
interface InnerGlowEffect {
  enabled?: unknown;
  present?: unknown;
  mode?: unknown;
  color?: { red?: unknown; green?: unknown; blue?: unknown };
  opacity?: { value?: unknown; units?: unknown };
  glowTechnique?: unknown;
  chokeMatte?: unknown;
  blur?: unknown;
  noise?: { value?: unknown };
  shadingNoise?: { value?: unknown };
  inputRange?: { value?: unknown };
  innerGlowSource?: unknown;
}
export interface InnerGlowLayer {
  type?: unknown;
  visible?: unknown;
  isVisible?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  layerOriginFrame?: SourceFrame;
  _orgBounds?: { top?: unknown; left?: unknown; bottom?: unknown; right?: unknown } | null;
  path?: unknown;
  layerEffects?: { innerGlow?: InnerGlowEffect } | null;
}
// Source evidence only; the CSS consumer does not re-read the raw layer or path.
export interface InnerGlowEvidence {
  frame: SourceFrame;
  color: string;
  blur: number;
  choke: number;
  radius: number;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const valid_page_box = (frame: unknown): frame is SourceFrame => Boolean(validSourceFrame(frame));
const readFrame = (bounds: InnerGlowLayer['_orgBounds']): SourceFrame | null => {
  if (!bounds || !finite(bounds.left) || !finite(bounds.top) || !finite(bounds.right) || !finite(bounds.bottom))
    return null;
  const frame = {
    x: bounds.left,
    y: bounds.top,
    width: bounds.right - bounds.left,
    height: bounds.bottom - bounds.top,
  };
  return valid_page_box(frame) ? frame : null;
};
const componentOf = (path: unknown): PsComponent | null => {
  if (!path || typeof path !== 'object') return null;
  const components = (path as { pathComponents?: unknown }).pathComponents;
  if (!Array.isArray(components) || components.length !== 1) return null;
  const component = components[0] as PsComponent | undefined;
  if (!component || component.shapeOperation !== 'add' || !Array.isArray(component.subpathListKey)) return null;
  if (component.subpathListKey.length !== 1) return null;
  return component;
};
const anchored = (subpath: PsSubpath): { x: number; y: number }[] => {
  if (!Array.isArray(subpath.points)) return [];
  return subpath.points.flatMap((point) => {
    const anchor = point && typeof point === 'object' ? (point as PsPoint).anchor : undefined;
    return anchor && finite(anchor.x) && finite(anchor.y) ? [{ x: anchor.x, y: anchor.y }] : [];
  });
};
// The source path is authoritative for the silhouette. Only one closed rectangle
// with a uniform corner radius can be painted as a CSS rounded box; curve handles
// are irrelevant here because the anchors on each edge give the corner distance.
// The observed path uses 20 vs 21px edge stubs around one corner, so allow a 2px
// spread before rejecting a non-uniform shape.
const readRadius = (path: unknown, frame: SourceFrame): number | null => {
  const component = componentOf(path);
  if (!component) return null;
  const subpaths = component.subpathListKey as PsSubpath[];
  const subpath = subpaths[0];
  if (!subpath || subpath.closedSubpath !== true) return null;
  const anchors = anchored(subpath);
  if (anchors.length < 4) return null;
  const tolerance = 2;
  const near = (value: number, target: number) => Math.abs(value - target) <= tolerance;
  const left = frame.x,
    right = frame.x + frame.width,
    top = frame.y,
    bottom = frame.y + frame.height;
  const topEdge = anchors.filter((point) => near(point.y, top));
  const bottomEdge = anchors.filter((point) => near(point.y, bottom));
  const leftEdge = anchors.filter((point) => near(point.x, left));
  const rightEdge = anchors.filter((point) => near(point.x, right));
  if (!topEdge.length || !bottomEdge.length || !leftEdge.length || !rightEdge.length) return null;
  const minX = Math.min(...topEdge.map((point) => point.x));
  const maxX = Math.max(...topEdge.map((point) => point.x));
  const minY = Math.min(...leftEdge.map((point) => point.y));
  const maxY = Math.max(...leftEdge.map((point) => point.y));
  const bottomMinX = Math.min(...bottomEdge.map((point) => point.x));
  const bottomMaxX = Math.max(...bottomEdge.map((point) => point.x));
  const rightMinY = Math.min(...rightEdge.map((point) => point.y));
  const rightMaxY = Math.max(...rightEdge.map((point) => point.y));
  const radii = [
    minX - left,
    minY - top,
    right - maxX,
    rightMinY - top,
    bottom - maxY,
    bottomMinX - left,
    right - bottomMaxX,
    bottom - rightMaxY,
  ];
  if (radii.some((value) => !finite(value) || value < 0)) return null;
  const sorted = [...radii].sort((a, b) => a - b);
  const median = (sorted[3] + sorted[4]) / 2;
  if (Math.max(...radii) - Math.min(...radii) > tolerance) return null;
  return median;
};

// PS innerGlow is an edge-directed soft glow. A CSS inset box-shadow can express
// only the same uniform rounded-rect silhouette, so a non-rect path, noise,
// non-normal blend, non-edge glow or non-percent opacity stays a bitmap. The
// exported source layer is not fetched or decoded here.
export const compileInnerGlow = (layer: InnerGlowLayer | null | undefined): InnerGlowEvidence | null => {
  if (!layer || layer.type !== 'shapeLayer' || layer.isVisible === false || layer.visible === false) return null;
  if (layer.rotation || layer.isFlippedHorizontal || layer.isFlippedVertical) return null;
  const glow = layer.layerEffects?.innerGlow;
  if (!glow || glow.enabled !== true || (glow.present !== undefined && glow.present !== true)) return null;
  if (glow.mode !== undefined && glow.mode !== 'normal') return null;
  if (glow.glowTechnique !== undefined && glow.glowTechnique !== 'softMatte') return null;
  if (glow.innerGlowSource !== undefined && glow.innerGlowSource !== 'edgeGlow') return null;
  if ((glow.noise?.value ?? 0) !== 0 || (glow.shadingNoise?.value ?? 0) !== 0) return null;
  if ((glow.inputRange?.value ?? 50) !== 50) return null;
  const color = glow.color;
  const opacity = glow.opacity;
  if (!color || !finite(color.red) || !finite(color.green) || !finite(color.blue)) return null;
  if (!opacity || !finite(opacity.value) || opacity.value < 0 || opacity.value > 100) return null;
  if (opacity.units !== undefined && opacity.units !== 'percentUnit') return null;
  if (!finite(glow.blur) || glow.blur < 0 || !finite(glow.chokeMatte) || glow.chokeMatte < 0) return null;
  const frame = readFrame(layer._orgBounds);
  if (!frame) return null;
  const radius = readRadius(layer.path, frame);
  if (radius === null) return null;
  return {
    frame,
    color: `rgba(${Math.round(color.red)}, ${Math.round(color.green)}, ${Math.round(color.blue)}, ${opacity.value / 100})`,
    blur: glow.blur,
    choke: glow.chokeMatte,
    radius,
  };
};
