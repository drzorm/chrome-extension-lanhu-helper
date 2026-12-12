export const IMAGE_SCALE_OPTIONS = [1, 2, 3];
export const IMAGE_FORMAT_OPTIONS = [
  { label: 'PNG', value: 'png' },
  { label: 'JPG', value: 'jpg' },
  { label: 'WebP', value: 'webp' },
  { label: 'SVG', value: 'svg' },
];
export const IMAGE_SCALE_STORAGE_KEY = 'lanhu-helper-image-scale';
export const IMAGE_FORMAT_STORAGE_KEY = 'lanhu-helper-image-format';
export const INCLUDE_NODE_IDS_STORAGE_KEY = 'lanhu-helper-include-ids';
export const PANEL_POSITION_STORAGE_KEY = 'lanhu-helper-panel-position';
export interface PanelPosition {
  left: number;
  top: number;
}

export const createContentSettings = (host: Pick<Window, 'localStorage'>) => {
  // Settings are synchronous and per-origin; denied storage must not prevent
  // panel initialization or apply a late value over a user's current choice.
  function readSetting(key: string) {
    try {
      return host.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeSetting(key: string, value: string) {
    try {
      host.localStorage.setItem(key, value);
    } catch {
      /* The current setting remains usable for this document. */
    }
  }

  function getStoredImageScale() {
    const scale = Number(readSetting(IMAGE_SCALE_STORAGE_KEY));
    return IMAGE_SCALE_OPTIONS.includes(scale) ? scale : 1;
  }

  function getStoredImageFormat() {
    const format = readSetting(IMAGE_FORMAT_STORAGE_KEY);
    return IMAGE_FORMAT_OPTIONS.some((option) => option.value === format) ? format : 'png';
  }

  function getStoredPanelPosition(): PanelPosition | null {
    try {
      const value = JSON.parse(readSetting(PANEL_POSITION_STORAGE_KEY) || 'null');
      return value && Number.isFinite(value.left) && Number.isFinite(value.top)
        ? { left: value.left, top: value.top }
        : null;
    } catch {
      return null;
    }
  }

  return { readSetting, writeSetting, getStoredImageScale, getStoredImageFormat, getStoredPanelPosition };
};
