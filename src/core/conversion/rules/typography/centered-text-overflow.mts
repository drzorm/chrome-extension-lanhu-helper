import type { DdsNode as SourceNode } from '../../../source/adapters/dds-conversion.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import { readVectorFact } from '../../../source/vector-index.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import type { ConvertedNode } from '../../converted-node.mts';

const pixels = (value: unknown) =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value.trim())
      ? Number(value.trim().replace(/px$/, ''))
      : Number.NaN;
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const noPadding = (style: Record<string, unknown>) =>
  style.padding === undefined &&
  style.paddingTop === undefined &&
  style.paddingRight === undefined &&
  style.paddingBottom === undefined &&
  style.paddingLeft === undefined;

// A centered source text layer whose proven text width exceeds its fixed box
// must keep its overflow centered. Chrome keeps an overflowing line start-
// aligned under text-align:center; a flex container centers the anonymous text
// item inside the unchanged box without altering layout dimensions or margins.
// When the source ink box is asymmetric by more than 1px around the advance
// center, padding on the opposite side (with border-box) shifts the centered
// content without changing the outer box; <=1px is glyph sidebearing/rounding
// noise and stays advance-centered.
export const applyCenteredTextOverflow = (
  node: SourceNode,
  rendered: ConvertedNode,
  index: VectorFactIndex<'centeredTextOverflow'> | null | undefined
): void => {
  if (rendered.type !== 'text' || rendered.children.length) return;
  const entry = readVectorFact(index, 'centeredTextOverflow', node.layerId);
  if (!entry) return;
  if (
    node.loopType ||
    node.condition ||
    Object.keys(node.styleObj || {}).length ||
    Object.keys(node.props?.styleObj || {}).length
  )
    return;
  if (typeof rendered.text !== 'string' || rendered.text !== entry.text) return;
  const style = rendered.style;
  if (style.whiteSpace !== 'nowrap' || style.textAlign !== 'center' || style.display !== 'inline') return;
  if (!finite(entry.inkShiftX)) return;
  if (
    style.backgroundImage !== undefined ||
    style.WebkitBackgroundClip !== undefined ||
    style.WebkitTextFillColor !== undefined ||
    style.transform !== undefined ||
    style.filter !== undefined
  )
    return;
  const width = pixels(style.width);
  const height = pixels(style.height);
  if (!finite(width) || !finite(height)) return;
  if (Math.abs(width - entry.frame.width) > 0.5 || Math.abs(height - entry.frame.height) > 0.5) return;
  const shift = entry.inkShiftX;
  if (Math.abs(shift) > 1) {
    if (style.boxSizing !== 'border-box' || !noPadding(style)) return;
  }
  style.display = 'flex';
  style.justifyContent = 'center';
  if (Math.abs(shift) > 1) {
    if (shift > 0) style.paddingLeft = round6(2 * shift);
    else style.paddingRight = round6(-2 * shift);
  }
};
