import { IMAGE_FORMAT_STORAGE_KEY, IMAGE_SCALE_STORAGE_KEY } from '../platform/settings.mts';
import { isRowVisible, setRovingRow } from './tree-selection.mts';

interface ContentEventOwner {
  ui: { signal: AbortSignal; schedule(callback: () => void, delay: number): void };
  panel: HTMLDivElement | null;
  openButton: HTMLButtonElement | null;
  imageScale: number;
  imageFormat: string;
  treeState: { scrollTop: number; tree: readonly { treeKey: string }[] };
  hidePanel(): void;
  showPanel(): void;
  copyNodeAndChildren(treeKey: string): void;
  openDescriptionPopover(button: HTMLElement): void;
  toggleTreeItem(toggle: HTMLElement): void;
  selectTreeItem(treeKey: string, node: HTMLElement): void;
  renderTree(): void;
  positionDescriptionPopover(): void;
  handleDocumentClick(event: MouseEvent): void;
  clampPanelPosition(): void;
  clampOpenButtonPosition(): void;
  // Set by the collapsed button drag; the drag must not reopen the panel.
  openButtonDragged: boolean;
}

// UI queries are always scoped to this mount's panel. Preserve delegated branch
// order and stop only the original interactive paths, not all document events.
export const bindPanelEvents = (owner: ContentEventOwner, writeSetting: (key: string, value: string) => void) => {
  (owner.panel as HTMLDivElement).addEventListener(
    'click',
    (event) => {
      const closeButton = (event.target as Element).closest<HTMLElement>('.lanhu-helper-close');
      if (closeButton) {
        owner.hidePanel();
        return;
      }

      const imageOptionSelect = (event.target as Element).closest<HTMLElement>(
        '.lanhu-helper-scale, .lanhu-helper-format, .lanhu-helper-include-ids'
      );
      if (imageOptionSelect) {
        event.stopPropagation();
        return;
      }

      const copyButton = (event.target as Element).closest<HTMLElement>('.lanhu-helper-copy');
      if (copyButton) {
        event.stopPropagation();
        const item = copyButton.closest<HTMLElement>('.lanhu-helper-tree-item');
        owner.copyNodeAndChildren(item?.dataset?.treeKey || '');
        return;
      }

      const remarkButton = (event.target as Element).closest<HTMLElement>('.lanhu-helper-remark');
      if (remarkButton) {
        event.stopPropagation();
        owner.openDescriptionPopover(remarkButton);
        return;
      }

      const toggle = (event.target as Element).closest<HTMLElement>('.lanhu-helper-tree-toggle');
      if (toggle && !toggle.classList.contains('leaf')) {
        event.stopPropagation();
        owner.toggleTreeItem(toggle);
        return;
      }

      const treeNode = (event.target as Element).closest<HTMLElement>('.lanhu-helper-tree-node');
      if (treeNode) {
        event.stopPropagation();
        const item = treeNode.closest<HTMLElement>('.lanhu-helper-tree-item');
        owner.selectTreeItem(item?.dataset?.treeKey || '', treeNode);
      }
    },
    { signal: owner.ui.signal }
  );

  // Keyboard model for the tree: one Tab stop (the roving row), Enter/Space
  // selects, Up/Down/Home/End move between visible rows and Right/Left expand
  // or collapse the focused row. The disclosure toggle stays out of the tab
  // order but keeps its own Enter/Space handling.
  (owner.panel as HTMLDivElement).addEventListener(
    'keydown',
    (event) => {
      const target = event.target as Element;
      const toggle = target.closest<HTMLElement>('.lanhu-helper-tree-toggle');
      const treeNode = target.closest<HTMLElement>('.lanhu-helper-tree-node');
      if (event.key === 'Enter' || event.key === ' ') {
        if (toggle && !toggle.classList.contains('leaf')) {
          event.preventDefault();
          event.stopPropagation();
          owner.toggleTreeItem(toggle);
          return;
        }
        if (treeNode) {
          event.preventDefault();
          event.stopPropagation();
          const item = treeNode.closest<HTMLElement>('.lanhu-helper-tree-item');
          owner.selectTreeItem(item?.dataset?.treeKey || '', treeNode);
        }
        return;
      }
      if (!treeNode || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const moveTo = (row: HTMLElement | null | undefined) => {
        if (!row) return;
        setRovingRow(row);
        row.focus();
      };
      const rows = [...(owner.panel as HTMLDivElement).querySelectorAll<HTMLElement>('.lanhu-helper-tree-node')].filter(
        isRowVisible
      );
      const index = rows.indexOf(treeNode);
      if (event.key === 'Home') return moveTo(rows[0]);
      if (event.key === 'End') return moveTo(rows[rows.length - 1]);
      if (event.key === 'ArrowDown') return moveTo(rows[index + 1]);
      if (event.key === 'ArrowUp') return moveTo(rows[index - 1]);
      const rowToggle = treeNode.children[0] as HTMLElement | undefined;
      const expanded = Boolean(rowToggle?.classList.contains('expanded'));
      const hasChildren = Boolean(rowToggle && !rowToggle.classList.contains('leaf'));
      if (event.key === 'ArrowRight') {
        if (rowToggle && hasChildren && !expanded) owner.toggleTreeItem(rowToggle);
        else if (expanded) moveTo(rows[index + 1]);
        return;
      }
      if (rowToggle && hasChildren && expanded) {
        owner.toggleTreeItem(rowToggle);
        return;
      }
      const item = treeNode.closest<HTMLElement>('.lanhu-helper-tree-item');
      const parentRow = item?.parentElement
        ?.closest?.<HTMLElement>('.lanhu-helper-tree-item')
        ?.querySelector?.<HTMLElement>(':scope > .lanhu-helper-tree-node');
      moveTo(parentRow);
    },
    { signal: owner.ui.signal }
  );

  // Any row that gains focus (Tab, click or arrow) becomes the single Tab stop.
  (owner.panel as HTMLDivElement).addEventListener(
    'focusin',
    (event) => {
      const treeNode = (event.target as Element).closest<HTMLElement>('.lanhu-helper-tree-node');
      if (treeNode) setRovingRow(treeNode);
    },
    { signal: owner.ui.signal }
  );

  // Wait for a possible second click before hiding the collapsed button.
  // Mount-owned scheduling prevents an old click from opening a replacement UI.
  let openClick = 0;
  (owner.openButton as HTMLButtonElement).title = '单击打开设计稿结构，双击复制整个节点';
  (owner.openButton as HTMLButtonElement).addEventListener(
    'click',
    (event) => {
      event.stopPropagation();
      if (event.detail > 0 && owner.openButtonDragged) {
        owner.openButtonDragged = false;
        return;
      }
      const click = ++openClick;
      if (event.detail === 0) {
        owner.showPanel();
      } else if (event.detail === 1) {
        owner.ui.schedule(() => {
          // The DDS frame may have taken over during the double-click delay.
          if (click === openClick && owner.openButton?.hidden === false) owner.showPanel();
        }, 300);
      }
    },
    { signal: owner.ui.signal }
  );
  (owner.openButton as HTMLButtonElement).addEventListener(
    'dblclick',
    (event) => {
      event.stopPropagation();
      openClick += 1;
      owner.copyNodeAndChildren(owner.treeState.tree[0]?.treeKey || '');
    },
    { signal: owner.ui.signal }
  );

  const scaleSelect = (owner.panel as HTMLDivElement).querySelector('.lanhu-helper-scale') as HTMLSelectElement;
  scaleSelect.addEventListener(
    'change',
    () => {
      owner.imageScale = Number(scaleSelect.value) || 1;
      writeSetting(IMAGE_SCALE_STORAGE_KEY, String(owner.imageScale));
      owner.renderTree();
    },
    { signal: owner.ui.signal }
  );

  const formatSelect = (owner.panel as HTMLDivElement).querySelector('.lanhu-helper-format') as HTMLSelectElement;
  formatSelect.addEventListener(
    'change',
    () => {
      owner.imageFormat = formatSelect.value || 'png';
      writeSetting(IMAGE_FORMAT_STORAGE_KEY, owner.imageFormat);
      owner.renderTree();
    },
    { signal: owner.ui.signal }
  );

  const content = (owner.panel as HTMLDivElement).querySelector('.lanhu-helper-content') as HTMLElement;
  content.addEventListener(
    'scroll',
    () => {
      owner.treeState.scrollTop = content.scrollTop;
      owner.positionDescriptionPopover();
    },
    { signal: owner.ui.signal }
  );
};

// The document remains the native event source. Page/UI ownership is checked by
// the integration callback's composedPath gate, not an automatic DOM search.
export const bindDocumentEvents = (owner: ContentEventOwner, doc: Document, win: Window) => {
  doc.addEventListener(
    'click',
    (event) => {
      const descriptionPopover = (event.target as Element).closest<HTMLElement>('.lanhu-helper-description-popover');
      if (descriptionPopover) return;
      owner.handleDocumentClick(event);
    },
    { signal: owner.ui.signal }
  );

  win.addEventListener(
    'resize',
    () => {
      // Move the panel and the collapsed entry before repositioning the remark
      // popover anchor.
      owner.clampPanelPosition();
      owner.clampOpenButtonPosition();
      owner.positionDescriptionPopover();
    },
    { signal: owner.ui.signal }
  );
};
