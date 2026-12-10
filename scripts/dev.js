// Dev-only loop: rebuild the dev bundle, then reload the unpacked extension and
// every open Lanhu tab. Chrome 136+ only exposes --remote-debugging-port on a
// non-default profile, and branded Chrome no longer manages --load-extension
// extensions (the code still loads, but chrome://extensions cannot reload it),
// so this runs its own profile and loads through CDP Extensions.loadUnpacked.
// Nothing here ships in the extension; the profile lives outside the repository.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist', 'chrome-extension-lanhu-helper-dev');
const port = Number(process.env.LANHU_DEV_PORT || 9333);
const profile = process.env.LANHU_DEV_PROFILE || path.join(dataDirectory(), 'lanhu-helper-dev-profile');
const debounceMs = 300;

const chromePath = () => process.env.LANHU_DEV_CHROME || findChrome();

function dataDirectory() {
  if (process.platform === 'win32') return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support');
  return process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
}

function findChrome() {
  const candidates = process.platform === 'win32'
    ? [path.join(process.env['PROGRAMFILES'] || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
       path.join(process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
       path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe')]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  const found = candidates.find((file) => file && fs.existsSync(file));
  if (!found) throw new Error('未找到 Chrome；请设置 LANHU_DEV_CHROME=<chrome 可执行文件>');
  return found;
}

const sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const build = () => {
  const result = spawnSync(process.execPath, [path.join('scripts', 'build.js'), '--dev'], {
    cwd: root, encoding: 'utf8'
  });
  if (result.status !== 0) throw new Error(`构建失败\n${result.stdout || ''}${result.stderr || ''}`);
};

// The port may be busy with an unrelated service: report that instead of waiting
// for a browser that will never answer, and never attach to a non-Chrome endpoint.
const readBrowserInfo = async (targetPort) => {
  try {
    const signal = AbortSignal.timeout(1000);
    const response = await fetch(`http://127.0.0.1:${targetPort}/json/version`, { signal });
    if (!response.ok) return null;
    const info = await response.json().catch(() => {
      signal.throwIfAborted();
      return null;
    });
    return typeof info?.webSocketDebuggerUrl === 'string' ? info : 'invalid';
  } catch {
    return null;
  }
};

const browserEndpoint = async (attempts, targetPort = port) => {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const info = await readBrowserInfo(targetPort);
    if (info === 'invalid') throw new Error(`端口 ${targetPort} 已被其它服务占用（不是 Chrome 调试端点）`);
    if (info) return info;
    if (attempt + 1 < attempts) await sleep(250);
  }
  return null;
};

const launch = () => {
  fs.mkdirSync(profile, { recursive: true });
  const child = spawn(chromePath(), [
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ], { stdio: 'ignore', detached: true });
  child.unref();
};

const connect = (url, timeoutMs = 5000) => new Promise((resolve, reject) => {
  const socket = new WebSocket(url);
  const pending = new Map();
  const closeHandlers = [];
  let nextId = 0, closed = false, connectionTimer;
  const fail = (error) => {
    if (closed) return;
    closed = true;
    clearTimeout(connectionTimer);
    reject(error);
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };
  connectionTimer = setTimeout(() => {
    fail(new Error(`CDP 连接超时: ${url}`));
    socket.close();
  }, timeoutMs);
  socket.addEventListener('message', (event) => {
    let message;
    try { message = JSON.parse(event.data); }
    catch {
      fail(new Error('CDP 返回无效 JSON'));
      socket.close();
      return;
    }
    const entry = pending.get(message?.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
    else entry.resolve(message.result);
  });
  socket.addEventListener('close', () => {
    fail(new Error('CDP 连接已关闭'));
    for (const handler of closeHandlers.splice(0)) handler();
  });
  socket.addEventListener('error', () => {
    if (closed) return;
    fail(new Error(`无法连接 CDP: ${url}`));
    socket.close();
  }, { once: true });
  socket.addEventListener('open', () => {
    if (closed) return;
    clearTimeout(connectionTimer);
    resolve({
      send(method, params = {}, sessionId) {
        if (closed) return Promise.reject(new Error('CDP 连接已关闭'));
        const id = ++nextId;
        return new Promise((resolveSend, rejectSend) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            rejectSend(new Error(`CDP 超时：${method}`));
          }, timeoutMs);
          pending.set(id, { resolve: resolveSend, reject: rejectSend, method, timer });
          try {
            socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
          } catch (error) {
            clearTimeout(timer);
            pending.delete(id);
            rejectSend(error);
          }
        });
      },
      onClose(handler) {
        if (closed) handler();
        else closeHandlers.push(handler);
      },
      close() {
        if (closed) return;
        fail(new Error('CDP 连接已关闭'));
        socket.close();
      }
    });
  }, { once: true });
});

