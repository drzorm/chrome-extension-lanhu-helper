import { appendImageProcess } from '../../../assets/image-url.mts';
import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import { appendExportProcess } from '../../export-image.mts';

type Style = Record<string, unknown>;
interface ParentStyle {
  display?: unknown;
  alignItems?: unknown;
  flexDirection?: unknown;
}
interface OutputView {
  resolvedSrc: unknown;
  scale: number;
  format: string;
}

const rowKeys = ['left', 'top', 'width', 'height'] as const;
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const flexParents: readonly unknown[] = ['flex', 'inline-flex'];
const positions: readonly unknown[] = [undefined, 'static', 'relative'];
const displays: readonly unknown[] = [undefined, 'block'];
const fits: readonly unknown[] = [undefined, 'fill'];
const objectPositions: readonly unknown[] = [undefined, '50% 50%'];
const lockedSizes = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'flexBasis'] as const;
const inertValues: readonly unknown[] = [undefined, 0, '0', '0px', 'none', 'transparent', 'visible'];
const pixels = (value: unknown) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
      ? Number(value.replace(/px$/, ''))
      : Number.NaN;
// A schema image pointing at a layered group export can be wider/taller than
// its logical frame: the source mask clips the exported paint to the frame.
// Draw the bitmap at its native export size from its original origin inside
// the logical box (CSS background clipping handles the overflow), instead of
// letting img object-fit:fill squash the whole export into the smaller box.
export const resolveClippedGroupExportImage = (
  node: SourceNode,
  index: VectorFactIndex<'clippedGroupExport'> | null | undefined,
  style: Style,
  src: unknown,
  parentStyle: ParentStyle | null | undefined,
  output?: OutputView
): Style | null => {
  if (
    node.type !== 'lanhuimage' ||
    node.loopType ||
    node.condition ||
    node.children?.length ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length ||
    typeof src !== 'string' ||
    !/^https:\/\//.test(src) ||
    !parentStyle ||
    !flexParents.includes(parentStyle.display) ||
    /baseline/.test((parentStyle.alignItems as string | undefined) || '') ||
    /baseline/.test((style.alignSelf as string | undefined) || '') ||
    !positions.includes(style.position) ||
    !displays.includes(style.display) ||
    !fits.includes(style.objectFit) ||
    !objectPositions.includes(style.objectPosition) ||
    Object.keys(style).some(
      (key) =>
        /^(?:padding|border|background|transform|filter|backdropFilter|boxShadow|clip|mask|overflow)/.test(key) &&
        key !== 'boxSizing' &&
        !inertValues.includes(style[key])
    ) ||
    lockedSizes.some((key) => style[key] !== undefined)
  )
    return null;
  const entry = readVectorFact(index, 'clippedGroupExport', node.layerId);
  if (!entry || !rowKeys.every((key, i) => node.rowDims?.[key] === Math.round(entry.frame[frameKeys[i]]))) return null;
  // Keep the two reads of each dimension: a changing getter must not pass a
  // comparison against a cached value.
  if (
    !(
      pixels(style.width) > 0 &&
      pixels(style.width) === node.rowDims?.width &&
      pixels(style.height) > 0 &&
      pixels(style.height) === node.rowDims?.height
    )
  )
    return null;
  if (
    ![
      entry.frame.x,
      entry.frame.y,
      entry.frame.width,
      entry.frame.height,
      entry.paint.x,
      entry.paint.y,
      entry.paint.width,
      entry.paint.height,
    ].every(finite)
  )
    return null;
  if (
    output &&
    output.resolvedSrc !== src &&
    output.resolvedSrc !== appendImageProcess(src, entry.paint, output.scale, output.format)
  )
    return null;
  const paintSrc = output ? appendExportProcess(src, entry.paint, output.scale, output.format) : src;
  const main = ((parentStyle.flexDirection as string | undefined) || '').startsWith('column') ? 'Height' : 'Width';
  const mainSize = pixels(style[main.toLowerCase()]);
  if (!finite(mainSize) || mainSize <= 0) return null;
  return {
    background: `url(${JSON.stringify(paintSrc)}) ${entry.paint.x - entry.frame.x}px ${entry.paint.y - entry.frame.y}px no-repeat`,
    backgroundSize: `${entry.paint.width}px ${entry.paint.height}px`,
    backgroundRepeat: 'no-repeat',
    [`min${main}`]: mainSize,
  };
};
