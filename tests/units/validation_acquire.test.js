const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { prepare, capture, downloadReference, verifySnapshots, validateCopiedText, safeReference, sha256 } = require('../../scripts/validation/validation-acquire');
const target = require('../../validation/targets.example.json')[0];
const imageId = '00000000-0000-0000-0000-000000000003';
const projectId = '00000000-0000-0000-0000-000000000002';
const snapshots = () => ({
  detail: { schemaVersion: 1, capturedAt: new Date().toISOString(), host: 'lanhuapp.com', imageId, projectId,
    frameVersions: ['version-1'], reference: { complete: true, width: 200, height: 400, url: 'https://assets.lanhuapp.com/design' } },
  dds: { schemaVersion: 1, capturedAt: new Date().toISOString(), host: 'dds.lanhuapp.com', versionId: 'version-1', domReady: true,
    images: { pending: 0 }, panel: { treeItems: 3, rootWidth: 100, rootHeight: 200, copyButtonVisible: true, scale: '1', format: 'png' } }
});
const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-acquire-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify({ url: target.url, status: 'pending' }));
  return dir;
};
const copied = ' {"type":"page","style":{"width":100,"height":200,"fontSize":0,"display":"flex"},"children":[{"type":"text","style":{"display":"inline"},"text":"汉字"}]}\r\n ';

test('acquisition checks target identity and actual iframe version, not just dimensions', () => {
  const { detail, dds } = snapshots();
  assert.equal(verifySnapshots({ url: target.url }, detail, dds).referenceScale, 2);
  assert.throws(() => verifySnapshots({ url: target.url }, { ...detail, imageId: 'old' }, dds), /身份/);
  assert.throws(() => verifySnapshots({ url: target.url }, detail, { ...dds, versionId: 'old' }), /version/);
  assert.throws(() => verifySnapshots({ url: target.url }, detail, { ...dds, domReady: false }), /就绪/);
  assert.throws(() => verifySnapshots({ url: target.url }, { ...detail, capturedAt: '2000-01-01' }, dds), /过期/);
  assert.throws(() => verifySnapshots({ url: target.url }, { ...detail, reference: { ...detail.reference, height: 401 } }, dds), /倍率/);
});
test('acquisition rejects non-finite or non-numeric reference dimensions before preparing evidence', () => {
  const { detail, dds } = snapshots();
  for (const value of [Infinity, NaN, '200', null, 0, -1]) {
    for (const key of ['width', 'height']) {
      const reference = { ...detail.reference, [key]: value };
      assert.throws(() => verifySnapshots({ url: target.url }, { ...detail, reference }, dds), /原图/);
    }
  }
  assert.throws(() => verifySnapshots({ url: target.url }, {
    ...detail, reference: { ...detail.reference, width: Infinity, height: Infinity }
  }, dds), /原图/);
  for (const [referenceSize, rootSize] of [[Number.MAX_VALUE, Number.MIN_VALUE], [Number.MIN_VALUE, Number.MAX_VALUE]]) {
    assert.throws(() => verifySnapshots({ url: target.url }, {
      ...detail, reference: { ...detail.reference, width: referenceSize, height: referenceSize }
    }, { ...dds, panel: { ...dds.panel, rootWidth: rootSize, rootHeight: rootSize } }), /倍率/);
  }
});

test('prepare preserves a partial acquisition receipt without touching the clipboard', (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  const evidence = path.join(dir, 'evidence');
  fs.mkdirSync(evidence);
  const receipt = path.join(evidence, 'acquisition-receipt.json');
  fs.writeFileSync(receipt, 'existing receipt');
  let clipboardCalls = 0;
  assert.throws(() => prepare(dir, detail, dds, true, {
    readClipboard: () => { clipboardCalls++; return 'before'; },
    clipboard: () => { clipboardCalls++; }
  }), /拒绝覆盖/);
  assert.equal(clipboardCalls, 0);
  assert.deepEqual(fs.readdirSync(evidence), ['acquisition-receipt.json']);
  assert.equal(fs.readFileSync(receipt, 'utf8'), 'existing receipt');
});

