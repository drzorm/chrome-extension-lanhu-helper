import { IMAGE_FORMAT_STORAGE_KEY, IMAGE_SCALE_STORAGE_KEY } from '../platform/settings.mts';

interface ContentEventOwner {
  ui: { signal: AbortSignal };
  panel: HTMLDivElement | null;
  openButton: HTMLButtonElement | null;
  imageScale: number;
  imageFormat: string;
  treeState: { scrollTop: number };
  hidePanel(): void;
  showPanel(): void;
  copyNodeAndChildren(treeKey: string): void;
  openDescriptionPopover(button: HTMLElement): void;
  toggleTreeItem(toggle: HTMLElement): void;
  selectTreeItem(treeKey: string, node: HTMLElement): void;
  renderTree(): void;
  positionDescriptionPopover(): void;
  handleDocumentClick(event: MouseEvent): void;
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

  (owner.openButton as HTMLButtonElement).addEventListener(
    'click',
    (event) => {
      event.stopPropagation();
      owner.showPanel();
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
      owner.positionDescriptionPopover();
    },
    { signal: owner.ui.signal }
  );
};
