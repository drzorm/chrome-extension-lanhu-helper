import { IMAGE_FORMAT_OPTIONS, IMAGE_SCALE_OPTIONS, INCLUDE_NODE_IDS_STORAGE_KEY } from '../platform/settings.mts';

interface PanelState {
  panel: HTMLDivElement | null;
  openButton: HTMLButtonElement | null;
  imageScale: number;
  imageFormat: string;
  includeNodeIds: boolean;
  ui: { root: Pick<ShadowRoot, 'appendChild'>; signal: AbortSignal };
  makeDraggable(header: HTMLDivElement): void;
}

// Keep DOM creation and control writes in their original order.
export const createPanel = (
  state: PanelState,
  document: Document,
  showIdControl: boolean,
  writeSetting: (key: string, value: string) => void
): void => {
  state.panel = document.createElement('div');
  state.panel.className = 'lanhu-helper-panel';

  const header = document.createElement('div');
  header.className = 'lanhu-helper-header';

  const title = document.createElement('span');
  title.className = 'lanhu-helper-title';
  title.textContent = '设计稿结构';
  title.title = '设计结构助手：适用于蓝湖的第三方工具，非蓝湖官方产品';

  const scaleSelect = document.createElement('select');
  scaleSelect.className = 'lanhu-helper-scale';
  scaleSelect.title = '切换图片倍率';
  scaleSelect.setAttribute('aria-label', '切换图片倍率');

  for (const scale of IMAGE_SCALE_OPTIONS) {
    const option = document.createElement('option');
    option.value = String(scale);
    option.textContent = `@${scale}x`;
    scaleSelect.appendChild(option);
  }
  scaleSelect.value = String(state.imageScale);

  const formatSelect = document.createElement('select');
  formatSelect.className = 'lanhu-helper-format';
  formatSelect.title = '切换图片格式';
  formatSelect.setAttribute('aria-label', '切换图片格式');

  for (const format of IMAGE_FORMAT_OPTIONS) {
    const option = document.createElement('option');
    option.value = format.value;
    option.textContent = format.label;
    formatSelect.appendChild(option);
  }
  formatSelect.value = state.imageFormat;

  let idButton: HTMLButtonElement | undefined;
  if (showIdControl) {
    const button = document.createElement('button');
    idButton = button;
    button.className = 'lanhu-helper-include-ids';
    button.type = 'button';
    button.title = '调试时使用：复制 JSON 时包含节点 id、layerId 和 bounds';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(state.includeNodeIds));

    const bugIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    bugIcon.setAttribute('viewBox', '0 0 24 24');
    bugIcon.setAttribute('width', '16');
    bugIcon.setAttribute('height', '16');
    bugIcon.setAttribute('fill', 'none');
    bugIcon.setAttribute('stroke', 'currentColor');
    bugIcon.setAttribute('stroke-width', '2');
    bugIcon.setAttribute('stroke-linecap', 'round');
    bugIcon.setAttribute('stroke-linejoin', 'round');
    bugIcon.setAttribute('aria-hidden', 'true');
    const bugPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    bugPath.setAttribute(
      'd',
      'm8 2 1.88 1.88 M14.12 3.88 16 2 M9 7.13V6a3 3 0 0 1 6 0v1.13 M12 20v-9 M18 9a4 4 0 0 0-4-2h-4a4 4 0 0 0-4 2v5a6 6 0 0 0 12 0Z M3 5l3 3 M18 8l3-3 M2 12h4 M18 12h4 M3 19l3-3 M18 16l3 3'
    );
    bugIcon.appendChild(bugPath);
    button.appendChild(bugIcon);
    button.addEventListener(
      'click',
      () => {
        state.includeNodeIds = !state.includeNodeIds;
        writeSetting(INCLUDE_NODE_IDS_STORAGE_KEY, String(state.includeNodeIds));
        button.setAttribute('aria-pressed', String(state.includeNodeIds));
      },
      { signal: state.ui.signal }
    );
  }

  const closeButton = document.createElement('button');
  closeButton.className = 'lanhu-helper-close';
  closeButton.title = '关闭';
  closeButton.type = 'button';
  closeButton.textContent = '×';

  const content = document.createElement('div');
  content.className = 'lanhu-helper-content';

  const loading = document.createElement('div');
  loading.className = 'lanhu-helper-loading';
  loading.textContent = '等待加载schema';

  header.appendChild(title);
  header.appendChild(scaleSelect);
  header.appendChild(formatSelect);
  if (idButton) header.appendChild(idButton);
  header.appendChild(closeButton);
  content.appendChild(loading);
  state.panel.appendChild(header);
  state.panel.appendChild(content);
  state.ui.root.appendChild(state.panel);

  state.openButton = document.createElement('button');
  state.openButton.className = 'lanhu-helper-open';
  state.openButton.title = '打开设计稿结构';
  state.openButton.type = 'button';
  state.openButton.textContent = '结构';
  state.openButton.hidden = true;
  state.ui.root.appendChild(state.openButton);

  state.makeDraggable(header);
};

interface VisibilityState {
  panel: HTMLDivElement | null;
  openButton: HTMLButtonElement | null;
  closeDescriptionPopover(): void;
}
export const hidePanel = (state: VisibilityState) => {
  state.closeDescriptionPopover();
  (state.panel as HTMLDivElement).hidden = true;
  (state.openButton as HTMLButtonElement).hidden = false;
};
export const showPanel = (state: VisibilityState) => {
  (state.panel as HTMLDivElement).hidden = false;
  (state.openButton as HTMLButtonElement).hidden = true;
};

interface DragState {
  panel: HTMLDivElement | null;
  ui: { signal: AbortSignal };
  positionDescriptionPopover(): void;
}
export const makePanelDraggable = (state: DragState, header: HTMLDivElement, document: Document): void => {
  let isDragging = false;
  let offsetX = 0;
  let offsetY = 0;

  header.addEventListener(
    'mousedown',
    (event) => {
      if (
        (event.target as Element).closest(
          '.lanhu-helper-close, .lanhu-helper-scale, .lanhu-helper-format, .lanhu-helper-include-ids'
        )
      ) {
        return;
      }

      isDragging = true;
      offsetX = event.clientX - (state.panel as HTMLDivElement).offsetLeft;
      offsetY = event.clientY - (state.panel as HTMLDivElement).offsetTop;
    },
    { signal: state.ui.signal }
  );

  document.addEventListener(
    'mousemove',
    (event) => {
      if (!isDragging) {
        return;
      }

      (state.panel as HTMLDivElement).style.left = `${event.clientX - offsetX}px`;
      (state.panel as HTMLDivElement).style.top = `${event.clientY - offsetY}px`;
      (state.panel as HTMLDivElement).style.bottom = 'auto';
      state.positionDescriptionPopover();
    },
    { signal: state.ui.signal }
  );

  document.addEventListener(
    'mouseup',
    () => {
      isDragging = false;
    },
    { signal: state.ui.signal }
  );
};
