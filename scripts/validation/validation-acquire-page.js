// MCP evaluate_script sourcePath, format="function". No args on detail page;
// on DDS iframe pass any element uid INSIDE that frame. Read-only; no internal extension state.
(async function (element) {
  const collect = () => {
  const doc = element?.ownerDocument || document;
  const win = doc.defaultView;
  const url = new URL(doc.URL);
  const params = new URLSearchParams(url.hash.split('?')[1] || url.search.slice(1));
  const versionOf = (value) => {
    try { return new URLSearchParams(new URL(value).hash.split('?')[1] || '').get('version_id'); }
    catch { return null; }
  };
  // Extension UI lives only in its owned open root; Lanhu content stays in doc.
  const uiRoot = [...doc.querySelectorAll('lanhu-helper')]
    .map(host => host.shadowRoot).find(root => root?.querySelector('[data-lanhu-overlays]'));
  const panel = uiRoot?.querySelector('.lanhu-helper-panel');
  const items = panel ? [...panel.querySelectorAll('.lanhu-helper-tree-item')] : [];
  const rootId = items[0]?.dataset.id || '';
  const matches = rootId ? [...doc.querySelectorAll('[id]')].filter((el) => el.id === rootId) : [];
  const rootStyle = matches.length === 1 ? win.getComputedStyle(matches[0]) : null;
  const images = [...doc.images].filter((img) => !img.closest('.lanhu-helper-panel'));
  const reference = doc.querySelector('.detail-image .big-img');
  const button = items[0]?.querySelector('.lanhu-helper-copy');
  const rect = button?.getBoundingClientRect();
  const warnings = panel ? [...panel.querySelectorAll('[title]')].map((el) => el.title)
    .filter((value) => /缺|未能|不含|无法|未改写/.test(value)) : [];
  return {
    schemaVersion: 1, capturedAt: new Date().toISOString(),
    host: url.hostname, imageId: params.get('image_id'), projectId: params.get('project_id') || params.get('pid'),
    versionId: params.get('version_id'),
    frameVersions: [...doc.querySelectorAll('iframe')].filter((f) => {
      try { return new URL(f.src).hostname === 'dds.lanhuapp.com'; } catch { return false; }
    }).map((f) => versionOf(f.src)).filter(Boolean),
    reference: reference ? { url: reference.src, width: reference.naturalWidth, height: reference.naturalHeight,
      complete: reference.complete } : null,
    viewport: { width: win.innerWidth, height: win.innerHeight, dpr: win.devicePixelRatio },
    panel: panel ? {
      hidden: panel.hidden, treeItems: items.length, rootId,
      rootWidth: rootStyle ? parseFloat(rootStyle.width) : null,
      rootHeight: rootStyle ? parseFloat(rootStyle.height) : null,
      loading: Boolean(panel.querySelector('.lanhu-helper-loading')),
      empty: Boolean(panel.querySelector('.lanhu-helper-empty')),
      error: Boolean(panel.querySelector('.lanhu-helper-error')),
      scale: panel.querySelector('.lanhu-helper-scale')?.value || null,
      format: panel.querySelector('.lanhu-helper-format')?.value || null,
      includeIds: panel.querySelector('.lanhu-helper-include-ids')?.getAttribute('aria-pressed'),
      warnings, imageDataVerified: false,
      copyButtonVisible: Boolean(rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0
        && rect.top < win.innerHeight && rect.right > 0 && rect.left < win.innerWidth)
    } : null,
    images: { total: images.length, pending: images.filter((i) => !i.complete).length,
      failed: images.filter((i) => i.complete && !i.naturalWidth).length },
    // A DOM snapshot cannot prove imageData has arrived; never claim full data readiness.
    toast: uiRoot?.querySelector('.lanhu-helper-toast')?.textContent || ''
  };
  };
  const started = Date.now();
  let previous = '', stable = 0, result;
  do {
    result = collect();
    if (result.host !== 'dds.lanhuapp.com') return result;
    const p = result.panel;
    const key = JSON.stringify([result.versionId, p, result.images]);
    stable = key === previous ? stable + 1 : 0;
    previous = key;
    const ready = p && !p.hidden && p.treeItems > 0 && !p.loading && !p.empty && !p.error
      && p.rootWidth > 0 && p.rootHeight > 0 && p.copyButtonVisible && !result.images.pending;
    if (ready && stable >= 2) return { ...result, domReady: true, waitedMs: Date.now() - started };
    await new Promise((resolve) => setTimeout(resolve, 500));
  } while (Date.now() - started < 10000);
  return { ...result, domReady: false, waitedMs: Date.now() - started };
})
