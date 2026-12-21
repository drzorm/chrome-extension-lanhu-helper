import { normalizeImageFormat, normalizeImageScale } from '../assets/image-url.mts';

// A word-separating `&nbsp;` between ASCII tokens suppresses the wrap the design
// performs (DDS text content keeps a normal space there). Leading/trailing and
// CJK-adjacent nbsp stay untouched unless source inline text proves the source
// character was a normal space.
const ENTITY_WORD_NBSP = /([A-Za-z0-9])&nbsp;(?=[A-Za-z0-9])/g;
const SOURCE_NBSP_ENTITY = /^(?:&nbsp;|&#0*160;|&#x0*a0;)/i;

// DDS schema text can encode ordinary source spaces as `&nbsp;`, changing line
// break opportunities when adjacent to CJK text. Restore only spaces when the
// source inline text proof matches the decoded schema text position by position;
// tags, unknown entities, mismatched content and intentional source NBSP stay
// untouched. Leading, trailing and consecutive source spaces keep NBSP width so
// HTML whitespace collapsing cannot move text under adjacent decorations; only
// the last space of an internal run becomes a breakable ordinary space.
const restoreSourceSpaces = (value: string, source: string | null): string => {
  if (!source || value.includes('<') || value.includes('>') || /[\r\n]/.test(source)) return value;
  const pieces: { raw: string; char: string }[] = [];
  for (let index = 0; index < value.length; ) {
    if (value[index] === '&') {
      const match = SOURCE_NBSP_ENTITY.exec(value.slice(index));
      if (!match) return value;
      pieces.push({ raw: match[0], char: '\u00a0' });
      index += match[0].length;
    } else {
      pieces.push({ raw: value[index], char: value[index] });
      index += 1;
    }
  }
  if (pieces.length !== source.length) return value;
  const matchesSource = pieces.every(
    (piece, index) => piece.char === source[index] || (piece.char === '\u00a0' && source[index] === ' ')
  );
  if (!matchesSource) return value;
  const breakable = new Array<boolean>(pieces.length).fill(false);
  for (let start = 0; start < source.length; ) {
    if (source[start] !== ' ') {
      start += 1;
      continue;
    }
    let end = start;
    while (end + 1 < source.length && source[end + 1] === ' ') end += 1;
    if (start > 0 && end < source.length - 1) breakable[end] = true;
    start = end + 1;
  }
  let changed = false;
  const restored = pieces.map((piece, index) => {
    if (piece.char === '\u00a0' && source[index] === ' ' && breakable[index]) {
      changed = true;
      return ' ';
    }
    return piece.raw;
  });
  return changed ? restored.join('') : value;
};

import type { DdsNode as SourceNode } from '../source/adapters/dds-conversion.mts';
import type { AssetIndex } from '../source/asset-index.mts';
import { readNodeBounds, readNodeClassName, readNodeText, readNodeType } from '../source/dds/node-fields.mts';
import {
  activeGroupOpacityText,
  appliedGroupOpacityOn,
  GROUP_OPACITY_TEXT_FACTS,
  type GroupOpacityFacts,
  markGroupOpacityApplied,
} from '../source/group-opacity.mts';
import type { EffectFactIndex } from '../source/ps/effect-match.mts';
import { readVectorFact, type VectorFactIndex } from '../source/vector-index.mts';
import { normalizeLengths } from '../style/declarations.mts';
import { loopConditionMatches, resolveLoopBinding } from './bindings.mts';
import type { ImageResolvers } from './convert-node-image.mts';
import { convertNodeImage } from './convert-node-image.mts';
import type { ConvertedNode } from './converted-node.mts';
import type { ChildResolvers } from './finish-node-children.mts';
import { finishNodeChildren } from './finish-node-children.mts';
import type { NodeParseContext, ParseOptions } from './ir.mts';
import { annotateLoop, buildChildren, getScopedLoopContext } from './loop-tree.mts';
import type { PaintResolvers } from './resolve-node-style.mts';
import { resolveNodeStyle } from './resolve-node-style.mts';
import { markRotationBorderOffset } from './rules/layout/border-spacing.mts';
import { collapseCoveredBorderPaint } from './rules/paint/border-equivalence.mts';
import type { resolveFlippedRadius } from './rules/paint/flipped-radius.mts';
import type { resolveOutsetTextFrame, resolveTextEffects } from './rules/paint/text-frame-effects.mts';
import { applyTextLayerOpacity } from './rules/typography/text-layer-opacity.mts';

type LoopContext = NonNullable<Parameters<typeof getScopedLoopContext>[1]>;
type ParserSource = SourceNode;

const applyLoopTextGroupOpacity = (
  style: Record<string, unknown>,
  layerId: unknown,
  loopContext: LoopContext | null,
  parentStyle: unknown,
  layerDataIndex: unknown,
  text: unknown
): void => {
  if (
    !loopContext ||
    typeof layerId !== 'string' ||
    typeof text !== 'string' ||
    !Object.hasOwn(style, 'color') ||
    style.opacity !== undefined
  )
    return;
  const facts =
    activeGroupOpacityText ?? (layerDataIndex as GroupOpacityFacts | null | undefined)?.[GROUP_OPACITY_TEXT_FACTS];
  const product = facts?.get(text);
  if (typeof product !== 'number' || !(product > 0 && product < 1)) return;
  const parentApplied = appliedGroupOpacityOn(parentStyle);
  let appliedProduct = parentApplied;
  if (parentApplied !== undefined) {
    if (parentApplied > 0) {
      const extra = product / parentApplied;
      if (extra < 1 && extra >= 0) {
        style.opacity = extra;
        appliedProduct = product;
      }
    }
  } else {
    style.opacity = product;
    appliedProduct = product;
  }
  if (appliedProduct !== undefined) markGroupOpacityApplied(style, appliedProduct);
};

const normalizeRotatedText = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value || value.includes('<') || value.includes('>')) return null;
  return value.replace(/&nbsp;|&#0*160;|&#x0*a0;/gi, '\u00a0').replace(/\u00a0/g, ' ');
};

