import type { compileExportedSlice } from '../../../source/export-evidence.mts';
import type { compileExportedArtwork, compileExportedMaskGroup } from '../../../source/export-groups.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';

export interface ExportNode {
  type?: unknown;
  layerId?: unknown;
  rowDims?: Partial<Record<'left' | 'top' | 'width' | 'height', unknown>>;
  style?: Record<string, unknown>;
  styleObj?: unknown;
  props?: { style?: Record<string, unknown>; styleObj?: unknown; src?: unknown; text?: unknown };
  data?: { value?: unknown };
  value?: unknown;
  loopType?: unknown;
  condition?: unknown;
  children?: ExportNode[];
}
// The `export:` slot holds a direct slice; `slice:` holds the mask-group variant.
// Both read views are the producers' own records (type-only import).
export type SliceEvidence = NonNullable<
  ReturnType<typeof compileExportedSlice> | ReturnType<typeof compileExportedMaskGroup>
>;
export type ArtworkEvidence = ReturnType<typeof compileExportedArtwork>[number];
type ExportIndex = VectorFactIndex<'export'> & VectorFactIndex<'artwork'> & VectorFactIndex<'slice'>;
const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const dimensions = ['width', 'height'] as const;
const imageTypes: readonly unknown[] = ['lanhublock', 'lanhuimage'];
const artworkTypes: readonly unknown[] = ['lanhublock', 'lanhuimage', 'lanhutext'];
const inertValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', 'transparent'];
const artworkInertValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', 'transparent', 'visible'];
const opacityValues: readonly unknown[] = [undefined, 1, '1'];
const fitValues: readonly unknown[] = [undefined, 'fill'];
const objectPositions: readonly unknown[] = [undefined, '50% 50%'];
const emptyBackgrounds: readonly unknown[] = [undefined, '', 'none', 'transparent'];
const backgroundPositions: readonly unknown[] = [undefined, '0 0', '0px 0px', '100% 100%'];
const backgroundRepeats: readonly unknown[] = [undefined, 'no-repeat'];
const hasBounds = (node: ExportNode): node is ExportNode & { rowDims: NonNullable<ExportNode['rowDims']> } =>
  Boolean(node.rowDims);

