// Standalone pages: no build step or third-party runtime.
const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function renderPage(data) {
  const errors = [];
  const lengths = /^(?:width|height|minWidth|maxWidth|minHeight|maxHeight|left|right|top|bottom|fontSize|lineHeight|letterSpacing|textIndent|flexBasis|gap|rowGap|columnGap|margin(?:Top|Right|Bottom|Left)?|padding(?:Top|Right|Bottom|Left)?|border(?:Width|TopWidth|RightWidth|BottomWidth|LeftWidth|Radius|TopLeftRadius|TopRightRadius|BottomLeftRadius|BottomRightRadius))$/;
  const cssName = (key) => key.startsWith('--') ? key : key.replace(/[A-Z]/g, (s) => `-${s.toLowerCase()}`);
  const safeUrl = (value) => typeof value === 'string' && /^(?:https?:\/\/|data:image\/|\.\.?\/|\/[^/])/.test(value);
  const textFragment = (html) => {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    const allowed = new Set(['SPAN', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'SUB', 'SUP', 'P', 'DIV']);
    for (const el of [...doc.body.querySelectorAll('*')].reverse()) {
      if (!allowed.has(el.tagName)) { el.remove(); continue; }
      for (const attr of [...el.attributes]) if (attr.name !== 'style') el.removeAttribute(attr.name);
    }
    return document.importNode(doc.body, true);
  };
  const render = (node, path) => {
    // page is a root-only container, mapped to div without extra styles or wrappers.
    if (!(['block', 'text', 'image'].includes(node.type) || (node.type === 'page' && !path.includes('/')))) {
      errors.push(`${path}: unsupported type ${node.type}`);
    }
    const el = document.createElement(node.type === 'text' ? 'span' : node.type === 'image' ? 'img' : 'div');
    el.dataset.path = path;
    for (const [key, value] of Object.entries(node.style || {})) {
      if (value == null) continue;
      const property = cssName(key);
      const css = typeof value === 'number' && lengths.test(key) ? `${value}px` : String(value);
      if (!CSS.supports(property, css)) errors.push(`${path}: invalid CSS ${key}: ${css}`);
      el.style.setProperty(property, css);
    }
    if (node.type === 'text') {
      if (node.textFormat === 'html') el.append(...textFragment(node.text ?? '').childNodes);
      else el.textContent = String(node.text ?? '');
    } else if (node.type === 'image') {
      const src = node.src || node.value;
      if (safeUrl(src)) el.src = src;
      else errors.push(`${path}: missing/unsupported image URL`);
      el.addEventListener('error', () => errors.push(`${path}: image failed: ${src}`));
    }
    // bounds and metadata are deliberately not applied as styles or DOM attributes.
    for (const [index, child] of (node.children || []).entries()) el.append(render(child, `${path}/${index}`));
    return el;
  };
  const roots = Array.isArray(data) ? data : [data];
  for (const [index, node] of roots.entries()) document.querySelector('#artboard').append(render(node, String(index)));
  window.validation = {
    ready: false, errors,
    // Read-only evidence: never use measured geometry to repair the input layout.
    measure: () => [...document.querySelectorAll('#artboard [data-path]')].map((el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        path: el.dataset.path, tag: el.tagName,
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        text: el.tagName === 'SPAN' ? el.textContent : undefined,
        fontFamily: style.fontFamily, fontSize: style.fontSize, lineHeight: style.lineHeight,
        display: style.display, position: style.position, backgroundColor: style.backgroundColor
      };
    })
  };
  const images = [...document.images].map((img) => img.decode().catch(() => {}));
  const backgrounds = new Set();
  for (const el of document.querySelectorAll('#artboard, #artboard *')) {
    const style = getComputedStyle(el);
    for (const match of style.backgroundImage.matchAll(/url\(["']?(.*?)["']?\)/g)) backgrounds.add(match[1]);
  }
  for (const src of backgrounds) images.push(new Promise((resolve) => {
    const img = new Image();
    img.onload = resolve;
    img.onerror = () => { errors.push(`background failed: ${src}`); resolve(); };
    img.src = src;
  }));
  Promise.all([document.fonts.ready, ...images]).then(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => { window.validation.ready = true; }));
  });
}

