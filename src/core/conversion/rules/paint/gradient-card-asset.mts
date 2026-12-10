import type { parseCardSvg } from '../../../assets/card-svg.mts';
import { cardPathMatches, cardSvgColorCss } from '../../../assets/card-svg.mts';
import { colorCss, isFiniteNumber as finite } from '../../../style/css-values.mts';

interface Point {
  x: number;
  y: number;
}
interface ColorStop {
  position: number;
  color: Parameters<typeof colorCss>[0];
}
interface Gradient {
  from: Point;
  to: Point;
  colorStops: ColorStop[];
}
interface CardEvidence {
  width: number;
  height: number;
  radius: number;
  thickness: number;
  borderColor: string;
  gradient: Gradient;
}
type FillCompiler = (
  fill: { type: 'gradient'; gradient: Gradient & { type: 'linear' } },
  dimensions: { width: number; height: number }
) => string | null;
const dimensions = ['width', 'height'] as const;

export const compileGradientCardAsset = (
  svg: string,
  { root, nodes, ids }: NonNullable<ReturnType<typeof parseCardSvg>>,
  card: CardEvidence,
  fill_css: FillCompiler
) => {
  const numbers = (value: unknown) =>
    typeof value === 'string'
      ? value
          .trim()
          .split(/[\s,]+/)
          .map(Number)
      : [];
  const viewBox = numbers(root.attributes.viewBox);
  if (
    viewBox.length !== 4 ||
    viewBox.some((value, i) => !finite(value) || Math.abs(value - [0, 0, card.width, card.height][i]) > 1e-6) ||
    dimensions.some(
      (key) =>
        root.attributes[key] !== undefined &&
        (!/^\d+(?:\.\d+)?(?:px)?$/.test(root.attributes[key]) ||
          Math.abs(Number(root.attributes[key].replace(/px$/, '')) - card[key]) > 1e-6)
    )
  )
    return;
  const reference = (value: unknown) =>
    typeof value === 'string' ? value.match(/^url\(\s*(["']?)#([^\s"'()]+)\1\s*\)$/)?.[2] : undefined;
  if (!nodes.some((node) => node.tag === 'g' && ids.get(reference(node.attributes.mask) as string)?.tag === 'mask'))
    return;
  const plates = nodes.filter(
    (node) =>
      ['path', 'rect'].includes(node.tag) &&
      ids.get(reference(node.attributes.fill) as string)?.tag === 'linearGradient' &&
      cardSvgColorCss(node.attributes.stroke) === card.borderColor &&
      Number(node.attributes['stroke-width']) === card.thickness
  );
  if (plates.length !== 1) return;
  const plate = plates[0];
  // The removed plate becomes CSS outside its original SVG ancestors. Only neutral
  // effects and translations that cancel out may be discarded without changing paint.
  let x = 0;
  let y = 0;
  let safeAncestors = true;
  for (let ancestor = plate.parent; ancestor; ancestor = ancestor.parent) {
    const attrs = ancestor.attributes;
    if (
      ancestor !== root &&
      (ancestor.tag !== 'g' ||
        Object.keys(attrs).some(
          (key) =>
            ![
              'id',
              'transform',
              'fill',
              'stroke',
              'stroke-width',
              'fill-rule',
              'opacity',
              'fill-opacity',
              'stroke-opacity',
              'filter',
              'mask',
              'clip-path',
              'display',
              'visibility',
            ].includes(key)
        ))
    ) {
      safeAncestors = false;
      break;
    }
    if (
      ['opacity', 'fill-opacity', 'stroke-opacity'].some(
        (key) => attrs[key] !== undefined && Number(attrs[key]) !== 1
      ) ||
      ['filter', 'mask', 'clip-path'].some((key) => attrs[key] !== undefined && attrs[key] !== 'none') ||
      (attrs.display !== undefined && attrs.display !== 'inline') ||
      (attrs.visibility !== undefined && attrs.visibility !== 'visible')
    ) {
      safeAncestors = false;
      break;
    }
    const transform = attrs.transform || '';
    const translations = [...transform.matchAll(/translate\(\s*([^()]+)\s*\)/g)];
    if (transform.replace(/translate\(\s*([^()]+)\s*\)/g, '').trim()) {
      safeAncestors = false;
      break;
    }
    for (const translation of translations) {
      const offset = numbers(translation[1]);
      if (offset.length < 1 || offset.length > 2 || !offset.every(finite)) {
        safeAncestors = false;
        break;
      }
      x += offset[0];
      y += offset[1] ?? 0;
    }
  }
  if (!safeAncestors || Math.abs(x) > 1e-6 || Math.abs(y) > 1e-6) return;
  const gradient = ids.get(reference(plate.attributes.fill) as string) as typeof plate;
  let safeGradient = true;
  for (let ancestor = gradient.parent; ancestor; ancestor = ancestor.parent) {
    const attrs = ancestor.attributes;
    if (
      (attrs['stop-opacity'] !== undefined && Number(attrs['stop-opacity']) !== 1) ||
      (attrs['color-interpolation'] !== undefined && attrs['color-interpolation'] !== 'sRGB')
    ) {
      safeGradient = false;
      break;
    }
  }
  if (!safeGradient) return;
  const percent = (value: unknown) =>
    typeof value === 'string' && value.endsWith('%') ? Number(value.slice(0, -1)) / 100 : Number(value);
  if (
    Object.keys(gradient.attributes).some(
      (key) => !['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits', 'spreadMethod'].includes(key)
    ) ||
    (gradient.attributes.gradientUnits !== undefined && gradient.attributes.gradientUnits !== 'objectBoundingBox') ||
    (gradient.attributes.spreadMethod !== undefined && gradient.attributes.spreadMethod !== 'pad') ||
    ['x1', 'y1', 'x2', 'y2'].some(
      (key, i) =>
        !finite(percent(gradient.attributes[key])) ||
        Math.abs(
          percent(gradient.attributes[key]) -
            [card.gradient.from.x, card.gradient.from.y, card.gradient.to.x, card.gradient.to.y][i]
        ) > 1e-6
    ) ||
    gradient.children.length !== card.gradient.colorStops.length ||
    gradient.children.some(
      (stop, i) =>
        stop.tag !== 'stop' ||
        !finite(percent(stop.attributes.offset)) ||
        Math.abs(percent(stop.attributes.offset) - card.gradient.colorStops[i].position) > 1e-6 ||
        cardSvgColorCss(
          stop.attributes['stop-color'],
          stop.attributes['stop-opacity'] === undefined ? 1 : Number(stop.attributes['stop-opacity'])
        ) !== colorCss(card.gradient.colorStops[i].color) ||
        Object.keys(stop.attributes).some((key) => !['offset', 'stop-color', 'stop-opacity'].includes(key))
    )
  )
    return;
  const half = card.thickness / 2;
  const attrs = plate.attributes;
  if (
    plate.children.length ||
    Object.keys(attrs).some(
      (key) => !['id', 'd', 'x', 'y', 'width', 'height', 'rx', 'ry', 'stroke', 'stroke-width', 'fill'].includes(key)
    )
  )
    return;
  if (plate.tag === 'path') {
    if (!cardPathMatches(attrs.d, card.width, card.height, card.radius, half)) return;
  } else {
    const geometry = {
      x: half,
      y: half,
      width: card.width - card.thickness,
      height: card.height - card.thickness,
      rx: Math.max(0, card.radius - half),
      ry: Math.max(0, card.radius - half),
    };
    if (
      Object.entries(geometry).some(([key, expected]) => {
        const value = attrs[key] ?? (['rx', 'ry'].includes(key) ? (attrs[key === 'rx' ? 'ry' : 'rx'] ?? 0) : undefined);
        return !finite(Number(value)) || Math.abs(Number(value) - expected) > 1e-6;
      })
    )
      return;
  }
  if (
    plate.attributes.id &&
    nodes.some((node) =>
      Object.values(node.attributes).some(
        (value) => value === `#${plate.attributes.id}` || reference(value) === plate.attributes.id
      )
    )
  )
    return;
  svg = svg.slice(0, plate.start) + svg.slice(plate.end as number);
  const encoded = encodeURIComponent(svg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  // SVG objectBoundingBox coordinates use the stroked plate's centerline bounds.
  // Project them onto the CSS border box while retaining the full decoration SVG.
  const project = (point: Point) => ({
    x: (half + (card.width - card.thickness) * point.x) / card.width,
    y: (half + (card.height - card.thickness) * point.y) / card.height,
  });
  let from = project(card.gradient.from);
  let to = project(card.gradient.to);
  let colorStops = card.gradient.colorStops;
  if (from.x === to.x && from.y > to.y) {
    [from, to] = [to, from];
    colorStops = colorStops
      .slice()
      .reverse()
      .map((stop) => ({ ...stop, position: 1 - stop.position }));
  }
  const background = fill_css(
    { type: 'gradient', gradient: { type: 'linear', from, to, colorStops } },
    { width: card.width, height: card.height }
  );
  if (!background) return;
  return {
    backgroundImage: `url("data:image/svg+xml,${encoded}"), ${background}`,
    backgroundPosition: '0 0, 0 0',
    backgroundSize: '100% 100%, 100% 100%',
    backgroundRepeat: 'no-repeat',
    borderRadius: `${card.radius}px`,
    boxShadow: `inset 0 0 0 ${card.thickness}px ${card.borderColor}`,
  };
};