const resolveExportedArtwork = (
  node: ExportNode,
  entry: ArtworkEvidence | null | undefined,
  sourceSchema: ExportNode | null | undefined
) => {
  const style = node.props?.style || node.style || {};
  const pixels = (v: unknown) =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^[+-]?\d+(?:\.\d+)?(?:px)?$/.test(v)
        ? Number(v.replace(/px$/, ''))
        : NaN;
  const close = (a: unknown, b: unknown) => finite(a) && finite(b) && Math.abs(a - b) < 1e-6;
  if (
    !entry ||
    node.type !== 'lanhublock' ||
    !node.children?.length ||
    !hasBounds(node) ||
    !rowKeys.every((key, i) => close(node.rowDims[key], entry.frame[frameKeys[i]])) ||
    !dimensions.every((key) => close(pixels(style[key]), entry.frame[key])) ||
    Object.keys(style).some(
      (key) =>
        /^(?:padding|border|transform|filter|backdropFilter|boxShadow|backgroundColor|backgroundImage|overflow)/.test(
          key
        ) &&
        !(key === 'border' && Reflect.apply(RegExp.prototype.test, /^\d+(?:\.\d+)?px\s+solid\s*$/, [style[key]])) &&
        !artworkInertValues.includes(style[key])
    ) ||
    !opacityValues.includes(style.opacity) ||
    [
      'backgroundPosition',
      'backgroundRepeat',
      'backgroundClip',
      'backgroundOrigin',
      'backgroundBlendMode',
      'clip',
      'clipPath',
      'mask',
      'maskImage',
      'mixBlendMode',
    ].some((key) => style[key] !== undefined)
  )
    return null;
  const match: RegExpExecArray | null = Reflect.apply(
    RegExp.prototype.exec,
    /^url\(\s*(['"]?)(.*?)\1\s*\)\s+([+-]?\d+(?:\.\d+)?px)\s+([+-]?\d+(?:\.\d+)?px)\s+no-repeat$/,
    [style.background || '']
  );
  const size = typeof style.backgroundSize === 'string' ? style.backgroundSize.split(/\s+/).map(pixels) : [];
  if (
    !match ||
    match[2] !== entry.sourceImage ||
    size.length !== 2 ||
    !close(size[0], entry.sourceFrame.width) ||
    !close(size[1], entry.sourceFrame.height) ||
    !close(pixels(match[3]), entry.sourceFrame.x - entry.frame.x) ||
    !close(pixels(match[4]), entry.sourceFrame.y - entry.frame.y)
  )
    return null;
  const ids = new Set<unknown>(entry.layerIds);
  const seen = new Set<unknown>();
  const rasterizedText: string[] = [];
  const drawing = (current: ExportNode | null | undefined): boolean => {
    if (
      !current ||
      !ids.has(current.layerId) ||
      seen.has(current.layerId) ||
      !artworkTypes.includes(current.type) ||
      current.loopType ||
      current.condition ||
      Object.keys(current.styleObj || {}).length ||
      Object.keys(current.props?.styleObj || {}).length ||
      [current.data?.value, current.props?.src, current.props?.text, current.value].some(
        (value) => typeof value === 'string' && /^\s*(?:this\.)?item(?:\.|\[)/.test(value)
      ) ||
      (current.children !== undefined && !Array.isArray(current.children))
    )
      return false;
    if (current.type === 'lanhutext') {
      const text = current.data?.value ?? current.props?.text;
      if (typeof text !== 'string' || !text || text !== entry.textById[current.layerId as PropertyKey]) return false;
      rasterizedText.push(text);
    }
    seen.add(current.layerId);
    return (current.children || []).every(drawing);
  };
  if (!drawing(node)) return null;
  // Only static absolute peers may be consumed: ordinary-flow siblings must keep
  // their space, and independently edited/dynamic labels must stay as real text.
  const consumedNodes: ExportNode[] = [];
  const outside = (current: ExportNode | null | undefined): boolean => {
    if (!current || current === node) return true;
    if (
      current.loopType ||
      current.condition ||
      Object.keys(current.styleObj || {}).length ||
      Object.keys(current.props?.styleObj || {}).length
    )
      return false;
    if (ids.has(current.layerId)) {
      if ((current.props?.style || current.style)?.position !== 'absolute' || !drawing(current)) return false;
      consumedNodes.push(current);
      return true;
    }
    return !Array.isArray(current.children) || current.children.every(outside);
  };
  return outside(sourceSchema) ? { ...entry, consumedNodes, rasterizedText } : null;
};

const resolveExportedSlice = (
  node: ExportNode,
  entry: SliceEvidence | null | undefined,
  sourceSchema: ExportNode | null | undefined
) => {
  const style = node.props?.style || node.style || {};
  const pixels = (v: unknown) =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(v)
        ? Number(v.replace(/px$/, ''))
        : NaN;
  const close = (a: unknown, b: unknown) => finite(a) && finite(b) && Math.abs(a - b) < 1e-6;
  if (
    !entry ||
    !imageTypes.includes(node.type) ||
    !hasBounds(node) ||
    !rowKeys.every((key, i) => close(node.rowDims[key], entry.frame[frameKeys[i]])) ||
    !dimensions.every((key) => close(pixels(style[key]), entry.frame[key])) ||
    Object.keys(style).some(
      (key) =>
        /^(?:padding|border|transform|filter|backdropFilter|boxShadow|backgroundColor|clip|mask|mixBlendMode)/.test(
          key
        ) && !inertValues.includes(style[key])
    ) ||
    !opacityValues.includes(style.opacity)
  )
    return null;
  const sameUrl = (url: unknown) => typeof url === 'string' && [entry.sourceImage, entry.image].includes(url);
  let sourceImage: unknown;
  if (node.type === 'lanhuimage') {
    sourceImage = node.data?.value || node.props?.src || node.value;
    if (
      node.children?.length ||
      !sameUrl(sourceImage) ||
      ['background', 'backgroundImage'].some((key) => style[key] && style[key] !== 'none') ||
      !fitValues.includes(style.objectFit) ||
      !objectPositions.includes(style.objectPosition)
    )
      return null;
  } else {
    const keys = ['background', 'backgroundImage'].filter(
      (key) => typeof style[key] === 'string' && style[key].includes('url(')
    );
    if (
      keys.length !== 1 ||
      ['background', 'backgroundImage'].some((key) => key !== keys[0] && !emptyBackgrounds.includes(style[key]))
    )
      return null;
    const match: RegExpExecArray | null = Reflect.apply(
      RegExp.prototype.exec,
      /^url\(\s*(['"]?)(.*?)\1\s*\)(?:\s+100%\s+no-repeat)?$/,
      [style[keys[0]]]
    );
    const size = typeof style.backgroundSize === 'string' ? style.backgroundSize.split(/\s+/) : [];
    if (
      !match ||
      !sameUrl(match[2]) ||
      size.length !== 2 ||
      !size.every((part, i) => part === '100%' || close(pixels(part), entry.frame[i ? 'height' : 'width'])) ||
      !backgroundPositions.includes(style.backgroundPosition) ||
      !backgroundRepeats.includes(style.backgroundRepeat) ||
      ['backgroundClip', 'backgroundOrigin', 'backgroundBlendMode'].some((key) => style[key] !== undefined)
    )
      return null;
    sourceImage = match[2];
  }
  const ids = new Set<unknown>(entry.layerIds);
  const seen = new Set<unknown>();
  const drawing = (current: ExportNode | null | undefined): boolean => {
    if (
      !current ||
      !ids.has(current.layerId) ||
      seen.has(current.layerId) ||
      !imageTypes.includes(current.type) ||
      current.loopType ||
      current.condition ||
      Object.keys(current.styleObj || {}).length ||
      Object.keys(current.props?.styleObj || {}).length ||
      [current.data?.value, current.props?.src, current.props?.text, current.value].some(
        (value) => typeof value === 'string' && /^\s*(?:this\.)?item(?:\.|\[)/.test(value)
      ) ||
      (current.children !== undefined && !Array.isArray(current.children))
    )
      return false;
    seen.add(current.layerId);
    return (current.children || []).every(drawing);
  };
  const outside = (current: ExportNode | null | undefined): boolean =>
    Boolean(
      current &&
        current !== node &&
        (ids.has(current.layerId) || (Array.isArray(current.children) && current.children.some(outside)))
    );
  return drawing(node) && !outside(sourceSchema) ? { ...entry, sourceImage } : null;
};

// Compiled export evidence is owned by the matching rule, not by the style
// orchestrator. Keep the source records and matched peer references intact.
// Optional branch fields allow the existing direct property reads without
// introducing runtime discriminants or changing getter order.
type MatchedSlice = NonNullable<ReturnType<typeof resolveExportedSlice>>;
type MatchedArtwork = NonNullable<ReturnType<typeof resolveExportedArtwork>>;
export type ExportEvidence = (
  | MatchedSlice
  | MatchedArtwork
  | NonNullable<ReturnType<typeof compileExportedMaskGroup>>
) & {
  direct?: NonNullable<ReturnType<typeof compileExportedSlice>>['direct'];
  paintFrame?: MatchedArtwork['paintFrame'];
  consumedNodes?: MatchedArtwork['consumedNodes'];
  rasterizedText?: MatchedArtwork['rasterizedText'];
  svgPreview?: true;
};

export const resolveExportedMaskGroup = (
  node: ExportNode,
  index: ExportIndex | null | undefined,
  sourceSchema: ExportNode | null | undefined = node
): ExportEvidence | null => {
  const complete = sourceSchema && resolveExportedSlice(node, index?.[`export:${node.layerId}`], sourceSchema);
  if (complete) return complete;
  const artwork = sourceSchema && resolveExportedArtwork(node, index?.[`artwork:${node.layerId}`], sourceSchema);
  if (artwork) return artwork;
  const entry = index?.[`slice:${node.layerId}`];
  const style = node.props?.style || node.style || {};
  const box = node.rowDims;
  const pixels = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
        ? Number(value.replace(/px$/, ''))
        : NaN;
  if (
    !entry ||
    node.type !== 'lanhublock' ||
    !box ||
    !node.children?.length ||
    box.left !== entry.frame.x ||
    box.top !== entry.frame.y ||
    dimensions.some((key) => box[key] !== entry.frame[key] || pixels(style[key]) !== entry.frame[key]) ||
    style.backgroundSize !== '100% 100%' ||
    Object.keys(style).some(
      (key) =>
        /^(?:padding|border|transform|filter|backgroundColor|backgroundImage)/.test(key) &&
        !inertValues.includes(style[key])
    )
  )
    return null;
  const match: RegExpExecArray | null = Reflect.apply(
    RegExp.prototype.exec,
    /^url\(\s*(['"]?)(.*?)\1\s*\)\s+100%\s+no-repeat$/,
    [style.background || '']
  );
  if (!match || match[2] !== entry.sourceImage) return null;
  const ids = new Set<unknown>(entry.layerIds);
  const seen = new Set<unknown>();
  const staticDrawing = (current: ExportNode | null | undefined): boolean => {
    if (
      !current ||
      !ids.has(current.layerId) ||
      seen.has(current.layerId) ||
      !imageTypes.includes(current.type) ||
      current.loopType ||
      current.condition ||
      Object.keys(current.styleObj || {}).length ||
      Object.keys(current.props?.styleObj || {}).length ||
      Reflect.apply(RegExp.prototype.test, /^(?:this\.)?item\./, [current.data?.value || current.props?.src || '']) ||
      (current.children !== undefined && !Array.isArray(current.children))
    )
      return false;
    seen.add(current.layerId);
    return (current.children || []).every(staticDrawing);
  };
  return staticDrawing(node) ? entry : null;
};
