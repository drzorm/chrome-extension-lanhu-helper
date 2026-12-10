export type DesignNodeType = 'page' | 'block' | 'text' | 'image';

// A view of selected DDS fields, not a projection or copy of the source node.
interface NodeFields {
  type?: unknown;
  eleName?: unknown;
  data?: { value?: unknown };
  props?: { className?: unknown; text?: unknown; src?: unknown };
  value?: unknown;
  rowDims?: Partial<Record<BoundsKey, unknown>>;
}

export const readNodeType = (node: NodeFields): DesignNodeType => {
  const type = typeof node.type === 'string' ? node.type.replace(/^lanhu/, '') : '';
  // Custom controls and missing types remain layout containers.
  return type === 'page' || type === 'text' || type === 'image' ? type : 'block';
};

export const readNodeClassName = (node: NodeFields): unknown => node.props?.className || node.eleName || '(未命名节点)';
export const readNodeText = (node: NodeFields): unknown => node.data?.value ?? node.props?.text ?? node.value ?? '';
export const readNodeImageSource = (node: NodeFields): unknown =>
  node.data?.value || node.props?.src || node.value || '';

type BoundsKey = 'left' | 'top' | 'width' | 'height';
const boundsKeys: readonly BoundsKey[] = ['left', 'top', 'width', 'height'];
// The gate above proves four finite numbers; naming that shape here lets callers
// assign the fresh copy without a second cast or extra source reads.
export interface NodeBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}
export const readNodeBounds = (node: NodeFields): NodeBounds | undefined => {
  // Keep the original validation-before-copy read order, even for accessor inputs.
  if (!boundsKeys.every((key) => typeof node.rowDims?.[key] === 'number' && Number.isFinite(node.rowDims[key])))
    return undefined;
  // Every key was proven above; the loop keeps the direct reads and order.
  const bounds = {} as NodeBounds;
  for (const key of boundsKeys) {
    // biome-ignore lint/style/noNonNullAssertion: retain the direct read after the bounds gate
    bounds[key] = node.rowDims![key] as number;
  }
  return bounds;
};
