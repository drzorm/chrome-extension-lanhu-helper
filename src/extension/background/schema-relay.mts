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
  result?: { latest_version?: unknown; versions?: { json_url?: string; id?: unknown }[] };
}
interface SchemaSource {
  versionId: string;
  url: string;
}
interface PendingImage {
  // Missing on legacy layer-only captures and older session entries.
  versionId?: string;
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
  schemaVersion: string;
  // Only the revision resolver establishes a version -> schema URL binding.
  resolvedSchema: SchemaSource | null;
  schemaRequestSequence: number;
  schemaGeneration: number;
  // The version of the image data (versions[0]) identifies the schema to load;
  // latest_version is only a fallback when the entry omits its id. Annotation
  // pages carry no version_id in their own URL.
  imageVersion: string;
  // Identity from the same project/image response, even if layer JSON fails.
  imageId: string;
  // Set when the panel asked for a source but no schema is cached yet.
  schemaRequested: boolean;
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
  schemaVersion?: string;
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
  init: { credentials: RequestCredentials; signal: AbortSignal; cache?: RequestCache }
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
  // Returns the current code schema URL for a design version. Annotation pages
  // use it when neither the image data nor a code tab exposed the schema URL.
  resolveSchemaUrl?: (versionId: string) => Promise<string | null | undefined> | string | null | undefined;
}

