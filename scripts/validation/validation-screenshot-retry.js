// Bounded retry for a transient headless CDP connect failure. This wrapper does not
// edit the failed case or remove evidence: the retry is a new case created by the
// fixed prepare entry, and the caller must record the replacement in the batch.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const screenshot = path.join(__dirname, 'validation-screenshot.js');
const prepare = path.join(__dirname, 'validation-prepare.js');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();

const planRetry = (directory) => {
  const dir = path.resolve(directory);
  const caseFile = path.join(dir, 'case.json');
  if (!isFile(caseFile)) throw new Error('缺少 case.json');
  const metadata = read(caseFile);
  if (metadata.sourceKind !== 'raw-cache-regression') return { retry: false, reason: 'NON_CACHE_SOURCE' };
  if (fs.existsSync(path.join(dir, 'actual/02-actual.png')) || fs.existsSync(path.join(dir, 'actual/geometry.json'))) {
    return { retry: false, reason: 'CAPTURE_ALREADY_STARTED' };
  }
  const receiptFile = path.join(dir, 'evidence/headless-capture.json');
  if (!isFile(receiptFile)) return { retry: false, reason: 'RECEIPT_MISSING' };
  const receipt = read(receiptFile);
  if (!/WebSocket 连接/.test(String(receipt.error ?? ''))) return { retry: false, reason: 'NOT_CONNECT_FAILURE' };
  const acquisitionFile = path.join(dir, 'evidence/acquisition-receipt.json');
  if (!isFile(acquisitionFile)) return { retry: false, reason: 'CACHE_RECEIPT_MISSING' };
  const cacheDirectory = read(acquisitionFile).cacheDirectory;
  if (typeof cacheDirectory !== 'string' || !fs.existsSync(cacheDirectory)) return { retry: false, reason: 'CACHE_UNAVAILABLE' };
  return { retry: true, caseDirectory: dir, cacheDirectory, url: metadata.url };
};

const spawn = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', windowsHide: true });
const retryScreenshot = (directory, options = {}, run = spawn) => {
  const first = run(screenshot, [directory, ...options]);
  if (first.status === 0) return { status: 'captured', caseDirectory: path.resolve(directory), output: first.stdout };
  const firstError = (first.stderr || first.stdout || '').trim();
  const plan = planRetry(directory);
  if (!plan.retry) {
    return { status: 'failed', retry: false, reason: plan.reason, caseDirectory: path.resolve(directory), error: firstError };
  }
  const prepared = run(prepare, [plan.cacheDirectory, plan.url]);
  if (prepared.status !== 0) {
    return { status: 'failed', retry: true, reason: 'PREPARE_FAILED', firstCase: plan.caseDirectory,
      error: (prepared.stderr || prepared.stdout || '').trim(), firstError };
  }
  let preparedInfo;
  try { preparedInfo = JSON.parse(prepared.stdout); }
  catch { return { status: 'failed', retry: true, reason: 'PREPARE_OUTPUT_INVALID', firstCase: plan.caseDirectory, error: firstError }; }
  if (!preparedInfo?.caseDirectory) {
    return { status: 'failed', retry: true, reason: 'PREPARE_OUTPUT_INVALID', firstCase: plan.caseDirectory, error: firstError };
  }
  const second = run(screenshot, [preparedInfo.caseDirectory, ...options]);
  if (second.status !== 0) {
    return { status: 'failed', retry: true, reason: 'RETRY_FAILED', firstCase: plan.caseDirectory,
      caseDirectory: preparedInfo.caseDirectory, error: (second.stderr || second.stdout || '').trim(), firstError };
  }
  return { status: 'captured-after-retry', firstCase: plan.caseDirectory,
    caseDirectory: preparedInfo.caseDirectory, screenshot: JSON.parse(second.stdout) };
};

if (require.main === module) {
  try {
    const [directory, ...options] = process.argv.slice(2);
    if (!directory || directory.startsWith('--') || options.some(option => typeof option !== 'string')) {
      throw new Error('用法：node scripts/validation/validation-screenshot-retry.js <案例目录> [--chrome … --width … --height … --dpr … --timeout …]');
    }
    const result = retryScreenshot(directory, options);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === 'failed') process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { planRetry, retryScreenshot };