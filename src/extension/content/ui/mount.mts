// esbuild supplies fully bundled CSS text; text-loader @import assumptions are
// deliberately avoided. This constant is replaced at build time, not a global API.
declare const __LANHU_UI_CSS__: string;
declare const __LANHU_DEBUG__: boolean | undefined;

declare const chrome: { dom?: { openOrClosedShadowRoot(host: Element): ShadowRoot | null } };

export interface MountedUI {
  host: HTMLElement;
  root: ShadowRoot;
  overlay: HTMLDivElement;
  signal: AbortSignal;
  dispose(): void;
  onDispose(callback: () => void): void;
  schedule(callback: () => void, delay: number): void;
}
const mounted = new WeakMap<Document, MountedUI>();
const isolation = `
:host {
  all: initial !important;
  position: fixed !important;
  inset: 0 !important;
  display: block !important;
  pointer-events: none !important;
  overflow: visible !important;
  z-index: 2147483647 !important;
}
.lanhu-helper-panel, .lanhu-helper-open, .lanhu-helper-description-popover { pointer-events: auto; }
`;

export const mountExtensionUI = (doc: Document, onHostRemoved?: () => void): MountedUI => {
  const previous = mounted.get(doc);
  if (previous && !previous.signal.aborted) return previous;
  // A page may use the same tag. Only dispose hosts with our shadow overlay.
  const dom = typeof chrome === 'undefined' ? undefined : chrome.dom;
  for (const candidate of doc.querySelectorAll('lanhu-helper')) {
    const root = candidate.shadowRoot ?? dom?.openOrClosedShadowRoot(candidate);
    if (!root?.querySelector('[data-lanhu-overlays]')) continue;
    candidate.dispatchEvent(new Event('lanhu-helper-dispose'));
    candidate.remove();
  }
  // Clean up an older injected div after an extension update.
  const stale = doc.getElementById('lanhu-helper-host');
  if (stale?.dataset.lanhuOwned === 'ui') {
    stale.dispatchEvent(new Event('lanhu-helper-dispose'));
    stale.remove();
  }
  const controller = new AbortController();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const cleanups = new Set<() => void>();
  const host = doc.createElement('lanhu-helper');
  const root = host.attachShadow({
    mode: typeof __LANHU_DEBUG__ === 'undefined' || __LANHU_DEBUG__ ? 'open' : 'closed',
  });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`${isolation}\n${__LANHU_UI_CSS__}`);
  root.adoptedStyleSheets = [sheet];
  const overlay = doc.createElement('div');
  overlay.dataset.lanhuOverlays = '';
  overlay.style.pointerEvents = 'none';
  root.appendChild(overlay);
  doc.body.appendChild(host);
  const ui: MountedUI = {
    host,
    root,
    overlay,
    signal: controller.signal,
    dispose() {
      if (controller.signal.aborted) return;
      controller.abort();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch (error) {
          // An invalidated Chrome context must not prevent the other native
          // subscriptions and host from being released during teardown.
          console.warn('[蓝湖助手] UI 清理回调失败', error);
        }
      }
      cleanups.clear();
      host.remove();
      mounted.delete(doc);
    },
    onDispose(callback) {
      if (controller.signal.aborted) callback();
      else cleanups.add(callback);
    },
    schedule(callback, delay) {
      if (controller.signal.aborted) return;
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!controller.signal.aborted) callback();
      }, delay);
      timers.add(timer);
    },
  };
  mounted.set(doc, ui);
  const observer = new MutationObserver(() => {
    if (!host.isConnected && !controller.signal.aborted) {
      ui.dispose();
      if (doc.body?.isConnected && doc.defaultView?.document === doc) onHostRemoved?.();
    }
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  ui.onDispose(() => observer.disconnect());
  host.addEventListener('lanhu-helper-dispose', () => ui.dispose(), { signal: controller.signal });
  // Keep a frozen BFCache document intact; true unload disposes native listeners,
  // Chrome subscriptions and pending UI callbacks through the same owner.
  doc.defaultView?.addEventListener(
    'pagehide',
    (event) => {
      if (!event.persisted) ui.dispose();
    },
    { signal: controller.signal }
  );
  return ui;
};
