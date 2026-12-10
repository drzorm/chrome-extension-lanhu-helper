import type { CopyNode } from '../../core/output/json.mts';
import { stringifyNodeForCopy } from '../../core/output/json.mts';

interface CopyOwner {
  treeState: { nodes: Pick<ReadonlyMap<string, CopyNode>, 'get'> };
  includeNodeIds: boolean;
  ui: { signal: AbortSignal };
  showToast(message: string): void;
}

// Serialization failures stay synchronous; clipboard settlements stay with the
// captured mount. The port is injected so coordination does not own platform IO.
export const copyNodeAndChildren = (
  owner: CopyOwner,
  treeKey: string,
  debugBuild: boolean,
  copyText: (text: string) => Promise<void>
) => {
  const node = owner.treeState.nodes.get(treeKey);
  if (!node) {
    owner.showToast('未找到节点');
    return;
  }

  // bounds follows the same build-time and user debug switch as ids.
  const debugFields = debugBuild && owner.includeNodeIds;
  const jsonStr = stringifyNodeForCopy(node, {
    includeNodeIds: debugFields,
    includeBounds: debugFields,
    omitConvertedFrom: true,
  });
  const ui = owner.ui;
  copyText(jsonStr)
    .then(() => {
      if (ui === owner.ui && !ui.signal.aborted) owner.showToast('已复制到剪贴板');
    })
    .catch((error) => {
      if (ui === owner.ui && !ui.signal.aborted) owner.showToast(`复制失败: ${error.message}`);
    });
};
