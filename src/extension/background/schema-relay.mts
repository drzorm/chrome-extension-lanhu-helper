import type { DdsNode } from '../../core/source/adapters/dds-conversion.mts';
import type { VectorIndex } from '../../core/source/vector-index.mts';

type RequestType = 'schema' | 'image';
interface CompletedRequest {
  tabId?: unknown;
  url: string;
  requestType?: unknown;
}
interface RuntimeMessage {
  type?: unknown;
}
interface RuntimeSender {
  tab?: { id?: unknown };
}
interface ImageMetadata {
  ArtboardID?: unknown;
  info?: { ddsType?: unknown; id?: unknown }[];
}
interface ImageResponse {
  result?: { versions?: { json_url?: string }[] };
}
interface PendingImage {
  rootId: unknown;
  data: unknown;
  url: string;
  sequence: number;
  index?: unknown;
}
interface TabEntry {
  hasSchema: boolean;
  schema: unknown;
  schemaUrl: string;
  schemaRequestSequence: number;
  schemaGeneration: number;
  hasImage: boolean;
  image: unknown;
  imageUrl: string;
  imageRequestSequence: number;
  latestImageRequestSequence: number;
  pendingImage: PendingImage | null;
  layerDataIndex: unknown;
}
interface SchemaPayload {
  type: 'SCHEMA_DATA';
  data: DdsNode | null | undefined;
  url: string;
  // Raw JSON image payload; AssetIndex is runtime-only (Map/functions) and
  // must not cross the message boundary or be cloned here.
  imageData: unknown;
  imageDataMissing: boolean;
  imageUrl: string;
  layerDataIndex: VectorIndex | null | undefined;
}
type RelayResult = { status: 'pending' | 'stale' | 'ignored' } | { status: 'ok'; data: unknown; imageData: unknown };
export type RelayFetch = (
  url: string,
  init: { credentials: RequestCredentials; signal: AbortSignal }
) => Promise<{ ok: boolean; status?: number; json(): Promise<unknown> } | null | undefined>;
export interface RelayStorage {
  get(key: null): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}
interface RelayOptions {
  fetchImpl?: RelayFetch;
  fetchTimeoutMs?: number;
  storage?: RelayStorage;
  getOpenTabIds?: () => Promise<ReadonlySet<number | undefined>>;
  sendMessage?: (tabId: number, payload: SchemaPayload) => Promise<void>;
  warn?: (error: unknown) => void;
  prepareLayerIndex: (imageData: unknown, fetchImpl: RelayFetch) => Promise<unknown>;
}

