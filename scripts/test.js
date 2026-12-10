// Live tests live in tests/units; the root scan stays for ad-hoc single files.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const discoverTests = (root) => {
  const files = fs.readdirSync(root).filter((file) => file.endsWith('.test.js')).sort();
  const testDirectory = path.join(root, 'tests', 'units');
  if (fs.existsSync(testDirectory)) {
    for (const file of fs.readdirSync(testDirectory, { recursive: true }).sort()) {
      if (file.endsWith('.test.js')) {
        files.push(path.join('tests', 'units', file));
      }
    }
  }
  return files;
};

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const files = discoverTests(root);
  if (!files.length) throw new Error('No tests discovered');
  const child = spawnSync(process.execPath, ['--test', ...process.argv.slice(2), ...files], {
    cwd: root, stdio: 'inherit'
  });
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
}

module.exports = { discoverTests };
