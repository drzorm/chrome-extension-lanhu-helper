import type { ConvertedNode } from '../../core/conversion/converted-node.mts';
import type { TreeConversionResponse } from '../background/tree-conversion.mts';
import { copyNodeAndChildren } from './copy-node.mts';
import { copyText } from './platform/clipboard.mts';
import { createContentSettings, INCLUDE_NODE_IDS_STORAGE_KEY } from './platform/settings.mts';
import { bindTreeMessages, requestLatestTree } from './platform/tree-feed.mts';
import { createTreeState } from './state/tree-state.ts';
import { getPageTarget, handleDocumentClick, selectTreeItem } from './tree-page-link.mts';
import { renderTree, updateImageRewriteWarning } from './tree-view.mts';
import { bindDocumentEvents, bindPanelEvents } from './ui/events.mts';
import { mountExtensionUI } from './ui/mount.mts';
import { createPanel, hidePanel, makePanelDraggable, showPanel } from './ui/panel.mts';
import {
  closeDescriptionPopover,
  confirmDescription,
  openDescriptionPopover,
  positionDescriptionPopover,
} from './ui/remarks.mts';
import { showToast } from './ui/toast.mts';
import type { reconcileTreeRoot } from './ui/tree-renderer.mts';
import { toggleTreeItem } from './ui/tree-selection.mts';

declare const chrome: Parameters<typeof bindTreeMessages>[1];
// Advisory only; the applied tree is never blocked by a pending refresh.
const TREE_BUSY_TIMEOUT_MS = 10000;
declare const __LANHU_DEBUG__: boolean | undefined;
declare global {
  interface Window {
    lanhuHelperInjected?: boolean;
  }
}

