interface ClipboardNavigator {
  clipboard?: Pick<Clipboard, 'writeText'>;
}
interface ClipboardPolicy {
  allowsFeature?: (name: string) => boolean;
}
interface ClipboardDocument extends Pick<Document, 'body' | 'createElement' | 'execCommand'> {
  permissionsPolicy?: ClipboardPolicy;
  featurePolicy?: ClipboardPolicy;
}
interface ClipboardOptions {
  navigator?: ClipboardNavigator | null;
  document?: ClipboardDocument | null;
}

const canUseClipboardApi = (
  currentNavigator: ClipboardNavigator | undefined,
  currentDocument: ClipboardDocument | undefined
): currentNavigator is Required<ClipboardNavigator> => {
  if (!currentNavigator?.clipboard?.writeText) {
    return false;
  }

  const permissionsPolicy = currentDocument?.permissionsPolicy || currentDocument?.featurePolicy;
  if (!permissionsPolicy || typeof permissionsPolicy.allowsFeature !== 'function') {
    return true;
  }

  try {
    return permissionsPolicy.allowsFeature('clipboard-write');
  } catch {
    return true;
  }
};

const execCommandCopy = (text: string, currentDocument: ClipboardDocument | undefined) =>
  new Promise<void>((resolve) => {
    if (!currentDocument?.body || typeof currentDocument.createElement !== 'function') {
      throw new Error('当前环境不支持降级复制');
    }

    const textarea = currentDocument.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'readonly');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';

    currentDocument.body.appendChild(textarea);
    let copied: boolean;
    try {
      textarea.select();
      copied = typeof currentDocument.execCommand === 'function' ? currentDocument.execCommand('copy') : false;
    } finally {
      // The temporary node must leave the page even when select/execCommand throw;
      // otherwise a rejected copy leaves a hidden textarea behind.
      currentDocument.body.removeChild(textarea);
    }

    if (!copied) throw new Error('execCommand 复制失败');
    resolve();
  });

export const copyText = async (text: string, options: ClipboardOptions = {}): Promise<void> => {
  const currentNavigator = options.navigator || globalThis.navigator;
  const currentDocument = options.document || globalThis.document;

  if (canUseClipboardApi(currentNavigator, currentDocument)) {
    try {
      await currentNavigator.clipboard.writeText(text);
      return;
    } catch (error) {
      if (!currentDocument) {
        throw error;
      }
    }
  }

  await execCommandCopy(text, currentDocument);
};