export const createSchemaRelay = (options: RelayOptions) => {
  const dataByTab = new Map<number, TabEntry>();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const sendMessage = options.sendMessage || (() => Promise.resolve());
  const storage = options.storage;
  const storagePrefix = 'lanhu-schema:';
  const removedTabs = new Set<number>();
  const warn = options.warn || ((error) => console.warn('[蓝湖助手] 缓存不可用:', error));
  let storageQueue = Promise.resolve();
  let requestSequence = 0;

  const getValidTabId = (tabId: unknown): number | null =>
    typeof tabId === 'number' && Number.isInteger(tabId) && tabId >= 0 ? tabId : null;

  const createEmptyEntry = (): TabEntry => ({
    hasSchema: false,
    schema: null,
    schemaUrl: '',
    schemaRequestSequence: 0,
    schemaGeneration: 0,
    hasImage: false,
    image: null,
    imageUrl: '',
    imageRequestSequence: 0,
    latestImageRequestSequence: 0,
    pendingImage: null,
    layerDataIndex: null,
  });

  const enqueueStorage = (operation: () => Promise<void>) => {
    storageQueue = storageQueue.then(operation).catch(warn);
    return storageQueue;
  };

  // chrome.storage keeps objects as a key-sorted dictionary, so an object entry
  // comes back with a different style/child key order and the converted tree
  // bytes change after a Worker restart. JSON text is a scalar: it round-trips
  // through session storage with the original order intact. Restore accepts both
  // JSON text and object entries.
  const encodeEntry = (entry: TabEntry): string => JSON.stringify(entry);
  const decodeEntry = (raw: unknown): Partial<TabEntry> | null | undefined => {
    if (typeof raw !== 'string') return raw as Partial<TabEntry> | null | undefined;
    try {
      return JSON.parse(raw) as Partial<TabEntry>;
    } catch {
      return null;
    }
  };

  const ready = storage
    ? (async () => {
        try {
          const saved = await storage.get(null);
          const openTabs = options.getOpenTabIds ? await options.getOpenTabIds() : null;
          for (const [key, raw] of Object.entries(saved)) {
            if (!key.startsWith(storagePrefix)) continue;
            const tabId = Number(key.slice(storagePrefix.length));
            // Session data is our own saved entry; retain unknown fields and the original restore gate.
            const entry = decodeEntry(raw);
            if (
              getValidTabId(tabId) === null ||
              removedTabs.has(tabId) ||
              (openTabs && !openTabs.has(tabId)) ||
              !entry?.hasSchema ||
              !entry.schema ||
              typeof entry.schemaUrl !== 'string'
            ) {
              await storage.remove(key);
              continue;
            }
            const restored = { ...createEmptyEntry(), ...entry };
            dataByTab.set(tabId, restored);
            requestSequence = Math.max(
              requestSequence,
              restored.schemaRequestSequence,
              restored.imageRequestSequence,
              restored.latestImageRequestSequence
            );
          }
        } catch (error) {
          warn(error);
        }
      })()
    : Promise.resolve();

  const persistEntry = (tabId: number, entry: TabEntry) => {
    if (!storage || !entry.hasSchema) return Promise.resolve();
    const key = `${storagePrefix}${tabId}`;
    const snapshot = structuredClone(entry);
    return enqueueStorage(async () => {
      try {
        await storage.set({ [key]: encodeEntry(snapshot) });
      } catch (error) {
        // Session storage is bounded. Preserve at least schema rather than an old design.
        warn(error);
        try {
          await storage.set({
            [key]: encodeEntry({
              ...createEmptyEntry(),
              hasSchema: true,
              schema: snapshot.schema,
              schemaUrl: snapshot.schemaUrl,
              schemaGeneration: snapshot.schemaGeneration,
              schemaRequestSequence: snapshot.schemaRequestSequence,
            }),
          });
        } catch (fallbackError) {
          // Never recover an obsolete design when even schema-only exceeds quota.
          await storage.remove(key);
          throw fallbackError;
        }
      }
    });
  };

  const getEntryForTab = (tabId: number) => {
    let entry = dataByTab.get(tabId);
    if (!entry) {
      entry = createEmptyEntry();
      dataByTab.set(tabId, entry);
    }
    return entry;
  };

  const isEntryReady = (entry: TabEntry | null | undefined): entry is TabEntry => Boolean(entry?.hasSchema);

  const createPayload = (entry: TabEntry): SchemaPayload => ({
    type: 'SCHEMA_DATA',
    data: entry.schema as DdsNode | null | undefined,
    url: entry.schemaUrl,
    imageData: entry.image,
    imageDataMissing: !entry.hasImage || entry.image == null,
    imageUrl: entry.imageUrl,
    layerDataIndex: entry.layerDataIndex as VectorIndex | null | undefined,
  });

  const getSchemaForTab = (tabId: unknown) => {
    const validTabId = getValidTabId(tabId);
    const entry = validTabId === null ? null : dataByTab.get(validTabId);
    return entry?.hasSchema ? entry.schema : null;
  };

  const getDataForTab = (tabId: unknown) => {
    const validTabId = getValidTabId(tabId);
    const entry = validTabId === null ? null : dataByTab.get(validTabId);
    return isEntryReady(entry) ? createPayload(entry) : null;
  };

  const clearTab = (tabId: unknown) => {
    const validTabId = getValidTabId(tabId);
    if (validTabId !== null) {
      removedTabs.add(validTabId);
      dataByTab.delete(validTabId);
      if (storage) return ready.then(() => enqueueStorage(() => storage.remove(`${storagePrefix}${validTabId}`)));
    }
    return Promise.resolve();
  };

  const getCredentialsMode = (url: string): RequestCredentials => {
    try {
      const parsedUrl = new URL(url);
      return parsedUrl.hostname === 'lanhuapp.com' && parsedUrl.pathname.startsWith('/api/') ? 'include' : 'omit';
    } catch {
      return 'omit';
    }
  };

  const fetchJson = async (url: string, requestType: RequestType): Promise<unknown> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(url, { credentials: getCredentialsMode(url), signal: controller.signal });
          if (!response || !response.ok) {
            throw new Error(`${requestType} request failed: ${response?.status || 'unknown'}`);
          }
          return response.json();
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error(`${requestType} request timed out`));
          }, options.fetchTimeoutMs ?? 15000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  const pushIfReady = async (tabId: number, entry: TabEntry): Promise<RelayResult> => {
    if (!isEntryReady(entry)) {
      return { status: 'pending' };
    }

    await persistEntry(tabId, entry);
    if (dataByTab.get(tabId) !== entry) return { status: 'stale' };
    // The payload shape stays part of the relay contract.
    // The MV3 entry only uses this push as a wake-up signal and never forwards it.
    const payload = createPayload(entry);

    try {
      await sendMessage(tabId, payload);
    } catch {
      // 内容脚本可能尚未注入，缓存必须保留，推送失败不影响后续补拉
    }

    return { status: 'ok', data: entry.schema, imageData: entry.image };
  };

  const imageRootId = (value: unknown): unknown => {
    const image = value as ImageMetadata | null | undefined;
    return typeof image?.ArtboardID === 'string'
      ? image.ArtboardID
      : image?.info?.find((layer) => layer.ddsType === 'artboard-group')?.id;
  };
  const matchesSchema = (image: PendingImage | null, value: unknown): image is PendingImage => {
    const schema = value as { layerId?: unknown } | null | undefined;
    return Boolean(image?.rootId && schema?.layerId && image.rootId === schema.layerId);
  };
  const applyImage = (entry: TabEntry, image: PendingImage) => {
    entry.hasImage = true;
    entry.image = image.data;
    entry.layerDataIndex = image.index;
    entry.imageUrl = image.url;
    entry.imageRequestSequence = image.sequence;
    entry.pendingImage = null;
  };

  const handleRequestCompleted = async ({
    tabId,
    url,
    requestType = 'schema',
  }: CompletedRequest): Promise<RelayResult> => {
    const validTabId = getValidTabId(tabId);
    if (validTabId === null) {
      return { status: 'ignored' };
    }

    if (requestType !== 'schema' && requestType !== 'image') {
      return { status: 'ignored' };
    }

    if (storage) await ready;
    if (removedTabs.has(validTabId)) return { status: 'stale' };
    const currentRequestSequence = ++requestSequence;
    const entry = getEntryForTab(validTabId);
    const schemaGenerationAtStart = entry.schemaGeneration;
    if (requestType === 'image') entry.latestImageRequestSequence = currentRequestSequence;
    const isStaleImage = () => entry.schemaGeneration > Math.max(1, schemaGenerationAtStart);
    const supersededImage = () =>
      dataByTab.get(validTabId) !== entry || entry.latestImageRequestSequence !== currentRequestSequence;
    const data = await fetchJson(url, requestType);

    if (dataByTab.get(validTabId) !== entry) return { status: 'stale' };
    if (requestType === 'schema') {
      if (currentRequestSequence < entry.schemaRequestSequence) return { status: 'stale' };
      const changedSchema = entry.hasSchema && entry.schemaUrl !== url;
      if (!entry.hasSchema || changedSchema) entry.schemaGeneration += 1;
      entry.hasSchema = true;
      entry.schema = data;
      entry.schemaUrl = url;
      entry.schemaRequestSequence = currentRequestSequence;

      if (changedSchema) {
        entry.hasImage = false;
        entry.image = null;
        entry.imageUrl = '';
        entry.imageRequestSequence = 0;
        entry.layerDataIndex = null;
      }
      if (matchesSchema(entry.pendingImage, data)) applyImage(entry, entry.pendingImage);
    } else if (requestType === 'image') {
      if (supersededImage()) {
        return { status: 'stale' };
      }

      const jsonUrl = (data as ImageResponse | null | undefined)?.result?.versions?.[0]?.json_url;
      const imageData = jsonUrl ? await fetchJson(jsonUrl, requestType) : data;

      const rootId = imageRootId(imageData);
      const image: PendingImage = { rootId, data: imageData, url, sequence: currentRequestSequence };
      if (supersededImage() || (isStaleImage() && !matchesSchema(image, entry.schema))) return { status: 'stale' };

      image.index = await options.prepareLayerIndex(imageData, fetchImpl);
      if (supersededImage() || (isStaleImage() && !matchesSchema(image, entry.schema))) return { status: 'stale' };
      if (rootId && (!entry.hasSchema || !matchesSchema(image, entry.schema))) {
        // Keep the next design's layers separately until its matching schema arrives.
        entry.pendingImage = image;
        await persistEntry(validTabId, entry);
        return { status: 'pending' };
      }
      applyImage(entry, image);
    }

    return pushIfReady(validTabId, entry);
  };

  const handleRuntimeMessage = (
    message: RuntimeMessage | null | undefined,
    sender: RuntimeSender | null | undefined
  ) => {
    if (message?.type !== 'GET_SCHEMA') {
      return null;
    }

    const tabId = sender?.tab?.id;
    const payload = getDataForTab(tabId);

    return payload
      ? {
          status: 'ok',
          data: payload.data,
          url: payload.url,
          imageData: payload.imageData,
          imageDataMissing: payload.imageDataMissing,
          imageUrl: payload.imageUrl,
          layerDataIndex: payload.layerDataIndex,
        }
      : { status: 'empty', data: null };
  };

  return {
    ready,
    clearTab,
    getDataForTab,
    getSchemaForTab,
    handleRequestCompleted,
    handleRuntimeMessage,
  };
};