function comparePage() {
  const files = {};
  const context = (id) => document.getElementById(id).getContext('2d', { willReadFrequently: true });
  const status = document.getElementById('status');
  const run = () => {
    if (!files.reference || !files.actual) return;
    const a = files.reference;
    const b = files.actual;
    if (a.width !== b.width || a.height !== b.height) {
      status.textContent = `尺寸不一致：参考 ${a.width}×${a.height}，实际 ${b.width}×${b.height}。禁止自动缩放比较。`;
      window.validationComparison = null;
      return;
    }
    const tolerance = Number(document.getElementById('tolerance').value);
    if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 255) {
      status.textContent = '容差必须为 0–255';
      window.validationComparison = null;
      return;
    }
    const contexts = ['reference', 'actual', 'diff', 'overlay'].map(context);
    for (const ctx of contexts) { ctx.canvas.width = a.width; ctx.canvas.height = a.height; }
    contexts[0].drawImage(a, 0, 0);
    contexts[1].drawImage(b, 0, 0);
    const left = contexts[0].getImageData(0, 0, a.width, a.height).data;
    const right = contexts[1].getImageData(0, 0, a.width, a.height).data;
    const diff = contexts[2].createImageData(a.width, a.height);
    const overlay = contexts[3].createImageData(a.width, a.height);
    let mismatched = 0;
    let sum = 0;
    let minX = a.width, minY = a.height, maxX = -1, maxY = -1;
    for (let i = 0; i < left.length; i += 4) {
      let max = 0;
      for (let c = 0; c < 3; c++) {
        // Compare composited RGB on white so hidden RGB in transparent pixels does not count.
        const x = left[i + c] * left[i + 3] / 255 + 255 - left[i + 3];
        const y = right[i + c] * right[i + 3] / 255 + 255 - right[i + 3];
        const delta = Math.abs(x - y);
        overlay.data[i + c] = Math.round((x + y) / 2);
        max = Math.max(max, delta);
        sum += delta;
      }
      const bad = max > tolerance;
      if (bad) {
        mismatched++;
        const x = (i / 4) % a.width;
        const y = Math.floor(i / 4 / a.width);
        minX = Math.min(minX, x); minY = Math.min(minY, y);
        maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
      diff.data.set(bad ? [255, 0, 80, 255] : [255, 255, 255, 255], i);
      overlay.data[i + 3] = 255;
    }
    contexts[2].putImageData(diff, 0, 0);
    contexts[3].putImageData(overlay, 0, 0);
    const pixels = a.width * a.height;
    window.validationComparison = {
      schemaVersion: 1, algorithmVersion: 'rgba-white-v1',
      width: a.width, height: a.height, tolerance,
      mismatchedPixels: mismatched, mismatchRatio: mismatched / pixels,
      diffBounds: mismatched ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
      meanAbsoluteError: sum / (pixels * 3),
      referenceFile: document.getElementById('referenceFile').files[0].name,
      actualFile: document.getElementById('actualFile').files[0].name
    };
    status.textContent = JSON.stringify(window.validationComparison, null, 2);
  };
  for (const name of ['reference', 'actual']) {
    let generation = 0;
    document.getElementById(`${name}File`).onchange = async (event) => {
      const current = ++generation;
      files[name] = null;
      window.validationComparison = null;
      const file = event.target.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (current !== generation) return;
        files[name] = img;
        run();
      } catch (error) { status.textContent = `图片加载失败：${error.message}`; }
      finally { URL.revokeObjectURL(url); }
    };
  }
  document.getElementById('tolerance').onchange = run;
  const download = (name, url) => {
    const link = document.createElement('a'); link.download = name; link.href = url; link.click();
  };
  document.getElementById('save').onclick = () => {
    if (!window.validationComparison) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(window.validationComparison, null, 2)], { type: 'application/json' }));
    download('metrics.json', url);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    download('diff.png', context('diff').canvas.toDataURL());
    download('overlay.png', context('overlay').canvas.toDataURL());
  };
}

const policy = "default-src 'none'; img-src https: http: data: blob: 'self'; style-src 'unsafe-inline'; script-src 'nonce-validation'; font-src https: http: data: 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";
const shell = (title, body, script, style = '') => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>html,body{margin:0;padding:0;background:white}${style}</style></head><body>${body}<script nonce="validation">${script}</script></body></html>`;
const createRenderHtml = (data) => shell('JSON 还原', '<main id="artboard"></main>', `(${renderPage.toString()})(${json(data)});`);
const createCompareHtml = () => shell('像素对比', `<h1>设计稿 / JSON 还原对比</h1>
<p>选择相同尺寸、相同裁切区域的 PNG；不缩放、不对齐修补。指标不等于语义上的“还原度”。</p>
<label>参考图 <input id="referenceFile" type="file" accept="image/png"></label>
<label>实际图 <input id="actualFile" type="file" accept="image/png"></label>
<label>RGB 通道容差 <input id="tolerance" type="number" min="0" max="255" value="0"></label>
<button id="save">导出指标 / 差异 / 叠加图</button><pre id="status">等待图片</pre>
<h2>参考</h2><canvas id="reference"></canvas><h2>实际</h2><canvas id="actual"></canvas>
<h2>差异（红色为超出容差的像素）</h2><canvas id="diff"></canvas><h2>50% 叠加</h2><canvas id="overlay"></canvas>`, `(${comparePage.toString()})();`, 'body{padding:16px;font:14px sans-serif}label{display:inline-block;margin:8px}canvas{display:block;max-width:100%;border:1px solid #ccc}');
module.exports = { createRenderHtml, createCompareHtml };