export const createSchemaRelay = (options: RelayOptions) => {
  const dataByTab = new Map<number, TabEntry>();
  // Only a live capture may establish its first version binding without another read.
  const unboundRestores = new WeakSet<TabEntry>();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const sendMessage = options.sendMessage || (() => Promise.resolve());
  const storage = options.storage;
  const storagePrefix = 'lanhu-schema:';
  const removedTabs = new Set<number>();
  const warn = options.warn || ((error) => console.warn('[蓝湖助手] 缓存不可用:', error));
  let storageQueue = Promise.resolve();
  let requestSequence = 0;
  // In-flight fallback lookups per tab: concurrent requests for the same
  // version share one revision call. Null/failed results are not cached, so a
  // later image or panel request retries them.
  const schemaLookups = new Map<
    number,
    { versionId: string; expectedSchemaUrl?: string; promise: Promise<RelayResult> }
  >();

  const getValidTabId = (tabId: unknown): number | null =>
    typeof tabId === 'number' && Number.isInteger(tabId) && tabId >= 0 ? tabId : null;

  const createEmptyEntry = (): TabEntry => ({
    hasSchema: false,
    schema: null,
    schemaUrl: '',
    schemaVersion: '',
    resolvedSchema: null,
    schemaRequestSequence: 0,
    schemaGeneration: 0,
    imageVersion: '',
    imageId: '',
    schemaRequested: false,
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
            if (!restored.schemaVersion) unboundRestores.add(restored);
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
              schemaVersion: snapshot.schemaVersion,
              resolvedSchema: snapshot.resolvedSchema,
              imageVersion: snapshot.imageVersion,
              imageId: snapshot.imageId,
              schemaRequested: snapshot.schemaRequested,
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
    ...(entry.schemaVersion ? { schemaVersion: entry.schemaVersion } : {}),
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

  const getDataForTab = (tabId: unknown, annotationImageId?: unknown) => {
    const validTabId = getValidTabId(tabId);
    const entry = validTabId === null ? null : dataByTab.get(validTabId);
    if (!isEntryReady(entry)) return null;
    // An annotation route cannot use a tab cache until the image API and
    // resolved schema agree. DDS captures keep their existing fallback.
    if (
      annotationImageId !== undefined &&
      (!entry.imageId ||
        entry.imageId !== annotationImageId ||
        !entry.schemaVersion ||
        entry.schemaVersion !== entry.imageVersion)
    )
      return null;
    return createPayload(entry);
  };

  const clearTab = (tabId: unknown) => {
    const validTabId = getValidTabId(tabId);
    if (validTabId !== null) {
      removedTabs.add(validTabId);
      dataByTab.delete(validTabId);
      schemaLookups.delete(validTabId);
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

  const fetchJson = async (url: string, requestType: RequestType, fresh = false): Promise<unknown> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(url, {
            credentials: getCredentialsMode(url),
            signal: controller.signal,
            ...(fresh ? { cache: 'no-store' as const } : {}),
          });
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
  const imageVersion = (value: unknown): string => {
    const result = (value as ImageResponse | null | undefined)?.result;
    const version = result?.versions?.[0]?.id;
    if (typeof version === 'string' && version) return version;
    return typeof result?.latest_version === 'string' ? result.latest_version : '';
  };
  const matchesSchema = (image: PendingImage | null, entry: TabEntry): image is PendingImage => {
    if (!image || !entry.hasSchema || image.sequence !== entry.latestImageRequestSequence) return false;
    const schema = entry.schema as { layerId?: unknown } | null | undefined;
    const matchesRoot = Boolean(image.rootId && schema?.layerId && image.rootId === schema.layerId);
    // A versioned schema pairs only its own image version, even when a reused
    // artboard root happens to agree. A capture without version evidence keeps
    // the root rule, so an unavailable revision cannot withhold its layers; an
    // explicit conflicting root still blocks pairing.
    if (image.versionId && entry.schemaVersion) {
      return image.versionId === entry.schemaVersion && (!image.rootId || matchesRoot);
    }
    return matchesRoot;
  };
  const applyImage = (entry: TabEntry, image: PendingImage) => {
    entry.hasImage = true;
    entry.image = image.data;
    entry.layerDataIndex = image.index;
    entry.imageUrl = image.url;
    entry.imageRequestSequence = image.sequence;
    entry.pendingImage = null;
  };

  const applySchema = (entry: TabEntry, url: string, data: unknown, sequence: number, versionId: string | null) => {
    const version = versionId ?? (entry.resolvedSchema?.url === url ? entry.resolvedSchema.versionId : '');
    const unboundRestore = unboundRestores.delete(entry);
    const changedSchema =
      entry.hasSchema &&
      (unboundRestore ||
        entry.schemaUrl !== url ||
        Boolean(version && entry.schemaVersion && entry.schemaVersion !== version));
    // A first URL/version binding cannot retroactively identify a rootless
    // image applied by the legacy unversioned path (including restored data).
    const unboundImage = Boolean(version && !entry.schemaVersion && entry.hasImage && !imageRootId(entry.image));
    if (!entry.hasSchema || changedSchema) entry.schemaGeneration += 1;
    entry.hasSchema = true;
    entry.schema = data;
    entry.schemaUrl = url;
    entry.schemaRequestSequence = sequence;
    const newlyIdentified = Boolean(version && !entry.schemaVersion && entry.imageId && version === entry.imageVersion);
    entry.schemaVersion = version || (changedSchema ? '' : entry.schemaVersion);

    if (changedSchema || unboundImage) {
      entry.hasImage = false;
      entry.image = null;
      entry.imageUrl = '';
      entry.imageRequestSequence = 0;
      entry.layerDataIndex = null;
    }
    const image = entry.pendingImage;
    const pairedImage = matchesSchema(image, entry);
    if (pairedImage) applyImage(entry, image);
    return changedSchema || unboundImage || pairedImage || newlyIdentified;
  };

  // The panel can ask for a source before the project image API exposed the
  // design version; the image branch then retries with that version. Detail
  // pages carry no version_id in their own URL, while DDS frames do.
  const ensureSchema = async (tabId: unknown, versionId: unknown, expectedSchemaUrl?: string): Promise<RelayResult> => {
    const validTabId = getValidTabId(tabId);
    const resolveSchemaUrl = options.resolveSchemaUrl;
    if (validTabId === null || !resolveSchemaUrl) return { status: 'ignored' };
    if (versionId !== undefined && versionId !== null && typeof versionId !== 'string') {
      return { status: 'ignored' };
    }
    const explicitVersion = typeof versionId === 'string' ? versionId : '';
    if (explicitVersion.length > 128) return { status: 'ignored' };

    if (storage) await ready;
    if (removedTabs.has(validTabId)) return { status: 'stale' };
    const entry = getEntryForTab(validTabId);
    if (expectedSchemaUrl && entry.schemaUrl !== expectedSchemaUrl) return { status: 'stale' };
    if (!expectedSchemaUrl) entry.schemaRequested = true;
    // A versionless panel request may reuse the image API version only while
    // that capture is newer than the applied schema. A later unversioned code
    // capture is newer evidence, and resolving an older image version would
    // replace that schema; explicit DDS hash versions stay authoritative.
    const imageVersionIsCurrent = !entry.hasSchema || entry.latestImageRequestSequence > entry.schemaRequestSequence;
    const version = explicitVersion || (imageVersionIsCurrent ? entry.imageVersion : '');
    const inFlight = schemaLookups.get(validTabId);
    // A cache hit is still a new design choice. Revoke the previous lookup
    // even when this request won't start another fetch.
    if (version && inFlight && inFlight.versionId !== version) {
      if (expectedSchemaUrl && !inFlight.expectedSchemaUrl) return { status: 'stale' };
      schemaLookups.delete(validTabId);
    }
    if (!version || (entry.hasSchema && entry.schemaVersion === version)) {
      if (version && matchesSchema(entry.pendingImage, entry)) {
        applyImage(entry, entry.pendingImage);
        return pushIfReady(validTabId, entry);
      }
      await persistEntry(validTabId, entry);
      if (dataByTab.get(validTabId) !== entry) return { status: 'stale' };
      return version ? { status: 'ok', data: entry.schema, imageData: entry.image } : { status: 'pending' };
    }

    if (
      inFlight?.versionId === version &&
      (!inFlight.expectedSchemaUrl || inFlight.expectedSchemaUrl === expectedSchemaUrl)
    ) {
      return inFlight.promise;
    }

    const currentRequestSequence = ++requestSequence;
    const ownsLookup = (): boolean => schemaLookups.get(validTabId)?.promise === promise;
    const promise = (async (): Promise<RelayResult> => {
      const url = await resolveSchemaUrl(version);
      if (!ownsLookup()) return { status: 'stale' };
      if (typeof url !== 'string' || !url) return { status: 'pending' };
      if (expectedSchemaUrl && entry.schemaUrl !== expectedSchemaUrl) return { status: 'stale' };

      if (
        currentRequestSequence < entry.schemaRequestSequence &&
        entry.schemaVersion &&
        entry.schemaVersion !== version
      ) {
        return { status: 'stale' };
      }
      const sameUrl = entry.hasSchema && entry.schemaUrl === url;
      const conflictingVersion = Boolean(entry.schemaVersion && entry.schemaVersion !== version);
      // An anchored image lookup cannot supersede a captured version. A mutable
      // URL alone cannot re-label old bytes, even while the new fetch is pending.
      if (sameUrl && conflictingVersion && expectedSchemaUrl) return { status: 'pending' };
      const refresh = sameUrl && (conflictingVersion || unboundRestores.has(entry));
      if (!refresh) entry.resolvedSchema = { versionId: version, url };
      if (expectedSchemaUrl && url !== expectedSchemaUrl) {
        // An older image response may still be the latest image seen when a
        // different code schema arrives. Learn its URL, but never replace that
        // capture merely to assign it the image response's version.
        await persistEntry(validTabId, entry);
        return { status: dataByTab.get(validTabId) === entry ? 'pending' : 'stale' };
      }
      if (sameUrl && !refresh) {
        // A standalone DDS page may already have the captured tree but no version proof.
        const firstExplicitBinding = Boolean(explicitVersion && !expectedSchemaUrl && !entry.schemaVersion);
        const changed = applySchema(
          entry,
          url,
          entry.schema,
          Math.max(currentRequestSequence, entry.schemaRequestSequence),
          version
        );
        if (changed || firstExplicitBinding) return pushIfReady(validTabId, entry);
        await persistEntry(validTabId, entry);
        if (dataByTab.get(validTabId) !== entry) return { status: 'stale' };
        return { status: 'ok', data: entry.schema, imageData: entry.image };
      }

      // Keep the URL binding alongside staged image/index data across a Worker
      // restart, including when a code-tab capture wins the schema fetch race.
      await persistEntry(validTabId, entry);
      if (!ownsLookup()) return { status: 'stale' };
      const data = await fetchJson(url, 'schema', refresh);
      if (!ownsLookup()) return { status: 'stale' };
      if (currentRequestSequence < entry.schemaRequestSequence) return { status: 'stale' };
      if (refresh) entry.resolvedSchema = { versionId: version, url };
      applySchema(entry, url, data, currentRequestSequence, version);
      return pushIfReady(validTabId, entry);
    })();
    schemaLookups.set(validTabId, { versionId: version, expectedSchemaUrl, promise });
    try {
      return await promise;
    } finally {
      if (ownsLookup()) schemaLookups.delete(validTabId);
    }
  };

  const requestImageSchema = (tabId: number, entry: TabEntry, anchorToCapture = false) => {
    // Resolving a version against the captured schema URL only learns the URL
    // binding. An unproven image version must never replace that capture, so a
    // stale image asks for this anchored lookup even after a panel request.
    if (
      options.resolveSchemaUrl &&
      (entry.schemaRequested || entry.hasSchema) &&
      entry.imageVersion &&
      (entry.schemaVersion !== entry.imageVersion || (!anchorToCapture && schemaLookups.has(tabId)))
    ) {
      const expectedSchemaUrl = anchorToCapture || !entry.schemaRequested ? entry.schemaUrl : undefined;
      void ensureSchema(tabId, entry.imageVersion, expectedSchemaUrl).catch(warn);
    }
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
    // A schema that started before this image cannot supersede it merely by
    // finishing later (for example, an older annotation fallback lookup).
    const isStaleImage = () =>
      entry.schemaGeneration > Math.max(1, schemaGenerationAtStart) &&
      entry.schemaRequestSequence > currentRequestSequence;
    const supersededImage = () =>
      dataByTab.get(validTabId) !== entry || entry.latestImageRequestSequence !== currentRequestSequence;
    const data = await fetchJson(url, requestType);

    if (dataByTab.get(validTabId) !== entry) return { status: 'stale' };
    if (requestType === 'schema') {
      if (currentRequestSequence < entry.schemaRequestSequence) return { status: 'stale' };
      applySchema(entry, url, data, currentRequestSequence, null);
      requestImageSchema(validTabId, entry, true);
    } else if (requestType === 'image') {
      if (supersededImage()) {
        return { status: 'stale' };
      }

      const version = imageVersion(data);
      const previousImageId = entry.imageId;
      entry.imageVersion = version;
      entry.imageId = new URLSearchParams(url.split('?')[1]).get('image_id') || '';
      // Resolve from API metadata independently of optional layer JSON/index
      // work. Returning to a cached version must also supersede a slow lookup.
      const anchorToCapture = entry.schemaRequestSequence > currentRequestSequence;
      requestImageSchema(validTabId, entry, anchorToCapture);
      // Returning to a cached schema may not trigger a lookup or a layer push.
      if (version && entry.schemaVersion === version && entry.imageId && previousImageId !== entry.imageId) {
        void pushIfReady(validTabId, entry).catch(warn);
      }

      const jsonUrl = (data as ImageResponse | null | undefined)?.result?.versions?.[0]?.json_url;
      const imageData = jsonUrl ? await fetchJson(jsonUrl, requestType) : data;

      const rootId = imageRootId(imageData);
      const image: PendingImage = {
        versionId: version,
        rootId,
        data: imageData,
        url,
        sequence: currentRequestSequence,
      };
      // An unversioned capture has no identity beyond its root, so a schema
      // captured after this request started supersedes it. A versioned capture
      // is kept below: its own version lookup may still prove it belongs here.
      const staleUnversionedImage = () => isStaleImage() && !version && !matchesSchema(image, entry);
      if (supersededImage() || staleUnversionedImage()) return { status: 'stale' };

      image.index = await options.prepareLayerIndex(imageData, fetchImpl);
      if (supersededImage()) return { status: 'stale' };
      const stale = isStaleImage();
      const paired = matchesSchema(image, entry);
      if (stale && !paired && !version) return { status: 'stale' };
      if (!paired && (version || rootId || entry.schemaVersion)) {
        // Versioned PS layers may have no unique artboard root. Keep the full
        // prepared image/index separate until the resolved schema URL proves
        // the version; never publish it with the previous design's schema.
        // A stale versioned capture waits here too, anchored to the captured
        // URL, so an unavailable revision endpoint does not lose its layers.
        entry.pendingImage = image;
        await persistEntry(validTabId, entry);
        // A code capture may have arrived during layer preparation. Retry
        // against that URL only, never navigate back to the older image.
        if (!supersededImage() && !anchorToCapture && isStaleImage()) requestImageSchema(validTabId, entry, true);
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
    ensureSchema,
    getDataForTab,
    getSchemaForTab,
    handleRequestCompleted,
    handleRuntimeMessage,
  };
};
