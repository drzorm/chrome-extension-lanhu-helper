const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { serve } = require('../../scripts/validation/validate-json');

const request = (port, host) => new Promise((resolve, reject) => {
  const req = http.get({ hostname: '127.0.0.1', port, path: '/README.md', headers: { Host: host } }, (res) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => { text += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, text }));
    res.on('error', reject);
  });
  req.on('error', reject);
});

test('validation server rejects non-local Host headers before serving files', async (t) => {
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const server = serve(port);
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  // An ephemeral port can be taken between probe.close() and serve(). Without an
  // error listener that EADDRINUSE is uncaught and not structured-cloneable, so the
  // runner reports "Unable to deserialize cloned data" instead of the real port race.
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  for (const host of [`attacker.example:${port}`, `127.0.0.1.attacker.example:${port}`,
    `localhost.attacker.example:${port}`, `127.0.0.1:${port === 65535 ? 1 : port + 1}`]) {
    const result = await request(port, host);
    assert.equal(result.status, 403, host);
    assert.equal(result.text.includes('JSON 还原验证'), false);
  }
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `LOCALHOST:${port}`]) {
    const result = await request(port, host);
    assert.equal(result.status, 200, host);
    assert.match(result.text, /JSON 还原验证/);
  }
});
