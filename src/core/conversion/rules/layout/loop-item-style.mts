import { readVectorFact, type VectorFactIndex } from '../../../source/vector-index.mts';
import { readBoxLengths } from '../../../style/box-lengths.mts';
import { colorCss, isFiniteNumber as finite } from '../../../style/css-values.mts';

type Style = Record<string, unknown>;
interface LoopNode {
  type?: unknown;
  layerId?: unknown;
  loop?: unknown;
  children?: unknown;
  styleObj?: unknown;
  props?: { styleObj?: unknown };
}
const neutral = (value: unknown) =>
  value === undefined || value === null || value === '' || value === 'none' || value === 'transparent';
const colorChannels = (value: unknown): [number, number, number, number] | null => {
  if (typeof value !== 'string') return null;
  const match =
    /^rgba\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)$/.exec(
      value.trim()
    );
  if (!match) return null;
  const channels = match.slice(1).map(Number) as [number, number, number, number];
  return channels.every(finite) ? channels : null;
};
const closeColor = (a: readonly number[], b: readonly number[]) =>
  a.length === 4 && b.length === 4 && a.every((value, index) => Math.abs(value - b[index]) <= 0.01);
const loopItemColorKey = (node: LoopNode): string | null => {
  const records = [node.styleObj, node.props?.styleObj].filter((value) => value !== undefined && value !== null);
  if (!records.length) return null;
  let binding: string | null = null;
  for (const value of records) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const keys = Object.keys(value);
    if (keys.length !== 1 || (keys[0] !== 'background' && keys[0] !== 'backgroundColor')) return null;
    const raw = (value as Record<string, unknown>)[keys[0]];
    const match = typeof raw === 'string' ? /^item\.([A-Za-z_$][\w$]*)$/.exec(raw.trim()) : null;
    if (!match) return null;
    if (binding !== null && binding !== match[1]) return null;
    binding = match[1];
  }
  return binding;
};

// Restore per-item paint that the schema loop template could not carry from the
// source row cells. The proof is published by the source index; this consumer
// only applies a proven border when the loop binding order matches every cell's
// fill color, the node remains an unpainted ellipse border box, and no other
// shadow/border declaration would be overwritten.
export const applyLoopItemStyle = (
  node: LoopNode,
  loopContext: { index?: unknown; scoped?: unknown } | null,
  style: Style,
  index: VectorFactIndex<'loopRow'> | null | undefined
): void => {
  if (
    !node ||
    !loopContext ||
    loopContext.scoped !== true ||
    !Number.isInteger(loopContext.index) ||
    node.type !== 'lanhublock' ||
    typeof node.layerId !== 'string' ||
    !node.layerId ||
    !Array.isArray(node.loop)
  )
    return;
  const fact = readVectorFact(index, 'loopRow', node.layerId);
  if (!fact || !Array.isArray(fact.cells) || fact.cells.length !== node.loop.length) return;
  const current = loopContext.index as number;
  if (current < 0 || current >= fact.cells.length) return;
  const border = fact.cells[current]?.border;
  if (!border) return;
  const key = loopItemColorKey(node);
  if (!key) return;
  for (let position = 0; position < fact.cells.length; position += 1) {
    const item = node.loop[position];
    if (!item || typeof item !== 'object' || Array.isArray(item)) return;
    const color = colorChannels((item as Record<string, unknown>)[key]);
    if (!color || !closeColor(color, fact.cells[position].fill)) return;
  }
  if (
    String(style.borderRadius ?? '').trim() !== '50%' ||
    (style.boxSizing !== undefined && style.boxSizing !== 'border-box') ||
    !neutral(style.border) ||
    !neutral(style.boxShadow) ||
    !neutral(style.outline) ||
    !neutral(style.transform) ||
    !neutral(style.filter) ||
    Object.keys(style).some((name) => /^border(?:Top|Right|Bottom|Left)/.test(name) && !neutral(style[name]))
  )
    return;
  const color = colorCss({
    r: border.color[0],
    g: border.color[1],
    b: border.color[2],
    a: border.color[3],
  });
  if (!color) return;
  const hasChildren = Array.isArray(node.children) ? node.children.length > 0 : Boolean(node.children);
  if (hasChildren) {
    const padding = readBoxLengths(style, 'padding');
    if (!padding || padding.length !== 4 || padding.some((value) => value === null || value < border.thickness)) return;
    const adjusted = (padding as number[]).map((value) => Number((value - border.thickness).toFixed(6)));
    if (Object.hasOwn(style, 'padding'))
      style.padding = `${adjusted[0]}px ${adjusted[1]}px ${adjusted[2]}px ${adjusted[3]}px`;
    const sides = ['Top', 'Right', 'Bottom', 'Left'] as const;
    for (const [index, side] of sides.entries()) {
      const key = `padding${side}` as const;
      if (Object.hasOwn(style, key)) style[key] = `${adjusted[index]}px`;
    }
  }
  style.border = `${border.thickness}px solid ${color}`;
};
