// Installs Playwright browsers through the npmmirror host first and falls back
// to the official CDN when the mirror is missing an artifact (for example a new
// Chrome for Testing build that has not been synced yet).
// Usage: pnpm playwright:install chromium [--dry-run]
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const MIRROR = 'https://npmmirror.com/mirrors/playwright';
// Playwright checks PLAYWRIGHT_*_DOWNLOAD_HOST before PLAYWRIGHT_DOWNLOAD_HOST and
// also reads npm_config_/npm_package_config_ variants. Clear every variant so this
// script's host choice (mirror first, official retry) is authoritative.
const HOST_ENV_VARS = [
  'PLAYWRIGHT_DOWNLOAD_HOST',
  'PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST',
  'PLAYWRIGHT_FIREFOX_DOWNLOAD_HOST',
  'PLAYWRIGHT_WEBKIT_DOWNLOAD_HOST',
].flatMap((name) => [name, `npm_config_${name.toLowerCase()}`, `npm_package_config_${name.toLowerCase()}`]);
const args = process.argv.slice(2);
const cli = path.join(path.dirname(resolvePlaywrightPackage()), 'cli.js');

function resolvePlaywrightPackage() {
  const searchPaths = [path.resolve(__dirname, '..')];
  try {
    searchPaths.push(path.dirname(require.resolve('@playwright/test/package.json')));
  } catch {
    // Resolved from the project root when playwright is a direct dependency.
  }
  for (const searchPath of searchPaths) {
    try {
      return require.resolve('playwright/package.json', { paths: [searchPath] });
    } catch {
      // Try the next search path.
    }
  }
  throw new Error('Unable to locate playwright; run pnpm install first.');
}

function install(host) {
  const env = { ...process.env };
  for (const name of HOST_ENV_VARS) delete env[name];
  if (host) env.PLAYWRIGHT_DOWNLOAD_HOST = host;
  const result = spawnSync(process.execPath, [cli, 'install', ...args], { env, stdio: 'inherit' });
  return result.status === null ? 1 : result.status;
}

const firstStatus = install(process.env.PLAYWRIGHT_DOWNLOAD_HOST || MIRROR);
if (firstStatus === 0) process.exit(0);

console.error(`\n[playwright-install] download failed with exit code ${firstStatus}; retrying with the official CDN.`);
process.exit(install(null));