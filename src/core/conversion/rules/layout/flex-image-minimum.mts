import { readSignedPixelLength } from '../../../style/box-lengths.mts';

interface ParentStyle {
  display?: unknown;
  flexDirection?: string;
  width?: unknown;
  height?: unknown;
}
interface ImageStyle {
  position?: unknown;
  flexShrink?: unknown;
  flex?: unknown;
  minHeight?: unknown;
  minWidth?: unknown;
  overflow?: unknown;
  overflowX?: unknown;
  overflowY?: unknown;
}
const includes = (values: readonly unknown[], value: unknown): boolean => values.includes(value);
const positivePixelLength = (value: unknown): boolean => {
  const length = readSignedPixelLength(value);
  return length !== null && length > 0;
};
export const retainsIntrinsicFlexImage = (
  parentStyle: ParentStyle | null | undefined,
  sourceStyle: ImageStyle
): boolean => {
  const main = parentStyle?.flexDirection?.startsWith('column') ? 'Height' : 'Width';
  // A replaced image has an intrinsic automatic flex minimum; a background div
  // does not. Retain the image when a fixed main-size flex parent can shrink it.
  return (
    includes(['flex', 'inline-flex'], parentStyle?.display) &&
    positivePixelLength((parentStyle as ParentStyle)[main === 'Height' ? 'height' : 'width']) &&
    !includes(['absolute', 'fixed'], sourceStyle.position) &&
    !includes([0, '0'], sourceStyle.flexShrink) &&
    sourceStyle.flex !== 'none' &&
    includes([undefined, 'auto'], sourceStyle[`min${main}`]) &&
    includes([undefined, 'visible', 'clip'], sourceStyle.overflow) &&
    includes([undefined, 'visible', 'clip'], sourceStyle[main === 'Height' ? 'overflowY' : 'overflowX'])
  );
};
