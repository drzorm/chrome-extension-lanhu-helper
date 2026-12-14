import { colorCss } from '../style/css-values.mts';
import { type SourceFrame, validSourceFrame } from './shape-facts.mts';

// Sketch can carry a shadow on a same-frame group while the schema retains only
// the group's full-frame background plate. The shadow is still painted; record it
// against the unique plate whose frame equals the group frame.
interface ShadowRecord {
  isEnabled?: unknown;
  type?: unknown;
  blendMode?: unknown;
  opacity?: unknown;
  color?: { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
  offsetX?: unknown;
  offsetY?: unknown;
  blurRadius?: unknown;
  spread?: unknown;
}
interface ShadowLayer {
  id?: unknown;
  parentID?: unknown;
  type?: unknown;
  shadow?: ShadowRecord[];
  fills?: unknown[];
  borders?: unknown[];
  layers?: ShadowLayer[];
  layerOriginFrame?: SourceFrame;
  exportable?: unknown;
  opacity?: unknown;
  blendMode?: unknown;
  isFlippedHorizontal?: unknown;
  isFlippedVertical?: unknown;
  hasClippingMask?: unknown;
  shouldBreakMaskChain?: unknown;
  rotation?: unknown;
}
type Children = ReadonlyMap<unknown, ShadowLayer[]>;
export interface WrapperShadowEvidence {
  groupId: unknown;
  terminalId: unknown;
  frame: SourceFrame;
  boxShadow: string;
}
const frameKeys = ['x', 'y', 'width', 'height'] as const;
const opacityValues: readonly unknown[] = [undefined, 100];
const blendValues: readonly unknown[] = [undefined, 0];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const enabled = (items: unknown): ShadowRecord[] =>
  Array.isArray(items) ? (items.filter((item) => (item as ShadowRecord)?.isEnabled !== false) as ShadowRecord[]) : [];
const formatShadow = (shadow: ShadowRecord): string | null => {
  const color = colorCss(shadow.color, shadow.opacity as number | undefined);
  if (
    !color ||
    !['内阴影', '外阴影'].includes(shadow.type as string) ||
    ![shadow.offsetX, shadow.offsetY, shadow.blurRadius, shadow.spread].every(finite) ||
    (shadow.blurRadius as number) < 0
  )
    return null;
  return `${shadow.type === '内阴影' ? 'inset ' : ''}${shadow.offsetX}px ${shadow.offsetY}px ${shadow.blurRadius}px ${shadow.spread}px ${color}`;
};
const sameFrame = (a: SourceFrame, b: SourceFrame) => frameKeys.every((key) => Math.abs(a[key] - b[key]) <= 1e-6);

// The group must be a neutral, non-exported container with exactly one full-frame
// shape plate. Other children are independent UI and do not establish the shadow
// geometry; the plate's same frame does.
export const compileWrapperShadow = (
  group: ShadowLayer,
  childrenByParent: Children,
  idCounts: ReadonlyMap<unknown, number>
): WrapperShadowEvidence | null => {
  if (
    group.type !== 'layer-group' ||
    !group.id ||
    idCounts.get(group.id) !== 1 ||
    group.exportable === true ||
    group.isFlippedHorizontal ||
    group.isFlippedVertical ||
    group.hasClippingMask ||
    group.shouldBreakMaskChain ||
    group.rotation ||
    !opacityValues.includes(group.opacity) ||
    !blendValues.includes(group.blendMode) ||
    !validSourceFrame(group.layerOriginFrame) ||
    enabled(group.fills).length ||
    enabled(group.borders).length
  )
    return null;
  const groupFrame = group.layerOriginFrame as SourceFrame;
  const shadows = enabled(group.shadow);
  if (!shadows.length) return null;
  const values = shadows.map(formatShadow);
  if (values.some((value) => value === null)) return null;
  const members = [...new Set([...(group.layers || []), ...(childrenByParent.get(group.id) || [])])];
  const plates = members.filter(
    (member) =>
      member.id &&
      member.type === 'shape' &&
      idCounts.get(member.id) === 1 &&
      validSourceFrame(member.layerOriginFrame) &&
      sameFrame(member.layerOriginFrame as SourceFrame, groupFrame)
  );
  if (plates.length !== 1) return null;
  const plate = plates[0];
  if (!plate.id) return null;
  return {
    groupId: group.id,
    terminalId: plate.id,
    frame: groupFrame,
    boxShadow: values.join(', '),
  };
};
