import { isFiniteNumber as finite } from '../style/css-values.mts';

// A Photoshop clipped adjustment stack (brightness/contrast followed by
// hue/saturation) applied to a raster map layer, with a separate exported
// effects layer beneath it in the same group. The raw frames prove where the
// schema background images belong; this source fact carries only those values.
export interface AdjustedMapFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AdjustedMapEvidence {
  groupId: string | number;
  targetLayerId: string | number;
  backdrop: {
    layerId: string | number;
    frame: AdjustedMapFrame;
    realFrame: AdjustedMapFrame;
  };
  target: {
    layerId: string | number;
    frame: AdjustedMapFrame;
    realFrame: AdjustedMapFrame;
    strokeWidth: number;
  };
  adjustments: {
    brightness: number;
    hue: number;
  };
}

export interface AdjustedMapSource {
  layerId: string | number;
  evidence: AdjustedMapEvidence;
}

interface RawLayerLike {
  [key: string]: unknown;
  id?: unknown;
  type?: unknown;
  visible?: unknown;
  clipped?: unknown;
  opacity?: unknown;
  isClippingMask?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  realFrame?: unknown;
  bounds?: unknown;
  boundsWithFX?: unknown;
  blendOptions?: unknown;
  layers?: unknown;
  layerEffects?: unknown;
  adjustment?: unknown;
  mask?: unknown;
  ddsImages?: unknown;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const idOf = (value: unknown): string | number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value ? value : null;
  return null;
};

const close = (left: number, right: number, tolerance = 0.001) => Math.abs(left - right) <= tolerance;

const frameOf = (value: unknown): AdjustedMapFrame | null => {
  if (!record(value)) return null;
  const { left, top, width, height } = value;
  if (![left, top, width, height].every(finite)) return null;
  if ((width as number) <= 0 || (height as number) <= 0) return null;
  return { x: left as number, y: top as number, width: width as number, height: height as number };
};

const realFrameOf = (value: unknown): AdjustedMapFrame | null => {
  if (!record(value)) return null;
  const { left, top, width, height } = value;
  if (![left, top, width, height].every(finite)) return null;
  if ((width as number) <= 0 || (height as number) <= 0) return null;
  return { x: left as number, y: top as number, width: width as number, height: height as number };
};

const sameFrame = (left: AdjustedMapFrame, right: AdjustedMapFrame) =>
  close(left.x, right.x) &&
  close(left.y, right.y) &&
  close(left.width, right.width) &&
  close(left.height, right.height);

const containsFrame = (outer: AdjustedMapFrame, inner: AdjustedMapFrame) =>
  outer.x <= inner.x + 0.001 &&
  outer.y <= inner.y + 0.001 &&
  outer.x + outer.width >= inner.x + inner.width - 0.001 &&
  outer.y + outer.height >= inner.y + inner.height - 0.001;

const boundsMatchesFrame = (bounds: unknown, frame: AdjustedMapFrame): boolean => {
  if (!record(bounds)) return false;
  const { left, top, right, bottom } = bounds;
  if (![left, top, right, bottom].every(finite)) return false;
  return (
    close(left as number, frame.x) &&
    close(top as number, frame.y) &&
    close(right as number, frame.x + frame.width) &&
    close(bottom as number, frame.y + frame.height)
  );
};

const neutralMask = (layer: RawLayerLike): boolean => {
  const mask = layer.mask;
  if (!record(mask)) return false;
  return mask.extendWithWhite === true;
};

const clippedAdjustment = (layer: RawLayerLike): boolean =>
  layer.type === 'adjustmentLayer' && layer.visible !== false && layer.clipped === true && neutralMask(layer);

const hueAdjustment = (layer: RawLayerLike, targetFrame: AdjustedMapFrame): number | null => {
  if (!clippedAdjustment(layer) || !boundsMatchesFrame(layer.bounds, targetFrame)) return null;
  const adjustment = layer.adjustment;
  if (!record(adjustment)) return null;
  if (adjustment.class !== 'hueSaturation' || adjustment.colorize !== false) return null;
  if (!Array.isArray(adjustment.adjustment) || adjustment.adjustment.length !== 1) return null;
  const item = adjustment.adjustment[0];
  if (!record(item)) return null;
  const { hue, saturation, lightness } = item;
  if (!finite(hue) || !finite(saturation) || !finite(lightness)) return null;
  if (!(hue > 0 && hue < 60) || saturation !== 0 || lightness !== 0) return null;
  return hue;
};

const brightnessAdjustment = (layer: RawLayerLike, targetFrame: AdjustedMapFrame): number | null => {
  if (!clippedAdjustment(layer) || !boundsMatchesFrame(layer.bounds, targetFrame)) return null;
  const adjustment = layer.adjustment;
  if (!record(adjustment)) return null;
  if (adjustment.class !== 'brightnessEvent' || adjustment.useLegacy !== false) return null;
  if (adjustment.center !== 0) return null;
  const brightness = adjustment.brightness;
  if (!finite(brightness) || !(brightness > 0 && brightness <= 100)) return null;
  return brightness;
};

