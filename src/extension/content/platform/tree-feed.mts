import type { TreeConversionRequest, TreeConversionResponse } from '../../background/tree-conversion.mts';
import { isTreeConversionResponse } from './tree-response.mts';

type TreeListener = (message: { type?: unknown } | null | undefined) => void;
interface MessageHost {
  runtime: {
    onMessage: { addListener(listener: TreeListener): void; removeListener(listener: TreeListener): void };
    sendMessage(message: TreeConversionRequest, listener: (response?: unknown) => void): void;
    lastError?: { message?: string };
  };
}
interface FeedState {
  ui: { signal: AbortSignal; onDispose(callback: () => void): void };
  schemaRevision: number;
  annotationImageId?: string;
  treeRequestId: number;
  imageScale: number;
  imageFormat: string;
  handleSchemaData(): void;
  acceptTree(response: TreeConversionResponse): void;
  reportTransportError(message: string): void;
}

export const bindTreeMessages = (state: FeedState, chrome: MessageHost): void => {
  const ui = state.ui;
  const listener: TreeListener = (message) => {
    if (ui !== state.ui || ui.signal.aborted) return;
    if (message?.type === 'SCHEMA_CHANGED') state.handleSchemaData();
  };
  chrome.runtime.onMessage.addListener(listener);
  state.ui.onDispose(() => chrome.runtime.onMessage.removeListener(listener));
};

export const requestLatestTree = (state: FeedState, chrome: MessageHost, refresh = false): void => {
  const ui = state.ui;
  if (ui.signal.aborted) return;
  const revision = state.schemaRevision;
  const requestId = ++state.treeRequestId;
  const imageScale = state.imageScale;
  const imageFormat = state.imageFormat;
  const current = () =>
    ui === state.ui &&
    !ui.signal.aborted &&
    revision === state.schemaRevision &&
    requestId === state.treeRequestId &&
    imageScale === state.imageScale &&
    imageFormat === state.imageFormat;
  // A messaging failure says nothing about the applied tree: keep it and report
  // the transport separately, so an updated/reloaded extension does not replace a
  // readable tree with a conversion-error placeholder.
  const fail = (message: string) => {
    if (current()) state.reportTransportError(message);
  };
  try {
    const request: TreeConversionRequest = { type: 'CONVERT_TREE', requestId, imageScale, imageFormat };
    if (state.annotationImageId !== undefined) request.annotationImageId = state.annotationImageId;
    chrome.runtime.sendMessage(request, (reply) => {
      // Read lastError inside the callback even for an obsolete response.
      const transportError = chrome.runtime.lastError;
      if (!current()) return;
      if (transportError || !isTreeConversionResponse(reply) || reply.requestId !== requestId) {
        fail(transportError?.message || '后台转换响应无效');
        return;
      }
      // Only a complete, current payload can advance revision or replace state.
      if (refresh && reply.status === 'ok') state.schemaRevision += 1;
      state.acceptTree(reply);
    });
  } catch (error) {
    fail(String(error instanceof Error ? error.message : error));
  }
};
