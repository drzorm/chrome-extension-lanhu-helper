import { isFiniteNumber as finite } from '../style/css-values.mts';

// A single-line, centered source text layer whose font advance box is much
// wider than its fixed layer box. Design renderers center the overflowing text
// around the box center while CSS text-align:center keeps it start-aligned;
// this fact identifies the exact source-proven overflow for conversion. The
// source ink boundingBox may be asymmetric around the advance center, so the
// fact also carries the exact x shift needed to center the ink box.
export interface CenteredTextOverflowFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CenteredTextOverflowEvidence {
  frame: CenteredTextOverflowFrame;
  textWidth: number;
  fontSize: number;
  text: string;
  inkShiftX: number;
}

export interface CenteredTextOverflowSource {
  layerId: string | number;
  evidence: CenteredTextOverflowEvidence;
}

interface TextLayerLike {
  [key: string]: unknown;
  id?: unknown;
  type?: unknown;
  visible?: unknown;
  isVisible?: unknown;
  clipped?: unknown;
  left?: unknown;
  top?: unknown;
  width?: unknown;
  height?: unknown;
  _orgBounds?: unknown;
  textInfo?: unknown;
  layers?: unknown;
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const idOf = (value: unknown): string | number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value ? value : null;
  return null;
};

const close = (left: number, right: number) => Math.abs(left - right) <= 0.01;

const boundsFrame = (value: unknown): CenteredTextOverflowFrame | null => {
  if (!record(value)) return null;
  const { left, top, right, bottom } = value;
  if (![left, top, right, bottom].every(finite)) return null;
  const width = (right as number) - (left as number);
  const height = (bottom as number) - (top as number);
  if (width <= 0 || height <= 0) return null;
  return { x: left as number, y: top as number, width, height };
};

const neutralScale = (value: unknown): boolean => value === undefined || value === null || value === 1;
const neutralTracking = (value: unknown): boolean => value === undefined || value === null || value === 0;

const centeredOverflow = (layer: TextLayerLike): CenteredTextOverflowEvidence | null => {
  if (layer.type !== 'textLayer') return null;
  if (layer.visible === false || layer.isVisible === false || layer.clipped === true) return null;
  const { left, top, width, height } = layer;
  if (![left, top, width, height].every(finite)) return null;
  if ((width as number) <= 0 || (height as number) <= 0) return null;
  const frame = { x: left as number, y: top as number, width: width as number, height: height as number };
  const org = boundsFrame(layer._orgBounds);
  if (
    !org ||
    !close(org.x, frame.x) ||
    !close(org.y, frame.y) ||
    !close(org.width, frame.width) ||
    !close(org.height, frame.height)
  )
    return null;
  const info = layer.textInfo;
  if (!record(info)) return null;
  if (info.justification !== 'center') return null;
  const text = info.text;
  if (typeof text !== 'string' || !text || /[\r\n]/.test(text)) return null;
  const fontSize = info.size;
  if (!finite(fontSize) || fontSize <= 0) return null;
  if (!neutralTracking(info.tracking) || !neutralScale(info.horizontalScale) || !neutralScale(info.verticalScale))
    return null;
  if (!neutralTracking(info.letterSpacing)) return null;
  const bounds = info.bounds;
  if (!record(bounds) || !finite(bounds.left) || !finite(bounds.right)) return null;
  const boundsLeft = bounds.left as number;
  const boundsRight = bounds.right as number;
  const textWidth = boundsRight - boundsLeft;
  if (!finite(textWidth) || textWidth <= 0) return null;
  if (!close(boundsLeft + boundsRight, 0)) return null;
  const boundingBox = info.boundingBox;
  if (!record(boundingBox) || !finite(boundingBox.left) || !finite(boundingBox.right)) return null;
  const inkLeft = boundingBox.left as number;
  const inkRight = boundingBox.right as number;
  if (!finite(inkLeft) || !finite(inkRight) || inkRight <= inkLeft) return null;
  if (inkLeft < boundsLeft - 1 || inkRight > boundsRight + 1) return null;
  const inkShiftX = -((inkLeft + inkRight) / 2);
  const shapes = info.textShape;
  if (
    !Array.isArray(shapes) ||
    shapes.length !== 1 ||
    !record(shapes[0]) ||
    shapes[0].rowCount !== 1 ||
    shapes[0].columnCount !== 1 ||
    shapes[0].orientation !== 'horizontal'
  )
    return null;
  if (!(textWidth - frame.width > 0.5 * fontSize)) return null;
  return { frame, textWidth, fontSize, text, inkShiftX };
};

// Canonical board is the only identity source; flat info aliases repeat text
// layers and are ignored.
export const compileCenteredTextOverflows = (document: unknown): CenteredTextOverflowSource[] => {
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
  const found: CenteredTextOverflowSource[] = [];
  const visited = new Set<object>();
  const visit = (value: unknown) => {
    if (!record(value) || visited.has(value)) return;
    visited.add(value);
    const layer = value as TextLayerLike;
    const id = idOf(layer.id);
    if (id !== null && counts.get(String(id)) === 1) {
      const evidence = centeredOverflow(layer);
      if (evidence) found.push({ layerId: id, evidence });
    }
    if (Array.isArray(layer.layers)) for (const child of layer.layers) visit(child);
  };
  visit(board);
  return found;
};
