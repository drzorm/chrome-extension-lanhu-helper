import type { DdsFrameState } from './host-mode.mts';

export interface AnnotationPanelOwner {
  panel: HTMLElement | null;
  openButton: HTMLElement | null;
  closeDescriptionPopover(): void;
  ui: { dispose(): void };
}

interface AnnotationPanelOptions {
  window: Window;
  document: Document;
  create(): AnnotationPanelOwner;
  isRouteActive(): boolean;
  ddsFrameState(): DdsFrameState;
  throttleMs?: number;
}

// The detail page is a SPA: the design route, the annotation/code tab and the
// DDS iframe all change without a document reload. A visible DDS frame owns its
// own panel; an existing annotation panel is hidden (not destroyed) so its notes
// and scroll return if the frame goes away.
export const startAnnotationPanel = (options: AnnotationPanelOptions) => {
  let owner: AnnotationPanelOwner | null = null;
  let hidden: { panel: HTMLElement['hidden']; open: HTMLElement['hidden'] } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const setHidden = (hide: boolean) => {
    if (!owner) return;
    if (hide === Boolean(hidden)) return;
    if (hide) {
      owner.closeDescriptionPopover();
      hidden = { panel: owner.panel?.hidden ?? true, open: owner.openButton?.hidden ?? true };
      if (owner.panel) owner.panel.hidden = true;
      if (owner.openButton) owner.openButton.hidden = true;
      return;
    }
    const restore = hidden as { panel: HTMLElement['hidden']; open: HTMLElement['hidden'] };
    hidden = null;
    if (owner.panel) owner.panel.hidden = restore.panel;
    if (owner.openButton) owner.openButton.hidden = restore.open;
  };

  const disposeOwner = () => {
    const current = owner;
    owner = null;
    hidden = null;
    current?.ui.dispose();
  };

  const refresh = () => {
    if (!options.isRouteActive()) {
      disposeOwner();
      return;
    }
    // 'absent' is answered before any frame measurement, so a page without a
    // DDS frame never forces layout while this observer re-checks.
    if (options.ddsFrameState() === 'visible') {
      setHidden(true);
      return;
    }
    if (!owner) owner = options.create();
    setHidden(false);
  };

  const schedule = () => {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, options.throttleMs ?? 120);
  };

  options.window.addEventListener('hashchange', schedule);
  // Tab switches change the DDS frame visibility without always changing the
  // hash, so re-check once after a click as well.
  options.window.addEventListener('click', schedule, true);
  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule);
  // The SPA can reuse a frame and toggle it or an ancestor after the click
  // check has already run. Coalesce attribute changes with structural updates.
  observer?.observe(options.document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'src'],
  });
  refresh();
  // A code tab may still be laying out its DDS frame at document_idle; re-check
  // once after the first paint instead of waiting for the next user click.
  schedule();

  return {
    refresh,
    dispose() {
      observer?.disconnect();
      if (timer !== null) clearTimeout(timer);
      timer = null;
      disposeOwner();
    },
  };
};
