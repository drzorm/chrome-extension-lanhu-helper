import { matchesBitmapPixels } from '../../core/assets/bitmap-pixels.mts';
import { parseCardSvg } from '../../core/assets/card-svg.mts';
import { compileGradientCardAsset } from '../../core/conversion/rules/paint/gradient-card-asset.mts';
import { compileVectorFill } from '../../core/conversion/rules/paint/vector-fill.mts';
import { compileSimpleSvgSlice, uniformOpaqueColor } from '../../core/source/image-facts.mts';
import { publishVerifiedVectorAliases, VECTOR_CONFLICTS } from '../../core/source/vector-aliases.mts';
import type { VectorFactIndex } from '../../core/source/vector-index.mts';
import { createVectorUrlKeys } from '../../core/source/vector-url-keys.mts';
import { isFiniteNumber as finite } from '../../core/style/css-values.mts';
import { resolveVectorStyles } from '../vector-composition.mts';
import { createVectorAssetLoader } from './vector-asset-loader.mts';

type Color = { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
interface LayerEffect {
  isEnabled?: unknown;
  type?: unknown;
  color?: Color;
  opacity?: unknown;
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
type Frame = Record<(typeof frameKeys)[number], number>;
const effectKeys = ['fills', 'borders', 'shadow'] as const;
interface VerificationLayer {
  gradientCard?: Parameters<typeof compileGradientCardAsset>[2] & { svgUrl: string };
  gradientCardStyles?: ReturnType<typeof compileGradientCardAsset>;
  ddsType?: unknown;
  type?: unknown;
  id?: unknown;
  isSlice?: unknown;
  width?: unknown;
  height?: unknown;
  images?: { svg?: unknown } | null;
  ddsImages?: { orgUrl?: unknown } | null;
  fills?: unknown;
  borders?: unknown;
  shadow?: unknown;
  opacity?: unknown;
  hasClippingMask?: unknown;
  blur?: { isEnabled?: unknown };
  layerOriginFrame?: Frame;
  ddsOriginFrame?: Frame;
  ddsImage?: { imageUrl?: unknown };
}
// The mixed dictionary is still probed through the existing optional layer
// fields; fact publication separately checks the producer-owned slot records.
type VerificationAliases = Record<string, VerificationLayer | null | undefined>;
type VerificationIndex = VerificationAliases &
  VectorFactIndex<'svgSlice' | 'plainColor'> & {
    [VECTOR_CONFLICTS]?: Map<string, (VerificationLayer | null | undefined)[]>;
  };
const lookupKeys = createVectorUrlKeys((value) => new URL(value));
const enabled = (items: unknown): (LayerEffect | null | undefined)[] =>
  Array.isArray(items) ? items.filter((item: LayerEffect | null | undefined) => item?.isEnabled !== false) : [];
const isInteger = (value: unknown): value is number => Number.isInteger(value);

const verifyInParallel = async <Layer,>(
  layers: Layer[],
  concurrency: number,
  verify: (layer: Layer) => Promise<void>
) => {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, layers.length) }, async () => {
      while (cursor < layers.length) await verify(layers[cursor++]);
    })
  );
};

const verifyGradientCardGroups = async (
  index: VerificationIndex,
  loadAsset: ReturnType<typeof createVectorAssetLoader>,
  concurrency: number
) => {
  if (!index || typeof loadAsset !== 'function') return index;
  await verifyInParallel(
    [...new Set(Object.values(index as VerificationAliases))].filter((layer) => layer?.gradientCard),
    concurrency,
    async (layer) => {
      if (!layer?.gradientCard) return;
      try {
        const svg = (await loadAsset(layer.gradientCard.svgUrl, 'text')) as string | null;
        if (svg === null) return;
        const parsed = parseCardSvg(svg);
        if (!parsed) return;
        const styles = compileGradientCardAsset(svg, parsed, layer.gradientCard, compileVectorFill);
        if (styles) layer.gradientCardStyles = styles;
      } catch {
        // A failed or unrecognized SVG must leave the original bitmap untouched.
      }
    }
  );
  return index;
};

