import { roundCssLength } from './css-values.mts';

// DDS dash-segment dialect only; unknown border declarations pass through.
// Accept both a single dash length and comma-separated dash/gap lists
// (e.g. `0.6px 2,2 rgba(...)`), which Lanhu emits from dashPattern arrays.
export const normalizeDashBorder = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const match =
    /^(\d+(?:\.\d+)?(?:px|em|rem|pt)|0)\s+(\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?)*)\s+(#[\da-f]{3,8}|rgba?\([\d.,%\s]+\)|transparent|currentColor)$/i.exec(
      value.trim()
    );
  if (!match) return value;
  const dashSegments = match[2].split(',').map((segment) => Number(segment.trim()));
  if (!dashSegments.every((segment) => Number.isFinite(segment) && segment > 0)) return value;
  if (match[3][0] === '#' && ![4, 5, 7, 9].includes(match[3].length)) return value;
  return `${match[1]} dashed ${match[3]}`;
};
// Explicit style-without-color must stay transparent, not gain currentColor.
// Width-plus-color alone receives solid; other dialects remain unchanged.
export const normalizeBorder = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const colorless =
    /^(\d+(?:\.\d+)?(?:px|em|rem|pt)|0)\s+(solid|dashed|dotted|double|groove|ridge|inset|outset)\s*$/i.exec(value);
  if (colorless) return `${colorless[1]} ${colorless[2]} transparent`;
  const match =
    /^(\d+(?:\.\d+)?(?:px|em|rem|pt)|0)\s+(#[\da-f]{3,8}|rgba?\([\d.,%\s]+\)|transparent|currentColor)$/i.exec(
      value.trim()
    );
  if (!match) return value;
  if (match[2][0] === '#' && ![4, 5, 7, 9].includes(match[2].length)) return value;
  return `${match[1]} solid ${match[2]}`;
};
interface FlexAlignmentStyle {
  justifyContent?: unknown;
  alignItems?: unknown;
  alignContent?: unknown;
  alignSelf?: unknown;
}
const common = [
  'normal',
  'stretch',
  'center',
  'start',
  'end',
  'flex-start',
  'flex-end',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
];
const alignmentKeys: readonly (keyof FlexAlignmentStyle)[] = [
  'justifyContent',
  'alignItems',
  'alignContent',
  'alignSelf',
];
const keywords: Record<keyof FlexAlignmentStyle, ReadonlySet<string>> = {
  justifyContent: new Set([...common, 'left', 'right', 'space-between', 'space-around', 'space-evenly']),
  alignItems: new Set([...common, 'self-start', 'self-end', 'baseline', 'anchor-center']),
  alignContent: new Set([...common, 'baseline', 'space-between', 'space-around', 'space-evenly']),
  alignSelf: new Set([...common, 'auto', 'self-start', 'self-end', 'baseline', 'anchor-center']),
};
export const normalizeFlexAlignment = (style: FlexAlignmentStyle): void => {
  for (const key of alignmentKeys) {
    const value = style[key];
    if (typeof value !== 'string') continue;
    const keyword = value.toLowerCase();
    if (keyword.startsWith('flex-') && keywords[key].has(keyword.slice(5))) style[key] = value.slice(5);
  }
};
const textEnums = new Map<string, string>([
  ['justifyleft', 'left'],
  ['justifycenter', 'center'],
  ['justifyright', 'right'],
  ['justifyjustify', 'justify'],
  ['justifyfull', 'justify'],
  ['justifyall', 'justify'],
]);
export const normalizeTextAlignment = (style: { textAlign?: unknown }): void => {
  const value = style.textAlign;
  if (typeof value !== 'string') return;
  const mapped = textEnums.get(value.trim().toLowerCase());
  if (mapped) style.textAlign = mapped;
};

const lengthKey =
  /^(?:width|height|minWidth|maxWidth|minHeight|maxHeight|left|right|top|bottom|fontSize|lineHeight|letterSpacing|textIndent|gap|rowGap|columnGap|margin(?:Top|Right|Bottom|Left)?|padding(?:Top|Right|Bottom|Left)?|border(?:Width|TopWidth|RightWidth|BottomWidth|LeftWidth|Radius|TopLeftRadius|TopRightRadius|BottomLeftRadius|BottomRightRadius))$/;
export const normalizeLengths = (style: object): Record<string, unknown> =>
  Object.fromEntries<unknown>(
    Object.entries(style).map(([key, value]): [string, unknown] => {
      if (!lengthKey.test(key)) return [key, value];
      // Only clean near-zero/integer numeric noise; do not round all geometry.
      if (typeof value === 'number' && Number.isFinite(value))
        return [
          key,
          Math.abs(value) < 0.0000005 || Math.abs(value - Math.round(value)) < 1e-12 ? roundCssLength(value) : value,
        ];
      if (typeof value !== 'string') return [key, value];
      const token = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(px)?$/i;
      const parts = value
        .trim()
        .split(/\s+/)
        .map((part) => token.exec(part));
      const valid = (part: RegExpExecArray | null): part is RegExpExecArray =>
        part !== null && Number.isFinite(Number(part[1]));
      if (!parts.length || parts.length > 4 || !parts.every(valid)) return [key, value];
      if (parts.length === 1 && !parts[0][2]) return [key, roundCssLength(Number(parts[0][1]))];
      return [
        key,
        parts
          .map(
            (part) =>
              `${roundCssLength(Number(part[1])).toLocaleString('en-US', {
                useGrouping: false,
                maximumFractionDigits: 6,
              })}${part[2] || ''}`
          )
          .join(' '),
      ];
    })
  );
