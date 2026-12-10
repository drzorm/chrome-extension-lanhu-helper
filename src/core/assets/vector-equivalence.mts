import { enabledSourceEffects as enabled } from '../source/shape-facts.mts';
import { isFiniteNumber as finite } from '../style/css-values.mts';

// Mixed wire slots are not necessarily resource layers. These are local read
// views only, not validators or a cast of the whole slot to compiled paint.
interface UrlSource {
  ddsImage?: { imageUrl?: unknown };
}
type RawFrame = Partial<Record<'x' | 'y' | 'width' | 'height', unknown>>;
interface GeometrySource {
  layerOriginFrame?: RawFrame;
  ddsOriginFrame?: RawFrame;
}
interface RelativeSource {
  cssSideBar?: unknown;
  cssLayerPaint?: unknown;
}
interface RelativeRecords {
  records: { box?: unknown; paint?: unknown; text?: unknown; maskClipped?: unknown }[];
}
interface PaintPresenceSource {
  type?: unknown;
  blur?: { isEnabled?: unknown };
  layers?: unknown;
  fills?: unknown;
  borders?: unknown;
  shadow?: unknown;
}
interface CardSource {
  gradientCard?: unknown;
}
type Style = Record<string, unknown>;
type PaintCompiler = (value: string, index: Record<PropertyKey, unknown>) => Style | null;
const effectKeys = ['fills', 'borders', 'shadow'] as const;

// URL identity alone is not sufficient. This is the vector alias arbitration
// policy, distinct from DDS AssetIndex's rank/ambiguity rules.
export const createVectorPaintEquivalence = (resolveVectorStyles: PaintCompiler) => {
  const sameVector = (a: unknown, b: unknown) => {
    // No typeof/object filter: primitive prototypes and accessor failures retain
    // the same observable reads as the optional-chain query.
    const url = (a as UrlSource | null | undefined)?.ddsImage?.imageUrl;
    if (!url || url !== (b as UrlSource | null | undefined)?.ddsImage?.imageUrl) return false;
    // Probe the paint only; whether the slice covers a CSS box is checked against the
    // node style when the slice is actually used.
    const styles = [a, b].map((layer) => resolveVectorStyles(`url("${url}")`, { [url as PropertyKey]: layer }));
    // A uniform solid paint does not depend on where the export is reused, so one solid
    // slice can serve every instance even when the instances sit at other positions.
    const flatSolid = (style: Style | null): style is Style =>
      Boolean(style && Object.keys(style).length === 1 && /^rgba\(/.test(String(style.background || '')));
    if (styles.every(flatSolid) && styles[0].background === styles[1].background) return true;
    const geometry = (layer: GeometrySource) => {
      const frame = layer.layerOriginFrame;
      const exported = layer.ddsOriginFrame;
      return [
        frame?.width,
        frame?.height,
        exported?.width,
        exported?.height,
        frame && exported ? (frame.x as number) - (exported.x as number) : null,
        frame && exported ? (frame.y as number) - (exported.y as number) : null,
      ];
    };
    // Relative paints (side bars, compiled layer decorations) do not depend on the
    // instance position, so reused exports with identical relative records agree.
    const relative = (layer: RelativeSource) =>
      layer.cssSideBar
        ? JSON.stringify(layer.cssSideBar)
        : layer.cssLayerPaint
          ? JSON.stringify(
              // Keep the direct records.map operation and its native failures.
              (layer.cssLayerPaint as RelativeRecords).records.map((record) => [
                record.box,
                record.paint,
                record.text === true,
                record.maskClipped === true,
              ])
            )
          : null;
    const leftRelative = relative(a as RelativeSource);
    if (leftRelative !== null && leftRelative === relative(b as RelativeSource)) return true;
    const left = geometry(a as GeometrySource);
    const right = geometry(b as GeometrySource);
    const unpainted = (layer: PaintPresenceSource) =>
      layer?.type === 'shape' &&
      !layer.blur?.isEnabled &&
      (!layer.layers || (Array.isArray(layer.layers) && !layer.layers.length)) &&
      effectKeys.every(
        (key) => layer[key] === undefined || (Array.isArray(layer[key]) && enabled(layer[key]).length === 0)
      );
    const samePaint =
      unpainted(a as PaintPresenceSource) && unpainted(b as PaintPresenceSource)
        ? true
        : (a as CardSource).gradientCard && (b as CardSource).gradientCard
          ? JSON.stringify((a as CardSource).gradientCard) === JSON.stringify((b as CardSource).gradientCard)
          : styles.every(Boolean) && JSON.stringify(styles[0]) === JSON.stringify(styles[1]);
    return (
      samePaint &&
      left.every(
        (value, i) => value === right[i] || (finite(value) && finite(right[i]) && Math.abs(value - right[i]) <= 1e-6)
      )
    );
  };

  return sameVector;
};