// The source layer frame is the axis-aligned box; the schema width/height may
// round it by up to one pixel. The text must match exactly so a rotated layer
// cannot be attached to a different converted text node.
const applyTextRotation = (
  node: ParserSource,
  text: unknown,
  style: Record<string, unknown>,
  index: VectorFactIndex<'textRotation'> | null | undefined,
  inheritedLoop: unknown
): {
  transform: string;
  transformOrigin: string;
  whiteSpace?: string;
  display: string;
  alignItems: string;
  justifyContent: string;
} | null => {
  if (node.type !== 'lanhutext' || !node.layerId || node.loopType || node.condition || inheritedLoop) return null;
  // Source alignment/rotation declarations are geometry evidence; the rotation
  // patch may only add the centering it proves, never overwrite them.
  if (
    style.transform !== undefined ||
    style.transformOrigin !== undefined ||
    style.alignItems !== undefined ||
    style.justifyContent !== undefined
  )
    return null;
  const facts = index;
  const fact = readVectorFact(facts, 'textRotation', node.layerId);
  if (!fact) return null;
  const width = Number(style.width),
    height = Number(style.height);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (Math.abs(width - fact.width) > 1 || Math.abs(height - fact.height) > 1) return null;
  const sourceText = normalizeRotatedText(text),
    factText = normalizeRotatedText(fact.text);
  if (!sourceText || sourceText !== factText) return null;
  const rotation: {
    transform: string;
    transformOrigin: string;
    whiteSpace?: string;
    display: string;
    alignItems: string;
    justifyContent: string;
  } = {
    transform: `rotate(${fact.angle}deg)`,
    transformOrigin: 'center center',
    // The source AABB is centered on the rotated ink, not on an off-centre
    // line box. Center the single line inside the frame before rotating it.
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  };
  // The source point text is one line; keeping the rotated box from wrapping is
  // required before rotating it, otherwise the text stacks into columns.
  if (style.whiteSpace === undefined && !sourceText.includes('\n')) rotation.whiteSpace = 'nowrap';
  return rotation;
};
export type NodeResolvers = PaintResolvers &
  ImageResolvers &
  ChildResolvers & {
    resolveTextEffects(
      node: SourceNode,
      rendered: ConvertedNode,
      index: EffectFactIndex | null | undefined
    ): ReturnType<typeof resolveTextEffects>;
    resolveOutsetTextFrame(
      node: SourceNode,
      rendered: ConvertedNode,
      index: EffectFactIndex | null | undefined
    ): ReturnType<typeof resolveOutsetTextFrame>;
    resolveSourceRadius(
      node: SourceNode,
      rendered: ConvertedNode,
      index: VectorFactIndex<'radius'> | null | undefined
    ): ReturnType<typeof resolveFlippedRadius>;
  };

