// Resolve the current code schema URL for a design version without opening the
// code tab. This is the same revision endpoint the DDS viewer calls when it
// enters its code view; the returned URL is validated before the relay fetches
// it, so an unexpected response cannot redirect the Worker to another host.
type SchemaRevisionPayload = { data?: { data_resource_url?: unknown } | null };
export type SchemaSourceFetch = (
  url: string,
  init: { credentials: RequestCredentials; signal: AbortSignal }
) => Promise<{ ok: boolean; json(): Promise<unknown> } | null | undefined>;

const SCHEMA_REVISION_ENDPOINT = 'https://dds.lanhuapp.com/api/dds/image/store_schema_revise?version_id=';
const SCHEMA_RESOURCE_HOST = 'lanhu-dds-backend.oss-cn-beijing.aliyuncs.com';

export const isSchemaResourceUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === SCHEMA_RESOURCE_HOST && url.pathname.endsWith('/schema.json');
  } catch {
    return false;
  }
};

export const createSchemaSource = (fetchImpl: SchemaSourceFetch, timeoutMs = 15000) => ({
  resolveSchemaUrl: async (versionId: string): Promise<string | null> => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const response = await fetchImpl(`${SCHEMA_REVISION_ENDPOINT}${encodeURIComponent(versionId)}`, {
            credentials: 'include',
            signal: controller.signal,
          });
          if (!response?.ok) return null;
          const payload = (await response.json()) as SchemaRevisionPayload | null | undefined;
          const url = payload?.data?.data_resource_url;
          return typeof url === 'string' && isSchemaResourceUrl(url) ? url : null;
        })(),
        new Promise<null>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('schema revision timed out'));
          }, timeoutMs);
        }),
      ]);
    } catch {
      // Missing revisions, expired sessions and network failures all keep the
      // existing code-tab behavior instead of inventing a source.
      return null;
    } finally {
      clearTimeout(timer);
    }
  },
});