test('capture refuses a partial acquisition receipt before reading or writing input', async (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  const attempt = prepare(dir, detail, dds, false, { readClipboard: () => 'before' });
  const receipt = path.join(dir, 'evidence', 'acquisition-receipt.json');
  fs.writeFileSync(receipt, 'existing receipt');
  let reads = 0;
  await assert.rejects(() => capture(attempt, {
    readClipboard: () => { reads++; return copied; }
  }), /拒绝覆盖/);
  assert.equal(reads, 0);
  assert.equal(fs.existsSync(path.join(dir, 'plugin.json')), false);
  assert.equal(fs.readFileSync(receipt, 'utf8'), 'existing receipt');
});

test('reference download refuses a partial source receipt before fetching or writing an image', async (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  const attempt = prepare(dir, detail, dds, false, { readClipboard: () => 'before' });
  const receipt = path.join(dir, 'evidence', 'reference-source.json');
  fs.writeFileSync(receipt, 'existing reference source');
  let requests = 0;
  await assert.rejects(() => downloadReference(attempt, async () => {
    requests++;
    return { ok: true, arrayBuffer: async () => Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) };
  }), /拒绝覆盖/);
  assert.equal(requests, 0);
  assert.equal(fs.existsSync(path.join(dir, 'actual')), false);
  assert.equal(fs.readFileSync(receipt, 'utf8'), 'existing reference source');
});

test('copy validator and renderer both accept real page containers', () => {
  assert.equal(validateCopiedText(copied, snapshots().dds.panel).nodes, 2);
  assert.throws(() => validateCopiedText('[{"name":"design-1"}]', snapshots().dds.panel), /节点树/);
  assert.throws(() => validateCopiedText('{"type":"lanhupage"}', snapshots().dds.panel), /节点树/);
  assert.throws(() => validateCopiedText(copied, { rootWidth: 101, rootHeight: 200 }), /尺寸/);
  const { assertNodes } = require('../../scripts/validation/validate-json');
  assert.doesNotThrow(() => assertNodes(JSON.parse(copied)));
});
test('capture preserves exact UTF-8 text, trailing whitespace, zero and explicit display; refuses overwrite', async (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  const attempt = prepare(dir, detail, dds, false, { readClipboard: () => 'before' });
  assert.equal(path.dirname(attempt), path.join(dir, 'evidence'));
  assert.equal(fs.existsSync(path.join(dir, 'plugin.json')), false);
  const receipt = await capture(attempt, { readClipboard: () => copied });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'evidence', 'acquisition-receipt.json'))).sha256, receipt.sha256);
  assert.equal(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'), copied);
  assert.equal(receipt.bytes, Buffer.byteLength(copied));
  assert.notEqual(receipt.bytes, receipt.characters);
  assert.equal(receipt.sha256, sha256(copied));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'case.json'))).status, 'pending');
  await assert.rejects(() => capture(attempt, { readClipboard: () => 'wrong' }), /拒绝覆盖/);
});
test('invalid clipboard is logged blocked and never saved as plugin.json', async (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  const attempt = prepare(dir, detail, dds, false, { readClipboard: () => 'before' });
  await assert.rejects(() => capture(attempt, { readClipboard: () => '[{"name":"design-1"}]' }, 0), /采集失败/);
  assert.equal(fs.existsSync(path.join(dir, 'plugin.json')), false);
  assert.match(fs.readFileSync(path.join(dir, 'evidence', 'acquisition-log.jsonl'), 'utf8'), /blocked/);
});
test('unchanged valid JSON remains blocked with an actionable same-content explanation', async (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  const attempt = prepare(dir, detail, dds, false, { readClipboard: () => copied });
  await assert.rejects(() => capture(attempt, { readClipboard: () => copied }, 0), /可能与复制前内容相同.*哨兵.*手动导出/);
  assert.equal(fs.existsSync(path.join(dir, 'plugin.json')), false);
  assert.equal(fs.existsSync(path.join(dir, 'evidence', 'acquisition-receipt.json')), false);
  assert.match(fs.readFileSync(path.join(dir, 'evidence', 'acquisition-log.jsonl'), 'utf8'), /blocked/);
});

