// Fixed acquisition CLI. Browser navigation and real copy clicks remain in authorized MCP.
// No CDP fallback, schema parsing, renderer changes, or clipboard hooks.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { parseDesignUrl } = require('./validate-json');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeNew = (file, data) => fs.writeFileSync(file, data, { flag: 'wx' });
const sleepSync = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const writeJson = (file, data) => writeNew(file, JSON.stringify(data, null, 2) + '\n');
const toolHashes = () => Object.fromEntries(['validation-acquire.js', 'validation-acquire-page.js'].map((f) =>
  [f, sha256(fs.readFileSync(path.join(__dirname, f)))]));
const log = (dir, stage, status, details = {}) => {
  fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
  fs.appendFileSync(path.join(dir, 'evidence', 'acquisition-log.jsonl'),
    JSON.stringify({ at: new Date().toISOString(), stage, status, ...details }) + '\n');
};

function clipboard(script) {
  if (process.platform !== 'win32') throw new Error('系统剪贴板采集需要 Windows / PowerShell 7；其他环境请用户导出原文');
  return execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference='Stop'; " + script], { encoding: 'utf8', timeout: 10000, maxBuffer: 32 * 1024 * 1024 }).trim();
}
function readClipboard() {
  // Base64 avoids console encoding/newline conversion. Only trim the transport, never the original text.
  const encoded = clipboard("$t=Get-Clipboard -Raw; if($null -eq $t){$t=''}; [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($t))");
  return Buffer.from(encoded, 'base64').toString('utf8');
}
function safeReference(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.lanhuapp.com') || url.username || url.password
    || url.search || url.hash || url.port) throw new Error('原图地址必须为无鉴权参数的 HTTPS 蓝湖资源 URL；其他来源需人工授权采集');
  return url.href;
}
function verifySnapshots(caseData, detail, dds) {
  const target = parseDesignUrl(caseData.url);
  for (const snapshot of [detail, dds]) {
    const at = Date.parse(snapshot.capturedAt);
    if (!Number.isFinite(at) || Date.now() - at > 120000 || at > Date.now() + 5000) throw new Error('页面摘要已过期；重新执行固定页面检查');
  }
  if (detail.schemaVersion !== 1 || dds.schemaVersion !== 1 || detail.host !== 'lanhuapp.com'
    || detail.imageId !== target.imageId || detail.projectId !== target.projectId) throw new Error('详情页身份与用户目标不一致');
  if (dds.host !== 'dds.lanhuapp.com' || !dds.versionId || !detail.frameVersions?.includes(dds.versionId)) {
    throw new Error('DDS version 必须与当前目标详情页实际 iframe 对应，不接受仅凭尺寸匹配');
  }
  const p = dds.panel;
  if (!dds.domReady || !p || p.hidden || !p.treeItems || p.loading || p.empty || p.error
    || !p.copyButtonVisible || !Number.isFinite(p.rootWidth) || !Number.isFinite(p.rootHeight)
    || p.rootWidth <= 0 || p.rootHeight <= 0 || dds.images?.pending !== 0) throw new Error('DDS DOM 尚未就绪');
  if (![1, 2, 3].includes(Number(p.scale)) || !['png', 'jpg', 'webp', 'svg'].includes(p.format)) throw new Error('图片参数无效');
  const ref = detail.reference;
  if (!ref?.complete || ![ref.width, ref.height].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error('设计原图尚未加载或尺寸无效');
  }
  safeReference(ref.url);
  const scaleX = ref.width / p.rootWidth, scaleY = ref.height / p.rootHeight;
  if (![scaleX, scaleY].every((value) => Number.isFinite(value) && value > 0)
    || Math.abs(scaleX - scaleY) > 0.001) throw new Error('原图宽高倍率无效或不一致，禁止四舍五入或缩放对齐');
  return { target, referenceScale: scaleX };
}
function validateCopiedText(text, expected) {
  const data = JSON.parse(text);
  let nodes = 0;
  const types = new Set();
  const visit = (node, root = false) => {
    // Real page roots are supported by both acquisition and the fixed renderer.
    if (!node || typeof node !== 'object' || !['block', 'text', 'image', ...(root ? ['page'] : [])].includes(node.type)) {
      throw new Error('剪贴板不是插件节点树（不接受原始 schema / 目标清单）');
    }
    if (!node.style || typeof node.style !== 'object' || Array.isArray(node.style)) throw new Error('节点 style 无效');
    if (node.children != null && !Array.isArray(node.children)) throw new Error('children 无效');
    nodes++; types.add(node.type);
    for (const child of node.children || []) visit(child);
  };
  visit(data, true);
  for (const [key, value] of [['width', expected.rootWidth], ['height', expected.rootHeight]]) {
    const actual = data.style[key];
    if (typeof actual !== 'number' || !Number.isFinite(actual) || Math.abs(actual - value) > 0.5) {
      throw new Error('复制根尺寸与 DDS 不符；禁止接受上一设计 JSON');
    }
  }
  return { nodes, types: [...types], rootType: data.type };
}
function prepare(dir, detail, dds, useSentinel = false, io = { readClipboard, clipboard }) {
  const result = verifySnapshots(readJson(path.join(dir, 'case.json')), detail, dds);
  for (const file of ['plugin.json', 'evidence/acquisition-receipt.json']) {
    if (fs.existsSync(path.join(dir, file))) throw new Error(`${file} 已存在，拒绝覆盖；复测必须 init 新案例`);
  }
  const evidence = path.join(dir, 'evidence');
  fs.mkdirSync(evidence, { recursive: true });
  const attempts = fs.readdirSync(evidence).filter((f) => /^acquisition-[0-9a-f-]+\.json$/.test(f));
  if (attempts.length >= 2) throw new Error('已达两次采集准备上限；停止并记录 blocked，请用户配合');
  const id = crypto.randomUUID();
  if (useSentinel) {
    // The Windows clipboard can be transiently locked by another owner; retry the
    // set/read pair a bounded number of times before declaring the case blocked.
    const sentinel = `LANHU-VALIDATION-${id}`;
    let matched = false;
    for (let attempt = 0; attempt < 5 && !matched; attempt += 1) {
      if (attempt) sleepSync(150);
      try { io.clipboard(`Set-Clipboard -Value '${sentinel}'`); } catch { /* retried below */ }
      matched = io.readClipboard() === sentinel;
    }
    if (!matched) throw new Error('剪贴板哨兵写入失败（已重试5次）');
  }
  const before = io.readClipboard();
  const attempt = {
    schemaVersion: 1, id, preparedAt: new Date().toISOString(), toolsSha256: toolHashes(),
    ...result, detail, dds, clipboardBeforeSha256: sha256(before), sentinel: useSentinel
  };
  const file = path.join(evidence, `acquisition-${id}.json`);
  writeJson(file, attempt);
  log(dir, 'prepare', 'ready-for-real-click', { attempt: path.basename(file), versionId: dds.versionId });
  return file;
}
async function capture(file, io = { readClipboard }, timeoutMs = 10000) {
  const dir = path.dirname(path.dirname(file)), attempt = readJson(file), started = Date.now();
  for (const output of ['plugin.json', 'evidence/acquisition-receipt.json']) {
    if (fs.existsSync(path.join(dir, output))) throw new Error(`${output} 已存在，拒绝覆盖`);
  }
  if (Date.now() - Date.parse(attempt.preparedAt) > 120000 || !Number.isFinite(Date.parse(attempt.preparedAt))) {
    throw new Error('采集准备已过期（2分钟）；重新检查身份并 prepare');
  }
  if (JSON.stringify(attempt.toolsSha256) !== JSON.stringify(toolHashes())) throw new Error('采集工具已变化；禁止同轮混用版本');
  let reason = '剪贴板未变化（可能与复制前内容相同，无法确认本次复制是否发生；请授权哨兵或手动导出）';
  while (Date.now() - started <= timeoutMs) {
    const text = io.readClipboard();
    if (sha256(text) !== attempt.clipboardBeforeSha256) {
      try {
        const summary = validateCopiedText(text, attempt.dds.panel);
        const receipt = { attempt: path.basename(file), capturedAt: new Date().toISOString(), waitedMs: Date.now() - started,
          sha256: sha256(text), bytes: Buffer.byteLength(text, 'utf8'), characters: text.length, ...summary,
          source: 'real-plugin-copy/system-clipboard', identity: { imageId: attempt.target.imageId, versionId: attempt.dds.versionId },
          limitations: ['需由调用方确认真实 MCP 点击；工具不伪造点击证明', 'DOM 稳定不证明 imageData 完整；需记录警示及人工核验结果'] };
        writeNew(path.join(dir, 'plugin.json'), text);
        writeJson(path.join(dir, 'evidence', 'acquisition-receipt.json'), receipt);
        log(dir, 'capture', 'collected-not-validated', receipt);
        return receipt;
      } catch (error) {
        // Never overwrite or recopy after a write failure.
        if (fs.existsSync(path.join(dir, 'plugin.json'))) throw error;
        reason = error.message;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  log(dir, 'capture', 'blocked', { attempt: path.basename(file), waitedMs: Date.now() - started, reason });
  throw new Error(`采集失败：${reason}；最多重新准备/点击一次，仍失败请求用户配合`);
}
async function downloadReference(file, fetchImpl = fetch) {
  const dir = path.dirname(path.dirname(file)), attempt = readJson(file), out = path.join(dir, 'actual', '01-reference.png');
  for (const output of [out, path.join(dir, 'evidence', 'reference-source.json')]) {
    if (fs.existsSync(output)) throw new Error(`${path.relative(dir, output)} 已存在，拒绝覆盖`);
  }
  const url = safeReference(attempt.detail.reference.url);
  const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`原图下载 HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('原始资源不是 PNG；禁止改后缀或自动转换，请人工取得 PNG 导出');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  writeNew(out, bytes);
  const receipt = { sourceUrl: url, downloadedAt: new Date().toISOString(), sha256: sha256(bytes), bytes: bytes.length,
    referenceKind: 'design-export', referenceScale: attempt.referenceScale,
    note: '尺寸须另运行固定 validation-pixels.js -Mode info 核验；不使用 API 尺寸推算' };
  writeJson(path.join(dir, 'evidence', 'reference-source.json'), receipt);
  log(dir, 'reference', 'downloaded', receipt);
  return receipt;
}
if (require.main === module) (async () => {
  const [command, file, detail, dds, flag] = process.argv.slice(2);
  if (command === 'prepare' && file && detail && dds && (!flag || flag === '--allow-clipboard-overwrite')) {
    console.log(prepare(path.resolve(file), readJson(detail), readJson(dds), flag === '--allow-clipboard-overwrite'));
  } else if (command === 'capture' && file) console.log(JSON.stringify(await capture(path.resolve(file)), null, 2));
  else if (command === 'reference' && file) console.log(JSON.stringify(await downloadReference(path.resolve(file)), null, 2));
  else throw new Error('用法：prepare <案例目录> <detail.json> <dds.json> [--allow-clipboard-overwrite] | capture <acquisition文件> | reference <acquisition文件>');
})().catch((error) => {
  const [stage, file] = process.argv.slice(2);
  if (file && ['prepare', 'capture', 'reference'].includes(stage)) {
    const dir = stage === 'prepare' ? path.resolve(file) : path.dirname(path.dirname(path.resolve(file)));
    if (fs.existsSync(path.join(dir, 'case.json'))) {
      log(dir, stage, 'blocked', { reason: error.message });
    }
  }
  console.error(error.message); process.exitCode = 1;
});
module.exports = { sha256, verifySnapshots, validateCopiedText, prepare, capture, downloadReference, safeReference };
