import type { PanelPosition } from '../platform/settings.mts';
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
  state.openButton.setAttribute('aria-label', '打开设计稿结构');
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

interface Viewport {
  innerWidth: number;
  innerHeight: number;
}

interface ElementSize {
  width: number;
  height: number;
}
export type { ElementSize };

// A stored anchor may predate a smaller viewport; the button measures itself
// once it is shown, so the restore only keeps the anchor on this page.
export const clampAnchorIntoViewport = (position: PanelPosition, viewport: Viewport): PanelPosition => ({
  left: Math.max(0, Math.min(position.left, viewport.innerWidth)),
  top: Math.max(0, Math.min(position.top, viewport.innerHeight)),
});

interface ClampState {
  panel: HTMLDivElement | null;
}

// A viewport smaller than the element clamps it to the origin.
const clampPositionIntoViewport = (
  position: PanelPosition,
  size: { width: number; height: number },
  viewport: Viewport
): PanelPosition => ({
  left: Math.max(0, Math.min(position.left, viewport.innerWidth - size.width)),
  top: Math.max(0, Math.min(position.top, viewport.innerHeight - size.height)),
});

// Drag offsets are still applied to an element the layout has not measured yet.
const elementSize = (element: HTMLElement): ElementSize => ({
  width: Number.isFinite(element.offsetWidth) ? element.offsetWidth : 0,
  height: Number.isFinite(element.offsetHeight) ? element.offsetHeight : 0,
});

interface PanelPlacement {
  left: number;
  // The edge facing the button is pinned, so growing content never moves that
  // edge: the top when the panel opens below the button, the bottom when above.
  top?: number;
  bottom?: number;
  // Free vertical space on the chosen side; the panel is capped there so it
  // never overflows and never has to be clamped away from the button.
  maxHeight: number;
}

// The panel replaces the button, sharing both edges of the chosen corner,
// preferring below/right when it fits there and the other side when it does not.
// When neither side fits, clamp the panel without moving the button.
export const placePanelAtOpenButton = (
  anchor: PanelPosition,
  button: ElementSize,
  panel: ElementSize,
  viewport: Viewport
): PanelPlacement => {
  const iconRight = anchor.left + button.width;
  const roomRight = viewport.innerWidth - anchor.left;
  const roomLeft = iconRight;
  const bottom = viewport.innerHeight - anchor.top;
  const top = anchor.top + button.height;
  const alignLeft = roomRight >= panel.width || (roomLeft < panel.width && roomRight >= roomLeft);
  const below = bottom >= panel.height || (top < panel.height && bottom >= top);
  const rawLeft = alignLeft ? anchor.left : iconRight - panel.width;
  const placement: PanelPlacement = {
    left: Math.max(0, Math.min(rawLeft, viewport.innerWidth - panel.width)),
    maxHeight: Math.max(0, below ? bottom : top),
  };
  if (below) placement.top = Math.max(0, Math.min(anchor.top, viewport.innerHeight));
  else placement.bottom = Math.max(0, Math.min(viewport.innerHeight - top, viewport.innerHeight));
  return placement;
};

// When clamped between the two corners, pivot around the button's centre.
export const panelOriginX = (offset: number, width: number, buttonWidth: number): string => {
  if (offset <= 0) return 'left';
  if (offset + buttonWidth >= width) return 'right';
  return `${offset + buttonWidth / 2}px`;
};

interface PanelBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Content changes can reverse the next opening direction without moving the anchor.
// After a drop, prefer the closest corner that reproduces the new box.
export const placeOpenButtonAtPanel = (
  panel: PanelBox,
  button: ElementSize,
  previous: PanelPosition | null,
  viewport: Viewport,
  action: 'close' | 'drop' = 'close'
): PanelPosition => {
  const visible = (position: PanelPosition) =>
    position.left >= 0 &&
    position.top >= 0 &&
    position.left + button.width <= viewport.innerWidth &&
    position.top + button.height <= viewport.innerHeight;
  if (action === 'close' && previous && visible(previous)) return previous;

  const { left, top, width, height } = panel;
  const right = left + width - button.width;
  const bottom = top + height - button.height;
  const corners: PanelPosition[] = [
    { left, top },
    { left: right, top },
    { left, top: bottom },
    { left: right, top: bottom },
  ];
  const distance = (position: PanelPosition) =>
    previous ? Math.abs(position.left - previous.left) + Math.abs(position.top - previous.top) : 0;
  const reproduces = (position: PanelPosition) => {
    const placement = placePanelAtOpenButton(position, button, { width, height }, viewport);
    const placedTop =
      placement.top === undefined
        ? viewport.innerHeight - (placement.bottom ?? 0) - Math.min(height, placement.maxHeight)
        : placement.top;
    return Math.abs(placement.left - left) < 1 && Math.abs(placedTop - top) < 1;
  };
  const ordered = [...corners].sort((a, b) => distance(a) - distance(b));
  const reproduced = ordered.find((position) => visible(position) && reproduces(position));
  return reproduced ?? ordered.find(visible) ?? clampPositionIntoViewport(ordered[0], button, viewport);
};

type PositionedElement = HTMLElement | null;

