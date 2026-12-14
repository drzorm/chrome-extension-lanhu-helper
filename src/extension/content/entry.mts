import type { ConvertedNode } from '../../core/conversion/converted-node.mts';
import type { TreeConversionResponse } from '../background/tree-conversion.mts';
import { copyNodeAndChildren } from './copy-node.mts';
import { startAnnotationPanel } from './page/annotation-panel.mts';
import {
  getDdsFrameState,
  getPageMode,
  isDesignDetailHash,
  readImageIdFromHash,
  readVersionIdFromHash,
} from './page/host-mode.mts';
import { copyText } from './platform/clipboard.mts';
import { requestSchemaSource } from './platform/schema-source.mts';
import type { PanelPosition } from './platform/settings.mts';
import {
  createContentSettings,
  INCLUDE_NODE_IDS_STORAGE_KEY,
  PANEL_POSITION_STORAGE_KEY,
} from './platform/settings.mts';
import { bindTreeMessages, requestLatestTree } from './platform/tree-feed.mts';
import { createTreeState } from './state/tree-state.ts';
import { getPageTarget, handleDocumentClick, selectTreeItem } from './tree-page-link.mts';
import { renderTree, updateImageRewriteWarning } from './tree-view.mts';
import { bindDocumentEvents, bindPanelEvents } from './ui/events.mts';
import { mountExtensionUI } from './ui/mount.mts';
import {
  clampAnchorIntoViewport,
  clampOpenButtonIntoViewport,
  clampPanelIntoViewport,
  createPanel,
  type ElementSize,
  hidePanel,
  makeOpenButtonDraggable,
  makePanelDraggable,
  panelOriginX,
  placeOpenButtonAtPanel,
  placePanelAtOpenButton,
  readVisiblePosition,
  showPanel,
} from './ui/panel.mts';
import {
  closeDescriptionPopover,
  confirmDescription,
  openDescriptionPopover,
  positionDescriptionPopover,
} from './ui/remarks.mts';
import { showToast } from './ui/toast.mts';
import type { reconcileTreeRoot } from './ui/tree-renderer.mts';
import { toggleTreeItem } from './ui/tree-selection.mts';
import { bindWebMcp } from './webmcp/register.mts';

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
  const { readSetting, writeSetting, getStoredImageScale, getStoredImageFormat, getStoredPanelPosition } =
    createContentSettings(window);

  class LanhuHelper {
    declare ui: ReturnType<typeof mountExtensionUI>;
    declare panel: HTMLDivElement | null;
    declare openButton: HTMLButtonElement | null;
    declare panelPosition: PanelPosition | null;
    declare openButtonSize: ElementSize;
    declare panelHeightLimit: number;
    declare openButtonDragged: boolean;
    declare imageScale: number;
    declare imageFormat: string;
    declare webMcp: ReturnType<typeof bindWebMcp>;
    declare treeRequestId: number;
    declare busyTimer: ReturnType<typeof setTimeout> | null;
    declare imageStatsByKey: Extract<TreeConversionResponse, { status: 'ok' }>['imageStatsByKey'];
    declare treeData: ConvertedNode[] | null;
    declare treeState: ReturnType<typeof createTreeState<ConvertedNode>>;
    declare treeItems: ReturnType<typeof reconcileTreeRoot>;
    declare treeRoot: HTMLUListElement | null;
    declare designKey: string;
    declare schemaRevision: number;
    declare schemaSourceRequested: boolean;
    declare annotationImageId?: string;
    declare ddsVersionId?: string;
    declare pageMode: ReturnType<typeof getPageMode>;
    declare pageLinkDisabled: boolean;
    declare includeNodeIds: boolean;
    declare isSelectingFromTree: boolean;
    declare descriptionPopoverAnchor: HTMLElement | null;
    declare descriptionPopoverNode: Element | null;

    constructor(pageLinkDisabled: boolean) {
      this.ui = mountExtensionUI(document, () => this.remountUI());
      this.panel = null;
      this.openButton = null;
      this.panelPosition = getStoredPanelPosition();
      this.openButtonSize = { width: 0, height: 0 };
      this.panelHeightLimit = Number.POSITIVE_INFINITY;
      this.openButtonDragged = false;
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
      this.schemaSourceRequested = false;
      this.pageMode = getPageMode(window.location?.hostname);
      this.pageLinkDisabled = pageLinkDisabled;
      if (this.pageMode === 'annotation') this.annotationImageId = readImageIdFromHash(window.location.hash);
      if (this.pageMode === 'dds' && window.top === window)
        this.ddsVersionId = readVersionIdFromHash(window.location.hash);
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
      const openHidden = this.openButton?.hidden === true;
      this.ui = mountExtensionUI(document, () => this.remountUI());
      this.bindUIDispose();
      this.isSelectingFromTree = false;
      window.lanhuHelperInjected = true;
      this.createPanel();
      (this.panel as HTMLDivElement).style.cssText = placement;
      this.clampPanelPosition();
      this.bindPanelEvents();
      this.bindDocumentEvents();
      this.bindMessageListener();
      this.renderTree(true);
      // Preserve both elements: annotation suppression hides the reopen button
      // as well, unlike a panel explicitly closed by the user.
      (this.panel as HTMLDivElement).hidden = hidden;
      (this.openButton as HTMLButtonElement).hidden = openHidden;
      // The collapsed button shows the shared position; a hidden panel has no
      // measurable offsets, so the remembered one is reused.
      if (this.panelPosition) clampOpenButtonIntoViewport(this, window, this.panelPosition);
      this.clampOpenButtonPosition();
      this.requestLatestTree();
    }

    init() {
      this.createPanel();
      this.bindPanelEvents();
      this.bindDocumentEvents();
      this.bindMessageListener();
      if (this.pageMode === 'annotation') {
        // A cached tree may belong to a code tab's previous design. Enable
        // version-based source updates even when the cache is non-empty.
        this.schemaSourceRequested = true;
        this.requestSchemaSource();
      }
      this.requestLatestTree();
    }

    bindMessageListener() {
      bindTreeMessages(this, chrome);
      if (this.annotationImageId === undefined && this.ddsVersionId === undefined) return;
      const onRouteChange = () => {
        const dds = this.ddsVersionId !== undefined;
        const id = dds ? readVersionIdFromHash(window.location.hash) : readImageIdFromHash(window.location.hash);
        if (id === (dds ? this.ddsVersionId : this.annotationImageId)) return;
        if (dds) {
          this.ddsVersionId = id;
          this.schemaSourceRequested = false;
        } else this.annotationImageId = id;
        this.schemaRevision += 1;
        this.designKey = '';
        this.imageStatsByKey = {};
        renderTree(this, document, null);
        if (dds || id) this.requestLatestTree();
        else this.webMcp?.begin();
      };
      const options = { signal: this.ui.signal };
      window.addEventListener('hashchange', onRouteChange, options);
      window.navigation?.addEventListener('currententrychange', onRouteChange, options);
    }

    requestSchemaSource() {
      const versionId = this.pageMode === 'dds' ? readVersionIdFromHash(window.location?.hash) : '';
      if (this.pageMode === 'dds' && !versionId) return;
      requestSchemaSource(chrome, versionId);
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
      this.webMcp?.begin();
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
        // A tab cache may still belong to the previous DDS route. Never apply
        // a known mismatch; unversioned captures remain available to the UI only.
        if (this.ddsVersionId && response.schemaVersion !== this.ddsVersionId) {
          if (!this.schemaSourceRequested && (response.schemaVersion || this.webMcp)) {
            this.schemaSourceRequested = true;
            this.requestSchemaSource();
          }
          if (response.schemaVersion) return;
        }
        this.designKey = response.designKey;
        this.imageStatsByKey = response.imageStatsByKey;
        renderTree(this, document, response.tree);
        void this.webMcp?.applied(response.schemaVersion);
      } else if (response.status === 'error') {
        this.imageStatsByKey = {};
        const error = new Error(response.error?.message || '后台结构树转换失败');
        error.name = response.error?.name || 'Error';
        renderTree(this, document, { error });
      } else if (response.status === 'empty' && !this.schemaSourceRequested) {
        // No source exists yet. Detail pages never fetch schema.json on their
        // own, so ask the Worker to resolve it from the design version.
        this.schemaSourceRequested = true;
        this.requestSchemaSource();
      }
      // `empty` keeps the current tree, edits and loading placeholder instead
      // of resetting them; the schema request above may still fill them in.
    }

    createPanel() {
      createPanel(this, document, typeof __LANHU_DEBUG__ === 'undefined' || __LANHU_DEBUG__, writeSetting);
      this.webMcp = bindWebMcp(this, window, document);
      // The panel's own CSS height limit, read before any inline cap is applied.
      const style =
        this.panel && typeof window.getComputedStyle === 'function' ? window.getComputedStyle(this.panel) : null;
      const limit = Number.parseFloat(style?.maxHeight ?? '');
      this.panelHeightLimit = Number.isFinite(limit) ? limit : Number.POSITIVE_INFINITY;
      // Restoring a right or bottom corner needs the button's full box before first paint.
      if (this.panelPosition && this.openButton) {
        this.openButton.hidden = false;
        this.measureOpenButton();
        this.openButton.hidden = true;
        this.panelPosition = clampAnchorIntoViewport(this.panelPosition, window);
      }
      this.placePanelFromAnchor();
    }

    measureOpenButton() {
      const button = this.openButton;
      if (!button || button.hidden) return;
      const { offsetWidth: width, offsetHeight: height } = button;
      if (Number.isFinite(width) && Number.isFinite(height)) this.openButtonSize = { width, height };
    }

    // The button is the anchor: the panel replaces it in the chosen
    // free corner, and the icon-facing edge stays pinned while the content
    // grows. The height is capped to the free side, so the clamp never has to
    // push the panel away and leave a gap.
    placePanelFromAnchor() {
      const panel = this.panel;
      const anchor = this.panelPosition;
      if (!panel || !anchor || panel.hidden) return;
      const { offsetWidth: width, offsetHeight: height } = panel;
      if (!Number.isFinite(width) || !Number.isFinite(height)) return;
      const placement = placePanelAtOpenButton(anchor, this.openButtonSize, { width, height }, window);
      panel.style.left = `${placement.left}px`;
      const originX = panelOriginX(anchor.left - placement.left, width, this.openButtonSize.width);
      panel.style.transformOrigin = `${originX} ${placement.top === undefined ? 'bottom' : 'top'}`;
      panel.style.top = placement.top === undefined ? 'auto' : `${placement.top}px`;
      panel.style.bottom = placement.bottom === undefined ? 'auto' : `${placement.bottom}px`;
      this.limitPanelHeight(panel, placement.maxHeight);
    }

    limitPanelHeight(panel: HTMLDivElement, available: number) {
      const borders = Math.max(0, panel.offsetHeight - panel.clientHeight);
      const limit = Math.min(available - borders, this.panelHeightLimit);
      panel.style.maxHeight = Number.isFinite(limit) ? `${Math.max(0, limit)}px` : '';
      this.positionDescriptionPopover();
    }

    bindPanelEvents() {
      bindPanelEvents(this, writeSetting);
    }

    bindDocumentEvents() {
      bindDocumentEvents(this, document, window);
    }

    makeDraggable(header: HTMLDivElement) {
      makePanelDraggable(this, header, document, window, (position) => {
        // Remember the corner the button takes from this drop, so reopening
        // reproduces the panel instead of shifting it.
        const panel = this.panel;
        const anchor =
          panel && Number.isFinite(panel.offsetWidth) && Number.isFinite(panel.offsetHeight)
            ? placeOpenButtonAtPanel(
                { left: position.left, top: position.top, width: panel.offsetWidth, height: panel.offsetHeight },
                this.openButtonSize,
                this.panelPosition,
                window,
                'drop'
              )
            : position;
        this.panelPosition = anchor;
        // Dragging pins the top. Keep the dropped box in place, but let it
        // grow or shrink away from the edge selected for the logo.
        if (panel && Number.isFinite(panel.offsetHeight)) {
          const bottom = position.top + panel.offsetHeight;
          const pinBottom = anchor.top > position.top;
          if (pinBottom) {
            panel.style.top = 'auto';
            panel.style.bottom = `${window.innerHeight - bottom}px`;
          }
          this.limitPanelHeight(panel, pinBottom ? bottom : window.innerHeight - position.top);
        }
        writeSetting(PANEL_POSITION_STORAGE_KEY, JSON.stringify(anchor));
      });
      makeOpenButtonDraggable(this, document, window, (position) => {
        // One shared position: dragging the collapsed button moves the panel too.
        this.panelPosition = position;
        writeSetting(PANEL_POSITION_STORAGE_KEY, JSON.stringify(position));
      });
    }

    renderTree(restoringScroll = false) {
      if (restoringScroll) {
        renderTree(this, document, this.treeData, true);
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
      // Measure the panel before hiding it and the button once shown.
      const panel = this.panel;
      const box =
        panel && !panel.hidden
          ? {
              left: panel.offsetLeft,
              top: panel.offsetTop,
              width: panel.offsetWidth,
              height: panel.offsetHeight,
            }
          : null;
      panel?.classList.add('lanhu-helper-transition');
      hidePanel(this);
      this.measureOpenButton();
      const target = box
        ? placeOpenButtonAtPanel(box, this.openButtonSize, this.panelPosition, window)
        : this.panelPosition;
      if (target) clampOpenButtonIntoViewport(this, window, target);
      if (panel && box && target) {
        const originX = panelOriginX(target.left - box.left, box.width, this.openButtonSize.width);
        panel.style.transformOrigin = `${originX} ${target.top > box.top ? 'bottom' : 'top'}`;
      }
      this.panelPosition = target;
      if (this.panelPosition) writeSetting(PANEL_POSITION_STORAGE_KEY, JSON.stringify(this.panelPosition));
    }

    showPanel() {
      // The panel opens around the collapsed button and follows its own size
      // changes, while the button itself stays on the anchor.
      const anchor = readVisiblePosition(this.openButton) ?? this.panelPosition;
      this.measureOpenButton();
      this.panel?.classList.add('lanhu-helper-transition');
      showPanel(this);
      if (anchor) this.panelPosition = anchor;
      this.placePanelFromAnchor();
      // A panel hidden while the viewport changed may reopen outside it.
      this.clampPanelPosition();
    }

    clampPanelPosition() {
      // While an anchor is known the panel is re-placed from it; otherwise only
      // the viewport clamp applies.
      if (this.panelPosition) this.placePanelFromAnchor();
      else clampPanelIntoViewport(this, window);
    }

    clampOpenButtonPosition() {
      clampOpenButtonIntoViewport(this, window);
      // A visible button is the anchor; the panel opens from wherever it sits.
      this.panelPosition = readVisiblePosition(this.openButton) ?? this.panelPosition;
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
      if (this.pageLinkDisabled) return null;
      return getPageTarget(this, treeKey, document, (id) => CSS.escape(id));
    }

    selectTreeItem(treeKey: string, nodeElement: HTMLElement) {
      selectTreeItem(this, treeKey, nodeElement);
    }

    copyNodeAndChildren(treeKey: string) {
      if (this.pageMode === 'annotation' && this.annotationImageId !== readImageIdFromHash(window.location.hash))
        return;
      if (this.ddsVersionId !== undefined && this.ddsVersionId !== readVersionIdFromHash(window.location.hash)) return;
      copyNodeAndChildren(this, treeKey, typeof __LANHU_DEBUG__ === 'undefined' || __LANHU_DEBUG__, copyText);
    }

    showToast(message: string) {
      showToast(this, document, message);
    }
  }

  const pageMode = getPageMode(window.location?.hostname);

  if (pageMode === 'dds') {
    window.lanhuHelperInjected = true;
    new LanhuHelper(false);
  } else if (pageMode === 'annotation') {
    // The controller owns page-lifetime listeners (hashchange, capture click and
    // a document observer) and disposes the current panel itself on route exit;
    // this entry has no teardown path, so the returned dispose() is unused.
    startAnnotationPanel({
      window,
      document,
      isRouteActive: () => isDesignDetailHash(window.location?.hash),
      ddsFrameState: () => getDdsFrameState(document),
      create: () => {
        window.lanhuHelperInjected = true;
        return new LanhuHelper(true);
      },
    });
  }
}
