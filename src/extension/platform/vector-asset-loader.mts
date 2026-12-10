type AssetKind = 'text' | 'blob';
type AssetResponse = Pick<Response, 'ok' | AssetKind>;
type FetchAsset = (url: string, init: Pick<RequestInit, 'credentials' | 'signal'>) => Promise<AssetResponse>;
type Asset = string | Blob | null;

// Share in-flight (and settled) reads by original URL and response kind for a
// single verification run. Budget also covers reading the response body.
export const createVectorAssetLoader = (fetchImpl: FetchAsset, timeoutMs: number) => {
  const requests = new Map<string, Promise<Asset>>();
  return (url: string, kind: AssetKind): Promise<Asset> => {
    const key = `${kind}:${url}`;
    const previous = requests.get(key);
    if (previous) return previous;
    const request = (async (): Promise<Asset> => {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          (async () => {
            const response = await fetchImpl(url, { credentials: 'omit', signal: controller.signal });
            return response.ok ? await response[kind]() : null;
          })(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(new Error('Vector asset verification timed out'));
            }, timeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    })();
    requests.set(key, request);
    return request;
  };
};
