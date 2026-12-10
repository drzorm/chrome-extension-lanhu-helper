import type { RawLayer } from '../layer-index.mts';

// Recursive source view only; malformed runtime values still follow the existing
// truthy/Array.isArray gates below rather than a new input validator.
export interface CanonicalPsLayer extends RawLayer {
  isPage?: unknown;
  layers?: CanonicalPsLayer[];
}

interface BoardDocument<Layer extends CanonicalPsLayer> {
  board?: Layer;
}

// PS supplies both a nested artboard and repeated flat aliases in info. Only
// the actual nested board participates here. Count even missing/falsy IDs,
// separately from the DDS identity index.
// Preserve the adapter's source view in the collected references. This generic
// does not validate raw wire or read any fields beyond the collector.
export const indexCanonicalPsBoard = <Layer extends CanonicalPsLayer & { layers?: Layer[] } = CanonicalPsLayer>(
  data: BoardDocument<Layer> | null | undefined
) => {
  const psNodes: Layer[] = [];
  const psCounts = new Map<unknown, number>();
  const collectPs = (node: Layer | null | undefined): void => {
    if (!node || psNodes.includes(node)) return;
    psNodes.push(node);
    psCounts.set(node.id, (psCounts.get(node.id) || 0) + 1);
    if (Array.isArray(node.layers)) node.layers.forEach(collectPs);
  };
  if (data?.board?.isPage === true) collectPs(data.board);

  return { psNodes, psCounts };
};
