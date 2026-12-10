// Default local-render capture. Never attach to the user's browser or change layout.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { crc32 } = require('node:zlib');
const { pathToFileURL } = require('node:url');
const { spawn, spawnSync } = require('node:child_process');
const { inspectCase, saveMeasurement } = require('./validation-workflow');
const { createRenderHtml } = require('./validation_page');
const { assertZoom } = require('./validation-zoom');

const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const parseArgs = (args) => {
  const [directory, ...rest] = args;
  if (!directory || directory.startsWith('--') || rest.length % 2) throw new Error('需要案例目录及成对参数');
  const values = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i];
    if (!['--chrome', '--width', '--height', '--dpr', '--timeout'].includes(key) || key in values) throw new Error(`未知或重复参数：${key}`);
    values[key] = rest[i + 1];
  }
  const options = { directory: path.resolve(directory), chrome: values['--chrome'],
    width: Number(values['--width']), height: Number(values['--height']),
    dpr: Number(values['--dpr'] ?? 1), timeout: Number(values['--timeout'] ?? 30000) };
  if (!options.chrome || !path.isAbsolute(options.chrome)) throw new Error('--chrome 需要浏览器可执行文件的绝对路径');
  if (![options.width, options.height].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 30000)
    || !Number.isFinite(options.dpr) || options.dpr < 1 || options.dpr > 4
    || ![options.width * options.dpr, options.height * options.dpr].every(Number.isSafeInteger)
    || !Number.isSafeInteger(options.timeout) || options.timeout < 1000 || options.timeout > 120000) {
    throw new Error('width/height 须为 1–30000 整数；DPR 1–4 且输出像素为整数；timeout 为 1000–120000 毫秒');
  }
  return options;
};

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
// Color tags are written as chunks only: IDAT bytes and decoded pixels stay
// untouched, so tagging can never change what the comparison measures.
const srgbTagChunks = () => {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const gamma = Buffer.alloc(4);
  gamma.writeUInt32BE(45455, 0); // 1/2.2, the value PNG requires next to sRGB.
  const chromaticities = Buffer.alloc(32);
  // White 0.3127/0.3290, red 0.64/0.33, green 0.30/0.60, blue 0.15/0.06 (sRGB).
  [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000].forEach((value, index) => chromaticities.writeUInt32BE(value, index * 4));
  return [chunk('gAMA', gamma), chunk('cHRM', chromaticities), chunk('sRGB', Buffer.from([0]))];
};
const tagSrgb = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('截图不是 PNG，无法写入 sRGB 标记');
  }
  const chunks = [];
  const tags = srgbTagChunks();
  const canonical = new Map(tags.map((chunk) => [chunk.toString('ascii', 4, 8), chunk.subarray(8, -4)]));
  const colors = new Set();
  let offset = 8;
  let sawData = false, ended = false;
  while (offset + 12 <= buffer.length) {
    const size = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (size > buffer.length - offset - 12) throw new Error('PNG 块截断，无法写入 sRGB 标记');
    const end = offset + size + 12;
    const data = buffer.subarray(offset + 8, end - 4);
    if ((crc32(buffer.subarray(offset + 4, end - 4)) >>> 0) !== buffer.readUInt32BE(end - 4)) {
      throw new Error('PNG 块 CRC 无效，无法写入 sRGB 标记');
    }
    if (!/^[A-Za-z]{4}$/.test(type) || (!chunks.length && type !== 'IHDR')
      || (type === 'IHDR' && (offset !== 8 || size !== 13))) throw new Error('PNG IHDR 或块结构无效');
    if (type === 'iCCP' || type === 'cICP') throw new Error('PNG 含其他色彩空间声明，禁止直接补写 sRGB');
    if (canonical.has(type)) {
      if (sawData || colors.has(type)) throw new Error('PNG 色彩块位置无效或重复');
      if (type === 'sRGB' ? size !== 1 || data[0] > 3 : !data.equals(canonical.get(type))) {
        throw new Error('PNG 色彩声明无效或与 sRGB 冲突');
      }
      colors.add(type);
    }
    chunks.push({ type, start: offset });
    offset = end;
    if (type === 'IDAT') sawData = true;
    if (type === 'IEND') {
      if (size !== 0 || !sawData || offset !== buffer.length) throw new Error('PNG IEND 或图像数据结构无效');
      ended = true;
      break;
    }
  }
  if (!ended) throw new Error('PNG 缺少完整 IEND，无法写入 sRGB 标记');
  if (colors.has('sRGB')) {
    return { bytes: Buffer.from(buffer), inserted: false, chunks: chunks.map((entry) => entry.type) };
  }
  // Preserve compatible existing tags; never duplicate them or rewrite image data.
  const missing = tags.filter((chunk) => !colors.has(chunk.toString('ascii', 4, 8)));
  const ihdrEnd = 33;
  const bytes = Buffer.concat([buffer.subarray(0, ihdrEnd), ...missing, buffer.subarray(ihdrEnd)]);
  return {
    bytes,
    inserted: true,
    chunks: ['IHDR', ...missing.map((chunk) => chunk.toString('ascii', 4, 8)),
      ...chunks.slice(1).map((entry) => entry.type)],
  };
};