const sourceLayers = (index: VerificationIndex): VerificationLayer[] => {
  const seen = new Set<VerificationLayer>();
  const layers: VerificationLayer[] = [];
  const add = (value: VerificationLayer | null | undefined) => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || seen.has(value)) return;
    seen.add(value);
    layers.push(value);
  };
  for (const value of Object.values(index)) add(value);
  // Conflicted URL aliases keep their layers only in the runtime conflict map;
  // both background facts are verified from these raw layers before the map is
  // stripped at the persistence boundary (the index is stored as JSON, never sent to Content).
  for (const values of (index[VECTOR_CONFLICTS] || new Map()).values()) {
    for (const value of values) add(value);
  }
  return layers;
};

const verifySvgSlices = async (
  index: VerificationIndex,
  loadAsset: ReturnType<typeof createVectorAssetLoader>,
  layers: VerificationLayer[],
  concurrency: number
) => {
  const seen = new Set<string>();
  const candidates = layers.filter((layer) => {
    const svgUrl = layer.images?.svg;
    if (
      layer.type !== 'layerSection' ||
      layer.isSlice !== true ||
      typeof svgUrl !== 'string' ||
      typeof layer.ddsImages?.orgUrl !== 'string' ||
      !finite(layer.width) ||
      !finite(layer.height) ||
      layer.width <= 0 ||
      layer.height <= 0 ||
      (typeof layer.id !== 'string' && typeof layer.id !== 'number') ||
      seen.has(svgUrl)
    )
      return false;
    seen.add(svgUrl);
    return true;
  });
  await verifyInParallel(candidates, concurrency, async (layer) => {
    try {
      const image = layer.ddsImages?.orgUrl as string;
      const svgUrl = layer.images?.svg as string;
      const svg = await loadAsset(svgUrl, 'text');
      if (typeof svg !== 'string') return;
      const result = compileSimpleSvgSlice(svg, {
        width: layer.width as number,
        height: layer.height as number,
        encode: btoa,
      });
      if (!result) return;
      index[`svgSlice:${layer.id}`] = {
        image,
        svgUrl,
        background: result.background,
        width: result.width,
        height: result.height,
        viewBox: result.viewBox,
        ...(result.css ? { css: result.css } : {}),
      };
    } catch {
      // Keep the original bitmap when the SVG cannot be read or proven simple.
    }
  });
};

const verifyPlainBackgrounds = async (
  index: VerificationIndex,
  loadAsset: ReturnType<typeof createVectorAssetLoader>,
  layers: VerificationLayer[],
  concurrency: number
) => {
  const seen = new Set<string>();
  const candidates = layers.filter((layer) => {
    const image = layer.ddsImages?.orgUrl;
    if (layer.type !== 'backgroundLayer' || typeof image !== 'string' || seen.has(image)) return false;
    seen.add(image);
    return true;
  });
  await verifyInParallel(candidates, concurrency, async (layer) => {
    let bitmap: ImageBitmap | undefined;
    try {
      const image = layer.ddsImages?.orgUrl;
      const width = layer.width;
      const height = layer.height;
      const id = layer.id;
      if (
        typeof image !== 'string' ||
        !finite(width) ||
        !finite(height) ||
        width <= 0 ||
        height <= 0 ||
        (typeof id !== 'string' && typeof id !== 'number')
      )
        return;
      const blob = await loadAsset(image, 'blob');
      if (blob === null) return;
      bitmap = await globalThis.createImageBitmap(blob as Blob);
      if (bitmap.width !== width || bitmap.height !== height) return;
      const canvas = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      context.drawImage(bitmap, 0, 0);
      const color = uniformOpaqueColor(context.getImageData(0, 0, bitmap.width, bitmap.height).data);
      if (!color) return;
      index[`plainColor:${id}`] = {
        image,
        color,
        width: bitmap.width,
        height: bitmap.height,
      };
    } catch {
      // A failed decode or a non-uniform image keeps the original bitmap.
    } finally {
      bitmap?.close();
    }
  });
};

