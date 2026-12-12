import type { ConvertedNode } from '../../core/conversion/converted-node.mts';
import type { TreeConversionResponse } from '../background/tree-conversion.mts';
import type { TreeState } from './state/tree-state.ts';
import { reconcileTreeRoot } from './ui/tree-renderer.mts';

// Content owns editable state and incremental UI, not source conversion.
interface TreeViewOwner {
  panel: HTMLDivElement | null;
  imageScale: number;
  imageFormat: string;
  imageStatsByKey: Extract<TreeConversionResponse, { status: 'ok' }>['imageStatsByKey'];
  designKey: string;
  treeData: ConvertedNode[] | null;
  treeState: TreeState<ConvertedNode>;
  treeItems: ReturnType<typeof reconcileTreeRoot>;
  treeRoot: HTMLUListElement | null;
  closeDescriptionPopover(): void;
  updateImageRewriteWarning(): void;
}

export const renderTree = (
  owner: TreeViewOwner,
  doc: Document,
  tree: ConvertedNode[] | { error: Error } | null,
  restoringScroll = false
) => {
  const content = (owner.panel as HTMLDivElement).querySelector('.lanhu-helper-content') as HTMLElement;
  const sameDesign = owner.treeState.designKey === owner.designKey;
  if (sameDesign && !restoringScroll) owner.treeState.scrollTop = content.scrollTop;
  owner.closeDescriptionPopover();

  try {
    if (tree === null) {
      owner.treeState.replace([], owner.designKey);
      owner.treeData = null;
      owner.treeItems.clear();
      owner.treeRoot = null;
      const loading = doc.createElement('div');
      loading.className = 'lanhu-helper-loading';
      loading.textContent = '等待加载schema';
      content.replaceChildren(loading);
      owner.updateImageRewriteWarning();
      return;
    }
    if (!Array.isArray(tree)) throw tree.error;
    owner.treeData = owner.treeState.replace(tree, owner.designKey);
    if (!sameDesign || !owner.treeRoot) {
      owner.treeItems = new Map();
      owner.treeRoot = doc.createElement('ul');
      owner.treeRoot.className = 'lanhu-helper-tree';
    }
    owner.treeItems = reconcileTreeRoot(doc, owner.treeRoot, owner.treeData, owner.treeState, owner.treeItems);
    if (owner.treeData.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'lanhu-helper-empty';
      empty.textContent = '暂无结构数据';
      content.replaceChildren(empty);
    } else if (owner.treeRoot.parentElement !== content) {
      content.replaceChildren(owner.treeRoot);
    }
    content.scrollTop = owner.treeState.scrollTop;
    owner.updateImageRewriteWarning();
  } catch (error) {
    console.error('[蓝湖助手] 结构树解析/渲染失败:', error);
    owner.treeData = owner.treeState.replace([], owner.designKey);
    owner.treeItems.clear();
    owner.treeRoot = null;
    const errorNode = doc.createElement('div');
    errorNode.className = 'lanhu-helper-error';
    errorNode.textContent = '结构数据解析失败';
    content.replaceChildren(errorNode);
    owner.updateImageRewriteWarning();
  }
};

export const updateImageRewriteWarning = (owner: TreeViewOwner, doc: Document) => {
  let total = 0;
  let rewritten = 0;
  for (const key of owner.treeState.nodes.keys()) {
    if (!Object.hasOwn(owner.imageStatsByKey, key)) continue;
    const stats = owner.imageStatsByKey[key];
    total += stats.total;
    rewritten += stats.rewritten;
  }
  const count = total - rewritten;
  let warning = (owner.panel as HTMLDivElement).querySelector<HTMLElement>('.lanhu-helper-image-warning');
  if (!count || (owner.imageScale === 1 && owner.imageFormat === 'png')) {
    warning?.remove();
    return;
  }
  if (!warning) {
    warning = doc.createElement('div');
    warning.className = 'lanhu-helper-image-warning';
    warning.setAttribute('role', 'status');
    (owner.panel as HTMLDivElement).appendChild(warning);
  }
  warning.textContent = `部分图片参数未生效（${count}处）`;
  warning.title = `图片未改写引用数：${count}（共 ${total} 个远程引用）。保留原始引用，倍率/格式不保证生效；不代表加载失败或一定模糊。同一图片重复使用按引用次数统计。`;
};
