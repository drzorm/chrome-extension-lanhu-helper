import type { SourcePaint } from '../../../source/paint-normalization.mts';
import { isFiniteNumber as finite } from '../../../style/css-values.mts';
import { compileVectorFill as fill_css, supportsVectorEffect as supported_effect } from './vector-fill.mts';

const inside: readonly unknown[] = ['inside', '内边框', '内部'];
const outside: readonly unknown[] = ['outside', '外边框', '外部'];
const center: readonly unknown[] = ['center', '中心边框'];

export const sameBorderPaint = (left: SourcePaint, right: SourcePaint, frame?: Parameters<typeof fill_css>[1]) => {
  if (
    !supported_effect(left) ||
    !supported_effect(right) ||
    left.type !== right.type ||
    !finite(left.thickness) ||
    left.thickness !== right.thickness
  )
    return false;
  const position = (value: unknown) =>
    inside.includes(value) ? 'inside' : outside.includes(value) ? 'outside' : center.includes(value) ? 'center' : value;
  const paint = fill_css(left, frame);
  return Boolean(paint) && paint === fill_css(right, frame) && position(left.position) === position(right.position);
};
