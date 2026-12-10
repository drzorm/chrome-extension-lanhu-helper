import type { SourceBandNode } from '../../../source/page-band.mts';
import type { VectorFactIndex } from '../../../source/vector-index.mts';
import type { ConvertedBounds } from '../../converted-node.mts';

interface PageNode {
  type?: unknown;
  treeKey?: unknown;
  layerId?: unknown;
  style: Record<string, unknown>;
  bounds?: ConvertedBounds;
  children: PageNode[];
  loopExpandedFrom?: unknown;
  loopTemplate?: unknown;
}
interface CopiedBand extends SourceBandNode {
  treeKey: string;
  children: CopiedBand[];
}
type BandIndex = VectorFactIndex<'page'>;
const justifyValues: readonly unknown[] = [undefined, 'normal', 'start', 'flex-start'];
const zeroValues: readonly unknown[] = [0, '0', '0px', 'none'];
const outOfFlowValues: readonly unknown[] = ['absolute', 'fixed'];
const positionValues: readonly unknown[] = [undefined, 'static'];
const hasBounds = (page: PageNode): page is PageNode & { bounds: ConvertedBounds } => Boolean(page.bounds);

// The candidate contains proven source paint. A gap alone never authorizes a spacer.
export const resolvePageBand = (page: PageNode, index: BandIndex | null | undefined) => {
  const entry = index?.[`page:${page.layerId}`];
  const style = page.style;
  const pixels = (value: unknown) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(?:\.\d+)?(?:px)?$/.test(value)
        ? Number(value.replace(/px$/, ''))
        : NaN;
  if (
    page.type !== 'page' ||
    !entry ||
    entry.candidates.length !== 1 ||
    !hasBounds(page) ||
    style.display !== 'flex' ||
    style.flexDirection !== 'column' ||
    page.loopExpandedFrom ||
    page.loopTemplate ||
    !justifyValues.includes(style.justifyContent) ||
    Object.keys(style).some(
      (key) =>
        /^(?:padding(?:Top|Left|Right)?|gap|rowGap|columnGap|transform|direction|writingMode|flexWrap)$|^border/.test(
          key
        ) &&
        style[key] !== undefined &&
        !zeroValues.includes(style[key])
    ) ||
    pixels(style.width) !== entry.frame.width ||
    pixels(style.height) !== entry.frame.height ||
    page.bounds.left !== entry.frame.x ||
    page.bounds.top !== entry.frame.y ||
    page.bounds.width !== entry.frame.width ||
    page.bounds.height !== entry.frame.height
  )
    return null;
  const candidate = entry.candidates[0];
  if (!candidate.node) return null;
  const flow = page.children.filter(
    (node) => !outOfFlowValues.includes(node.style.position) && node.style.display !== 'none'
  );
  const first = flow[0];
  if (
    !first?.bounds ||
    first.bounds.top - page.bounds.top !== candidate.height ||
    first.style.margin !== undefined ||
    (first.style.marginTop !== undefined && pixels(first.style.marginTop) !== 0) ||
    flow.some(
      (node) =>
        node.style.order ||
        node.style.flex ||
        node.style.flexGrow ||
        node.style.transform ||
        node.loopExpandedFrom ||
        node.loopTemplate ||
        !positionValues.includes(node.style.position)
    ) ||
    page.children.some((node) => !node.bounds || node.bounds.top < page.bounds.top + candidate.height)
  )
    return null;
  const represented = new Set<unknown>();
  const collect = (node: PageNode): void => {
    if (node.layerId) represented.add(node.layerId);
    node.children.forEach(collect);
  };
  page.children.forEach(collect);
  if (candidate.layerIds.some((id) => represented.has(id))) return null;
  const copy = (node: SourceBandNode, path: string): CopiedBand => ({
    ...node,
    treeKey: path,
    style: { ...node.style },
    children: node.children.map((child, i) => copy(child, `${path}/${i}`)),
  });
  const band = copy(candidate.node, `${page.treeKey}/page-band`);
  band.style = { ...band.style, position: 'relative', left: 0, top: 0, flexShrink: 0 };
  return band;
};