export const verifySolidShapeGroups = async <Index,>(
  input: Index,
  fetchImpl: unknown = globalThis.fetch,
  options: { concurrency?: number; timeoutMs?: number } = {}
): Promise<Index> => {
  const index = input as VerificationIndex | null | undefined;
  if (!index || typeof fetchImpl !== 'function') return input;
  const concurrency = isInteger(options.concurrency) && options.concurrency > 0 ? Math.min(options.concurrency, 8) : 4;
  const timeoutMs = finite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 5000;
  const loadAsset = createVectorAssetLoader(fetchImpl as Parameters<typeof createVectorAssetLoader>[0], timeoutMs);
  await verifyGradientCardGroups(index, loadAsset, concurrency);
  if (!index) return input;
  const layers = sourceLayers(index);
  await verifySvgSlices(index, loadAsset, layers, concurrency);
  if (!globalThis.createImageBitmap || !globalThis.OffscreenCanvas) return input;
  const aliases = new Map<VerificationLayer, string[]>();
  const claim = (layer: VerificationLayer, keys: string[]) => {
    if (!aliases.has(layer)) aliases.set(layer, []);
    (aliases.get(layer) as string[]).push(...keys);
  };
  for (const [key, layer] of Object.entries(index as VerificationAliases)) {
    if (!layer) continue;
    const opaqueFlat =
      layer.ddsType === 'rectangle' &&
      enabled(layer.fills).length === 1 &&
      enabled(layer.fills)[0]?.type === 'color' &&
      (enabled(layer.fills)[0] as LayerEffect).color?.a === 1 &&
      ((enabled(layer.fills)[0] as LayerEffect).opacity ?? 1) === 1 &&
      !enabled(layer.borders).length &&
      !enabled(layer.shadow).length &&
      !layer.hasClippingMask &&
      !layer.blur?.isEnabled &&
      frameKeys.every(
        (key) =>
          finite(layer.layerOriginFrame?.[key]) &&
          finite(layer.ddsOriginFrame?.[key]) &&
          Math.abs((layer.layerOriginFrame as Frame)[key] - (layer.ddsOriginFrame as Frame)[key]) <= 1e-6
      );
    if (
      !(
        layer.ddsType === 'shape-group' ||
        opaqueFlat ||
        (layer.type === 'shape' &&
          effectKeys.every(
            (key) => layer[key] === undefined || (Array.isArray(layer[key]) && enabled(layer[key]).length === 0)
          ))
      )
    )
      continue;
    claim(layer, [key]);
  }
  // Conflicted aliases keep their layers for pixel arbitration.
  for (const layers of (index[VECTOR_CONFLICTS] || new Map()).values()) {
    for (const layer of layers) {
      if (!layer || !layer.ddsImage?.imageUrl) continue;
      claim(layer, lookupKeys(layer.ddsImage.imageUrl));
    }
  }
  await verifyInParallel([...aliases.keys()], concurrency, async (layer) => {
    const fills = enabled(layer.fills);
    const transparent = effectKeys.every((key) => enabled(layer[key]).length === 0);
    // This proof compares opaque pixels. A translucent candidate would emit
    // different alpha even when its fill RGB matches the shared bitmap.
    if (
      !transparent &&
      ((layer.opacity !== undefined && layer.opacity !== 100) ||
        fills.length !== 1 ||
        fills[0]?.type !== 'color' ||
        fills[0].color?.a !== 1 ||
        (fills[0].opacity !== undefined && fills[0].opacity !== 1))
    )
      return;
    const url = layer.ddsImage?.imageUrl;
    const candidate = transparent ? { ...layer, verifiedTransparentBitmap: true } : { ...layer, ddsType: 'rectangle' };
    const styles = transparent ? {} : resolveVectorStyles(`url("${url}")`, { [url as string]: candidate });
    if (
      !url ||
      !styles ||
      (!transparent &&
        (Object.keys(styles).length !== 1 || !(styles.background as string | undefined)?.startsWith('rgba(')))
    )
      return;
    let bitmap: ImageBitmap | undefined;
    try {
      const blob = await loadAsset(url as string, 'blob');
      if (blob === null) return;
      bitmap = await globalThis.createImageBitmap(blob as Blob);
      if (bitmap.width !== layer.ddsOriginFrame?.width || bitmap.height !== layer.ddsOriginFrame?.height) return;
      const canvas = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const color = fills[0]?.color;
      if (transparent ? matchesBitmapPixels(pixels, true, color) : matchesBitmapPixels(pixels, false, color as Color)) {
        // The pixels are the shared truth for every alias of this url, including
        // aliases nulled by a paint conflict between layers sharing the export.
        publishVerifiedVectorAliases(index, layer, candidate, [
          ...(aliases.get(layer) as string[]),
          ...lookupKeys(url),
        ]);
      }
    } catch {
      // Keep the bitmap if it cannot be read or proven to be a uniform opaque rectangle.
    } finally {
      bitmap?.close();
    }
  });
  await verifyPlainBackgrounds(index, loadAsset, layers, concurrency);
  return input;
};