// The panel and the collapsed button share one position: the button replaces
// the panel in place, and opening it puts the panel back in that corner.
// A hidden element has no box, so nothing is read from it.
export const readVisiblePosition = (element: PositionedElement): PanelPosition | null => {
  if (!element || element.hidden) return null;
  const { offsetLeft: left, offsetTop: top } = element;
  return Number.isFinite(left) && Number.isFinite(top) ? { left, top } : null;
};

// Keep a positioned panel reachable after the viewport shrinks. A hidden or
// unmeasured panel has no usable offsets, so it is left for the next open.
// An explicit position lets the collapsed button hand its own place over.
export const clampPanelIntoViewport = (state: ClampState, viewport: Viewport, position?: PanelPosition): boolean => {
  const panel = state.panel;
  if (!panel || panel.hidden) return false;
  const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = panel;
  if (![left, top, width, height].every(Number.isFinite)) return false;
  const next = clampPositionIntoViewport(position ?? { left, top }, { width, height }, viewport);
  if (next.left === left && next.top === top) return false;
  panel.style.left = `${next.left}px`;
  panel.style.top = `${next.top}px`;
  panel.style.bottom = 'auto';
  return true;
};

interface OpenButtonClampState {
  openButton: HTMLButtonElement | null;
}
// The collapsed button is the only way back into the panel, so it is clamped
// once it is visible: a hidden button cannot be measured.
export const clampOpenButtonIntoViewport = (
  state: OpenButtonClampState,
  viewport: Viewport,
  position?: PanelPosition
): boolean => {
  const button = state.openButton;
  if (!button || button.hidden) return false;
  const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = button;
  if (![left, top, width, height].every(Number.isFinite)) return false;
  const next = clampPositionIntoViewport(position ?? { left, top }, { width, height }, viewport);
  if (next.left === left && next.top === top) return false;
  button.style.left = `${next.left}px`;
  button.style.top = `${next.top}px`;
  button.style.bottom = 'auto';
  return true;
};

interface DragState {
  panel: HTMLDivElement | null;
  ui: { signal: AbortSignal };
  positionDescriptionPopover(): void;
}
export const makePanelDraggable = (
  state: DragState,
  header: HTMLDivElement,
  document: Document,
  viewport: Viewport,
  savePosition: (position: PanelPosition) => void
): void => {
  let isDragging = false;
  let moved = false;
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
      moved = false;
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

      moved = true;
      const panel = state.panel as HTMLDivElement;
      // Drag the full-size box even if the opening transition is still running.
      panel.classList.remove('lanhu-helper-transition');
      const next = clampPositionIntoViewport(
        { left: event.clientX - offsetX, top: event.clientY - offsetY },
        elementSize(panel),
        viewport
      );
      panel.style.left = `${next.left}px`;
      panel.style.top = `${next.top}px`;
      panel.style.bottom = 'auto';
      state.positionDescriptionPopover();
    },
    { signal: state.ui.signal }
  );

  document.addEventListener(
    'mouseup',
    () => {
      if (isDragging && moved) {
        const panel = state.panel as HTMLDivElement;
        savePosition({ left: panel.offsetLeft, top: panel.offsetTop });
      }
      isDragging = false;
    },
    { signal: state.ui.signal }
  );
};

// Pointer jitter inside this distance stays a click on the collapsed button.
const OPEN_BUTTON_DRAG_THRESHOLD = 3;

interface OpenButtonDragState {
  openButton: HTMLButtonElement | null;
  openButtonDragged: boolean;
  ui: { signal: AbortSignal };
}
// The collapsed button drags the shared panel position and is clamped while
// dragging; a drag never reaches the click that reopens the panel.
export const makeOpenButtonDraggable = (
  state: OpenButtonDragState,
  document: Document,
  viewport: Viewport,
  savePosition: (position: PanelPosition) => void
): void => {
  const button = state.openButton as HTMLButtonElement;
  let isDragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let offsetX = 0;
  let offsetY = 0;
  let position: PanelPosition = { left: 0, top: 0 };

  button.addEventListener(
    'mousedown',
    (event) => {
      isDragging = true;
      moved = false;
      state.openButtonDragged = false;
      startX = event.clientX;
      startY = event.clientY;
      offsetX = event.clientX - button.offsetLeft;
      offsetY = event.clientY - button.offsetTop;
    },
    { signal: state.ui.signal }
  );

  document.addEventListener(
    'mousemove',
    (event) => {
      if (!isDragging) {
        return;
      }

      if (
        !moved &&
        Math.abs(event.clientX - startX) <= OPEN_BUTTON_DRAG_THRESHOLD &&
        Math.abs(event.clientY - startY) <= OPEN_BUTTON_DRAG_THRESHOLD
      ) {
        return;
      }

      moved = true;
      position = clampPositionIntoViewport(
        { left: event.clientX - offsetX, top: event.clientY - offsetY },
        elementSize(button),
        viewport
      );
      button.style.left = `${position.left}px`;
      button.style.top = `${position.top}px`;
      button.style.bottom = 'auto';
    },
    { signal: state.ui.signal }
  );

  document.addEventListener(
    'mouseup',
    () => {
      state.openButtonDragged = isDragging && moved;
      if (state.openButtonDragged) savePosition(position);
      isDragging = false;
      moved = false;
    },
    { signal: state.ui.signal }
  );
};
