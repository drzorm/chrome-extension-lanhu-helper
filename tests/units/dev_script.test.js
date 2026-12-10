const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { browserEndpoint, connect, isLanhuPage, reloadLanhuTabs } = require('../../scripts/dev.js');

test('dev loop reloads only Lanhu pages and isolates per-tab failures', async () => {
  const calls = [];
  const cdp = {
    async send(method, params = {}, sessionId) {
      calls.push({ method, params, sessionId });
      if (method === 'Target.getTargets') {
        return { targetInfos: [
          { type: 'page', url: 'https://lanhuapp.com/web/#/item/project/detail', targetId: 'stale' },
          { type: 'page', url: 'https://dds.lanhuapp.com/design?x=1', targetId: 'live' },
          { type: 'page', url: 'https://example.test/', targetId: 'elsewhere' },
          { type: 'service_worker', url: 'https://lanhuapp.com/background.js', targetId: 'worker' }
        ] };
      }
      if (method === 'Target.attachToTarget') {
        if (params.targetId === 'stale') throw new Error('No target with given id');
        return { sessionId: `session-${params.targetId}` };
      }
      if (method === 'Page.reload' || method === 'Target.detachFromTarget') return {};
      throw new Error(`unexpected ${method}`);
    }
  };

  assert.deepStrictEqual(await reloadLanhuTabs(cdp), {
    reloaded: 1,
    failed: ['https://lanhuapp.com/web/#/item/project/detail: No target with given id']
  });
  const attached = calls.filter((call) => call.method === 'Target.attachToTarget').map((call) => call.params.targetId);
  assert.deepStrictEqual(attached, ['stale', 'live']);
  const reloaded = calls.filter((call) => call.method === 'Page.reload').map((call) => call.sessionId);
  assert.deepStrictEqual(reloaded, ['session-live']);
  // detachFromTarget is a browser-level command: the session id travels as a parameter.
  const detached = calls.filter((call) => call.method === 'Target.detachFromTarget').map((call) => call.params.sessionId);
  assert.deepStrictEqual(detached, ['session-live']);
});

test('dev loop matches Lanhu hosts exactly, not lookalike domains', () => {
  for (const url of ['https://lanhuapp.com/', 'https://dds.lanhuapp.com/x', 'https://LANHUAPP.COM/a']) {
    assert.equal(isLanhuPage(url), true, url);
  }
  for (const url of ['https://lanhuapp.com.evil.test/', 'https://notlanhuapp.com/', 'chrome://extensions/',
    'https://dds.lanhuapp.com.evil.test/', '']) {
    assert.equal(isLanhuPage(url), false, url);
  }
});

test('dev CDP client closes its socket and rejects pending commands on shutdown', async (t) => {
  let socket;
  class FakeWebSocket extends EventTarget {
    constructor() {
      super();
      socket = this;
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    send() {}
    close() {
      this.closed = true;
      this.dispatchEvent(new Event('close'));
    }
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
  Object.defineProperty(globalThis, 'WebSocket', { ...descriptor, value: FakeWebSocket });
  t.after(() => Object.defineProperty(globalThis, 'WebSocket', descriptor));
  const cdp = await connect('ws://127.0.0.1/devtools/browser/fake');
  let closed = 0;
  cdp.onClose(() => { closed += 1; });
  const pending = assert.rejects(cdp.send('Target.getTargets'), /CDP 连接已关闭/);
  cdp.close();
  await pending;
  assert.equal(socket.closed, true);
  assert.equal(closed, 1);
});

const mockSocket = (t, autoOpen = true) => {
  let socket;
  class FakeWebSocket extends EventTarget {
    constructor() {
      super();
      socket = this;
      if (autoOpen) queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    send(text) { this.lastCommand = JSON.parse(text); }
    close() {
      this.closed = true;
      this.dispatchEvent(new Event('close'));
    }
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
  Object.defineProperty(globalThis, 'WebSocket', { ...descriptor, value: FakeWebSocket });
  t.after(() => {
    socket?.close();
    Object.defineProperty(globalThis, 'WebSocket', descriptor);
  });
  return () => socket;
};
const within = async (promise) => {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('test wait expired')), 250);
    })]);
  } finally { clearTimeout(timer); }
};

