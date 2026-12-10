import { supportsVectorEffect as supported_effect } from '../conversion/rules/paint/vector-fill.mts';
import { colorCss as color_css, isFiniteNumber as finite } from '../style/css-values.mts';
import type { SourcePaint } from './paint-normalization.mts';
import { enabledSourceEffects as enabled, type SourceFrame, validSourceFrame } from './shape-facts.mts';

interface FontRun {
  content?: unknown;
  transform?: unknown;
  fontWeight?: unknown;
  size?: unknown;
  font?: unknown;
  underline?: unknown;
  strikethrough?: unknown;
}
interface BandLayer {
  id?: unknown;
  type?: unknown;
  rotation?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  blur?: { isEnabled?: unknown };
  opacity?: unknown;
  blendMode?: unknown;
  isVisible?: unknown;
  layers?: BandLayer[];
  layerOriginFrame?: SourceFrame;
  ddsOriginFrame?: SourceFrame;
  ddsImage?: { imageUrl?: unknown };
  fills?: SourcePaint[];
  borders?: SourcePaint[];
  shadow?: SourcePaint[];
  font?: {
    styles?: FontRun[];
    color?: Parameters<typeof color_css>[0];
    content?: unknown;
    transform?: unknown;
    verticalAlignment?: unknown;
    size?: unknown;
    line?: unknown;
    font?: unknown;
    align?: unknown;
    spacing?: unknown;
  };
}
export interface SourceBandNode {
  id: string;
  type: 'block' | 'text' | 'image';
  bounds: { left: number; top: number; width: number; height: number };
  style: Record<string, unknown>;
  children: SourceBandNode[];
  src?: string;
  text?: string;
}
type Children = ReadonlyMap<unknown, BandLayer[]>;
const valid_page_box = (box: SourceFrame | undefined): box is SourceFrame => Boolean(validSourceFrame(box));
const hasExportFrame = (layer: BandLayer): layer is BandLayer & { ddsOriginFrame: SourceFrame } =>
  Boolean(validSourceFrame(layer.ddsOriginFrame));
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
const alignValues: readonly unknown[] = ['left', 'center', 'right'];
const decorationValues: readonly unknown[] = ['0', 0, undefined];

// Recover source paint, never fabricate a blank spacer from a bounds discrepancy.
// Unknown effects or rich text reject the entire band rather than dropping content.
export const compilePageBand = (
  layer: BandLayer,
  band: SourceFrame,
  childrenByParent: Children,
  seen: Set<unknown>,
  parent: SourceFrame = band
): SourceBandNode | null => {
  if (
    !layer?.id ||
    seen.has(layer.id) ||
    seen.size >= 128 ||
    layer.rotation ||
    layer.isFlippedHorizontal ||
    layer.isFlippedVertical ||
    layer.hasClippingMask ||
    layer.shouldBreakMaskChain ||
    layer.blur?.isEnabled ||
    (layer.opacity !== undefined && layer.opacity !== 100) ||
    (layer.blendMode !== undefined && layer.blendMode !== 0) ||
    (layer.layers !== undefined && !Array.isArray(layer.layers))
  )
    return null;
  seen.add(layer.id);
  const box = layer.layerOriginFrame;
  if (
    !valid_page_box(box) ||
    box.x < band.x - 1e-6 ||
    box.y < band.y - 1e-6 ||
    box.x + box.width > band.x + band.width + 1e-6 ||
    box.y + box.height > band.y + band.height + 1e-6
  )
    return null;
  const children = [...new Set([...(layer.layers || []), ...(childrenByParent.get(layer.id) || [])])].filter(
    (child) => child.isVisible !== false
  );
  const style = {
    position: 'absolute',
    left: box.x - parent.x,
    top: box.y - parent.y,
    width: box.width,
    height: box.height,
    boxSizing: 'border-box',
  };
  const bounds = { left: box.x, top: box.y, width: box.width, height: box.height };
  // Exported assets already include their paint; require an exact export frame.
  const url = layer.ddsImage?.imageUrl;
  if (
    typeof url === 'string' &&
    /^https:\/\//i.test(url) &&
    hasExportFrame(layer) &&
    frameKeys.every((key) => Math.abs(box[key] - layer.ddsOriginFrame[key]) < 1e-6)
  ) {
    return { id: '', type: 'image', style, bounds, src: url, children: [] };
  }
  if (
    effectKeys.some((key) => layer[key] !== undefined && !Array.isArray(layer[key])) ||
    enabled(layer.borders).length ||
    enabled(layer.shadow).length
  )
    return null;
  if (layer.type === 'text') {
    const font = layer.font;
    // Preserve the original early capture before the font/array/count gates below.
    const run = font?.styles?.[0] as FontRun;
    const color = color_css(font?.color);
    if (
      children.length ||
      !font ||
      !Array.isArray(font.styles) ||
      font.styles.length !== 1 ||
      run.content !== font.content ||
      typeof font.content !== 'string' ||
      font.content.includes('\n') ||
      font.transform ||
      font.verticalAlignment ||
      (run.transform !== undefined && Number(run.transform) !== 0) ||
      enabled(layer.fills).length !== 1 ||
      !supported_effect(enabled(layer.fills)[0]) ||
      enabled(layer.fills)[0].type !== 'color' ||
      color_css(enabled(layer.fills)[0].color, enabled(layer.fills)[0].opacity) !== color ||
      !finite(font.size) ||
      font.size <= 0 ||
      !finite(font.line) ||
      font.line <= 0 ||
      !color ||
      typeof font.font !== 'string' ||
      !alignValues.includes(font.align) ||
      !finite(run.fontWeight) ||
      Number(run.size) !== font.size ||
      run.font !== font.font ||
      !decorationValues.includes(run.underline) ||
      !decorationValues.includes(run.strikethrough)
    )
      return null;
    return {
      id: '',
      type: 'text',
      bounds,
      text: font.content,
      children: [],
      style: {
        ...style,
        fontFamily: font.font,
        fontSize: font.size,
        fontWeight: run.fontWeight,
        lineHeight: font.line,
        color,
        textAlign: font.align,
        whiteSpace: 'pre',
        ...(finite(font.spacing) ? { letterSpacing: font.spacing } : {}),
      },
    };
  }
  if (layer.type !== 'layer-group' || enabled(layer.fills).length || !children.length) return null;
  const recovered = children.map((child) => compilePageBand(child, band, childrenByParent, seen, box));
  return recovered.every((node): node is SourceBandNode => Boolean(node))
    ? { id: '', type: 'block', style, bounds, children: recovered }
    : null;
};