test('sentinel retries a transient clipboard lock and fails after a bounded number of attempts', (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  let writes = 0, text = 'before';
  const transient = { readClipboard: () => text, clipboard: (script) => {
    writes += 1;
    // The first two writes are swallowed by a simulated lock; the third sticks.
    if (writes >= 3) text = script.match(/'([^']+)'/)[1];
  } };
  const attempt = prepare(dir, detail, dds, true, transient);
  assert.equal(writes, 3);
  assert.equal(JSON.parse(fs.readFileSync(attempt, 'utf8')).sentinel, true);

  const blockedDir = folder(t), snapshots2 = snapshots();
  let attempts = 0;
  const alwaysLocked = { readClipboard: () => 'before', clipboard: () => { attempts += 1; } };
  assert.throws(() => prepare(blockedDir, snapshots2.detail, snapshots2.dds, true, alwaysLocked), /已重试5次/);
  assert.equal(attempts, 5);
  assert.deepEqual(fs.readdirSync(path.join(blockedDir, 'evidence')).filter((name) => /^acquisition-[0-9a-f-]+\.json$/.test(name)), []);
});

test('sentinel requires explicit opt-in and prepare is limited to two attempts', (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  let writes = 0, text = 'before';
  const io = { readClipboard: () => text, clipboard: (script) => { writes++; text = script.match(/'([^']+)'/)[1]; } };
  prepare(dir, detail, dds, false, io);
  assert.equal(writes, 0);
  prepare(dir, detail, dds, true, io);
  assert.equal(writes, 1);
  assert.throws(() => prepare(dir, detail, dds, false, io), /上限/);
});
test('reference URL rejects credentials, auth parameters, non-HTTPS and foreign origins', () => {
  assert.equal(safeReference('https://assets.lanhuapp.com/design'), 'https://assets.lanhuapp.com/design');
  for (const url of ['https://assets.lanhuapp.com/design?token=secret', 'https://a:b@assets.lanhuapp.com/design',
    'http://assets.lanhuapp.com/design', 'https://lanhuapp.com.evil.test/design']) assert.throws(() => safeReference(url));
});
test('page summary is read-only and reports only permitted metadata', async () => {
  const source = fs.readFileSync('scripts/validation/validation-acquire-page.js', 'utf8');
  const reference = { src: 'https://assets.lanhuapp.com/design', naturalWidth: 200, naturalHeight: 400, complete: true };
  const doc = { URL: target.url, images: [], querySelector: (s) => s === '.detail-image .big-img' ? reference : null,
    querySelectorAll: () => [], defaultView: { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 } };
  const run = vm.runInNewContext(source, { document: doc, URL, URLSearchParams });
  const result = await run();
  assert.equal(result.imageId, imageId);
  assert.equal(result.reference.width, 200);
  assert.equal(result.panel, null);
  assert.equal(result.host, 'lanhuapp.com');
  assert.equal('url' in result, false);
  assert.doesNotMatch(source, /localStorage|chrome\.storage|execCommand|\.style\s*=|\.click\(/);
});
test('DDS readiness waits for stable DOM without waiting for lazy panel thumbnails', async () => {
  const button = { getBoundingClientRect: () => ({ width: 10, height: 10, top: 1, left: 1, bottom: 11, right: 11 }) };
  const item = { dataset: { id: 'root' }, querySelector: () => button };
  const root = { id: 'root' };
  const panel = {
    hidden: false, querySelectorAll: (s) => s === '.lanhu-helper-tree-item' ? [item] : [],
    querySelector: (s) => ({ '.lanhu-helper-scale': { value: '1' }, '.lanhu-helper-format': { value: 'png' } }[s] || null)
  };
  const doc = { URL: 'https://dds.lanhuapp.com/#/?version_id=version-1',
    images: [{ closest: () => panel, complete: false }],
    querySelector: () => null,
    querySelectorAll: (s) => s === 'lanhu-helper'
      ? [{ shadowRoot: { querySelector: selector => selector === '[data-lanhu-overlays]' || (selector === '.lanhu-helper-panel' ? panel : null) } }]
      : s === '[id]' ? [root] : [],
    defaultView: { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1,
      getComputedStyle: () => ({ width: '100px', height: '200px' }) } };
  let waits = 0;
  const run = vm.runInNewContext(fs.readFileSync('scripts/validation/validation-acquire-page.js', 'utf8'), {
    document: doc, URL, URLSearchParams, setTimeout: (fn) => { waits++; fn(); }
  });
  const result = await run();
  assert.equal(result.domReady, true);
  assert.equal(waits, 2);
  assert.equal(result.panel.imageDataVerified, false);
  assert.equal(result.images.total, 0);
});
test('page summary reads extension UI only from its owned ShadowRoot in the supplied document', async () => {
  const source = fs.readFileSync('scripts/validation/validation-acquire-page.js', 'utf8');
  const panel = {
    hidden: false, querySelectorAll: () => [],
    querySelector: (s) => ({ '.lanhu-helper-scale': { value: '2' }, '.lanhu-helper-format': { value: 'webp' } }[s] || null)
  };
  const shadowQueries = [], pageQueries = [];
  const shadowRoot = { querySelector: (s) => {
    shadowQueries.push(s);
    return s === '.lanhu-helper-panel' ? panel : { textContent: 'shadow toast' };
  } };
  const doc = { URL: target.url, images: [],
    querySelectorAll: s => s === 'lanhu-helper' ? [{ shadowRoot: { querySelector: () => null } }, { shadowRoot }] : [],
    querySelector: (s) => {
      pageQueries.push(s);
      if (s.startsWith('.lanhu-helper-')) throw new Error('UI lookup escaped ShadowRoot');
      return null;
    }, defaultView: { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 } };
  const run = vm.runInNewContext(source, { document: {}, URL, URLSearchParams });
  const result = await run({ ownerDocument: doc });
  assert.equal(result.panel.scale, '2');
  assert.equal(result.panel.format, 'webp');
  assert.equal(result.toast, 'shadow toast');
  assert.deepEqual(shadowQueries, ['[data-lanhu-overlays]', '.lanhu-helper-panel', '.lanhu-helper-toast']);
  assert.ok(pageQueries.includes('.detail-image .big-img'));

  // Neither a missing host nor a host without an open root may fall back to page UI lookalikes.
  for (const host of [null, { shadowRoot: null }]) {
    doc.querySelectorAll = s => s === 'lanhu-helper' && host ? [host] : [];
    doc.querySelector = (s) => {
      if (s.startsWith('.lanhu-helper-')) throw new Error('Unexpected Light DOM UI fallback');
      return null;
    };
    const missing = await run({ ownerDocument: doc });
    assert.equal(missing.panel, null);
    assert.equal(missing.toast, '');
  }
});
test('reference download preserves bytes, rejects non-PNG and refuses existing evidence', async (t) => {
  const dir = folder(t), { detail, dds } = snapshots();
  const attempt = prepare(dir, detail, dds, false, { readClipboard: () => 'before' });
  await assert.rejects(() => downloadReference(attempt, async () => ({ ok: false, status: 403 })), /403/);
  await assert.rejects(() => downloadReference(attempt, async () => ({ ok: true, arrayBuffer: async () => Buffer.from('html') })), /不是 PNG/);
  assert.equal(fs.existsSync(path.join(dir, 'actual')), false);
  // Signature fixture only: actual image dimensions are deliberately delegated to the fixed pixel tool.
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const receipt = await downloadReference(attempt, async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(url, detail.reference.url);
    return { ok: true, arrayBuffer: async () => png };
  });
  assert.equal(receipt.sha256, sha256(png));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'actual', '01-reference.png')), png);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'evidence', 'reference-source.json'))).sha256, receipt.sha256);
  await assert.rejects(() => downloadReference(attempt), /拒绝覆盖/);
});
