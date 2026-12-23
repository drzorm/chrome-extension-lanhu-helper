import { resolveStyleImageReferences } from '../assets/image-references.mts';
import { appendImageProcess } from '../assets/image-url.mts';
import type { DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import {
  activeGroupOpacity,
  appliedGroupOpacityOn,
  GROUP_OPACITY_FACTS,
  type GroupOpacityFacts,
  markGroupOpacityApplied,
} from '../source/group-opacity.mts';
import type { VectorAliasIndex, VectorFactIndex } from '../source/vector-index.mts';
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
import { resolveExpandedExportBackground } from './rules/layout/expanded-export-background.mts';
import { resolveGradientBorderShadowBackground } from './rules/layout/gradient-border-shadow-background.mts';
import { resolveGradientMaskBackground } from './rules/layout/gradient-mask-background.mts';
import { resolveInlineSvgSlice } from './rules/layout/inline-svg-slice.mts';
import { applyInnerGlow } from './rules/layout/inner-glow.mts';
import { applyNthConfig } from './rules/layout/loop-gutters.mts';
import { applyLoopItemLayout } from './rules/layout/loop-item-layout.mts';
import { applyLoopItemStyle } from './rules/layout/loop-item-style.mts';
import { resolveOuterGradientBorderBackground } from './rules/layout/outer-gradient-border-background.mts';
import { resolvePlainGradientBorderBackground } from './rules/layout/plain-gradient-border-background.mts';
import { resolveRoundedBackgroundImage } from './rules/layout/rounded-background-image.mts';
import { resolveSolidBackgroundImage } from './rules/layout/solid-background-image.mts';
import { collapseDashedThinBorderPaint } from './rules/paint/border-equivalence.mts';
import { resolveCircleBorderShadow } from './rules/paint/circle-border-shadow.mts';
import { applyClippedPeerBitmap } from './rules/paint/clipped-peer-bitmap.mts';
import type { ExportEvidence } from './rules/paint/export-consumption.mts';
import { resolveInnerGlowSvg } from './rules/paint/inner-glow-svg.mts';
import { applyMaskedImageBorder } from './rules/paint/masked-image-border.mts';
import { separateReparentedBitmapPaint } from './rules/paint/reparented-bitmap.mts';
import { resolveShapeLayerPaint } from './rules/paint/shape-layer-paint.mts';
import type { resolveSourceBackground } from './rules/paint/source-background.mts';
import { resolveShapeGroupSvg, restoreGradientStroke, restoreNotchCard } from './rules/paint/source-decoration.mts';
import { applySourceShadow } from './rules/paint/source-shadow.mts';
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
    index: VectorFactIndex<'merge'> | null | undefined,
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
  loopContext: { item?: unknown; index?: unknown; scoped?: unknown } | null,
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
  applyLoopItemStyle(node, loopContext, style, options.layerDataIndex);
  applyLoopItemLayout(node, loopContext, style, options.layerDataIndex, options.parentStyle);
  applySourceShadow(node, style, options.layerDataIndex);
  applyMaskedImageBorder(node, style, options.layerDataIndex);
  // DDS keeps ancestor group opacity only in the layer tree. Apply the proven
  // product once, on the element that owns the paint: descendants inherit CSS
  // opacity from their parent, so re-applying it to text/children would compound
  // (0.9703²) and dim them more than the design group does. Flattened schema
  // subtrees may omit the source group node; the WeakMap marker carries the
  // already-applied product down the DOM so child paint owners do not re-apply
  // it, while nested groups still apply only the remaining ratio. Never override
  // an opacity the source style already set.
  const parentApplied = appliedGroupOpacityOn(options.parentStyle);
  const groupOpacityFacts = activeGroupOpacity
    ? undefined
    : (options.layerDataIndex as GroupOpacityFacts | null | undefined)?.[GROUP_OPACITY_FACTS];
  const groupOpacity =
    typeof node.layerId === 'string' || typeof node.layerId === 'number'
      ? (activeGroupOpacity ?? groupOpacityFacts)?.get(String(node.layerId))
      : undefined;
  // hasOwn does not invoke getters, so the style read trace stays unchanged.
  // A text leaf with an explicit color paints glyphs even when the schema has
  // flattened away the raw ancestor group node; color is a paint owner too.
  // Loop templates are resolved later against their bound item text because one
  // template layerId may alias only one raw loop item's opacity.
  const ownsPaint =
    Object.hasOwn(style, 'background') ||
    Object.hasOwn(style, 'backgroundColor') ||
    (Object.hasOwn(style, 'color') && !loopContext) ||
    (Object.hasOwn(style, 'border') && !Object.hasOwn(style, 'backgroundImage'));
  const groupProduct =
    typeof groupOpacity === 'number' && groupOpacity > 0 && groupOpacity < 1 ? groupOpacity : undefined;
  let appliedProduct = parentApplied;
  if (parentApplied !== undefined) {
    const extra = groupProduct === undefined ? 1 : groupProduct / parentApplied;
    if (extra < 1 && extra >= 0 && ownsPaint && style.opacity === undefined) {
      style.opacity = extra;
      appliedProduct = groupProduct;
    }
  } else if (groupProduct !== undefined && ownsPaint && style.opacity === undefined) {
    style.opacity = groupProduct;
    appliedProduct = groupProduct;
  }
  const finish = (result: NodeStyleResult): NodeStyleResult => {
    if (appliedProduct !== undefined) markGroupOpacityApplied(result.style, appliedProduct);
    return result;
  };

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
  collapseDashedThinBorderPaint(style);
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
    return finish({
      style: { ...resolved, ...paint },
      convertedFrom: {
        sourceImage: background.sourceImage,
        sourceStyle: { ...style },
        ...(background.exportLayerId ? { exportLayerId: background.exportLayerId } : {}),
      },
    });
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
      return finish({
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
      });
    }
    const nextStyle = { ...resolved };
    delete nextStyle.backgroundImage;
    return finish({
      style: { ...nextStyle, background: `url("${image}") 100% no-repeat` },
      flattened: true,
      convertedFrom,
    });
  }
  const reparented = !loopContext && separateReparentedBitmapPaint(node, resolved, options);
  if (reparented)
    return finish({
      ...reparented,
      decorations: compiledDecorations('reparentedBitmap', reparented.decorations),
    });
  // Do not flatten multiple independent background declarations or layers.
  const keys = ['background', 'backgroundImage'].filter(
    (key) => typeof style[key] === 'string' && style[key].includes('url(')
  );
  if (keys.length !== 1) {
    if (applyClippedPeerBitmap(node, resolved, options))
      return finish({ style: resolved, ...(restoredChildren ? { restoredChildren } : {}) });
    const restored = restoreGradientStroke(node, resolved, options);
    if (restored) return finish({ style: restored, ...(restoredChildren ? { restoredChildren } : {}) });
    const plainGradientBorder =
      keys.length === 0 ? resolvePlainGradientBorderBackground(node, options.layerDataIndex, style, resolved) : null;
    if (plainGradientBorder)
      return finish({ ...plainGradientBorder, ...(restoredChildren ? { restoredChildren } : {}) });
    const circleBorder =
      keys.length === 0 ? resolveCircleBorderShadow(node, options.layerDataIndex, style, resolved) : null;
    if (circleBorder) return finish({ ...circleBorder, ...(restoredChildren ? { restoredChildren } : {}) });
    const outerGradientBorder =
      keys.length === 0 ? resolveOuterGradientBorderBackground(node, options.layerDataIndex, style, resolved) : null;
    if (outerGradientBorder)
      return finish({ ...outerGradientBorder, ...(restoredChildren ? { restoredChildren } : {}) });
    return finish({ style: resolved, ...(restoredChildren ? { restoredChildren } : {}) });
  }
  const notchCard = restoreNotchCard(node, style, resolved, options);
  if (notchCard) return finish({ ...notchCard, decorations: compiledDecorations('notch', notchCard.decorations) });
  const key = keys[0];
  const roundedPaint = resolveRoundedBackgroundImage(node, options.layerDataIndex, style, key);
  if (roundedPaint) {
    const nextStyle = { ...resolved, ...roundedPaint };
    for (const name of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
      if (!Object.hasOwn(roundedPaint, name)) delete nextStyle[name];
    return finish({
      style: nextStyle,
      convertedFrom: {
        sourceImage: /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(style[key] as string)?.[2],
        sourceStyle: { ...style },
      },
    });
  }
  const gradientMask = resolveGradientMaskBackground(node, options.layerDataIndex, style, key);
  if (gradientMask) {
    const nextStyle = { ...resolved };
    for (const name of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
      delete nextStyle[name];
    Object.assign(nextStyle, gradientMask);
    return finish({
      style: nextStyle,
      convertedFrom: {
        sourceImage: /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(style[key] as string)?.[2],
        sourceStyle: { ...style },
      },
      ...(restoredChildren ? { restoredChildren } : {}),
    });
  }
  const gradientBorderShadow = resolveGradientBorderShadowBackground(
    node,
    options.layerDataIndex,
    style,
    resolved,
    key
  );
  if (gradientBorderShadow) {
    return finish({
      style: gradientBorderShadow.style,
      convertedFrom: gradientBorderShadow.convertedFrom,
      decorations: compiledDecorations('gradientBorderShadow', [gradientBorderShadow.decoration]),
      ...(restoredChildren ? { restoredChildren } : {}),
    });
  }
  const shapeLayerPaint = resolveShapeLayerPaint(node, options.layerDataIndex, style, resolved, key);
  if (shapeLayerPaint) {
    return finish({
      style: shapeLayerPaint.style,
      convertedFrom: shapeLayerPaint.convertedFrom,
      ...(shapeLayerPaint.decorations?.length
        ? { decorations: compiledDecorations('shapeLayerPaint', shapeLayerPaint.decorations) }
        : {}),
      ...(restoredChildren ? { restoredChildren } : {}),
    });
  }
  const expandedExport = resolveExpandedExportBackground(node, options.layerDataIndex, style, resolved, key);
  if (expandedExport) {
    return finish({
      style: expandedExport.style,
      convertedFrom: expandedExport.convertedFrom,
      decorations: compiledDecorations('expandedExportBackground', [expandedExport.decoration]),
      ...(restoredChildren ? { restoredChildren } : {}),
    });
  }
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
    return finish({ style: resolved });
  const factPaint =
    resolveSolidBackgroundImage(node, options.layerDataIndex, style, key) ||
    resolveRoundedBackgroundImage(node, options.layerDataIndex, style, key) ||
    resolveInlineSvgSlice(node, options.layerDataIndex, style, key) ||
    resolveShapeGroupSvg(node, options.layerDataIndex, style, key) ||
    resolveInnerGlowSvg(node, options.layerDataIndex, style, key);
  if (factPaint) {
    const nextStyle = { ...resolved, ...factPaint };
    if (!Object.hasOwn(factPaint, 'background')) delete nextStyle.background;
    if (!Object.hasOwn(factPaint, 'backgroundSize')) delete nextStyle.backgroundSize;
    delete nextStyle.backgroundImage;
    delete nextStyle.backgroundPosition;
    delete nextStyle.backgroundRepeat;
    if (!Object.hasOwn(factPaint, 'backgroundColor')) delete nextStyle.backgroundColor;
    return finish({
      style: nextStyle,
      convertedFrom: {
        sourceImage: /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(style[key] as string)?.[2],
        sourceStyle: { ...style },
      },
    });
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
    if (!unpainted) return finish({ style: resolved });
    const nextStyle = { ...resolved };
    for (const k of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'])
      delete nextStyle[k];
    return finish({
      style: nextStyle,
      emptyPaint: true,
      convertedFrom: {
        sourceImage: unpainted.sourceImage,
        sourceBackgroundSize: style.backgroundSize,
        sourceStyle: { ...style },
      },
    });
  }
  delete resolved.background;
  delete resolved.backgroundImage;
  delete resolved.backgroundSize;
  delete resolved.backgroundPosition;
  delete resolved.backgroundRepeat;
  const { decorationNodes, ...paintStyles } = vectorStyles;
  return finish({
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
  });
};