// Metadata only: no decoding, resampling, color conversion or pixel comparison here.
const colorMetadata = (buffer) => {
  if (!buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw new Error('截图不是 PNG');
  const result = { chunks: [], srgbIntent: null, iccProfileName: null, gamma: null,
    comparisonSpaceVerified: false, note: '标记和启动参数不能代替参考图色彩空间及首稿纯色控制点人工核验。' };
  let ended = false;
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const size = buffer.readUInt32BE(offset), type = buffer.toString('ascii', offset + 4, offset + 8);
    if (offset + size + 12 > buffer.length) throw new Error('PNG 元数据截断');
    const data = buffer.subarray(offset + 8, offset + 8 + size);
    if (['sRGB', 'iCCP', 'gAMA', 'cHRM', 'cICP'].includes(type)) result.chunks.push(type);
    if (type === 'sRGB' && size === 1) result.srgbIntent = data[0];
    if (type === 'iCCP') result.iccProfileName = data.subarray(0, Math.max(0, data.indexOf(0))).toString('latin1');
    if (type === 'gAMA' && size === 4) result.gamma = data.readUInt32BE(0) / 100000;
    offset += size + 12;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ended) throw new Error('PNG 缺少 IEND');
  return result;
};
const inspectPng = (file) => {
  const result = spawnSync(process.execPath, [ path.join(__dirname, 'validation-pixels.js'), '-Mode', 'info', '-A', file],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  if (result.error || result.status !== 0) throw new Error(`固定 PNG 检查失败：${result.error?.message || result.stderr}`);
  return { ...JSON.parse(result.stdout), color: colorMetadata(fs.readFileSync(file)) };
};

class Cdp {
  constructor(socket, timeout) {
    this.socket = socket; this.timeout = timeout; this.nextId = 0; this.pending = new Map();
    this.failures = []; this.exceptions = [];
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id); clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      } else if (message.method === 'Network.loadingFailed') {
        if (this.failures.length < 50) this.failures.push({ type: message.params.type, errorText: message.params.errorText });
      } else if (message.method === 'Runtime.exceptionThrown') {
        if (this.exceptions.length < 50) this.exceptions.push(message.params.exceptionDetails.text);
      }
    });
    socket.addEventListener('close', () => this.cancel(new Error('专用 Chrome CDP 连接关闭')));
    socket.addEventListener('error', () => this.cancel(new Error('专用 Chrome CDP 连接错误')));
  }
  cancel(error) {
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
  }
  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP 超时：${method}`)); }, this.timeout);
      this.pending.set(id, { resolve, reject, timer });
      try { this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  async evaluate(expression, sessionId) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (result.exceptionDetails) throw new Error(`页面求值失败：${result.exceptionDetails.text}`);
    return result.result.value;
  }
  close() { this.cancel(new Error('截图会话结束')); this.socket.close(); }
}
const connect = (url, timeout) => new Promise((resolve, reject) => {
  const socket = new WebSocket(url);
  const timer = setTimeout(() => { socket.close(); reject(new Error('专用 Chrome WebSocket 连接超时')); }, timeout);
  socket.addEventListener('open', () => { clearTimeout(timer); resolve(new Cdp(socket, timeout)); }, { once: true });
  socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('专用 Chrome WebSocket 连接失败')); }, { once: true });
});
// Existence alone is not readiness: Windows may still hold Chrome's write lock,
// and even a readable file can contain only the first part of the endpoint.
const waitForDevToolsEndpoint = async (file, checkStartup, { readFile = fs.readFileSync, wait = delay } = {}) => {
  let lastError;
  for (;;) {
    checkStartup(lastError);
    let content;
    try { content = readFile(file, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'EBUSY') throw error;
      lastError = error;
    }
    if (content !== undefined) {
      const [port, endpoint] = content.trim().split(/\r?\n/);
      if (/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535
        && /^\/devtools\/browser\/[a-zA-Z0-9-]+$/.test(endpoint)) return { port, endpoint };
      lastError = new Error('专用 Chrome 端点无效或尚未写完');
    }
    await wait(50);
  }
};
const browserArgs = (profile) => ['--headless=new', '--force-color-profile=srgb', '--enable-automation', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'];
const assertReady = (state, options, url) => {
  if (state.url !== url || !state.ready || !Array.isArray(state.errors) || state.errors.length
    || state.fontsStatus !== 'loaded' || state.badImages !== 0 || state.failedFontFaces !== 0
    || state.width !== options.width || state.height !== options.height || state.dpr !== options.dpr
    || state.visualScale !== 1 || state.scrollX !== 0 || state.scrollY !== 0) {
    throw new Error('页面未满足 ready/errors、图片/字体或视口门槛；见截图回执');
  }
};
const readinessExpression = `(() => ({ url: location.href, ready: window.validation?.ready === true,
  errors: window.validation?.errors?.map(() => 'renderer resource error'), fontsStatus: document.fonts.status,
  failedFontFaces: [...document.fonts].filter(f => f.status === 'error').length,
  fontFaces: [...document.fonts].map(f => ({family: f.family, status: f.status})),
  badImages: [...document.images].filter(i => !i.complete || i.naturalWidth === 0).length,
  imageCount: document.images.length, width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
  visualScale: visualViewport?.scale ?? 1, scrollX, scrollY }))()`;
// Actual glyph evidence: the platform fonts Chromium really used per rendered text
// node. Family/glyph-count statistics, not glyph outlines or a per-glyph diff.
const collectPlatformFonts = async (cdp, sessionId, measurement) => {
  const paths = measurement.nodes.filter((node) => node.tag === 'SPAN' && typeof node.text === 'string').map((node) => node.path);
  const result = { method: 'cdp-css-platform-fonts-v1', nodesConsidered: paths.length, truncated: paths.length > 200,
    nodes: [], limitations: ['平台字体统计证明实际参与渲染的字体族与字形数，不是逐字轮廓、字重插值或 glyph 级像素比对。'] };
  await cdp.send('DOM.enable', {}, sessionId);
  await cdp.send('CSS.enable', {}, sessionId);
  const { root } = await cdp.send('DOM.getDocument', { depth: 1 }, sessionId);
  for (const path of paths.slice(0, 200)) {
    try {
      const selector = `[data-path="${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`;
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector }, sessionId);
      if (!nodeId) { result.nodes.push({ path, status: 'node-not-found' }); continue; }
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId }, sessionId);
      result.nodes.push({ path, status: 'ok', families: (fonts || []).map((font) => ({
        familyName: font.familyName, glyphCount: font.glyphCount, isCustomFont: font.isCustomFont })) });
    } catch (error) {
      result.nodes.push({ path, status: 'error', error: String(error?.message ?? error).slice(0, 160) });
    }
  }
  const families = new Map();
  for (const node of result.nodes) for (const family of node.families || []) {
    const entry = families.get(family.familyName) || { familyName: family.familyName, glyphCount: 0, nodes: 0, isCustomFont: family.isCustomFont };
    entry.glyphCount += family.glyphCount; entry.nodes += 1;
    families.set(family.familyName, entry);
  }
  result.familySummary = [...families.values()].sort((a, b) => b.glyphCount - a.glyphCount);
  result.note = 'fonts loaded/计算字体族不代替此项；此项也不证明字体文件与设计一致。';
  return result;
};
// Natural sizes of every rendered image source (img element or CSS background URL),
// decoded in the same page. Used only as source-resolution evidence, never as a
// bitmap-verification result or a replacement for the pixel comparison.
const imageSourcesExpression = `(async () => {
  const entries = [];
  const urls = new Set();
  // Bound the cap with slice(0, N); do not throw on large designs.
  for (const el of [...document.querySelectorAll('#artboard [data-path]')].slice(0, 4000)) {
    const path = el.dataset.path;
    if (el.tagName === 'IMG') {
      const url = el.currentSrc || el.src;
      if (url) urls.add(url);
      entries.push({ path, kind: 'img', url, complete: el.complete, naturalWidth: el.naturalWidth, naturalHeight: el.naturalHeight });
    }
    const raw = String(getComputedStyle(el).backgroundImage);
    const matches = raw.split('url(').slice(1).map((part) => part.slice(0, part.indexOf(')')).trim())
      .map((value) => value.replace(/^['"]/, '').replace(/['"]$/, '')).filter(Boolean);
    if (matches.length) { entries.push({ path, kind: 'background', urls: matches }); matches.forEach(url => urls.add(url)); }
  }
  const decode = (url) => new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve({ url, status: 'timeout' }), 3000);
    image.onload = () => { clearTimeout(timer); resolve({ url, status: 'ok', naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight }); };
    image.onerror = () => { clearTimeout(timer); resolve({ url, status: 'error' }); };
    image.src = url;
  });
  const unique = [...urls];
  const decoded = await Promise.all(unique.slice(0, 60).map(decode));
  return { method: 'browser-image-decode-v1', nodes: entries.slice(0, 2000), decoded,
    truncatedNodes: entries.length > 2000, truncatedUrls: unique.length > 60,
    limitations: ['naturalWidth/Height 证明浏览器解析到的源像素尺寸，不是位图仲裁、颜色/透明度验证或画布像素比对。'] };
})()`;

