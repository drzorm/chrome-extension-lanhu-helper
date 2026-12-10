import type { mountExtensionUI } from './mount.mts';

interface ToastOwner {
  ui: Pick<ReturnType<typeof mountExtensionUI>, 'signal' | 'overlay' | 'schedule'>;
}

export const showToast = (owner: ToastOwner, doc: Document, message: string) => {
  if (owner.ui.signal.aborted) return;
  const toast = doc.createElement('div');
  toast.className = 'lanhu-helper-toast';
  toast.textContent = message;
  owner.ui.overlay.appendChild(toast);

  owner.ui.schedule(() => {
    toast.classList.add('show');
  }, 10);

  owner.ui.schedule(() => {
    toast.classList.remove('show');
    owner.ui.schedule(() => toast.remove(), 300);
  }, 2000);
};
