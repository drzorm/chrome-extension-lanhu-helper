import { resolveStyleImageReferences } from '../assets/image-references.mts';
import { appendImageProcess } from '../assets/image-url.mts';
import type { DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import { activeGroupOpacity } from '../source/group-opacity.mts';
import type { VectorAliasIndex, VectorFactIndex, VectorIndex } from '../source/vector-index.mts';
import {
  normalizeBorder,
  normalizeDashBorder,
  normalizeFlexAlignment,
  normalizeTextAlignment,
} from '../style/declarations.mts';
import { assembleStyle } from './assemble-style.mts';
import { appendExportProcess } from './export-image.mts';
import {
  compiledDecorations,
  type DecorationValue,
  type NodeStyleResult,
  type StyleOptions,
  wireDecorations,
} from './ir.mts';
import { resolveInlineSvgSlice } from './rules/layout/inline-svg-slice.mts';
import { applyInnerGlow } from './rules/layout/inner-glow.mts';
import { applyNthConfig } from './rules/layout/loop-gutters.mts';
import { resolveSolidBackgroundImage } from './rules/layout/solid-background-image.mts';
import { applyClippedPeerBitmap } from './rules/paint/clipped-peer-bitmap.mts';
import type { ExportEvidence } from './rules/paint/export-consumption.mts';
import { separateReparentedBitmapPaint } from './rules/paint/reparented-bitmap.mts';
import type { resolveSourceBackground } from './rules/paint/source-background.mts';
import { restoreGradientStroke, restoreNotchCard } from './rules/paint/source-decoration.mts';
import { applySourceNoWrap } from './rules/typography/source-nowrap.mts';
import { isSourceSplitText, normalizeTextRunFont, restoreSplitTextSpacing } from './rules/typography/split-text.mts';

type Style = Record<string, unknown>;
type BackgroundEvidence = NonNullable<ReturnType<typeof resolveSourceBackground>>;
// The paint resolvers are Core rules bound by the composition root; each port keeps
// the producer-owned slot view its rule reads instead of an untyped index.
export interface PaintResolvers {
  resolveSourceBackground(
    node: SourceNode,
    index: VectorFactIndex<'background'> | null | undefined,
    source: SourceNode
  ): BackgroundEvidence | null;
  resolveExportedMaskGroup(
    node: SourceNode,
    index: VectorFactIndex<'export' | 'artwork' | 'slice'> | null | undefined,
    source: SourceNode | null | undefined
  ): ExportEvidence | null;
  resolveVectorStyles(style: unknown, index: VectorAliasIndex | null | undefined, original?: Style): Style | null;
  resolveMergedStyles(
    style: unknown,
    index: VectorIndex | null | undefined,
    layerId: unknown,
    original: Style,
    children: SourceNode[] | undefined
  ): Style | null;
  resolveShapeSlicePaint(
    node: SourceNode,
    index: VectorFactIndex<'shape' | 'unpainted'> | null | undefined,
    style: Style
  ): Style | null;
  resolveUnpaintedBackground(
    node: SourceNode,
    index: VectorFactIndex<'shape' | 'unpainted'> | null | undefined,
    source: SourceNode | null | undefined
  ): { sourceImage?: unknown } | null;
}
// A purely transparent border is a source stroke, not painted shape: CSS shadow
// from the border box would show a wider halo (34px circle + 5px transparent border
// is 26% larger than the design). Shrink the spread by the stroke width; opaque
// borders, insets and multi-shadow values keep the source string untouched.
const shapeShadow = (value: unknown, border: unknown): unknown => {
  if (typeof value !== 'string' || typeof border !== 'string') return value;
  const width = /^(\d+(?:\.\d+)?)px.*transparent/.exec(border);
  const shadow =
    /^(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px(?: (-?[\d.]+)px)? ((?:rgba?\([^)]*\))|#[\da-f]{3,8}|[a-z]+)$/i.exec(
      value.trim()
    );
  if (!width || !shadow || value.includes('inset')) return value;
  return `${shadow[1]}px ${shadow[2]}px ${shadow[3]}px ${(shadow[4] ? Number(shadow[4]) : 0) - Number(width[1])}px ${shadow[5]}`;
};
const positioned: readonly unknown[] = ['relative', 'absolute', 'fixed', 'sticky'];

// Ordered proof/fallback chain. Every resolver is a Core rule; the host only binds
// URL keys and asset reading at the composition root.
export const resolveNodeStyle = (
  node: SourceNode,
  loopContext: { item?: unknown } | null,
  options: StyleOptions,
  {
    resolveSourceBackground,
    resolveExportedMaskGroup,
    resolveVectorStyles,
    resolveMergedStyles,
    resolveShapeSlicePaint,
    resolveUnpaintedBackground,
  }: PaintResolvers
): NodeStyleResult => {
  const style = assembleStyle(node, loopContext, options, isSourceSplitText);
  // DDS keeps ancestor group opacity only in the layer tree. Apply the proven
  // product once, on the element that owns the paint: descendants inherit CSS
  // opacity from their parent, so re-applying it to text/children would compound
  // (0.9703²) and dim them more than the design group does. Never override an
  // opacity the source style already set.
  const groupOpacity = typeof node.layerId === 'string' ? activeGroupOpacity?.get(node.layerId) : undefined;
  // hasOwn does not invoke getters, so the style read trace stays unchanged.
  const ownsPaint = Object.hasOwn(style, 'background') || Object.hasOwn(style, 'backgroundColor');
  if (
    ownsPaint &&
    typeof groupOpacity === 'number' &&
    groupOpacity > 0 &&
    groupOpacity < 1 &&
    style.opacity === undefined
  )
    style.opacity = groupOpacity;

  applyNthConfig(node, options, style);
  normalizeFlexAlignment(style);
  normalizeTextAlignment(style);
  if (!loopContext) normalizeTextRunFont(node, style);
  applySourceNoWrap(node, style, loopContext, options);
  if (!loopContext) {
    const innerGlow = applyInnerGlow(node, options.layerDataIndex, style);
    if (innerGlow) Object.assign(style, innerGlow);
  }
  const restoredChildren = !loopContext
    ? restoreSplitTextSpacing(node, style, {
        parentStyle: options.parentStyle,
      })
    : null;
  for (const key of ['border', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'outline']) {
    if (Object.hasOwn(style, key)) style[key] = normalizeDashBorder(style[key]);
  }
  if (Object.hasOwn(style, 'border')) {
    style.border = normalizeBorder(style.border);
    if (Object.hasOwn(style, 'boxShadow')) style.boxShadow = shapeShadow(style.boxShadow, style.border);
  }
  const resolved = resolveStyleImageReferences(style, options.imageData, options.imageScale, options.imageFormat);
  const background =
    !loopContext && options.sourceSchema && resolveSourceBackground(node, options.layerDataIndex, options.sourceSchema);
  if (background) {
    const paint = background.style || {
      background: `url("${appendImageProcess(
        background.image,
        background.frame,
        options.imageScale,
        options.imageFormat
      )}") 100% no-repeat`,
    };
    return {
      style: { ...resolved, ...paint },
      convertedFrom: {
        sourceImage: background.sourceImage,
        sourceStyle: { ...style },
        ...(background.exportLayerId ? { exportLayerId: background.exportLayerId } : {}),
      },
    };
  }
  const exported =
    !loopContext &&
    node.type !== 'lanhuimage' &&
    (options.completeExports?.get(node) || resolveExportedMaskGroup(node, options.layerDataIndex, null));
  if (exported) {
    const image = appendExportProcess(
      exported.image,
      exported.paintFrame || exported.frame,
      options.imageScale,
      options.imageFormat
    );
    const convertedFrom = {
      sourceImage: exported.sourceImage,
      sourceBackgroundSize: style.backgroundSize,
      sourceStyle: { ...style },
      exportLayerId: exported.exportLayerId,
      ...(exported.rasterizedText?.length ? { rasterizedText: exported.rasterizedText } : {}),
    };
    if (exported.paintFrame) {
      const nextStyle = { ...resolved };
      for (const key of [
        'background',
        'backgroundImage',
        'backgroundSize',
        'backgroundPosition',
        'backgroundRepeat',
        'border',
      ])
        delete nextStyle[key];
      if (!positioned.includes(nextStyle.position)) nextStyle.position = 'relative';
      return {
        style: nextStyle,
        flattened: true,
        convertedFrom,
        decorations: compiledDecorations('exportPaint', [
          {
            position: 'absolute',
            left: exported.paintFrame.x - exported.frame.x,
            top: exported.paintFrame.y - exported.frame.y,
            width: exported.paintFrame.width,
            height: exported.paintFrame.height,
            pointerEvents: 'none',
            background: `url("${image}") 100% no-repeat`,
            backgroundSize: '100% 100%',
          },
        ]),
      };
    }
    const nextStyle = { ...resolved };
    delete nextStyle.backgroundImage;
    return { style: { ...nextStyle, background: `url("${image}") 100% no-repeat` }, flattened: true, convertedFrom };
  }
  const reparented = !loopContext && separateReparentedBitmapPaint(node, resolved, options);
  if (reparented)
    return {
      ...reparented,
      decorations: compiledDecorations('reparentedBitmap', reparented.decorations),
    };
  // Do not flatten multiple independent background declarations or layers.
  const keys = ['background', 'backgroundImage'].filter(
    (key) => typeof style[key] === 'string' && style[key].includes('url(')
  );
  if (keys.length !== 1) {
    if (applyClippedPeerBitmap(node, resolved, options))
      return { style: resolved, ...(restoredChildren ? { restoredChildren } : {}) };
    return {
      style: restoreGradientStroke(node, resolved, options) || resolved,
      ...(restoredChildren ? { restoredChildren } : {}),
    };
  }
  const notchCard = restoreNotchCard(node, style, resolved, options);
  if (notchCard) return { ...notchCard, decorations: compiledDecorations('notch', notchCard.decorations) };
  const key = keys[0];
  // Conversion may replace a shorthand and reset its color. Keep independent background
  // paint untouched until the converter can preserve its compositing with translucent images.
  const independentPaint = [
    style.backgroundColor,
    key === 'backgroundImage' ? style.background : style.backgroundImage,
  ];
  if (
    independentPaint.some(
      (value) => value !== undefined && value !== null && value !== '' && value !== 'none' && value !== 'transparent'
    )
  )
    return { style: resolved };
  const factPaint =
    resolveSolidBackgroundImage(node, options.layerDataIndex, style, key) ||
    resolveInlineSvgSlice(node, options.layerDataIndex, style, key);
  if (factPaint) {
    const nextStyle = { ...resolved, ...factPaint };
    if (!Object.hasOwn(factPaint, 'background')) delete nextStyle.background;
    if (!Object.hasOwn(factPaint, 'backgroundSize')) delete nextStyle.backgroundSize;
    delete nextStyle.backgroundImage;
    delete nextStyle.backgroundPosition;
    delete nextStyle.backgroundRepeat;
    if (!Object.hasOwn(factPaint, 'backgroundColor')) delete nextStyle.backgroundColor;
    return {
      style: nextStyle,
      convertedFrom: {
        sourceImage: /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(style[key] as string)?.[2],
        sourceStyle: { ...style },
      },
    };
  }
  const vectorStyles =
    resolveVectorStyles(style[key], options.layerDataIndex, style) ||
    resolveVectorStyles(resolved[key], options.layerDataIndex, style) ||
    resolveMergedStyles(
      style[key],
      options.layerDataIndex,
      node.layerId,
      { width: node.style?.width, height: node.style?.height, ...style },
      node.children
    ) ||
    resolveShapeSlicePaint(node, options.layerDataIndex, style);
  if (!vectorStyles) {
    // A DDS merged background over a paint-free source mask paints nothing, but only
    // when no other source paint is proven for this node; dropping it keeps the node,
    // its box and its children untouched.
    const unpainted = !loopContext && resolveUnpaintedBackground(node, options.layerDataIndex, options.sourceSchema);
    if (!unpainted) return { style: resolved };
    const nextStyle = { ...resolved };
    for (const k of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
      delete nextStyle[k];
    return {
      style: nextStyle,
      emptyPaint: true,
      convertedFrom: {
        sourceImage: unpainted.sourceImage,
        sourceBackgroundSize: style.backgroundSize,
        sourceStyle: { ...style },
      },
    };
  }
  delete resolved.background;
  delete resolved.backgroundImage;
  delete resolved.backgroundSize;
  delete resolved.backgroundPosition;
  delete resolved.backgroundRepeat;
  const { decorationNodes, ...paintStyles } = vectorStyles;
  return {
    style: { ...resolved, ...paintStyles, ...(style.boxSizing !== undefined ? { boxSizing: style.boxSizing } : {}) },
    emptyPaint: Object.keys(vectorStyles).length === 0,
    convertedFrom: {
      sourceImage: /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(style[key] as string)?.[2],
      sourceBackgroundSize: style.backgroundSize,
      sourceStyle: { ...style },
    },
    decorations: wireDecorations(
      Array.isArray(decorationNodes)
        ? decorationNodes.map(
            (decoration) =>
              resolveStyleImageReferences(
                decoration,
                options.imageData,
                options.imageScale,
                options.imageFormat
              ) as DecorationValue
          )
        : []
    ),
  };
};