const capture = async (options, signal) => {
  // Validate even programmatic callers before launching Chrome or creating evidence.
  options = parseArgs([options.directory, '--chrome', options.chrome, '--width', String(options.width),
    '--height', String(options.height), '--dpr', String(options.dpr ?? 1), '--timeout', String(options.timeout ?? 30000)]);
  if (typeof WebSocket !== 'function') throw new Error('需要支持原生 WebSocket 的 Node.js（建议 Node 22.19+）');
  if (!fs.statSync(options.chrome).isFile()) throw new Error('Chrome 路径不是文件');
  const dir = options.directory, state = inspectCase(dir);
  if (!state.inputValid) throw new Error('输入或渲染证据缺失/过期；请新建案例');
  const html = path.join(dir, 'render.html'), plugin = path.join(dir, 'plugin.json');
  // Keep the specific mismatch diagnostic even when the inspector already blocks it.
  if (fs.existsSync(html) && fs.readFileSync(html, 'utf8') !== createRenderHtml(JSON.parse(fs.readFileSync(plugin, 'utf8')))) throw new Error('render.html 与固定机械渲染不一致');
  if (!state.renderCurrent) throw new Error('输入或渲染证据缺失/过期；请新建案例');
  const output = path.join(dir, 'actual/02-actual.png'), geometry = path.join(dir, 'actual/geometry.json');
  const receipt = path.join(dir, 'evidence/headless-capture.json');
  const checkpoint = path.join(dir, 'evidence/headless-capture-start.json');
  for (const file of [output, geometry, receipt, checkpoint]) if (fs.existsSync(file)) throw new Error(`证据已存在；不覆盖：${file}`);
  const reference = path.join(dir, 'actual/01-reference.png');
  const referenceInfo = inspectPng(reference);
  if (referenceInfo.width !== options.width * options.dpr || referenceInfo.height !== options.height * options.dpr) throw new Error('参考图与 CSS 视口 × DPR 尺寸不一致；禁止缩放配平');
  const url = pathToFileURL(html).href;
  const profile = fs.mkdtempSync(path.join(options.profileParent || os.tmpdir(), 'lanhu-headless-'));
  const args = browserArgs(profile), startedAt = new Date().toISOString(), deadline = Date.now() + options.timeout;
  const evidence = { schemaVersion: 3, mode: 'headless-local-render', status: 'blocked', startedAt,
    url, viewport: { width: options.width, height: options.height, dpr: options.dpr },
    chromeExecutable: options.chrome, arguments: args.map(a => a.startsWith('--user-data-dir=') ? '--user-data-dir=<isolated-temporary-profile>' : a),
    inputs: { pluginSha256: hash(plugin), htmlSha256: hash(html), referenceSha256: hash(reference) },
    toolSha256: hash(__filename), measureSha256: hash(path.join(__dirname, 'validation-measure.js')),
    zoomToolSha256: hash(path.join(__dirname, 'validation-zoom.js')),
    reference: referenceInfo, colorSpaceVerified: false, browserZoomVerified: false,
    limitations: ['captured 不等于验收通过；原生缩放由截图前后 CDP CSS viewport metrics 单独核验。',
      'fonts loaded 不证明实际 glyph 字体；平台字体证据见 glyphEvidence，仍不等于字形轮廓比对。',
      '色彩标记不代替双方色彩空间及纯色控制点核验。',
      'imageSources 只记录浏览器解码到的源像素尺寸，不是位图/透明度/颜色仲裁。'] };
  let child, cdp, spawnError, cleanupError;
  const checkDeadline = (lastStartupError) => {
    signal?.throwIfAborted();
    if (Date.now() > deadline) throw new Error('headless 截图等待超时'
      + (lastStartupError ? `；最后启动错误：${lastStartupError.message}` : ''), { cause: lastStartupError });
  };
  const onAbort = () => cdp?.cancel(new Error('headless 截图已中断'));
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    writeJson(checkpoint, { schemaVersion: 1, startedAt, toolSha256: evidence.toolSha256 });
    checkDeadline();
    child = spawn(options.chrome, args, { stdio: 'ignore', windowsHide: true });
    child.on('error', (error) => { spawnError = error; });
    const portFile = path.join(profile, 'DevToolsActivePort');
    const { port, endpoint } = await waitForDevToolsEndpoint(portFile, (lastError) => {
      checkDeadline(lastError);
      if (spawnError) throw spawnError;
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(`专用 Chrome 提前退出：${child.exitCode ?? child.signalCode}`);
    });
    cdp = await connect(`ws://127.0.0.1:${port}${endpoint}`, Math.min(5000, options.timeout));
    checkDeadline();
    evidence.browser = await cdp.send('Browser.getVersion');
    evidence.effectiveArguments = (await cdp.send('Browser.getBrowserCommandLine')).arguments
      .filter(a => a === '--headless=new' || a === '--force-color-profile=srgb');
    if (evidence.effectiveArguments.length !== 2) throw new Error('无法核验 headless/sRGB 实际启动参数');
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: options.width, height: options.height,
      deviceScaleFactor: options.dpr, mobile: false }, sessionId);
    const navigation = await cdp.send('Page.navigate', { url }, sessionId);
    if (navigation.errorText) throw new Error(`file 导航失败：${navigation.errorText}`);
    do {
      checkDeadline();
      evidence.readiness = await cdp.evaluate(readinessExpression, sessionId);
      if (evidence.readiness.url === url && evidence.readiness.ready) break;
      await delay(100);
    } while (true);
    assertReady(evidence.readiness, options, url);
    if (cdp.failures.length || cdp.exceptions.length) throw new Error('页面资源请求或脚本失败');
    evidence.zoomVerification = { method: 'cdp-css-viewport-v1',
      before: await cdp.send('Page.getLayoutMetrics', {}, sessionId) };
    assertZoom(evidence.zoomVerification.before, options);
    const measurement = await cdp.evaluate(`(${fs.readFileSync(path.join(__dirname, 'validation-measure.js'), 'utf8')})()`, sessionId);
    saveMeasurement(dir, measurement); // Durable checkpoint before a separate screenshot request.
    evidence.geometrySha256 = hash(geometry);
    evidence.glyphEvidence = await collectPlatformFonts(cdp, sessionId, measurement);
    evidence.imageSources = await cdp.evaluate(imageSourcesExpression, sessionId);
    checkDeadline();
    const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: options.width, height: options.height, scale: 1 } }, sessionId);
    const tagged = tagSrgb(Buffer.from(screenshot.data, 'base64'));
    fs.writeFileSync(output, tagged.bytes, { flag: 'wx' });
    evidence.colorTagging = { inserted: tagged.inserted, chunks: tagged.chunks,
      rule: 'sRGB(0)/gAMA(45455)/cHRM(sRGB) chunks written without touching IDAT' };
    evidence.actual = inspectPng(output);
    if (!evidence.actual.color.chunks.includes('sRGB')) throw new Error('输出缺少 sRGB 标记；无法核验比较空间');
    if (evidence.actual.width !== referenceInfo.width || evidence.actual.height !== referenceInfo.height) throw new Error('输出与参考尺寸不一致；保留诊断，不缩放');
    const referenceChunks = referenceInfo.color?.chunks ?? [];
    const bothSrgb = referenceChunks.includes('sRGB') && evidence.actual.color.chunks.includes('sRGB');
    evidence.comparisonSpace = { referenceChunks, actualChunks: evidence.actual.color.chunks, verified: bothSrgb,
      reason: bothSrgb ? 'both inputs tag sRGB' : 'reference/actual color tags differ; colors stay diagnostic only' };
    evidence.colorSpaceVerified = bothSrgb;
    evidence.zoomVerification.after = await cdp.send('Page.getLayoutMetrics', {}, sessionId);
    assertZoom(evidence.zoomVerification.after, options);
    evidence.browserZoomVerified = true;
    assertReady(await cdp.evaluate(readinessExpression, sessionId), options, url);
    if (cdp.failures.length || cdp.exceptions.length) throw new Error('截图期间发生资源或脚本错误');
    if (hash(plugin) !== evidence.inputs.pluginSha256 || hash(html) !== evidence.inputs.htmlSha256 || hash(reference) !== evidence.inputs.referenceSha256) throw new Error('截图期间输入发生变化');
    checkDeadline();
    evidence.actualSha256 = hash(output);
    evidence.status = 'captured';
  } catch (error) {
    evidence.error = error.message;
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (cdp) {
      evidence.resourceFailures = cdp.failures; evidence.scriptExceptions = cdp.exceptions;
      await cdp.send('Browser.close').catch(() => {});
      cdp.close();
    }
    if (child?.pid) {
      for (let i = 0; i < 20 && child.exitCode === null && child.signalCode === null; i++) await delay(50);
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
        else child.kill('SIGKILL');
      }
    }
    let cleanupAttempts = 0;
    for (let attempt = 0; attempt < 10 && !cleanupError; attempt += 1) {
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
      catch (error) {
        // Windows keeps the profile locked briefly after Chrome exits; retry a
        // bounded number of times instead of failing the capture on a transient lock.
        cleanupAttempts += 1;
        if (attempt === 9) { cleanupError = error; evidence.cleanupError = error.message; evidence.status = 'blocked'; }
        else await delay(200);
      }
    }
    if (cleanupAttempts) evidence.cleanupRetries = cleanupAttempts;
    evidence.finishedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(receipt), { recursive: true });
    writeJson(receipt, evidence);
  }
  if (cleanupError) throw new Error(`临时 profile 清理失败：${cleanupError.message}`);
  return { screenshot: output, geometry, receipt, status: evidence.status, acceptance: 'pending manual environment and visual review' };
};
if (require.main === module) {
  const controller = new AbortController();
  const interrupt = () => controller.abort(new Error('headless 截图被用户中断'));
  process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt);
  Promise.resolve().then(() => capture(parseArgs(process.argv.slice(2)), controller.signal))
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(error.message); process.exitCode = 1; })
    .finally(() => { process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt); });
}
module.exports = { parseArgs, colorMetadata, browserArgs, assertReady, capture, tagSrgb, waitForDevToolsEndpoint };