const rectStrokeWidth = (target: RawLayerLike, targetFrame: AdjustedMapFrame): number | null => {
  const effects = target.layerEffects;
  if (!record(effects)) return null;
  const keys = Object.keys(effects);
  if (keys.length !== 1 || keys[0] !== 'frameFX') return null;
  const frame = effects.frameFX;
  if (!record(frame)) return null;
  if (frame.enabled !== true || frame.present !== true || frame.style !== 'insetFrame') return null;
  if (frame.paintType !== 'solidColor' || frame.mode !== 'normal') return null;
  const opacity = frame.opacity;
  if (!record(opacity) || opacity.value !== 100 || opacity.units !== 'percentUnit') return null;
  const size = frame.size;
  if (!finite(size) || !(size > 0 && size * 2 < Math.min(targetFrame.width, targetFrame.height))) return null;
  const color = frame.color;
  if (!record(color)) return null;
  if (![color.red, color.green, color.blue].every((value) => finite(value) && value >= 0 && value <= 255)) return null;
  return size;
};

const imageUrl = (layer: RawLayerLike): boolean => {
  const images = layer.ddsImages;
  if (!record(images)) return false;
  return typeof images.orgUrl === 'string' && images.orgUrl.length > 0;
};

const neutralGroup = (group: RawLayerLike): boolean => {
  if (group.type !== 'layerSection') return false;
  if (group.visible !== true || group.clipped === true) return false;
  if (group.opacity !== undefined && group.opacity !== 100) return false;
  const blend = group.blendOptions;
  if (blend !== undefined && blend !== null) {
    if (!record(blend)) return false;
    if (blend.mode !== undefined && blend.mode !== 'passThrough' && blend.mode !== 'normal') return false;
  }
  return true;
};

// Only the canonical board tree is scanned; flat `info` aliases are not
// identities. A candidate must contain exactly the clipped hue and brightness
// pair above a clipping-mask pixel layer, followed by a visible backdrop layer
// whose real frame equals the group frame.
export const compileAdjustedMaps = (document: unknown): AdjustedMapSource[] => {
  const data = document as { board?: unknown } | null | undefined;
  const board = data?.board;
  if (!record(board) || !Array.isArray(board.layers)) return [];
  const counts = new Map<string, number>();
  const seen = new Set<object>();
  const countIds = (value: unknown) => {
    if (!record(value) || seen.has(value)) return;
    seen.add(value);
    const id = idOf(value.id);
    if (id !== null) {
      const key = String(id);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (Array.isArray(value.layers)) for (const child of value.layers) countIds(child);
  };
  countIds(board);
  const unique = (id: string | number): boolean => counts.get(String(id)) === 1;
  const found: AdjustedMapSource[] = [];
  const visited = new Set<object>();
  const visit = (value: unknown) => {
    if (!record(value) || visited.has(value)) return;
    visited.add(value);
    const group = value as RawLayerLike;
    if (neutralGroup(group) && Array.isArray(group.layers) && group.layers.length === 4) {
      const [hueLayer, brightnessLayer, targetLayer, backdropLayer] = group.layers;
      if (record(hueLayer) && record(brightnessLayer) && record(targetLayer) && record(backdropLayer)) {
        const groupId = idOf(group.id);
        const targetId = idOf(targetLayer.id);
        const backdropId = idOf(backdropLayer.id);
        const hueId = idOf(hueLayer.id);
        const brightnessId = idOf(brightnessLayer.id);
        const groupFrame = frameOf(group);
        const targetFrame = frameOf(targetLayer);
        const backdropFrame = frameOf(backdropLayer);
        const targetRealFrame = realFrameOf(targetLayer.realFrame);
        const backdropRealFrame = realFrameOf(backdropLayer.realFrame);
        if (
          groupId !== null &&
          targetId !== null &&
          backdropId !== null &&
          hueId !== null &&
          brightnessId !== null &&
          new Set([groupId, targetId, backdropId, hueId, brightnessId].map(String)).size === 5 &&
          unique(groupId) &&
          unique(targetId) &&
          unique(backdropId) &&
          unique(hueId) &&
          unique(brightnessId) &&
          groupFrame &&
          targetFrame &&
          backdropFrame &&
          targetRealFrame &&
          backdropRealFrame &&
          sameFrame(groupFrame, backdropRealFrame) &&
          containsFrame(targetRealFrame, targetFrame) &&
          (targetRealFrame.width > targetFrame.width || targetRealFrame.height > targetFrame.height) &&
          targetLayer.type === 'layer' &&
          targetLayer.visible !== false &&
          targetLayer.clipped !== true &&
          targetLayer.isClippingMask === true &&
          (targetLayer.opacity === undefined || targetLayer.opacity === 100) &&
          imageUrl(targetLayer) &&
          backdropLayer.type === 'layer' &&
          backdropLayer.visible !== false &&
          backdropLayer.clipped !== true &&
          imageUrl(backdropLayer)
        ) {
          const hue = hueAdjustment(hueLayer, targetFrame);
          const brightness = brightnessAdjustment(brightnessLayer, targetFrame);
          const strokeWidth = rectStrokeWidth(targetLayer, targetFrame);
          if (hue !== null && brightness !== null && strokeWidth !== null) {
            const evidence: AdjustedMapEvidence = {
              groupId,
              targetLayerId: targetId,
              backdrop: { layerId: backdropId, frame: backdropFrame, realFrame: backdropRealFrame },
              target: { layerId: targetId, frame: targetFrame, realFrame: targetRealFrame, strokeWidth },
              adjustments: { brightness, hue },
            };
            found.push({ layerId: backdropId, evidence });
          }
        }
      }
    }
    if (Array.isArray(group.layers)) for (const child of group.layers) visit(child);
  };
  visit(board);
  return found;
};
