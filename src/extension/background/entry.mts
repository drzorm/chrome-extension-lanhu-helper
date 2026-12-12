import { stripRuntimeIndexSlots } from '../../core/source/vector-index.mts';
import { verifySolidShapeGroups } from '../platform/verify-vector-assets.mts';
import { buildLayerDataIndex } from '../vector-composition.mts';
import type { RelayStorage } from './schema-relay.mts';
import { createSchemaRelay } from './schema-relay.mts';
import { createSchemaSource } from './schema-source.mts';
import { createTreeConversionHandler } from './tree-conversion.mts';

type RuntimeMessage = { type?: unknown; versionId?: unknown } | null | undefined;
type ConversionSender = Parameters<ReturnType<typeof createTreeConversionHandler>>[1];
interface BrowserBackground {
  storage: { session?: RelayStorage };
  tabs: {
    query(query: object): Promise<{ id?: number }[]>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
    onRemoved: { addListener(listener: (tabId: number) => void): void };
  };
  webRequest: {
    onCompleted: {
      addListener(listener: (details: { tabId: number; url: string }) => void, filter: { urls: string[] }): void;
    };
  };
  runtime: {
    onMessage: {
      addListener(
        listener: (
          message: RuntimeMessage,
          sender: ConversionSender,
          sendResponse: (response: unknown) => void
        ) => boolean
      ): void;
    };
  };
}

declare const chrome: BrowserBackground;

const SCHEMA_URL_PATTERN = 'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/*/schema.json';
const IMAGE_URL_PATTERN = 'https://lanhuapp.com/api/project/image?*';

console.log('[蓝湖助手] SW启动');

const schemaSource = createSchemaSource(fetch);

const relay = createSchemaRelay({
  fetchImpl: fetch,
  // Conflict lists are Worker-local: the index is persisted as JSON text in session
  // storage (it is not sent to Content).
  prepareLayerIndex: async (imageData, fetchImpl) =>
    stripRuntimeIndexSlots(await verifySolidShapeGroups(buildLayerDataIndex(imageData), fetchImpl)),
  storage: chrome.storage.session,
  getOpenTabIds: async () => new Set((await chrome.tabs.query({})).map((tab) => tab.id)),
  resolveSchemaUrl: schemaSource.resolveSchemaUrl,
  sendMessage: async (tabId) => {
    // Source data and indexes stay in the Worker. Each frame requests a tree
    // using its own image settings after receiving this invalidation.
    await chrome.tabs.sendMessage(tabId, { type: 'SCHEMA_CHANGED' });
  },
});

const getRequestType = (url: string) => (url.includes('/api/project/image?') ? 'image' : 'schema');

chrome.webRequest.onCompleted.addListener(
  async (details) => {
    try {
      const result = await relay.handleRequestCompleted({
        ...details,
        requestType: getRequestType(details.url || ''),
      });
      if (result?.status === 'ok') {
        console.log('[蓝湖助手] 已推送数据');
      }
    } catch (error) {
      console.error('[蓝湖助手] 获取失败:', error);
    }
  },
  {
    urls: [SCHEMA_URL_PATTERN, IMAGE_URL_PATTERN],
  }
);

const convertTree = createTreeConversionHandler(relay.getDataForTab);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'CONVERT_TREE') {
    relay.ready
      .then(() => sendResponse(convertTree(message, sender)))
      .catch((error) => {
        console.error('[蓝湖助手] 消息失败:', error);
        sendResponse({ status: 'error', requestId: null });
      });
    return true;
  }
  if (message?.type === 'ENSURE_SCHEMA') {
    relay.ready
      .then(() => relay.ensureSchema(sender?.tab?.id, message.versionId))
      .then((result) => sendResponse({ status: result.status }))
      .catch((error) => {
        console.error('[蓝湖助手] 补取设计源失败:', error);
        sendResponse({ status: 'error' });
      });
    return true;
  }
  // Source payloads never cross messaging: Content asks for a converted tree.
  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  relay.clearTab(tabId);
});
