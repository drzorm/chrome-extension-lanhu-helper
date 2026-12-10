import { colorCss, isFiniteNumber } from '../../../style/css-values.mts';

interface Effect {
  opacity?: unknown;
  blendMode?: unknown;
}
type Color = Parameters<typeof colorCss>[0];
interface ColorStop {
  position: number;
  color: Color;
}
interface GradientPoint {
  x: number;
  y: number;
}
interface Gradient {
  type?: unknown;
  gradientType?: unknown;
  from: GradientPoint;
  to: GradientPoint;
  colorStops: (ColorStop | null | undefined)[];
}
interface Fill extends Effect {
  type?: unknown;
  fillType?: unknown;
  color?: Color;
  gradient?: Gradient;
}
interface Frame {
  width?: unknown;
  height?: unknown;
}

// Layer opacity is on a different scale; this gate only checks individual effects.
export const supportsVectorEffect = (effect: Effect | null | undefined) =>
  effect &&
  (effect.opacity === undefined || (isFiniteNumber(effect.opacity) && effect.opacity >= 0 && effect.opacity <= 1)) &&
  (effect.blendMode === undefined || effect.blendMode === 0);

export const compileVectorFill = (input: unknown, frame?: Frame | null): string | null => {
  const fill = input as Fill;
  if (!supportsVectorEffect(fill)) return null;
  if (fill.type === 'color' || fill.fillType === 0) return colorCss(fill.color, fill.opacity as number | undefined);
  if (fill.type !== 'gradient' && fill.fillType !== 1) return null;
  const gradient = fill.gradient;
  if (
    !gradient ||
    (gradient.type !== 'linear' && !(gradient.type === undefined && gradient.gradientType === 0)) ||
    (gradient.gradientType !== undefined && gradient.gradientType !== 0) ||
    ![gradient.from?.x, gradient.from?.y, gradient.to?.x, gradient.to?.y].every(isFiniteNumber) ||
    !Array.isArray(gradient.colorStops) ||
    gradient.colorStops.length < 2
  )
    return null;
  const dx = gradient.to.x - gradient.from.x;
  const dy = gradient.to.y - gradient.from.y;
  // Full-span axis gradients do not need geometry; other gradients project stops onto the CSS line.
  const fullVertical =
    dx === 0 && ((gradient.from.y === 0 && gradient.to.y === 1) || (gradient.from.y === 1 && gradient.to.y === 0));
  const fullHorizontal =
    dy === 0 && ((gradient.from.x === 0 && gradient.to.x === 1) || (gradient.from.x === 1 && gradient.to.x === 0));
  let angle = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
  let position = (stop: ColorStop) => stop.position * 100;
  if (!fullVertical && !fullHorizontal) {
    if (!isFiniteNumber(frame?.width) || !isFiniteNumber(frame?.height) || frame.width <= 0 || frame.height <= 0)
      return null;
    const px = dx * frame.width;
    const py = dy * frame.height;
    const distance = Math.hypot(px, py);
    if (!isFiniteNumber(distance) || distance === 0) return null;
    const ux = px / distance;
    const uy = py / distance;
    const length = Math.abs(frame.width * ux) + Math.abs(frame.height * uy);
    const start = (gradient.from.x - 0.5) * frame.width * ux + (gradient.from.y - 0.5) * frame.height * uy + length / 2;
    angle = Math.round(((Math.atan2(px, -py) * 180) / Math.PI) * 1e6) / 1e6;
    position = (stop: ColorStop) => Math.round(((start + stop.position * distance) / length) * 100 * 1e6) / 1e6;
  }
  const stops = gradient.colorStops.slice().sort((a, b) => (a?.position as number) - (b?.position as number));
  if (
    !stops.every(
      (stop) => isFiniteNumber(stop?.position) && stop.position >= 0 && stop.position <= 1 && colorCss(stop.color)
    )
  )
    return null;
  return `linear-gradient(${angle}deg, ${(stops as ColorStop[]).map((stop) => `${colorCss(stop.color, fill.opacity as number | undefined)} ${position(stop)}%`).join(', ')})`;
};