const loadExtension = async (cdp) => (await cdp.send('Extensions.loadUnpacked', { path: dist })).id;

const isLanhuPage = (url) => {
  try {
    const { hostname } = new URL(url);
    return hostname === 'lanhuapp.com' || hostname.endsWith('.lanhuapp.com');
  } catch {
    return false;
  }
};

const reloadLanhuTabs = async (cdp) => {
  const { targetInfos } = await cdp.send('Target.getTargets');
  const pages = targetInfos.filter((target) => target.type === 'page' && isLanhuPage(target.url));
  const failed = [];
  for (const page of pages) {
    try {
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
      try {
        await cdp.send('Page.reload', { ignoreCache: true }, sessionId);
      } finally {
        await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
      }
    } catch (error) {
      failed.push(`${page.url}: ${error.message}`);
    }
  }
  return { reloaded: pages.length - failed.length, failed };
};

const reportTabFailures = (failed) => {
  for (const failure of failed) console.warn(`[dev] 未能刷新标签页（${failure}）`);
};

const main = async () => {
  console.log(`[dev] 构建开发包 -> ${path.relative(root, dist)}`);
  build();
  let info = await browserEndpoint(1);
  if (info) {
    console.log(`[dev] 复用调试端口 ${port} 上的 ${info.Browser ?? 'Chrome'}`);
  } else {
    console.log(`[dev] 启动专用 Chrome（profile: ${profile}）`);
    launch();
    info = await browserEndpoint(60);
  }
  if (!info) {
    throw new Error(`调试端口 ${port} 无响应：确认没有其它使用该 profile 的 Chrome 在运行，`
      + '或用 LANHU_DEV_PORT / LANHU_DEV_PROFILE 指定。');
  }
  if (info.Browser && !/^(?:Headless)?Chrome(?:ium)?\//.test(info.Browser)) {
    throw new Error(`端口 ${port} 上是 ${info.Browser}，不是 Chrome；请用 LANHU_DEV_PORT 换一个端口。`);
  }
  const cdp = await connect(info.webSocketDebuggerUrl);
  console.log(`[dev] 扩展已加载：${await loadExtension(cdp)}`);
  const opened = await reloadLanhuTabs(cdp);
  reportTabFailures(opened.failed);
  console.log('[dev] 首次使用请在该 Chrome 中登录蓝湖并打开设计详情页；'
    + `修改 src/ 后自动重建并重载（已刷新 ${opened.reloaded} 个蓝湖标签页）`);

  let timer = null;
  let watchers = [];
  let stopping = false;
  const shutdown = (code = 0) => {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
    cdp.close();
    console.log('[dev] 已停止；专用 Chrome 保持运行，重新运行 pnpm dev 会复用同一端口');
    process.exit(code);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        build();
        const id = await loadExtension(cdp);
        const tabs = await reloadLanhuTabs(cdp);
        reportTabFailures(tabs.failed);
        console.log(`[dev] ${new Date().toLocaleTimeString()} 已重载 ${id}（刷新 ${tabs.reloaded} 个标签页）`);
      } catch (error) {
        console.error(`[dev] 重载失败：${error.message}`);
      }
    }, debounceMs);
  };
  watchers = [
    fs.watch(path.join(root, 'src'), { recursive: true }, schedule),
    fs.watch(path.join(root, 'manifest.json'), schedule)
  ];
  for (const watcher of watchers) {
    watcher.on('error', (error) => {
      console.error(`[dev] 监听失败：${error.message}`);
      shutdown(1);
    });
  }
  cdp.onClose(() => {
    if (stopping) return;
    console.error('[dev] 调试连接已关闭（Chrome 已退出？）');
    shutdown(1);
  });
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
};

if (require.main === module) {
  main().catch((error) => {
    console.error(`[dev] ${error.message}`);
    process.exit(1);
  });
}

module.exports = { browserEndpoint, connect, isLanhuPage, reloadLanhuTabs };