import { isFiniteNumber as finite } from '../style/css-values.mts';

export interface LabelLayerFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LabelLayerText {
  frame: LabelLayerFrame;
  content: string;
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  color: string;
  align: string;
}
export interface LabelLayerEvidence {
  labelId: unknown;
  frame: LabelLayerFrame;
  fill: string;
  radius: number;
  text: LabelLayerText;
}

interface Layer {
  id?: unknown;
  type?: unknown;
  layers?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  layerOriginFrame?: Partial<LabelLayerFrame> | null;
  ddsOriginFrame?: Partial<LabelLayerFrame> | null;
  realFrame?: { left?: unknown; top?: unknown; width?: unknown; height?: unknown } | null;
  fills?: unknown;
  borders?: unknown;
  points?: unknown;
  cornerRadius?: unknown;
  font?: unknown;
  name?: unknown;
  isEnabled?: unknown;
  thickness?: unknown;
}
const isLayer = (value: unknown): value is Layer => value !== null && typeof value === 'object';
const frameOf = (layer: Layer): LabelLayerFrame | null => {
  for (const frame of [layer.layerOriginFrame, layer.ddsOriginFrame]) {
    if (frame && finite(frame.x) && finite(frame.y) && finite(frame.width) && finite(frame.height))
      return { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  }
  const real = layer.realFrame;
  if (real && finite(real.left) && finite(real.top) && finite(real.width) && finite(real.height))
    return { x: real.left, y: real.top, width: real.width, height: real.height };
  if (finite(layer.left) && finite(layer.top) && finite(layer.width) && finite(layer.height))
    return { x: layer.left, y: layer.top, width: layer.width, height: layer.height };
  return null;
};
const right = (frame: LabelLayerFrame) => frame.x + frame.width;
const bottom = (frame: LabelLayerFrame) => frame.y + frame.height;
const inside = (frame: LabelLayerFrame, outer: LabelLayerFrame, tolerance = 0.5) =>
  frame.x >= outer.x - tolerance &&
  frame.y >= outer.y - tolerance &&
  right(frame) <= right(outer) + tolerance &&
  bottom(frame) <= bottom(outer) + tolerance;
const rgba = (color: unknown): string | null => {
  if (!color || typeof color !== 'object') return null;
  const value = color as { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
  if (![value.r, value.g, value.b, value.a].every(finite) || value.a !== 1) return null;
  return `rgba(${value.r},${value.g},${value.b},1)`;
};
const solidFill = (layer: Layer): string | null => {
  const fills = layer.fills;
  if (!Array.isArray(fills)) return null;
  const enabled = fills.filter(isLayer).filter((fill) => (fill as { isEnabled?: unknown }).isEnabled === true);
  if (enabled.length !== 1) return null;
  const fill = enabled[0] as { fillType?: unknown; opacity?: unknown; color?: unknown };
  if (fill.fillType !== 0 || fill.opacity !== 1) return null;
  return rgba(fill.color);
};
const uniformRadius = (layer: Layer): number | null => {
  const points = layer.points;
  if (Array.isArray(points) && points.length) {
    const radii = points.map((point) => (isLayer(point) ? point.cornerRadius : undefined));
    if (!radii.every((radius) => finite(radius) && radius > 0)) return null;
    if (!radii.every((radius) => Math.abs((radius as number) - (radii[0] as number)) <= 0.01)) return null;
    return radii[0] as number;
  }
  return finite(layer.cornerRadius) && layer.cornerRadius > 0 ? layer.cornerRadius : null;
};
const textOf = (layer: Layer, frame: LabelLayerFrame): LabelLayerText | null => {
  const font = layer.font as
    | { content?: unknown; size?: unknown; line?: unknown; font?: unknown; color?: unknown; align?: unknown }
    | undefined;
  const content = typeof font?.content === 'string' ? font.content : typeof layer.name === 'string' ? layer.name : '';
  const color = rgba(font?.color);
  if (!content || !color || !finite(font?.size) || !finite(font?.line) || font.size <= 0 || font.line <= 0) return null;
  return {
    frame,
    content,
    fontSize: font.size,
    lineHeight: font.line,
    fontFamily: typeof font.font === 'string' ? font.font : '',
    color,
    align: typeof font.align === 'string' ? font.align : '',
  };
};
const uniqueById = (layers: Layer[]) => {
  const byId = new Map<unknown, Layer>();
  for (const layer of layers) {
    if (!layer.id) continue;
    if (!byId.has(layer.id)) byId.set(layer.id, layer);
  }
  return Array.from(byId.values());
};

// A schema-status block may be a bordered outer button while the visible label
// is a smaller source shape carrying one centered text run. Record each label
// shape (solid fill, uniform radius, text font/color) so the conversion can
// select it when the block text and right alignment match.
export const compileLabelLayer = (node: Layer, nodes: readonly Layer[]): LabelLayerEvidence | null => {
  const frame = frameOf(node);
  if (!node.id || !frame || !['shape', 'rectangle'].includes(String(node.type))) return null;
  const fill = solidFill(node);
  const radius = uniformRadius(node);
  if (!fill || radius === null) return null;
  const textCandidates = uniqueById(
    nodes.filter((candidate) => {
      if (String(candidate.type) !== 'text') return false;
      const textFrame = frameOf(candidate);
      return Boolean(textFrame && inside(textFrame, frame) && textOf(candidate, textFrame));
    })
  );
  if (textCandidates.length !== 1) return null;
  const textFrame = frameOf(textCandidates[0]);
  if (!textFrame) return null;
  const text = textOf(textCandidates[0], textFrame);
  if (!text || text.align !== 'center') return null;
  return { labelId: node.id, frame, fill, radius, text };
};
