const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('release manifest uses MV3, matching versions and non-official branding', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, pkg.version);
  assert.match(manifest.name, /非官方/);
  assert.match(manifest.description, /非蓝湖官方/);
});

test('release permissions stay within HTTPS Lanhu and its specific schema bucket', () => {
  assert.deepEqual(manifest.permissions, ['webRequest', 'storage']);
  assert.deepEqual(manifest.host_permissions, [
    'https://*.lanhuapp.com/*',
    'https://lanhu-dds-backend.oss-cn-beijing.aliyuncs.com/*'
  ]);
  assert.deepEqual(manifest.content_scripts.map(entry => entry.matches), [
    ['https://dds.lanhuapp.com/*'],
    ['https://lanhuapp.com/web/*'],
  ]);
});

test('release icons have their declared PNG dimensions and exclude the official favicon', () => {
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const size of [16, 32, 48, 128]) {
    const file = manifest.icons[String(size)];
    assert.equal(file, `icons/icon-${size}.png`);
    const png = fs.readFileSync(path.join(root, file));
    assert.deepEqual(png.subarray(0, 8), pngSignature);
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});
