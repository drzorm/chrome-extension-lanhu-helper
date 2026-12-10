// The serializer consumes node output, not an internal IR or raw source document.
// Only fields inspected here are modeled; spread/JSON.stringify retain all other fields.
interface CopyPaint {
  background?: unknown;
  backgroundImage?: unknown;
  'background-image'?: unknown;
}
export interface CopyNode {
  type?: string;
  src?: unknown;
  value?: unknown;
  style?: CopyPaint | null;
  children?: readonly (CopyNode | null | undefined)[] | null;
  _meta?: object | null;
}
export interface CopyOptions {
  includeNodeIds?: boolean;
  includeBounds?: boolean;
  omitConvertedFrom?: boolean;
}

// Release bundles define this as false; dev builds and Node harnesses leave it
// undefined/true. bounds is conversion input, not a layout instruction, so the
// production copy omits it unless a caller asks for it explicitly.
declare const __LANHU_DEBUG__: boolean | undefined;
const debugBuild = typeof __LANHU_DEBUG__ === 'undefined' || __LANHU_DEBUG__;
const keepBounds = (options: CopyOptions): boolean => options.includeBounds ?? debugBuild;

const skipKey = (key: string, options: CopyOptions): boolean =>
  key === 'treeKey' ||
  key === 'className' ||
  key === 'prompt' ||
  (options.omitConvertedFrom === true && key === 'convertedFrom') ||
  (key === 'bounds' && !keepBounds(options)) ||
  (!options.includeNodeIds && (key === 'id' || key === 'layerId'));
const dynamicPlaceholder = (value: string): boolean => /^this\.item(?:\.|\[)/.test(value.trim());
const downloadInstructions =
  'Download all remote images (including backgrounds) into the project and use local paths, not remote URLs.';
const remoteUrl = (value: unknown): boolean => typeof value === 'string' && /^(?:https?:)?\/\//i.test(value.trim());
const backgroundKeys: readonly (keyof CopyPaint)[] = ['background', 'backgroundImage', 'background-image'];

const hasRemoteImages = (node: CopyNode | null | undefined): boolean => {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'image' && (remoteUrl(node.src) || remoteUrl(node.value))) return true;
  const remoteBackground = backgroundKeys.some(
    (key) => typeof node.style?.[key] === 'string' && /url\(\s*['"]?(?:https?:)?\/\//i.test(node.style[key])
  );
  return remoteBackground || (Array.isArray(node.children) && node.children.some(hasRemoteImages));
};

export const stringifyNodeForCopy = (node: CopyNode | null | undefined, options: CopyOptions = {}): string =>
  JSON.stringify(
    {
      ...node,
      _meta: hasRemoteImages(node) ? { ...node?._meta, instructions: downloadInstructions } : node?._meta,
    },
    (key: string, value: unknown): unknown => {
      if (skipKey(key, options)) return undefined;
      if (key === 'value') {
        if (typeof value !== 'string') return value;
        return !value || dynamicPlaceholder(value) ? undefined : value;
      }
      // The replacer applies at every depth, including metadata. Preserve
      // its length truthiness for strings and array-like objects, not just arrays.
      if (key === 'children') return value != null && Reflect.get(Object(value), 'length') ? value : undefined;
      if (key === 'description') return value ? value : undefined;
      return value;
    }
  );
