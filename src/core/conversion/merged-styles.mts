import type { SourceFrame as LayerPaintBox } from '../source/shape-facts.mts';
import { readVectorFact, type VectorFactIndex } from '../source/vector-index.mts';
import type { MergedEvidence, MergedRecord, MergedRectanglesEvidence } from '../source/vector-merge-groups.mts';
import {
  parseUnsignedCssPixels as css_pixels,
  isFiniteNumber as finite,
  parseOpaqueRgba,
  roundCssLength as rounded_length,
} from '../style/css-values.mts';
import { renderLayerPaint } from './rules/paint/vector-paint.mts';

type Style = Record<string, unknown>;
interface LayeredNode {
  layerId?: unknown;
  type?: unknown;
  children?: LayeredNode[];
  loopType?: unknown;
  condition?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
const urlPatternGlobal = /url\(\s*(['"]?)(.*?)\1\s*\)/g;
const mergeImage = /\/merge_image\/imgs\/[^/?#]+_mergeImage\.png(?:[?#]|$)/;
const fullBoxShorthand = /^(?:100%|0(?:px)?(?:\s+0(?:px)?)?|center)\s+no-repeat$/;
const dimensions = ['width', 'height'] as const;
const isMergedRectangles = (proof: MergedEvidence): proof is MergedRectanglesEvidence =>
  Object.hasOwn(proof, 'rectangles');
const clipKeys = ['overflow', 'overflowX', 'overflowY', 'clipPath', 'maskImage', 'clip'];
const neutralBorderValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', ''];
const droppedKeys = ['transform', 'filter', 'backdropFilter', 'mask', 'maskImage', 'clipPath', 'outline'];
const nearestPixels = (value: unknown) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
      ? Number(value.replace(/px$/, ''))
      : Number.NaN;

// Coverage is local to the uniform plate rule. A repeated axis has no gaps;
// no-repeat/space with one full-size tile still depends on its actual offset.
const plateCoversBox = (style: Style, frame: LayerPaintBox, remainder: string, uniform: boolean): boolean => {
  const size = style.backgroundSize;
  let width = frame.width;
  let height = frame.height;
  if (size !== undefined && size !== 'auto' && size !== 'cover' && size !== 'contain') {
    if (typeof size !== 'string') return false;
    const parts = size.trim().split(/\s+/);
    if (!parts.length || parts.length > 2) return false;
    const pixels = (token: string, extent: number): number | null => {
      if (token === 'auto') return null;
      const match = /^(\+?(?:\d+(?:\.\d+)?|\.\d+))(px|%)$/.exec(token);
      if (!match) return Number.NaN;
      return Number(match[1]) * (match[2] === '%' ? extent / 100 : 1);
    };
    const w = pixels(parts[0], frame.width);
    const h = pixels(parts[1] ?? 'auto', frame.height);
    width = w ?? (h === null ? frame.width : (h * frame.width) / frame.height);
    height = h ?? (width * frame.height) / frame.width;
  }
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return false;
  // Moving/resizing a tile with a mask edge could bring its border or transparent
  // corner into the middle, even when the tile lattice covers the whole box.
  if (!uniform && (width !== frame.width || height !== frame.height)) return false;
  const repeat = style.backgroundRepeat ?? (remainder ? 'no-repeat' : 'repeat');
  if (typeof repeat !== 'string') return false;
  const repetition = repeat.trim();
  const modes =
    repetition === 'repeat-x'
      ? ['repeat', 'no-repeat']
      : repetition === 'repeat-y'
        ? ['no-repeat', 'repeat']
        : repetition.split(/\s+/);
  if (modes.length === 1) modes.push(modes[0]);
  if (modes.length !== 2 || modes.some((mode) => !['repeat', 'no-repeat', 'round', 'space'].includes(mode)))
    return false;
  const repeats = modes.map((mode) => mode === 'repeat' || mode === 'round');
  if (uniform && repeats.every(Boolean)) return true;
  const position = style.backgroundPosition ?? (remainder ? remainder.replace(/\s+no-repeat$/, '') : '0% 0%');
  if (typeof position !== 'string') return false;
  let tokens = position.trim().split(/\s+/);
  if (tokens.length === 1)
    tokens = ['top', 'bottom'].includes(tokens[0]) ? ['center', tokens[0]] : [tokens[0], 'center'];
  if (tokens.length !== 2) return false;
  if (
    tokens.every((token) => ['left', 'right', 'top', 'bottom', 'center'].includes(token)) &&
    (['top', 'bottom'].includes(tokens[0]) || ['left', 'right'].includes(tokens[1]))
  )
    tokens.reverse();
  const offset = (token: string, extent: number, tile: number, low: string, high: string): number => {
    if (token === low) return 0;
    if (token === high) return extent - tile;
    if (token === 'center') return (extent - tile) / 2;
    const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(px|%)?$/.exec(token);
    if (!match || (match[2] === undefined && Number(match[1]) !== 0)) return Number.NaN;
    return Number(match[1]) * (match[2] === '%' ? (extent - tile) / 100 : 1);
  };
  return [
    { extent: frame.width, tile: width, start: offset(tokens[0], frame.width, width, 'left', 'right') },
    { extent: frame.height, tile: height, start: offset(tokens[1], frame.height, height, 'top', 'bottom') },
  ].every(({ extent, tile, start }, axis) => {
    if (!uniform) return finite(start) && start === 0;
    if (repeats[axis]) return true;
    // space ignores positioning only with two or more tiles. Coverage then
    // requires an exact fit, otherwise the space between tiles remains unpainted.
    if (modes[axis] === 'space' && Math.floor(extent / tile) >= 2) return extent % tile === 0;
    return finite(start) && start <= 0 && start + tile >= extent;
  });
};

// DDS writes merged groups only for shapes the schema already describes as CSS. The
// plate proof, layer paint records and required child ownership stay separate, so a
// merged bitmap never replaces independent children or a stroke it does not carry.
export const resolveMergedStyles = (
  value: unknown,
  index: VectorFactIndex<'merge'> | null | undefined,
  layerId: unknown,
  originalStyle: Style = {},
  children: LayeredNode[] = []
): Style | null => {
  if (typeof value !== 'string' || !index || !layerId) return null;
  const urls = [...value.matchAll(urlPatternGlobal)];
  if (urls.length !== 1 || !mergeImage.test(urls[0][2])) return null;
  const merged = readVectorFact(index, 'merge', layerId);
  const remainder = value.replace(urls[0][0], '').trim();
  // Loop-bound Lanhu card backgrounds use a shorthand, not a bare image URL.
  // Full-box positioning is harmless only for the responsive panel rules.
  if (
    remainder &&
    (!(merged?.responsive || merged?.layerPaint || merged?.plate || (merged && Object.hasOwn(merged, 'rectangles'))) ||
      !fullBoxShorthand.test(remainder))
  )
    return null;
  if (
    !merged ||
    (originalStyle.transform && originalStyle.transform !== 'none') ||
    (originalStyle.filter && originalStyle.filter !== 'none') ||
    (originalStyle.opacity !== undefined && Number(originalStyle.opacity) !== 1)
  )
    return null;
  if (merged.plate) {
    const ids = new Set<unknown>();
    const visit = (node: LayeredNode | null | undefined): void => {
      if (node?.layerId) ids.add(node.layerId);
      (node?.children || []).forEach(visit);
    };
    children.forEach(visit);
    const owned = (record: MergedRecord) => record.owners.some((id) => ids.has(id));
    const records = (merged.records || []).filter((record) => !owned(record));
    // Every remaining paint has to be the plate colour, and it has to cover the node box.
    const plate = records.find(
      (record) =>
        record.color === merged.plate?.color &&
        Boolean(record.box) &&
        (record.box as LayerPaintBox).x <= merged.frame.x + 1e-6 &&
        (record.box as LayerPaintBox).y <= merged.frame.y + 1e-6 &&
        (record.box as LayerPaintBox).x + (record.box as LayerPaintBox).width >=
          merged.frame.x + merged.frame.width - 1e-6 &&
        (record.box as LayerPaintBox).y + (record.box as LayerPaintBox).height >=
          merged.frame.y + merged.frame.height - 1e-6
    );
    if (!plate) return null;
    if (records.some((record) => record.text || !record.color || record.color !== merged.plate?.color)) {
      const fallback = merged.rectangleFallback;
      return fallback ? renderMergedRectangles(fallback, originalStyle, children, remainder) : null;
    }
    if (dimensions.some((key) => css_pixels(originalStyle[key]) !== merged.frame[key])) return null;
    // The stroke and radius are only CSS if the node already declares them; every other
    // paint the mask contributes would be lost with the bitmap.
    const border = merged.plate.border;
    const declared = originalStyle.border === undefined ? null : String(originalStyle.border).trim();
    if (
      border
        ? declared !== `${border.width}px solid ${border.color}`
        : declared !== null && !['none', '0', '0px'].includes(declared)
    )
      return null;
    const radii = String(originalStyle.borderRadius ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (
      radii.length
        ? radii.length > 4 || !radii.every((value) => css_pixels(value) === merged.plate?.radius)
        : merged.plate.radius !== 0
    )
      return null;
    if (
      [...droppedKeys, 'boxShadow', 'mixBlendMode', 'isolation'].some(
        (key) => originalStyle[key] !== undefined && !['none', ''].includes(String(originalStyle[key]).trim())
      ) ||
      // Any per-side or per-corner shorthand would paint part of the mask the bitmap carries.
      Object.keys(originalStyle).some(
        (key) =>
          /^border/.test(key) &&
          !['border', 'borderRadius'].includes(key) &&
          !neutralBorderValues.includes(originalStyle[key])
      )
    )
      return null;
    if (!plateCoversBox(originalStyle, merged.frame, remainder, !border && merged.plate.radius === 0)) return null;
    // The mask clips its following siblings, so the source rounded clip stays on the node.
    const clip = !clipKeys.some((key) => originalStyle[key] !== undefined);
    return { background: merged.plate.color, ...(clip ? { overflow: 'hidden' } : {}) };
  }
  if (merged.layerPaint) return renderLayerPaint(merged.layerPaint, originalStyle, children, remainder);
  if (isMergedRectangles(merged)) return renderMergedRectangles(merged, originalStyle, children, remainder);
  if (merged.requiredLayerIds) {
    const ids = new Set<unknown>();
    const visit = (node: LayeredNode | null | undefined): void => {
      if (node?.layerId) ids.add(node.layerId);
      (node?.children || []).forEach(visit);
    };
    children.forEach(visit);
    if (
      !merged.requiredLayerIds.every((id) => ids.has(id)) ||
      (merged.excludedLayerIds || []).some((id) => ids.has(id))
    )
      return null;
  }
  if (merged.textLayerIds) {
    const textIds = new Set<unknown>();
    const visit = (node: LayeredNode | null | undefined): void => {
      if (node?.type === 'lanhutext') textIds.add(node.layerId);
      if (Array.isArray(node?.children)) node.children.forEach(visit);
    };
    children.forEach(visit);
    if (!merged.textLayerIds.every((id) => textIds.has(id))) return null;
  }
  if (merged.responsive) {
    if (originalStyle.backgroundSize !== undefined && originalStyle.backgroundSize !== '100% 100%') return null;
    if (
      (originalStyle.border && originalStyle.border !== 'none') ||
      (originalStyle.boxShadow && originalStyle.boxShadow !== 'none') ||
      dimensions.some(
        (key) =>
          originalStyle[key] !== undefined &&
          originalStyle[key] !== 'auto' &&
          originalStyle[key] !== '100%' &&
          (!finite(nearestPixels(originalStyle[key])) || nearestPixels(originalStyle[key]) <= 0)
      )
    )
      return null;
  } else {
    // A crop whose paint starts at the box origin may size to the painted crop.
    const sizes: Pick<LayerPaintBox, 'width' | 'height'>[] = [merged.frame];
    if (merged.styles.backgroundPosition === '0px 0px' && typeof merged.styles.backgroundSize === 'string') {
      const [sizeWidth, sizeHeight] = merged.styles.backgroundSize.split(' ').map(nearestPixels);
      if (finite(sizeWidth) && finite(sizeHeight)) sizes.push({ width: sizeWidth, height: sizeHeight });
    }
    if (
      !sizes.some((box) =>
        dimensions.every(
          (key) =>
            finite(nearestPixels(originalStyle[key])) && Math.abs(nearestPixels(originalStyle[key]) - box[key]) <= 1e-6
        )
      )
    )
      return null;
  }
  return { ...merged.styles };
};

const neutralRectangleSpacing: readonly unknown[] = [undefined, 0, '0', '0px', 'none', ''];

const renderMergedRectangles = (
  proof: MergedRectanglesEvidence,
  style: Style,
  children: LayeredNode[],
  remainder: string
): Style | null => {
  const maskPaint = proof.maskPaint;
  if (maskPaint) {
    const shadow = /^(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+0px\s+0px\s+(rgba\([^)]*\))$/.exec(
      String(style.boxShadow ?? '').trim()
    );
    const radii = String(style.borderRadius ?? '0px')
      .trim()
      .split(/\s+/);
    if (
      style.border !== `1px solid ${maskPaint.borderColor}` ||
      !shadow ||
      Number(shadow[1]) !== maskPaint.offsetX ||
      Number(shadow[2]) !== maskPaint.offsetY ||
      JSON.stringify(parseOpaqueRgba(shadow[3])) !== JSON.stringify(parseOpaqueRgba(maskPaint.shadowColor)) ||
      !radii.length ||
      radii.length > 4 ||
      radii.some((value) => css_pixels(value) !== maskPaint.radius)
    )
      return null;
  }
  if (
    (remainder && !['100% no-repeat', '0 0 no-repeat', '0px 0px no-repeat', 'center no-repeat'].includes(remainder)) ||
    dimensions.some((key) => css_pixels(style[key]) !== proof.frame[key]) ||
    ['transform', 'filter', 'backdropFilter', 'mask', 'maskImage', 'clipPath', 'clip', 'outline', 'boxShadow'].some(
      (key) =>
        !(maskPaint && key === 'boxShadow') && style[key] !== undefined && style[key] !== 'none' && style[key] !== ''
    ) ||
    ['backgroundBlendMode', 'mixBlendMode'].some((key) => style[key] !== undefined && style[key] !== 'normal') ||
    (style.isolation !== undefined && style.isolation !== 'auto') ||
    Object.keys(style).some(
      (key) =>
        /^(?:border|padding)/.test(key) &&
        !(maskPaint && ['border', 'borderRadius'].includes(key)) &&
        !neutralRectangleSpacing.includes(style[key])
    ) ||
    (style.backgroundSize !== undefined && style.backgroundSize !== '100% 100%') ||
    (style.backgroundPosition !== undefined &&
      !['0 0', '0px 0px', '0% 0%'].includes(String(style.backgroundPosition))) ||
    (style.backgroundRepeat !== undefined && style.backgroundRepeat !== 'no-repeat') ||
    (style.backgroundOrigin !== undefined && style.backgroundOrigin !== 'border-box') ||
    (style.backgroundClip !== undefined && style.backgroundClip !== 'border-box') ||
    ['overflow', 'overflowX', 'overflowY'].some((key) => style[key] !== undefined && style[key] !== 'hidden')
  )
    return null;
  const ids = new Set<unknown>();
  let dynamic = false;
  const visit = (node: LayeredNode) => {
    if (
      node.loopType ||
      node.condition ||
      Object.keys(node.styleObj || {}).length ||
      Object.keys(node.props?.styleObj || {}).length
    )
      dynamic = true;
    if (node.layerId) ids.add(node.layerId);
    node.children?.forEach(visit);
  };
  children.forEach(visit);
  if (dynamic) return null;
  const records = proof.rectangles.filter((record) => !record.owners.some((owner) => ids.has(owner)));
  if (!records.length || records.length > 8 || records.some((record) => !record.color || !record.box)) return null;
  const first = records[0];
  const full = records.find(
    (record) =>
      record.box?.x === proof.frame.x &&
      record.box.y === proof.frame.y &&
      record.box.width === proof.frame.width &&
      record.box.height === proof.frame.height
  );
  const sameColour = records.every((record) => record.color === first.color);
  // Keep the existing plain full-colour collapse byte-identical. Painted masks
  // still need their clipped stroke/shadow even with an opaque middle.
  if (!maskPaint && full && sameColour) return { background: full.color, overflow: 'hidden' };
  // All boxes have just passed the missing-box gate above. These are producer
  // facts, not schema geometry inferred from the screenshot.
  const boxes = records.map((record) => record.box as LayerPaintBox);
  const backdrop = full === first;
  const opposingBars = (indices: number[], middle?: number) =>
    (
      [
        ['x', 'width', 'y', 'height'],
        ['y', 'height', 'x', 'width'],
      ] as const
    ).some(([axis, size, cross, span]) => {
      if (
        indices.length !== 2 ||
        !indices.every(
          (i) =>
            boxes[i][cross] === proof.frame[cross] &&
            boxes[i][span] === proof.frame[span] &&
            boxes[i][size] < proof.frame[size]
        )
      )
        return false;
      const low = indices.find((i) => boxes[i][axis] === proof.frame[axis]);
      const high = indices.find((i) => boxes[i][axis] + boxes[i][size] === proof.frame[axis] + proof.frame[size]);
      if (low === undefined || high === undefined || low === high || records[low].color !== records[high].color)
        return false;
      const start = boxes[low][axis] + boxes[low][size];
      const end = boxes[high][axis];
      if (start > end) return false;
      return (
        middle === undefined ||
        (boxes[middle][cross] === proof.frame[cross] &&
          boxes[middle][span] === proof.frame[span] &&
          boxes[middle][axis] === start &&
          boxes[middle][size] === end - start)
      );
    });
  // Direction is read from coordinates, not layer names. A differently coloured
  // middle must be a complete disjoint partition, or the first full-frame opaque
  // backdrop under two non-overlapping bars. Never sort/reorder the source paint.
  const stripLayout =
    records.length === 2
      ? opposingBars([0, 1])
      : records.length === 3 &&
        ((backdrop && opposingBars([1, 2])) ||
          [0, 1, 2].some((middle) =>
            opposingBars(
              [0, 1, 2].filter((i) => i !== middle),
              middle
            )
          ));
  if ((maskPaint || !sameColour) && !stripLayout) return null;
  const fragments = backdrop ? records.slice(1) : records;
  if (
    records.some((record) => !Object.values(record.box as LayerPaintBox).every(Number.isInteger)) ||
    fragments.some((record, i) => {
      const box = record.box;
      if (!box || !Object.values(box).every(Number.isInteger)) return true;
      return fragments.slice(i + 1).some((other) => {
        const next = other.box;
        return (
          next &&
          box.x < next.x + next.width &&
          next.x < box.x + box.width &&
          box.y < next.y + next.height &&
          next.y < box.y + box.height
        );
      });
    })
  )
    return null;
  const paints = [...records].reverse().map((record) => ({
    color: record.color,
    width: record.box?.width,
    height: record.box?.height,
    x: rounded_length((record.box?.x ?? 0) - proof.frame.x),
    y: rounded_length((record.box?.y ?? 0) - proof.frame.y),
  }));
  if (maskPaint) {
    const { width, height } = proof.frame;
    // Only the inner half of the 1px centred stroke falls inside this clipped
    // merge. The translated stroke shadow also has an interior edge opposite
    // its displacement; an outer box-shadow alone cannot reproduce that ring.
    for (const [x, y, w, h] of [
      [0, 0, 0.5, height],
      [width - 0.5, 0, 0.5, height],
      [0, 0, width, 0.5],
      [0, height - 0.5, width, 0.5],
    ])
      paints.push({ color: maskPaint.borderColor, x, y, width: w, height: h });
    const { offsetX: dx, offsetY: dy } = maskPaint;
    const shadowEdges =
      dx !== 0
        ? [
            [dx > 0 ? 0.5 : width - 1.5, 0, 1, height],
            [dx, 0, width, 0.5],
            [dx, height - 0.5, width, 0.5],
          ]
        : [
            [0, dy > 0 ? 0.5 : height - 1.5, width, 1],
            [0, dy, 0.5, height],
            [width - 0.5, dy, 0.5, height],
          ];
    for (const [x, y, w, h] of shadowEdges) paints.push({ color: maskPaint.shadowColor, x, y, width: w, height: h });
  }
  return {
    ...(maskPaint ? { border: '1px solid transparent' } : {}),
    backgroundImage: paints.map((paint) => `linear-gradient(${paint.color}, ${paint.color})`).join(', '),
    backgroundSize: paints.map((paint) => `${paint.width}px ${paint.height}px`).join(', '),
    backgroundPosition: paints.map((paint) => `${paint.x}px ${paint.y}px`).join(', '),
    backgroundRepeat: 'no-repeat',
    backgroundOrigin: 'border-box',
    ...(maskPaint ? { backgroundClip: 'border-box' } : {}),
    overflow: 'hidden',
  };
};
