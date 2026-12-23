import { resolveImageReference, resolveStyleImageReferences } from '../assets/image-references.mts';
import { appendImageProcess } from '../assets/image-url.mts';
import type { DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import { readNodeImageSource } from '../source/dds/node-fields.mts';
import type { resolvePlacedImage } from '../source/ps/placed-image.mts';
import { readVectorFact, type VectorAliasIndex, type VectorFactIndex } from '../source/vector-index.mts';
import { resolveLoopBinding } from './bindings.mts';
import type { ConvertedNode } from './converted-node.mts';
import { appendExportProcess } from './export-image.mts';
import {
  compiledDecorations,
  type DecorationIR,
  type NodeImageResult,
  type StyleOptions,
  wireDecorations,
} from './ir.mts';
import { alignBitmapPaintFrame } from './rules/layout/bitmap-paint-frame.mts';
import { resolveClippedGroupExportImage } from './rules/layout/clipped-group-export-image.mts';
import { retainsIntrinsicFlexImage } from './rules/layout/flex-image-minimum.mts';
import { resolveIconSvgImage } from './rules/layout/icon-svg-image.mts';
import type { PaintLookupIndex, resolvePaddedImage } from './rules/layout/image-consumption.mts';
import { rememberLoopImageSource } from './rules/layout/loop-inline-gap.mts';
import type { createProgressImageResolver } from './rules/layout/progress-image.mts';
import { resolveSvgSliceImage } from './rules/layout/svg-slice-image.mts';
import type { ThinLineImageResult } from './rules/layout/thin-line-image.mts';

type Style = ConvertedNode['style'];
type ImageOptionView = Pick<
  StyleOptions,
  'completeExports' | 'layerDataIndex' | 'imageData' | 'imageScale' | 'imageFormat'
>;
type ImageSource = SourceNode;
type ParentStyle = Parameters<typeof retainsIntrinsicFlexImage>[0];
type ImagePaint = Style & { decorationNodes?: Style[] };
type ImagePaintResolver = (value: string, index: PaintLookupIndex | null | undefined, style: Style) => Style | null;
// plain-shape/progress images resolve URL aliases and read `shape:`; padded images
// resolve aliases and read `image:`. Each port keeps its rule's own slot view.
type ShapeIndex = VectorAliasIndex & VectorFactIndex<'shape'>;
type ThinLineIndex = VectorAliasIndex & VectorFactIndex<'thinLine'>;
type PaddedIndex = VectorAliasIndex & VectorFactIndex<'image'>;
export interface ImageResolvers {
  resolveVectorStyles(value: string, index: PaintLookupIndex | null | undefined, style?: Style): ImagePaint | null;
  resolveDividerStyles: ImagePaintResolver;
  resolveImageStyles: ImagePaintResolver;
  resolvePlainShapeImage(
    node: ImageSource,
    index: ShapeIndex | null | undefined,
    src: unknown,
    style: Style
  ): Style | null;
  resolveThinLineImage(
    node: ImageSource,
    index: ThinLineIndex | null | undefined,
    src: unknown,
    style: Style
  ): ThinLineImageResult | null;
  resolveProgressImage(
    node: ImageSource,
    index: ShapeIndex | null | undefined,
    src: unknown,
    style: Style
  ): ReturnType<ReturnType<typeof createProgressImageResolver>>;
  resolvePlacedImage(
    node: ImageSource,
    index: VectorFactIndex<'placed'> | null | undefined
  ): ReturnType<typeof resolvePlacedImage>;
  resolvePaddedImage(
    node: ImageSource,
    index: PaddedIndex | null | undefined,
    style: Style,
    src: unknown,
    parentStyle: ParentStyle,
    output: { resolvedSrc: unknown; scale: number; format: string }
  ): ReturnType<typeof resolvePaddedImage>;
}

// Mutations stay in the existing image branch; in particular a placed image
// still follows the original metadata overwrite after becoming a block.
export const convertNodeImage = (
  node: ImageSource,
  nextNode: ConvertedNode,
  type: ConvertedNode['type'],
  scopedLoopContext: { item?: unknown } | null,
  parseOptions: ImageOptionView,
  options: { parentStyle?: ParentStyle },
  resolvedStyle: { emptyPaint?: boolean; style?: Record<string, unknown> },
  {
    resolveVectorStyles,
    resolveDividerStyles,
    resolvePlacedImage,
    resolveImageStyles,
    resolvePlainShapeImage,
    resolveThinLineImage,
    resolveProgressImage,
    resolvePaddedImage,
  }: ImageResolvers
): NodeImageResult => {
  let imageDecorations: DecorationIR = wireDecorations([]);
  let emptyPaint = resolvedStyle.emptyPaint === true;
  if (type === 'image') {
    const src = readNodeImageSource(node);
    // A loop-scoped image (bound or literal) can hide a padded export; remember
    // its source layer so the parent row can place/scale it from source geometry.
    if (scopedLoopContext?.item && typeof src === 'string' && src) {
      rememberLoopImageSource(nextNode, resolveLoopBinding(src, scopedLoopContext.item), parseOptions.layerDataIndex);
    }
    const exportedImage = !scopedLoopContext && parseOptions.completeExports?.get(node);
    const sourceStyle = { ...nextNode.style };
    const placedImage =
      !scopedLoopContext && !exportedImage ? resolvePlacedImage(node, parseOptions.layerDataIndex) : null;
    const keepDeclaredSource =
      exportedImage !== false &&
      exportedImage !== undefined &&
      exportedImage.svgPreview === true &&
      parseOptions.imageScale === 1 &&
      parseOptions.imageFormat === 'png' &&
      typeof src === 'string' &&
      src === exportedImage.sourceImage &&
      src !== exportedImage.image &&
      !src.includes('x-oss-process=') &&
      !/\.(?:jpe?g|webp|gif|svg)(?:[?#]|$)/i.test(src);
    const resolvedSrc = exportedImage
      ? appendExportProcess(
          keepDeclaredSource ? src : exportedImage.image,
          exportedImage.frame,
          parseOptions.imageScale,
          parseOptions.imageFormat
        )
      : resolveImageReference(
          resolveLoopBinding(src, scopedLoopContext?.item),
          parseOptions.imageData,
          parseOptions.imageScale,
          parseOptions.imageFormat
        );
    const progressIndex = parseOptions.layerDataIndex;
    const progressEntry =
      node.layerId !== undefined && progressIndex && Object.hasOwn(progressIndex, `shape:${node.layerId}`);
    const progress =
      !exportedImage && progressEntry
        ? resolveProgressImage(
            node,
            parseOptions.layerDataIndex,
            resolveLoopBinding(src, scopedLoopContext?.item),
            nextNode.style
          )
        : null;
    if (progress) {
      nextNode.type = 'block';
      nextNode.style = { ...nextNode.style, ...progress.style };
      nextNode.convertedFrom = {
        sourceImage: resolveLoopBinding(src, scopedLoopContext?.item),
        sourceStyle,
      };
      return { imageDecorations: compiledDecorations('progress', [progress.decoration]), emptyPaint };
    }
    const parentStyle = options.parentStyle;
    const keepFlexImage = retainsIntrinsicFlexImage(parentStyle, sourceStyle);
    const shapeIndex = parseOptions.layerDataIndex;
    // A source-proven plain shape may itself be a complete export; do not let the
    // exported-image branch bypass its CSS proof.
    const plainImage =
      !scopedLoopContext && node.layerId !== undefined && shapeIndex
        ? resolvePlainShapeImage(node, parseOptions.layerDataIndex, src, nextNode.style)
        : null;
    if (plainImage) {
      nextNode.type = 'block';
      nextNode.style = {
        ...nextNode.style,
        ...plainImage,
        // A replaced image cannot shrink below its intrinsic size; keep that
        // flex behavior when the plain shape becomes a CSS block.
        ...(keepFlexImage ? { flexShrink: 0 } : {}),
      };
      for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
        if (!Object.hasOwn(plainImage, key)) delete nextNode.style[key];
      }
      nextNode.convertedFrom = {
        sourceImage: resolveLoopBinding(src, scopedLoopContext?.item),
        sourceStyle,
      };
      return { imageDecorations: wireDecorations([]), emptyPaint };
    }
    const thinLineSrc = scopedLoopContext?.item ? resolveLoopBinding(src, scopedLoopContext.item) : src;
    const thinLineImage =
      node.layerId !== undefined && shapeIndex && readVectorFact(shapeIndex, 'thinLine', node.layerId)
        ? resolveThinLineImage(node, parseOptions.layerDataIndex, thinLineSrc, nextNode.style)
        : null;
    if (thinLineImage) {
      nextNode.type = 'block';
      nextNode.style = {
        ...nextNode.style,
        ...thinLineImage.style,
        ...(keepFlexImage ? { flexShrink: 0 } : {}),
      };
      for (const key of ['background', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat']) {
        if (!Object.hasOwn(thinLineImage.style, key)) delete nextNode.style[key];
      }
      nextNode.convertedFrom = {
        sourceImage: resolveLoopBinding(src, scopedLoopContext?.item),
        sourceStyle,
      };
      return {
        imageDecorations:
          thinLineImage.decorations.length > 0
            ? compiledDecorations('thinLine', thinLineImage.decorations)
            : wireDecorations([]),
        emptyPaint,
      };
    }
    const imageIndex = keepFlexImage || exportedImage ? null : parseOptions.layerDataIndex;
    const imageStyles =
      resolveVectorStyles(`url("${resolveLoopBinding(src, scopedLoopContext?.item)}")`, imageIndex, nextNode.style) ||
      resolveVectorStyles(`url("${resolvedSrc}")`, imageIndex, nextNode.style);
    const dividerStyles =
      !nextNode.style.background &&
      !nextNode.style.backgroundImage &&
      (resolveDividerStyles(`url("${resolveLoopBinding(src, scopedLoopContext?.item)}")`, imageIndex, nextNode.style) ||
        resolveDividerStyles(`url("${resolvedSrc}")`, imageIndex, nextNode.style));
    if (imageStyles?.decorationNodes && !nextNode.style.background && !nextNode.style.backgroundImage) {
      const { decorationNodes, ...paintStyles } = imageStyles;
      nextNode.type = 'block';
      nextNode.style = { ...nextNode.style, ...paintStyles };
      imageDecorations = wireDecorations(
        decorationNodes.map((decoration) =>
          resolveStyleImageReferences(
            decoration,
            parseOptions.imageData,
            parseOptions.imageScale,
            parseOptions.imageFormat
          )
        )
      );
    } else if (imageStyles && Object.keys(imageStyles).length === 0) {
      nextNode.type = 'block';
      emptyPaint = true;
    } else if (imageStyles?.backgroundImage && !nextNode.style.background && !nextNode.style.backgroundImage) {
      // Exported icon-only groups may arrive as image nodes, not container backgrounds.
      nextNode.type = 'block';
      nextNode.style = { ...nextNode.style, ...imageStyles };
    } else {
      const paintStyles =
        resolveImageStyles(`url("${resolveLoopBinding(src, scopedLoopContext?.item)}")`, imageIndex, nextNode.style) ||
        resolveImageStyles(`url("${resolvedSrc}")`, imageIndex, nextNode.style);
      if (paintStyles || dividerStyles) {
        nextNode.type = 'block';
        nextNode.style = { ...nextNode.style, ...(paintStyles || dividerStyles) };
      } else {
        const svgSliceImage =
          !scopedLoopContext && !exportedImage
            ? resolveSvgSliceImage(node, parseOptions.layerDataIndex, nextNode.style, src)
            : null;
        if (svgSliceImage) {
          nextNode.type = 'block';
          nextNode.style = { ...nextNode.style, ...svgSliceImage };
          nextNode.convertedFrom = {
            sourceImage: resolveLoopBinding(src, scopedLoopContext?.item),
            sourceStyle,
          };
          return { imageDecorations: wireDecorations([]), emptyPaint };
        }
        const iconSvgImage = !scopedLoopContext
          ? resolveIconSvgImage(node, parseOptions.layerDataIndex, nextNode.style, src)
          : null;
        if (iconSvgImage) {
          nextNode.type = 'block';
          nextNode.style = {
            ...nextNode.style,
            ...iconSvgImage,
            ...(keepFlexImage ? { flexShrink: 0 } : {}),
          };
          nextNode.convertedFrom = {
            sourceImage: resolveLoopBinding(src, scopedLoopContext?.item),
            sourceStyle,
            ...(exportedImage ? { exportLayerId: exportedImage.exportLayerId } : {}),
          };
          return { imageDecorations: wireDecorations([]), emptyPaint };
        }
        const paddedImage =
          !scopedLoopContext &&
          !exportedImage &&
          resolvePaddedImage(node, parseOptions.layerDataIndex, nextNode.style, src, parentStyle, {
            resolvedSrc,
            scale: parseOptions.imageScale,
            format: parseOptions.imageFormat,
          });
        const clippedGroupExport =
          !scopedLoopContext && !exportedImage && !paddedImage
            ? resolveClippedGroupExportImage(node, parseOptions.layerDataIndex, nextNode.style, src, parentStyle, {
                resolvedSrc,
                scale: parseOptions.imageScale,
                format: parseOptions.imageFormat,
              })
            : null;
        if (paddedImage) {
          nextNode.type = 'block';
          nextNode.style = { ...nextNode.style, ...paddedImage.style };
          imageDecorations = compiledDecorations('paddedImage', paddedImage.decorationNodes);
        } else if (clippedGroupExport) {
          nextNode.type = 'block';
          nextNode.style = { ...nextNode.style, ...clippedGroupExport };
        } else if (placedImage) {
          // The source asset is a whole canvas; only the placed rectangle is visible.
          nextNode.type = 'block';
          nextNode.style.background = `url("${appendImageProcess(
            placedImage.image,
            placedImage.frame,
            parseOptions.imageScale,
            parseOptions.imageFormat
          )}") ${-placedImage.offset.x}px ${-placedImage.offset.y}px no-repeat`;
          nextNode.style.backgroundSize = `${placedImage.frame.width}px ${placedImage.frame.height}px`;
          nextNode.convertedFrom = { sourceImage: src, sourceStyle };
        } else {
          nextNode.src = resolvedSrc;
        }
      }
    }
    const innerGlow =
      !scopedLoopContext && node.layerId !== undefined
        ? readVectorFact(parseOptions.layerDataIndex, 'innerGlow', node.layerId)
        : undefined;
    if (
      innerGlow &&
      nextNode.type === 'image' &&
      typeof nextNode.style.boxShadow === 'string' &&
      (nextNode.style.objectFit === undefined || nextNode.style.objectFit === 'fill') &&
      (nextNode.style.objectPosition === undefined || nextNode.style.objectPosition === '50% 50%')
    ) {
      // An inset box-shadow painted on a replaced <img> is hidden behind its
      // replaced content. Move the verified image to a block background so the
      // source inner glow remains above the paint; the radius clips both.
      // Only default fill/position may become a 100% 100% background; other
      // object-fit/position values would be silently lost.
      nextNode.type = 'block';
      nextNode.style = {
        ...nextNode.style,
        background: `url("${resolvedSrc}") 0 0 / 100% 100% no-repeat`,
        backgroundSize: '100% 100%',
        backgroundRepeat: 'no-repeat',
      };
      delete nextNode.src;
    }
    // The exported bitmap frame is the actual paint for an out-of-flow leaf whose
    // declared box is still the source layer frame; other image rules own the rest.
    if (!scopedLoopContext && !exportedImage && nextNode.type === 'image' && nextNode.src === resolvedSrc) {
      const paintFrame = alignBitmapPaintFrame(node, parseOptions.layerDataIndex, nextNode, src);
      if (paintFrame) {
        nextNode.style = { ...nextNode.style, ...paintFrame.style };
        nextNode.bounds = paintFrame.bounds;
      }
    }
    if (exportedImage) {
      nextNode.convertedFrom = { sourceImage: src, sourceStyle, exportLayerId: exportedImage.exportLayerId };
    } else if (nextNode.type === 'block') {
      nextNode.convertedFrom = {
        sourceImage: resolveLoopBinding(src, scopedLoopContext?.item),
        sourceBackgroundSize: sourceStyle.backgroundSize,
        sourceStyle,
      };
    }
  }
  return { imageDecorations, emptyPaint };
};
