import { isFiniteNumber as finite } from '../style/css-values.mts';
import type { VectorChildren, VectorLayer } from './adapters/vector-document.mts';
import type { RawLayerIndex } from './layer-index.mts';

type Counts = RawLayerIndex['idCounts'];

export interface LoopItemFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LoopItemImageSlot {
  layerId: string;
  frame: LoopItemFrame;
  image: string;
}
export interface LoopItemTextSlot {
  layerId: string;
  frame: LoopItemFrame;
  text: string;
}
export interface LoopItemCell {
  layerId: string;
  frame: LoopItemFrame;
  image: LoopItemImageSlot;
  text: LoopItemTextSlot;
}
export interface LoopItemLayoutEvidence {
  cells: LoopItemCell[];
}
export interface LoopItemLayoutRecord {
  evidence: LoopItemLayoutEvidence;
  keys: string[];
}

interface LoopItemSource extends VectorLayer {
  font?: { content?: unknown };
}

const frameOf = (layer: VectorLayer | null | undefined): LoopItemFrame | null => {
  if (!layer) return null;
  const frame = layer.layerOriginFrame;
  if (!frame) return null;
  const { x, y, width, height } = frame;
  if (![x, y, width, height].every(finite) || width <= 0 || height <= 0) return null;
  return { x, y, width, height };
};
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
const imageUrl = (layer: LoopItemSource): string => {
  const dds = layer.ddsImage?.imageUrl;
  if (typeof dds === 'string' && dds) return dds;
  const image = layer.image?.imageUrl;
  return typeof image === 'string' && image ? image : '';
};
const textValue = (layer: LoopItemSource): string => {
  const content = layer.font?.content;
  return typeof content === 'string' && content ? content : '';
};
const inside = (frame: LoopItemFrame, box: LoopItemFrame) =>
  frame.x >= box.x - 1e-6 &&
  frame.x + frame.width <= box.x + box.width + 1e-6 &&
  frame.y >= box.y - 1e-6 &&
  frame.y + frame.height <= box.y + box.height + 1e-6;

const parseCell = (layer: VectorLayer, childrenByParent: VectorChildren, counts: Counts): LoopItemCell | null => {
  if (!layer?.id || counts.get(layer.id) !== 1 || layer.type !== 'layer-group') return null;
  const frame = frameOf(layer);
  if (!frame) return null;
  const members = childrenByParent.get(layer.id) || [];
  if (members.length !== 2) return null;
  let imageLayer: LoopItemSource | null = null;
  let textLayer: LoopItemSource | null = null;
  for (const member of members) {
    if (!member?.id || counts.get(member.id) !== 1) return null;
    if (member.type === 'text') {
      if (textLayer) return null;
      textLayer = member as LoopItemSource;
    } else if (member.type === 'layer-group') {
      if (imageLayer) return null;
      imageLayer = member as LoopItemSource;
    } else return null;
  }
  if (typeof imageLayer?.id !== 'string' || !imageLayer.id) return null;
  if (typeof textLayer?.id !== 'string' || !textLayer.id) return null;
  const imageFrame = frameOf(imageLayer);
  const textFrame = frameOf(textLayer);
  const image = imageUrl(imageLayer);
  const text = textValue(textLayer);
  if (!image || !text || !imageFrame || !textFrame) return null;
  if (!inside(imageFrame, frame) || !inside(textFrame, frame)) return null;
  if (imageFrame.y < frame.y || textFrame.y < imageFrame.y + imageFrame.height) return null;
  return {
    layerId: layer.id as string,
    frame,
    image: { layerId: imageLayer.id, frame: imageFrame, image },
    text: { layerId: textLayer.id, frame: textFrame, text },
  };
};

// DDS loop rows may collapse visually repeated icon/text cells into one template
// that carries only the first cell's gutter. Publish the source row's per-cell
// frames and slots only when the flat sibling groups prove a complete, ordered,
// non-overlapping row spanning the parent width and their bindings are unique.
export const compileLoopItemLayouts = (
  layer: VectorLayer,
  childrenByParent: VectorChildren,
  counts: Counts
): LoopItemLayoutRecord[] => {
  if (!layer?.id || counts.get(layer.id) !== 1 || layer.type !== 'layer-group') return [];
  const rowFrame = frameOf(layer);
  if (!rowFrame) return [];
  const directGroups = (childrenByParent.get(layer.id) || []).filter((child) => child?.type === 'layer-group');
  const parsedCells = directGroups.map((child) => parseCell(child, childrenByParent, counts));
  if (parsedCells.some((cell) => cell === null)) return [];
  const cells = parsedCells as LoopItemCell[];
  const groups = new Map<string, LoopItemCell[]>();
  for (const cell of cells) {
    const key = `${cell.frame.y}:${cell.frame.height}`;
    const group = groups.get(key) || [];
    group.push(cell);
    groups.set(key, group);
  }
  const records: LoopItemLayoutRecord[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const ordered = [...group].sort((a, b) => a.frame.x - b.frame.x);
    if (
      !ordered.every((cell, index) => {
        if (index === 0) return true;
        const previous = ordered[index - 1];
        return cell.frame.x >= previous.frame.x + previous.frame.width - 1e-6;
      })
    )
      continue;
    if (
      !close(ordered[0].frame.x, rowFrame.x) ||
      !close(ordered[ordered.length - 1].frame.x + ordered[ordered.length - 1].frame.width, rowFrame.x + rowFrame.width)
    )
      continue;
    if (
      !ordered.every(
        (cell) =>
          cell.frame.y >= rowFrame.y - 1e-6 &&
          cell.frame.y + cell.frame.height <= rowFrame.y + rowFrame.height + 1e-6 &&
          close(cell.image.frame.y, ordered[0].image.frame.y) &&
          close(cell.image.frame.height, ordered[0].image.frame.height) &&
          close(cell.text.frame.y, ordered[0].text.frame.y) &&
          close(cell.text.frame.height, ordered[0].text.frame.height)
      )
    )
      continue;
    const bindings = ordered.map((cell) => `${cell.image.image}\u0000${cell.text.text}`);
    if (new Set(bindings).size !== ordered.length) continue;
    const keys = Array.from(new Set(ordered.flatMap((cell) => [cell.layerId, cell.image.layerId, cell.text.layerId])));
    if (keys.some((key) => counts.get(key) !== 1)) continue;
    records.push({ evidence: { cells: ordered }, keys });
  }
  return records;
};
