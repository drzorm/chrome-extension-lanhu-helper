const setRowExpanded = (
  toggle: HTMLElement | null | undefined,
  row: HTMLElement | null | undefined,
  expanded: boolean
) => {
  toggle?.setAttribute('aria-expanded', String(expanded));
  toggle?.setAttribute('aria-label', expanded ? '折叠子节点' : '展开子节点');
  row?.setAttribute('aria-expanded', String(expanded));
};

// The tree keeps a single Tab stop: whichever row currently owns focus moves the
// roving tabindex here, every other row drops out of the tab order.
const setRovingRow = (row: HTMLElement | null | undefined) => {
  if (!row) return;
  const tree = row.closest?.('.lanhu-helper-tree');
  for (const other of tree?.querySelectorAll?.<HTMLElement>('.lanhu-helper-tree-node') ?? []) {
    if (other !== row && other.tabIndex === 0) other.tabIndex = -1;
  }
  row.tabIndex = 0;
};
export { setRovingRow };

export const isRowVisible = (row: HTMLElement) => {
  let node: HTMLElement | null = row;
  while (node) {
    if (node.hidden === true || node.style?.display === 'none') return false;
    node = (node.parentElement as HTMLElement | null) ?? null;
  }
  return true;
};

interface ToggleState {
  treeState: { collapsed: Pick<Set<string>, 'add' | 'delete'> };
}
export const toggleTreeItem = (state: ToggleState, toggle: HTMLElement) => {
  const item = toggle.closest<HTMLElement>('.lanhu-helper-tree-item');
  const childList = item?.querySelector<HTMLUListElement>(':scope > ul');
  if (!childList) return;

  const isExpanded = toggle.classList.contains('expanded');
  toggle.classList.toggle('expanded', !isExpanded);
  toggle.classList.toggle('collapsed', isExpanded);
  childList.style.display = isExpanded ? 'none' : '';
  setRowExpanded(toggle, toggle.parentElement, !isExpanded);
  // Collapsing hides the subtree, so the one Tab stop moves to this row.
  if (isExpanded) setRovingRow(toggle.parentElement);
  const treeKey = (item as HTMLElement).dataset.treeKey as string;
  if (isExpanded) state.treeState.collapsed.add(treeKey);
  else state.treeState.collapsed.delete(treeKey);
};

const findTreeItem = (panel: HTMLElement | null | undefined, nodeId: string) => {
  const items = panel?.querySelectorAll?.<HTMLElement>('.lanhu-helper-tree-item') || [];

  for (const item of items) {
    if (item?.dataset?.id === nodeId) {
      return item;
    }
  }

  return null;
};

export const syncTreeSelection = (
  panel: HTMLElement | null | undefined,
  nodePath: string[],
  itemsByKey?: Pick<ReadonlyMap<string, HTMLElement>, 'get'>
) => {
  if (!panel || !Array.isArray(nodePath) || nodePath.length === 0) {
    return false;
  }

  const findItem = (key: string) => (itemsByKey ? itemsByKey.get(key) : findTreeItem(panel, key));
  const targetItem = findItem(nodePath[nodePath.length - 1]);
  const targetNode = targetItem?.querySelector?.<HTMLElement>(':scope > .lanhu-helper-tree-node') || null;
  if (!targetItem || !targetNode) {
    return false;
  }

  for (const selectedNode of panel.querySelectorAll('.lanhu-helper-tree-node.selected')) {
    selectedNode.classList.remove('selected');
    selectedNode.setAttribute('aria-selected', 'false');
  }

  for (const nodeId of nodePath.slice(0, -1)) {
    const item = findItem(nodeId);
    const toggle =
      item?.querySelector?.<HTMLElement>(':scope > .lanhu-helper-tree-node .lanhu-helper-tree-toggle') || null;
    const childList = item?.querySelector?.<HTMLElement>(':scope > ul') || null;

    if (!toggle || !childList || toggle.classList.contains('leaf')) {
      continue;
    }

    toggle.classList.add('expanded');
    toggle.classList.remove('collapsed');
    childList.style.display = '';
    setRowExpanded(toggle, item?.querySelector?.<HTMLElement>(':scope > .lanhu-helper-tree-node'), true);
  }

  targetNode.classList.add('selected');
  targetNode.setAttribute('aria-selected', 'true');
  setRovingRow(targetNode);
  targetNode.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return true;
};
