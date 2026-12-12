import { getClosestElementId } from './page/selection.mts';
import { setRovingRow, syncTreeSelection } from './ui/tree-selection.mts';

// Crosses the UI/page boundary deliberately: UI items are supplied by their
// owner, while official targets are queried only in the supplied document.
// No automatic inside/outside DOM lookup or independent state is introduced.
interface TreePageLinkOwner {
  ui: { host: HTMLElement };
  panel: HTMLElement | null;
  openButton: HTMLElement | null;
  treeData: readonly unknown[] | null;
  treeItems: Pick<ReadonlyMap<string, HTMLElement>, 'get'>;
  treeState: {
    nodes: Pick<ReadonlyMap<string, { id?: string }>, 'get' | 'has'>;
    byId: Pick<ReadonlyMap<string, string[]>, 'get' | 'has'>;
    path(key: string): string[];
    selectedKey: string;
    collapsed: Pick<Set<string>, 'delete'>;
  };
  isSelectingFromTree: boolean;
  pageLinkDisabled: boolean;
  getPageTarget(treeKey: string): HTMLElement | null;
  showToast(message: string): void;
}

export const getPageTarget = (
  owner: TreePageLinkOwner,
  treeKey: string,
  doc: Document,
  escapeId: (id: string) => string
) => {
  if (owner.pageLinkDisabled) return null;
  const node = owner.treeState.nodes.get(treeKey);
  // Repeated template ids do not identify a unique official DOM instance.
  if (!node?.id || owner.treeState.byId.get(node.id)?.length !== 1) return null;
  const matches = doc.querySelectorAll<HTMLElement>(`[id="${escapeId(node.id)}"]`);
  return matches.length === 1 ? matches[0] : null;
};

export const selectTreeItem = (owner: TreePageLinkOwner, treeKey: string, nodeElement: HTMLElement) => {
  if (!owner.treeState.nodes.has(treeKey)) return;
  const previousRow = owner.treeItems.get(owner.treeState.selectedKey)?.children[0];
  previousRow?.classList.remove('selected');
  previousRow?.setAttribute('aria-selected', 'false');
  owner.treeState.selectedKey = treeKey;
  nodeElement.classList.add('selected');
  nodeElement.setAttribute('aria-selected', 'true');
  setRovingRow(nodeElement);

  if (owner.pageLinkDisabled) {
    owner.showToast('标注页不支持页面定位，请切换到“代码”页');
    return;
  }
  const target = owner.getPageTarget(treeKey);
  if (!target) {
    owner.showToast('该节点无法唯一定位到页面，仍可复制和备注');
    return;
  }
  owner.isSelectingFromTree = true;
  try {
    target.click();
  } finally {
    owner.isSelectingFromTree = false;
  }
};

export const handleDocumentClick = (owner: TreePageLinkOwner, event: MouseEvent) => {
  if (
    owner.pageLinkDisabled ||
    owner.isSelectingFromTree ||
    !owner.treeData ||
    !owner.panel ||
    event.composedPath().includes(owner.ui.host) ||
    owner.panel.contains(event.target as Node) ||
    owner.openButton?.contains(event.target as Node)
  ) {
    return;
  }

  const nodeId = getClosestElementId(event.target as Element, (id) => owner.treeState.byId.has(id));
  if (!nodeId) return;

  const keys = owner.treeState.byId.get(nodeId);
  if (keys?.length !== 1 || !owner.getPageTarget(keys[0])) return;
  const nodePath = owner.treeState.path(keys[0]);
  if (syncTreeSelection(owner.panel, nodePath, owner.treeItems)) {
    owner.treeState.selectedKey = keys[0];
    for (const key of nodePath.slice(0, -1)) owner.treeState.collapsed.delete(key);
  }
};