// Raw facts and host-specific asset reading enter through the composition
// boundary, not through platform APIs in the recursive converter.
export const createNodeParser = (readImageMappings: (value: unknown) => AssetIndex, resolvers: NodeResolvers) => {
  const { resolveTextEffects, resolveOutsetTextFrame, resolveSourceRadius } = resolvers;
  const parseNode = (
    input: unknown,
    loopContext: LoopContext | null = null,
    options: ParseOptions = {}
  ): ConvertedNode | null => {
    if (!input || typeof input !== 'object' || options.omittedArtworkNodes?.has(input)) {
      return null;
    }

    const node = input as ParserSource;
    const parseOptions: NodeParseContext = {
      imageData: options.imageDataIndexed ? (options.imageData as AssetIndex) : readImageMappings(options.imageData),
      imageDataIndexed: true,
      imageScale: normalizeImageScale(options.imageScale),
      imageFormat: normalizeImageFormat(options.imageFormat),
      layerDataIndex: options.layerDataIndex,
      sourceSchema: options.sourceSchema,
      sourceLayoutStyles: options.sourceLayoutStyles,
      completeExports: options.completeExports,
      omittedArtworkNodes: options.omittedArtworkNodes,
      treePath: `${options.treePath || '0'}:${encodeURIComponent((node.id || node.layerId || '') as string)}`,
    };
    const type = readNodeType(node);
    const facts = parseOptions.layerDataIndex;
    let textRotationApplied = false;
    if (type === 'text' && readVectorFact(facts, 'coveredText', node.layerId)) return null;
    const scopedLoopContext = getScopedLoopContext(node, loopContext);
    if (!loopConditionMatches(node.condition, scopedLoopContext?.item)) return null;
    const resolvedStyle = resolveNodeStyle(
      node,
      scopedLoopContext,
      { ...parseOptions, loopPosition: options.loopPosition, parentStyle: options.parentStyle },
      resolvers
    );
    const nextNode: ConvertedNode = {
      treeKey: parseOptions.treePath,
      id: typeof node.id === 'string' ? node.id : '',
      type,
      className: readNodeClassName(node),
      style: resolvedStyle.style,
      children: [],
    };

    const bounds = readNodeBounds(node);
    // readNodeBounds proves four finite numbers and returns a fresh copy; no cast is needed.
    if (bounds !== undefined) nextNode.bounds = bounds;
    if (typeof node.layerId === 'string' && node.layerId) nextNode.layerId = node.layerId;
    // The union is keyed by this write: only the evidence branch carries provenance.
    const styleEvidence = 'convertedFrom' in resolvedStyle ? resolvedStyle : null;
    if (styleEvidence) nextNode.convertedFrom = styleEvidence.convertedFrom;

    annotateLoop(node, nextNode);

    if (type === 'text') {
      const text = readNodeText(node);
      const boundText = resolveLoopBinding(text, scopedLoopContext?.item);
      // Preserve the existing unknown value; only strings can carry the entity.
      nextNode.text = typeof boundText === 'string' ? boundText.replace(ENTITY_WORD_NBSP, '$1 ') : boundText;
      nextNode.textFormat = 'html';
      nextNode.style.display = 'inline';
      const textEffects = resolveTextEffects(node, nextNode, parseOptions.layerDataIndex);
      if (textEffects) {
        for (const key of textEffects.drop) delete nextNode.style[key];
        Object.assign(nextNode.style, textEffects.style);
      }
      const frameStroke = resolveOutsetTextFrame(node, nextNode, parseOptions.layerDataIndex);
      if (frameStroke) Object.assign(nextNode.style, frameStroke);
      const textRotation = applyTextRotation(
        node,
        nextNode.text,
        nextNode.style,
        parseOptions.layerDataIndex,
        scopedLoopContext
      );
      if (textRotation) {
        Object.assign(nextNode.style, textRotation);
        textRotationApplied = true;
      } else if (typeof nextNode.text === 'string' && nextNode.style.whiteSpace !== 'nowrap') {
        const inline =
          typeof node.layerId === 'string' && parseOptions.layerDataIndex
            ? parseOptions.layerDataIndex[`inline:${node.layerId}`]
            : undefined;
        if (inline?.kind === 'text') nextNode.text = restoreSourceSpaces(nextNode.text, inline.text);
      }
      applyTextLayerOpacity(node, nextNode, scopedLoopContext, parseOptions.layerDataIndex);
      applyLoopTextGroupOpacity(
        nextNode.style,
        nextNode.layerId,
        loopContext,
        options.parentStyle,
        parseOptions.layerDataIndex,
        nextNode.text
      );
    }

    const { imageDecorations, emptyPaint } = convertNodeImage(
      node,
      nextNode,
      type,
      scopedLoopContext,
      parseOptions,
      options,
      resolvedStyle,
      resolvers
    );

    const decorations = [...(styleEvidence?.decorations?.values || []), ...imageDecorations.values].map<ConvertedNode>(
      (style, index) => ({
        treeKey: `${parseOptions.treePath}/d${index}`,
        id: '',
        type: 'block',
        className: `background-decoration_${index + 1}`,
        style: normalizeLengths({ boxSizing: 'border-box', ...(style as object) }),
        children: [],
      })
    );
    const groupOpacity = appliedGroupOpacityOn(resolvedStyle.style);
    nextNode.style = normalizeLengths(nextNode.style);
    if (groupOpacity !== undefined) markGroupOpacityApplied(nextNode.style, groupOpacity);
    if (textRotationApplied) markRotationBorderOffset(nextNode.style);
    if (!scopedLoopContext && !styleEvidence) {
      const radius = resolveSourceRadius(node, nextNode, parseOptions.layerDataIndex);
      if (radius) nextNode.style.borderRadius = radius;
    }
    // Normalize only the final paint: dropping a source border before conversion
    // would bypass conservative effect checks or discard a converted CSS radius.
    const hasImageBackground = ['background', 'backgroundImage'].some(
      (key) => typeof nextNode.style[key] === 'string' && /url\(/i.test(nextNode.style[key])
    );
    const hasRadius = [
      'borderRadius',
      'borderTopLeftRadius',
      'borderTopRightRadius',
      'borderBottomLeftRadius',
      'borderBottomRightRadius',
    ].some((key) => nextNode.style[key] !== undefined);
    if (hasImageBackground && !hasRadius) delete nextNode.style.border;
    nextNode.style.boxSizing = resolvedStyle.style.boxSizing ?? nextNode.style.boxSizing ?? 'border-box';
    // Restore only a cloned children list; the schema remains untouched for later
    // validation and batch reuse. The style resolver owns the source run proof so
    // the parser read trace stays identical.
    const restoredRuns = resolvedStyle.restoredChildren;
    const childSource = restoredRuns ? { ...node, children: restoredRuns } : node;
    nextNode.children = [
      ...decorations,
      ...(styleEvidence?.flattened
        ? []
        : buildChildren(childSource, scopedLoopContext, parseNode, { ...parseOptions, parentStyle: nextNode.style })),
    ];
    finishNodeChildren(
      childSource,
      nextNode,
      scopedLoopContext,
      resolvedStyle,
      parseOptions,
      decorations,
      emptyPaint,
      resolvers
    );
    // Only a childless block keeps its whole box painted by the border; any
    // content would move when the border stops occupying the content box.
    if (nextNode.type === 'block' && nextNode.children.length === 0)
      collapseCoveredBorderPaint(nextNode.style, nextNode.bounds);
    return nextNode;
  };
  return parseNode;
};
