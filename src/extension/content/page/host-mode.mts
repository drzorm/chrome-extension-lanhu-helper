export type PageMode = 'dds' | 'annotation' | 'other';

const DDS_HOST = 'dds.lanhuapp.com';
const DETAIL_HOST = 'lanhuapp.com';
const DETAIL_ROUTE = '#/item/project/detailDetach';

const hashQuery = (hash: string): URLSearchParams => {
  const start = hash.indexOf('?');
  return new URLSearchParams(start < 0 ? '' : hash.slice(start + 1));
};

const hashRoute = (hash: string): string => {
  const start = hash.indexOf('?');
  return (start < 0 ? hash : hash.slice(0, start)).replace(/\/+$/, '');
};

export const getPageMode = (hostname: unknown): PageMode => {
  if (hostname === DDS_HOST) return 'dds';
  if (hostname === DETAIL_HOST) return 'annotation';
  return 'other';
};

// Only the design detail route owns a design image and can host the panel.
export const isDesignDetailHash = (hash: unknown): boolean => {
  if (typeof hash !== 'string' || hashRoute(hash) !== DETAIL_ROUTE) return false;
  return Boolean(hashQuery(hash).get('image_id'));
};

export const readImageIdFromHash = (hash: string): string =>
  isDesignDetailHash(hash) ? hashQuery(hash).get('image_id') || '' : '';

export const readVersionIdFromHash = (hash: unknown): string => {
  if (typeof hash !== 'string') return '';
  const versionId = hashQuery(hash).get('version_id');
  return typeof versionId === 'string' ? versionId.trim() : '';
};

export type DdsFrameState = 'absent' | 'hidden' | 'visible';

// The element id is not part of any contract, so frames are matched by host
// (same rule as scripts/validation/validation-acquire-page.js). Only matching
// frames are measured: a page without a DDS frame answers 'absent' without any
// layout read, even though the annotation panel re-checks on every DOM batch.
const findDdsFrames = (doc: Document): HTMLIFrameElement[] => {
  const frames = doc.querySelectorAll('iframe');
  const matches: HTMLIFrameElement[] = [];
  for (let index = 0; index < frames.length; index += 1) {
    try {
      if (new URL(frames[index].src).hostname === DDS_HOST) matches.push(frames[index]);
    } catch {
      // Empty, relative and non-URL sources cannot be the DDS viewer.
    }
  }
  return matches;
};

export const getDdsFrameState = (doc: Document): DdsFrameState => {
  const frames = findDdsFrames(doc);
  if (!frames.length) return 'absent';
  for (const frame of frames) {
    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const style = doc.defaultView?.getComputedStyle?.(frame);
    if (style?.display === 'none' || style?.visibility === 'hidden') continue;
    return 'visible';
  }
  return 'hidden';
};

// A visible DDS frame owns its own panel; absent or hidden frames leave the
// annotation panel in charge.
export const hasVisibleDdsFrame = (doc: Document): boolean => getDdsFrameState(doc) === 'visible';

export const shouldMountAnnotationPanel = (hostname: unknown, hash: unknown, ddsFrameVisible: boolean): boolean =>
  getPageMode(hostname) === 'annotation' && isDesignDetailHash(hash) && !ddsFrameVisible;