if (!window.lanhuHelperInjected) {
  window.lanhuHelperInjected = true;

  const { readSetting, writeSetting, getStoredImageScale, getStoredImageFormat } = createContentSettings(window);

  class LanhuHelper {
    declare ui: ReturnType<typeof mountExtensionUI>;
    declare panel: HTMLDivElement | null;
    declare openButton: HTMLButtonElement | null;
    declare imageScale: number;
    declare imageFormat: string;
    declare treeRequestId: number;
    declare busyTimer: ReturnType<typeof setTimeout> | null;
    declare imageStatsByKey: Extract<TreeConversionResponse, { status: 'ok' }>['imageStatsByKey'];
    declare treeData: ConvertedNode[] | null;
    declare treeState: ReturnType<typeof createTreeState<ConvertedNode>>;
    declare treeItems: ReturnType<typeof reconcileTreeRoot>;
    declare treeRoot: HTMLUListElement | null;
    declare designKey: string;
    declare schemaRevision: number;
    declare includeNodeIds: boolean;
    declare isSelectingFromTree: boolean;
    declare descriptionPopoverAnchor: HTMLElement | null;
    declare descriptionPopoverNode: Element | null;

    constructor() {
      this.ui = mountExtensionUI(document, () => this.remountUI());
      this.panel = null;
      this.openButton = null;
      this.treeRequestId = 0;
      this.busyTimer = null;
      this.imageStatsByKey = {};
      this.imageScale = getStoredImageScale();
      this.imageFormat = getStoredImageFormat() as string;
      this.treeData = null;
      this.treeState = createTreeState<ConvertedNode>();
      this.treeItems = new Map();
      this.treeRoot = null;
      this.designKey = '';
      this.schemaRevision = 0;
      this.includeNodeIds =
        (typeof __LANHU_DEBUG__ === 'undefined' || __LANHU_DEBUG__) &&
        readSetting(INCLUDE_NODE_IDS_STORAGE_KEY) === 'true';
      this.isSelectingFromTree = false;
      this.descriptionPopoverAnchor = null;
      this.descriptionPopoverNode = null;
      this.bindUIDispose();
      this.init();
    }

    bindUIDispose() {
      this.ui.onDispose(() => {
        this.schemaRevision += 1;
        this.setBusy(false);
        this.closeDescriptionPopover();
        window.lanhuHelperInjected = false;
      });
    }

    remountUI() {
      if (!document.body?.isConnected || window.lanhuHelperInjected) return;
      const placement = this.panel?.style.cssText || '';
      const hidden = this.panel?.hidden === true;
      this.ui = mountExtensionUI(document, () => this.remountUI());
      this.bindUIDispose();
      this.isSelectingFromTree = false;
      window.lanhuHelperInjected = true;
      this.createPanel();
      (this.panel as HTMLDivElement).style.cssText = placement;
      this.bindPanelEvents();
      this.bindDocumentEvents();
      this.bindMessageListener();
      this.renderTree(true);
      if (hidden) this.hidePanel();
      this.requestLatestTree();
    }

    init() {
      this.createPanel();
      this.bindPanelEvents();
      this.bindDocumentEvents();
      this.bindMessageListener();
      this.requestLatestTree();
    }

    bindMessageListener() {
      bindTreeMessages(this, chrome);
    }

    requestLatestTree() {
      this.prepareTreeRequest();
      requestLatestTree(this, chrome, true);
    }

    handleSchemaData() {
      this.schemaRevision += 1;
      this.renderTree();
    }

    prepareTreeRequest() {
      if (this.ui.signal.aborted) return;
      const content = this.panel?.querySelector('.lanhu-helper-content') as HTMLElement | null;
      if (content && this.treeState.designKey === this.designKey) this.treeState.scrollTop = content.scrollTop;
      this.closeDescriptionPopover();
      // Pending is announced, never enforced: the applied tree stays interactive
      // exactly as the synchronous implementation. The announcement is bounded so a
      // dropped response cannot leave the panel reported as busy forever.
      this.setBusy(true);
    }

    setBusy(busy: boolean) {
      if (this.busyTimer !== null) {
        clearTimeout(this.busyTimer);
        this.busyTimer = null;
      }
      this.panel?.setAttribute('aria-busy', busy ? 'true' : 'false');
      if (!busy) return;
      this.busyTimer = setTimeout(() => {
        this.busyTimer = null;
        this.panel?.setAttribute('aria-busy', 'false');
      }, TREE_BUSY_TIMEOUT_MS);
      // Node tests must not be kept alive by advisory UI timers.
      (this.busyTimer as { unref?: () => void }).unref?.();
    }

    reportTransportError(message: string) {
      this.setBusy(false);
      console.warn('[蓝湖助手] 后台树请求失败:', message);
      // The applied tree is still the last verified one; only the Worker is gone.
      if (this.treeData?.length) this.showToast('后台转换暂不可用，已保留当前结构树');
    }

    acceptTree(response: TreeConversionResponse) {
      this.setBusy(false);
      if (response.status === 'ok') {
        this.designKey = response.designKey;
        this.imageStatsByKey = response.imageStatsByKey;
        renderTree(this, document, response.tree);
      } else if (response.status === 'error') {
        this.imageStatsByKey = {};
        const error = new Error(response.error?.message || '后台结构树转换失败');
        error.name = response.error?.name || 'Error';
        renderTree(this, document, { error });
      }
      // `empty` means the Worker holds no source for this tab yet. Keep the
      // current tree, edits and loading placeholder instead of resetting them.
    }

    createPanel() {
      createPanel(this, document, typeof __LANHU_DEBUG__ === 'undefined' || __LANHU_DEBUG__, writeSetting);
    }

    bindPanelEvents() {
      bindPanelEvents(this, writeSetting);
    }

    bindDocumentEvents() {
      bindDocumentEvents(this, document, window);
    }

    makeDraggable(header: HTMLDivElement) {
      makePanelDraggable(this, header, document);
    }

    renderTree(restoringScroll = false) {
      if (restoringScroll) {
        renderTree(this, document, this.treeData || [], true);
        return;
      }
      this.prepareTreeRequest();
      requestLatestTree(this, chrome);
    }

    updateImageRewriteWarning() {
      updateImageRewriteWarning(this, document);
    }

    handleDocumentClick(event: MouseEvent) {
      handleDocumentClick(this, event);
    }

    hidePanel() {
      hidePanel(this);
    }

    showPanel() {
      showPanel(this);
    }

    toggleTreeItem(toggle: HTMLElement) {
      toggleTreeItem(this, toggle);
    }

    openDescriptionPopover(button: HTMLElement) {
      openDescriptionPopover(this, button, document);
    }

    positionDescriptionPopover() {
      positionDescriptionPopover(this, window);
    }

    confirmDescription(button: HTMLElement) {
      confirmDescription(this, button);
    }

    closeDescriptionPopover() {
      closeDescriptionPopover(this);
    }

    getPageTarget(treeKey: string): HTMLElement | null {
      return getPageTarget(this, treeKey, document, (id) => CSS.escape(id));
    }

    selectTreeItem(treeKey: string, nodeElement: HTMLElement) {
      selectTreeItem(this, treeKey, nodeElement);
    }

    copyNodeAndChildren(treeKey: string) {
      copyNodeAndChildren(this, treeKey, typeof __LANHU_DEBUG__ === 'undefined' || __LANHU_DEBUG__, copyText);
    }

    showToast(message: string) {
      showToast(this, document, message);
    }
  }

  new LanhuHelper();
  window.lanhuHelperInjected = true;
}
