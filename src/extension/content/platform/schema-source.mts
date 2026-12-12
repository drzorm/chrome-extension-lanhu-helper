interface SchemaRequestHost {
  runtime: {
    sendMessage(message: unknown, listener?: (response?: unknown) => void): void;
    lastError?: { message?: string };
  };
}

// Detail pages have no version_id of their own; the Worker falls back to the
// version from the project image API. DDS frames pass their own version.
export const requestSchemaSource = (chrome: SchemaRequestHost, versionId = ''): void => {
  try {
    chrome.runtime.sendMessage({ type: 'ENSURE_SCHEMA', versionId }, () => {
      // A reloaded extension has no Worker to answer; the tree feed reports
      // transport failures with the applied tree preserved.
      void chrome.runtime.lastError;
    });
  } catch {
    // A detached page cannot reach the Worker; nothing else owns this request.
  }
};
