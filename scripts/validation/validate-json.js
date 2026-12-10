const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { createRenderHtml } = require('./validation_page');

const root = path.resolve(__dirname, '../../validation');
const VALIDATION_RULE_VERSION = '2026-10-21.1';
const localDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const parseDesignUrl = (value) => {
  const url = new URL(value);
  if (url.hostname !== 'lanhuapp.com' || url.protocol !== 'https:') throw new Error('需要 https://lanhuapp.com 设计稿 URL');
  const params = new URLSearchParams(url.hash.split('?')[1] || url.search.slice(1));
  const imageId = params.get('image_id');
  const projectId = params.get('project_id') || params.get('pid');
  if (![imageId, projectId].every((id) => /^[a-zA-Z0-9-]+$/.test(id || ''))) throw new Error('URL 缺少合法 project_id/pid 或 image_id');
  return { url: value, projectId, imageId };
};
const initCase = (url, date = localDate()) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))
    || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error('日期必须为 YYYY-MM-DD');
  const design = parseDesignUrl(url);
  const parent = path.join(root, date);
  fs.mkdirSync(parent, { recursive: true });
  let dir = path.join(parent, design.imageId);
  for (let suffix = 2; fs.existsSync(dir); suffix++) dir = path.join(parent, `${design.imageId}-${suffix}`);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify({
    ...design, createdAt: new Date().toISOString(), status: 'pending',
    referenceKind: null, viewport: null, deviceScaleFactor: null, crop: null,
    imageScale: null, imageFormat: null, browser: null, fonts: [], commit: null,
    validationRuleVersion: VALIDATION_RULE_VERSION,
    review: { referenceViewed: null, actualViewed: null, regions: [],
      environmentVerified: null, hardGatesVerified: null, issuesReviewed: null }
  }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'report.md'), `# JSON 还原验证\n\n- 设计稿：${url}\n- 状态：待验证（pending）\n- 规则版本：${VALIDATION_RULE_VERSION}（仓库默认；本轮显式覆盖须另记适用范围）\n- 基准：待取得设计原图，不得用官方 DDS 截图冒充原图\n\n## 环境与输入\n\n记录版本、JSON 来源、图片参数、画布尺寸、裁切区域、DPR、字体和资源加载状态。\n\n## 对比结果\n\n尚未生成实际截图与指标，不能判断通过。\n\n## 差异与结论\n\n逐项记录位置、现象、证据和归因（插件 / 渲染器 / 字体 / 资源 / 基准），未知原因标为待排查。\n\n${fs.readFileSync(path.join(root, 'review-template.md'), 'utf8')}`);
  fs.writeFileSync(path.join(dir, 'issues.md'), '# 验证 issues\n\n状态：待评估（尚未完成对比，不代表没有问题）。\n\n对比后按 validation/issue-template.md 逐项记录缺陷与优化建议，并在 report.md 中引用。只读验证不自动修复；loop-validate-lanhu-json 按循环流程处理。不对外发布。\n');
  return dir;
};
const assertNodes = (data) => {
  const roots = Array.isArray(data) ? data : [data];
  if (!roots.length) throw new Error('JSON 节点树为空');
  const visit = (node, root = false) => {
    if (!node || !(['block', 'text', 'image'].includes(node.type) || (root && node.type === 'page'))) {
      throw new Error('不支持的节点类型：仅接受插件 block/text/image 节点及 page 根节点；不接受原始 schema');
    }
    if (node.style != null && (typeof node.style !== 'object' || Array.isArray(node.style))) throw new Error('style 必须是对象');
    if (node.children != null && !Array.isArray(node.children)) throw new Error('children 必须是数组');
    for (const child of node.children || []) visit(child);
  };
  roots.forEach((node) => visit(node, true));
};
const renderCase = (directory) => {
  const dir = path.resolve(directory);
  const htmlPath = path.join(dir, 'render.html');
  const infoPath = path.join(dir, 'evidence', 'render-info.json');
  if (fs.existsSync(htmlPath) || fs.existsSync(infoPath)) throw new Error('渲染证据已存在；不覆盖，请新建案例');
  const input = fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8');
  const data = JSON.parse(input);
  assertNodes(data);
  const html = createRenderHtml(data);
  const info = {
    generatedAt: new Date().toISOString(), inputSha256: crypto.createHash('sha256').update(input).digest('hex'),
    rendererSha256: crypto.createHash('sha256').update(fs.readFileSync(require.resolve('./validation_page'))).digest('hex'),
    toolsSha256: Object.fromEntries(['validation-pixels.js', 'validation-measure.js', 'validation-compare.js'].map((file) =>
      [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, file))).digest('hex')]))
  };
  fs.mkdirSync(path.dirname(infoPath), { recursive: true });
  fs.writeFileSync(htmlPath, html, { flag: 'wx' });
  fs.writeFileSync(infoPath, JSON.stringify(info, null, 2) + '\n', { flag: 'wx' });
  return htmlPath;
};
const serve = (port = 4173) => {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须为 1–65535');
  const mime = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
  const server = http.createServer((req, res) => {
    try {
      const host = req.headers.host?.toLowerCase();
      const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`,
        ...(port === 80 ? ['127.0.0.1', 'localhost'] : [])];
      if (!allowedHosts.includes(host)) { res.writeHead(403).end('Forbidden host'); return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      const relative = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '');
      const file = fs.realpathSync(path.resolve(root, relative || 'README.md'));
      if (!file.startsWith(fs.realpathSync(root) + path.sep) || !fs.statSync(file).isFile()) { res.writeHead(403).end(); return; }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(file).pipe(res);
    } catch { res.writeHead(404).end('Not found'); }
  });
  server.listen(port, '127.0.0.1', () => console.log(`验证目录：http://127.0.0.1:${port}（Ctrl+C 停止）`));
  return server;
};

if (require.main === module) {
  try {
    const [command, arg, date] = process.argv.slice(2);
    if (command === 'init' && arg) console.log(initCase(arg, date));
    else if (command === 'render' && arg) console.log(renderCase(arg));
    else if (command === 'serve') serve(arg === undefined ? 4173 : Number(arg));
    else throw new Error('用法：node scripts/validation/validate-json.js init <URL> [YYYY-MM-DD] | render <验证子目录> | serve [端口]');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { VALIDATION_RULE_VERSION, parseDesignUrl, initCase, assertNodes, renderCase, serve };
