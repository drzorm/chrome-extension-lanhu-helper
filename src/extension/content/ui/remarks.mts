interface RemarkState {
  ui: {
    root: Pick<ShadowRoot, 'querySelector'>;
    overlay: Pick<HTMLElement, 'appendChild'>;
    signal: AbortSignal;
  };
  treeState: {
    nodes: ReadonlyMap<string, { description?: string }>;
    describe(key: string, description: string): void;
  };
  treeItems: Pick<ReadonlyMap<string, HTMLElement>, 'get'>;
  descriptionPopoverAnchor: HTMLElement | null;
  descriptionPopoverNode: Element | null;
  closeDescriptionPopover(): void;
  confirmDescription(button: HTMLElement): void;
  positionDescriptionPopover(): void;
}

// All queries belong to the active Shadow mount, never the design document.
export const openDescriptionPopover = (state: RemarkState, button: HTMLElement, document: Document): void => {
  const item = button.closest<HTMLElement>('.lanhu-helper-tree-item');
  const treeKey = item?.dataset?.treeKey || '';
  const node = state.treeState.nodes.get(treeKey);
  if (!node) {
    return;
  }

  const existingPopover = state.ui.root.querySelector<HTMLElement>('.lanhu-helper-description-popover');
  if (existingPopover?.dataset.treeKey === treeKey) {
    state.descriptionPopoverNode = button.closest('.lanhu-helper-tree-node');
    state.descriptionPopoverNode?.classList.add('remark-active');
    existingPopover.querySelector('textarea')?.focus();
    return;
  }

  state.closeDescriptionPopover();
  state.descriptionPopoverNode = button.closest('.lanhu-helper-tree-node');
  state.descriptionPopoverNode?.classList.add('remark-active');

  const popover = document.createElement('div');
  popover.className = 'lanhu-helper-description-popover';
  popover.dataset.treeKey = treeKey;

  const textarea = document.createElement('textarea');
  textarea.className = 'lanhu-helper-description-textarea';
  textarea.value = node.description || '';
  textarea.placeholder = '输入备注';
  textarea.addEventListener(
    'keydown',
    (event) => {
      if (['Backspace', 'Delete', 'Enter'].includes(event.key)) event.stopPropagation();
    },
    { signal: state.ui.signal }
  );
  // Escape closes the popover from the textarea or its buttons and returns the
  // focus to the row that owns the remark.
  popover.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeRemarkFromKeyboard(state);
    },
    { signal: state.ui.signal }
  );

  const actions = document.createElement('div');
  actions.className = 'lanhu-helper-description-actions';

  const cancel = document.createElement('button');
  cancel.className = 'lanhu-helper-description-cancel';
  cancel.type = 'button';
  cancel.textContent = '取消';

  const confirm = document.createElement('button');
  confirm.className = 'lanhu-helper-description-confirm';
  confirm.type = 'button';
  confirm.textContent = '确定';
  confirm.addEventListener(
    'click',
    (event) => {
      event.stopPropagation();
      state.confirmDescription(confirm);
    },
    { signal: state.ui.signal }
  );
  cancel.addEventListener(
    'click',
    (event) => {
      event.stopPropagation();
      state.closeDescriptionPopover();
    },
    { signal: state.ui.signal }
  );

  actions.appendChild(cancel);
  actions.appendChild(confirm);
  popover.appendChild(textarea);
  popover.appendChild(actions);

  state.ui.overlay.appendChild(popover);
  state.descriptionPopoverAnchor = button;
  state.positionDescriptionPopover();
  textarea.focus();
};

export const positionDescriptionPopover = (state: RemarkState, viewport: Pick<Window, 'innerWidth'>): void => {
  const popover = state.ui.root.querySelector<HTMLElement>('.lanhu-helper-description-popover');
  if (!popover || !state.descriptionPopoverAnchor?.isConnected) {
    return;
  }

  const buttonRect = state.descriptionPopoverAnchor.getBoundingClientRect();
  const popoverRect = popover.getBoundingClientRect();
  const gap = 8;
  const viewportPadding = 8;
  const left = Math.min(
    Math.max(viewportPadding, buttonRect.right - popoverRect.width),
    viewport.innerWidth - popoverRect.width - viewportPadding
  );
  const top = Math.max(viewportPadding, buttonRect.top - popoverRect.height - gap);
  const arrowLeft = Math.min(Math.max(12, buttonRect.left + buttonRect.width / 2 - left), popoverRect.width - 12);

  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.style.setProperty('--lanhu-helper-description-arrow-left', `${arrowLeft}px`);
};

export const confirmDescription = (state: RemarkState, button: HTMLElement): void => {
  const popover = button.closest<HTMLElement>('.lanhu-helper-description-popover');
  const treeKey = popover?.dataset?.treeKey || '';
  if (!popover || !state.treeState.nodes.has(treeKey)) {
    return;
  }

  const description = popover.querySelector('textarea')?.value || '';
  state.treeState.describe(treeKey, description);

  const item = state.treeItems.get(treeKey);
  const remarkButton = item?.querySelector<HTMLElement>(':scope > .lanhu-helper-tree-node .lanhu-helper-remark');
  remarkButton?.classList.toggle('has-description', description.trim().length > 0);
  if (remarkButton) {
    remarkButton.title = description || '备注';
  }

  state.closeDescriptionPopover();
};

export const closeDescriptionPopover = (state: RemarkState): void => {
  state.ui.root.querySelector<HTMLElement>('.lanhu-helper-description-popover')?.remove();
  state.descriptionPopoverNode?.classList.remove('remark-active');
  state.descriptionPopoverAnchor = null;
  state.descriptionPopoverNode = null;
};

const closeRemarkFromKeyboard = (state: RemarkState): void => {
  const row = state.descriptionPopoverNode as HTMLElement | null;
  state.closeDescriptionPopover();
  row?.focus();
};
