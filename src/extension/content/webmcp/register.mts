import type { ConvertedNode } from '../../../core/conversion/converted-node.mts';
import { getDdsFrameState, readImageIdFromHash, readVersionIdFromHash } from '../page/host-mode.mts';
import type { TreeState } from '../state/tree-state.ts';
import { createDesignTools } from './queries.mts';

interface ModelContext {
  registerTool(tool: ReturnType<typeof createDesignTools>[number], options: { signal: AbortSignal }): Promise<void>;
}
interface Owner {
  ui: { signal: AbortSignal };
  treeState: TreeState<ConvertedNode>;
  annotationImageId?: string;
  ddsVersionId?: string;
  imageScale: number;
  imageFormat: string;
}

export const bindWebMcp = (owner: Owner, window: Window, document: Document) => {
  const context = (document as Document & { modelContext?: ModelContext }).modelContext;
  if (window.top !== window || typeof context?.registerTool !== 'function') return;
  const { signal } = owner.ui;
  let session: AbortController | undefined;
  const dds = owner.annotationImageId === undefined;
  const routeId = () => (dds ? readVersionIdFromHash(window.location.hash) : readImageIdFromHash(window.location.hash));
  let requestedDesign = '';
  const current = () => !signal.aborted && Boolean(requestedDesign) && requestedDesign === routeId();
  const invalidate = () => {
    session?.abort();
    session = undefined;
  };
  signal.addEventListener('abort', invalidate, { once: true });
  return {
    begin() {
      invalidate();
      requestedDesign = (dds ? owner.ddsVersionId : owner.annotationImageId) ?? '';
    },
    async applied(schemaVersion?: string) {
      if (!current() || (dds && schemaVersion !== requestedDesign) || !owner.treeState.tree.length) return;
      const controller = new AbortController();
      session = controller;
      let registered = false;
      const active = () =>
        registered && !controller.signal.aborted && current() && (dds || getDdsFrameState(document) !== 'visible');
      try {
        const tools = createDesignTools(owner.treeState, active, {
          pageMode: dds ? 'dds' : 'annotation',
          imageScale: owner.imageScale,
          imageFormat: owner.imageFormat,
        });
        for (const tool of tools) {
          if (controller.signal.aborted) return;
          await context.registerTool(tool, { signal: controller.signal });
        }
        registered = true;
      } catch {
        // A name conflict must not leave partial tools or affect a newer tree.
        if (session === controller) invalidate();
      }
    },
  };
};
