// Vector aliases deliberately keep the empty basename of trailing slashes and
// the whole unprocessed URL. DDS ImageAsset ranking uses a different grammar.
export const createVectorUrlKeys =
  (parseUrl: (url: string) => { pathname: string }) =>
  (url: unknown): string[] => {
    if (typeof url !== 'string' || !url) return [];
    const clean = url.split(/[?#]/)[0];
    try {
      const parsed = parseUrl(clean);
      const pathname = parsed.pathname;
      const segments = parsed.pathname.split('/');
      return [...new Set([url, clean, pathname, segments[segments.length - 1]])];
    } catch {
      const segments = clean.split('/');
      return [...new Set([url, clean, segments[segments.length - 1]])];
    }
  };