test('dev CDP handshake has a bounded timeout and closes the stalled socket', async (t) => {
  const socket = mockSocket(t, false);
  await assert.rejects(within(connect('ws://synthetic', 20)), /连接超时/);
  assert.equal(socket().closed, true);
});

test('dev CDP handshake rejects if the socket closes before opening', async (t) => {
  const socket = mockSocket(t, false);
  const connection = connect('ws://synthetic', 20);
  socket().close();
  await assert.rejects(within(connection), /CDP 连接已关闭/);
});

test('dev CDP command timeout does not prevent a later command from succeeding', async (t) => {
  const socket = mockSocket(t);
  const cdp = await connect('ws://synthetic', 20);
  await assert.rejects(within(cdp.send('Target.getTargets')), /CDP 超时：Target.getTargets/);
  const next = cdp.send('Browser.getVersion');
  socket().dispatchEvent(new MessageEvent('message', {
    data: JSON.stringify({ id: socket().lastCommand.id, result: { product: 'synthetic' } })
  }));
  assert.deepEqual(await next, { product: 'synthetic' });
});

test('dev CDP errors after opening reject pending commands and close the socket', async (t) => {
  const socket = mockSocket(t);
  const cdp = await connect('ws://synthetic', 20);
  const pending = within(cdp.send('Target.getTargets'));
  socket().dispatchEvent(new Event('error'));
  await assert.rejects(pending, /无法连接 CDP/);
  assert.equal(socket().closed, true);
  await assert.rejects(cdp.send('Browser.getVersion'), /CDP 连接已关闭/);
});

test('dev CDP malformed messages reject pending work instead of throwing from the event handler', async (t) => {
  const socket = mockSocket(t);
  const cdp = await connect('ws://synthetic', 20);
  const pending = cdp.send('Target.getTargets');
  socket().dispatchEvent(new MessageEvent('message', { data: 'not JSON' }));
  await assert.rejects(pending, /无效 JSON/);
  assert.equal(socket().closed, true);
});

test('dev CDP synchronous send failure preserves the original error and permits later sends', async (t) => {
  const socket = mockSocket(t);
  const cdp = await connect('ws://synthetic', 20);
  const send = socket().send;
  const failure = new Error('synthetic send failure');
  socket().send = () => { throw failure; };
  await assert.rejects(cdp.send('Target.getTargets'), (error) => error === failure);
  socket().send = send;
  const next = cdp.send('Browser.getVersion');
  socket().dispatchEvent(new MessageEvent('message', {
    data: JSON.stringify({ id: socket().lastCommand.id, result: {} })
  }));
  assert.deepEqual(await next, {});
});

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

for (const sendHeaders of [false, true]) {
  test(`dev endpoint probe times out when ${sendHeaders ? 'the response body' : 'the server'} stalls`, { timeout: 5000 }, async () => {
    const stalled = http.createServer((request, response) => {
      if (sendHeaders) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.flushHeaders();
        response.write('{');
      }
    });
    await listen(stalled);
    try {
      assert.equal(await browserEndpoint(1, stalled.address().port), null);
    } finally {
      stalled.closeAllConnections();
      await new Promise((resolve) => stalled.close(resolve));
    }
  });
}

test('dev endpoint probe distinguishes Chrome, occupied ports and dead ports', async () => {
  const chrome = http.createServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ Browser: 'Chrome/158.0.0.0', webSocketDebuggerUrl: 'ws://127.0.0.1/devtools/browser/fake' }));
  });
  await listen(chrome);
  try {
    const info = await browserEndpoint(1, chrome.address().port);
    assert.equal(info.webSocketDebuggerUrl, 'ws://127.0.0.1/devtools/browser/fake');
    assert.match(info.Browser, /^Chrome\//);
  } finally {
    chrome.close();
  }

  const occupied = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<html>not a devtools endpoint</html>');
  });
  await listen(occupied);
  try {
    await assert.rejects(browserEndpoint(1, occupied.address().port), /已被其它服务占用/);
  } finally {
    occupied.close();
  }

  const dead = http.createServer();
  await listen(dead);
  const deadPort = dead.address().port;
  await new Promise((resolve) => dead.close(resolve));
  assert.equal(await browserEndpoint(1, deadPort), null);
});