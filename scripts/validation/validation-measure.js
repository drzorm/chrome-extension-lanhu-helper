// Chrome DevTools evaluate_script: sourcePath=this file, format="function".
// Generated page: no args. Official page: args=[root element uid from snapshot].
// Purely observational: no DOM/style/font modifications or auto alignment.
(function (root) {
  const generated = !root && Boolean(window.validation?.measure);
  if (generated && !window.validation.ready) throw new Error('页面尚未就绪；请等待资源加载任务结束');
  if (!generated && !root?.querySelectorAll) throw new Error('请打开 render.html，或通过 args 传入官方画布根元素 uid');
  const nodes = generated ? window.validation.measure() : [root, ...root.querySelectorAll('*')].map((el) => {
    const segments = [];
    for (let current = el; current !== root; current = current.parentElement) {
      segments.unshift([...current.parentElement.children].indexOf(current));
    }
    const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
    return {
      path: ['0', ...segments].join('/'), id: el.id || undefined, tag: el.tagName,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      text: el.tagName === 'SPAN' ? el.textContent : undefined,
      fontFamily: style.fontFamily, fontSize: style.fontSize, lineHeight: style.lineHeight,
      display: style.display, position: style.position, backgroundColor: style.backgroundColor
    };
  });
  return {
    schemaVersion: 1, kind: generated ? 'json-render' : 'official-dom',
    coordinateUnit: 'CSS px (viewport-relative)',
    url: location.href,
    viewport: { width: innerWidth, height: innerHeight, deviceScaleFactor: devicePixelRatio,
      scrollX, scrollY, visualScale: window.visualViewport?.scale ?? 1 },
    errors: generated ? [...window.validation.errors] : [],
    fontsStatus: document.fonts.status, nodes
  };
})
