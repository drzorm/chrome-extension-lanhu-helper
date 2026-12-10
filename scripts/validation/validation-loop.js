// Loop triage freeze and changed-file allowlist gate. This tool never renders,
// compares, edits source files or decides acceptance; it only freezes the issue
// classification and checks a caller-supplied changed-file list against it.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const isFile = file => fs.existsSync(file) && fs.statSync(file).isFile();
const nonEmpty = value => typeof value === 'string' && value.trim().length > 0;

const TRIAGE_SCHEMA = 1;
const TRIAGE_KIND = 'lanhu-validation-loop-triage';
const LOCK_KIND = 'lanhu-validation-loop-triage-lock';
const classifications = new Set(['fixable', 'excluded', 'needs-decision']);
const severities = new Set(['P1', 'P2', 'P3']);
const attributions = new Set(['conversion', 'renderer', 'font-environment', 'resource',
  'baseline', 'screenshot-environment', 'unknown']);
const exclusionCategories = new Set(['unfixable', 'not-worth-fixing', 'not-recommended',
  'accepted-risk', 'duplicate']);
const allowedPrefixes = ['src/core/conversion/', 'src/core/style/', 'src/core/source/',
  'tests/units/', 'tests/rules/'];
// Explicit user-authorized exception for the background asset verification pass.
// Keep this an exact file: the rest of src/extension/ stays forbidden.
const allowedFiles = new Set(['src/extension/platform/verify-vector-assets.mts']);
const forbiddenPrefixes = ['scripts/', 'validation/', 'src/extension/', 'docs/', 'icons/',
  '.github/', 'dist/', 'node_modules/', 'tests/fixtures/', 'tests/browser/'];
const forbiddenFiles = new Set(['manifest.json', 'package.json', 'pnpm-lock.yaml', 'README.md',
  'CONVERSION_RULES.md', 'PRIVACY.md', 'STORE_LISTING.md', 'biome.json', 'tsconfig.json',
  'tsconfig.core.json', 'tsconfig.tests.json', 'vitest.config.mts',
  'playwright.async.config.cjs', '.gitignore']);

const fail = (code) => {
  throw new Error(code);
};
const stringField = (value, code, max = 1000) => {
  if (!nonEmpty(value)) fail(code);
  const text = value.trim();
  if (text.length > max) fail(code);
  return text;
};
const optionalString = (value, code, max = 1000) => value == null
  ? null
  : stringField(value, code, max);

const countIssues = issues => {
  const bySeverity = Object.fromEntries([...severities].map(severity => [severity, 0]));
  const byExclusionCategory = Object.fromEntries([...exclusionCategories].map(category => [category, 0]));
  for (const issue of issues) {
    bySeverity[issue.severity] += 1;
    if (issue.classification === 'excluded') byExclusionCategory[issue.exclusionCategory] += 1;
  }
  return {
    total: issues.length,
    fixable: issues.filter(issue => issue.classification === 'fixable').length,
    excluded: issues.filter(issue => issue.classification === 'excluded').length,
    needsDecision: issues.filter(issue => issue.classification === 'needs-decision').length,
    bySeverity,
    byExclusionCategory,
  };
};

const normalizeIssue = (input, index) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(`INVALID_ISSUE:${index}`);
  const id = stringField(input.id, 'ISSUE_ID_REQUIRED', 64);
  if (!/^[A-Za-z][A-Za-z0-9_-]{1,63}$/.test(id)) fail(`INVALID_ISSUE_ID:${id}`);
  const title = stringField(input.title, `ISSUE_TITLE_REQUIRED:${id}`, 300);
  const severity = stringField(input.severity, `ISSUE_SEVERITY_REQUIRED:${id}`, 2);
  if (!severities.has(severity)) fail(`INVALID_SEVERITY:${id}`);
  const attribution = stringField(input.attribution, `ISSUE_ATTRIBUTION_REQUIRED:${id}`, 32);
  if (!attributions.has(attribution)) fail(`INVALID_ATTRIBUTION:${id}`);
  const classification = stringField(input.classification, `ISSUE_CLASSIFICATION_REQUIRED:${id}`, 32);
  if (!classifications.has(classification)) fail(`INVALID_CLASSIFICATION:${id}`);
  if (!Array.isArray(input.evidence) || input.evidence.length === 0 || input.evidence.length > 20
    || input.evidence.some(value => !nonEmpty(value) || value.trim().length > 500)) {
    fail(`ISSUE_EVIDENCE_REQUIRED:${id}`);
  }
  const issue = { id, title, severity, attribution, classification,
    evidence: input.evidence.map(value => value.trim()) };
  const reason = optionalString(input.reason, `INVALID_REASON:${id}`, 1000);
  const exclusionCategory = optionalString(input.exclusionCategory, `INVALID_EXCLUSION_CATEGORY:${id}`, 32);
  const duplicateOf = optionalString(input.duplicateOf, `INVALID_DUPLICATE_OF:${id}`, 500);
  const userAuthorization = optionalString(input.userAuthorization, `INVALID_USER_AUTHORIZATION:${id}`, 500);
  const decision = optionalString(input.decision, `INVALID_DECISION:${id}`, 1000);

  if (classification === 'fixable' && attribution !== 'conversion') {
    fail(`FIXABLE_REQUIRES_CONVERSION:${id}`);
  }
  if (classification !== 'excluded' && (exclusionCategory || duplicateOf || userAuthorization)) {
    fail(`EXCLUSION_FIELD_WITHOUT_EXCLUSION:${id}`);
  }
  if (classification === 'needs-decision' && !decision) fail(`DECISION_REQUIRED:${id}`);
  if (classification !== 'needs-decision' && decision) fail(`DECISION_WITHOUT_NEEDS_DECISION:${id}`);
  if (classification === 'excluded') {
    if (!reason) fail(`EXCLUSION_REASON_REQUIRED:${id}`);
    if (reason.length < 5) fail(`EXCLUSION_REASON_TOO_SHORT:${id}`);
    if (!exclusionCategory) fail(`EXCLUSION_CATEGORY_REQUIRED:${id}`);
    if (!exclusionCategories.has(exclusionCategory)) fail(`INVALID_EXCLUSION_CATEGORY:${id}`);
    if (exclusionCategory === 'accepted-risk' && !userAuthorization) {
      fail(`ACCEPTED_RISK_AUTHORIZATION_REQUIRED:${id}`);
    }
    if (exclusionCategory !== 'accepted-risk' && userAuthorization) {
      fail(`AUTHORIZATION_WITHOUT_ACCEPTED_RISK:${id}`);
    }
    if (exclusionCategory === 'duplicate' && !duplicateOf) {
      fail(`DUPLICATE_REFERENCE_REQUIRED:${id}`);
    }
    if (exclusionCategory !== 'duplicate' && duplicateOf) {
      fail(`DUPLICATE_REFERENCE_WITHOUT_DUPLICATE:${id}`);
    }
    if (exclusionCategory === 'unfixable' && attribution === 'conversion') {
      fail(`UNFIXABLE_CONVERSION_REQUIRES_DECISION:${id}`);
    }
    // P1/P2 may only be excluded through an explicit user decision or a linked duplicate.
    if (['P1', 'P2'].includes(severity) && !['accepted-risk', 'duplicate'].includes(exclusionCategory)) {
      fail(`P1_P2_EXCLUSION_REQUIRES_DECISION:${id}`);
    }
  }
  if (reason) issue.reason = reason;
  if (exclusionCategory) issue.exclusionCategory = exclusionCategory;
  if (duplicateOf) issue.duplicateOf = duplicateOf;
  if (userAuthorization) issue.userAuthorization = userAuthorization;
  if (decision) issue.decision = decision;
  return issue;
};

const normalizeTriage = input => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INVALID_TRIAGE');
  if (input.schemaVersion != null && input.schemaVersion !== TRIAGE_SCHEMA) fail('UNSUPPORTED_TRIAGE_SCHEMA');
  if (input.kind != null && input.kind !== TRIAGE_KIND) fail('INVALID_TRIAGE_KIND');
  if (!Array.isArray(input.issues)) fail('ISSUES_REQUIRED');
  const scope = optionalString(input.scope, 'INVALID_SCOPE', 1000);
  const authorization = optionalString(input.authorization, 'INVALID_AUTHORIZATION', 1000);
  const issues = input.issues.map(normalizeIssue);
  const seen = new Set();
  for (const issue of issues) {
    if (seen.has(issue.id)) fail(`DUPLICATE_ISSUE:${issue.id}`);
    seen.add(issue.id);
  }
  return { schemaVersion: TRIAGE_SCHEMA, kind: TRIAGE_KIND, ...(scope ? { scope } : {}),
    ...(authorization ? { authorization } : {}), issues };
};

const freezeTriage = (directory, specification) => {
  const dir = path.resolve(directory);
  const specFile = path.resolve(specification);
  if (!isFile(specFile)) fail(`TRIAGE_SPEC_NOT_FOUND:${specFile}`);
  const bytes = fs.readFileSync(specFile);
  let input;
  try {
    input = JSON.parse(bytes.toString('utf8'));
  } catch {
    fail('INVALID_TRIAGE_JSON');
  }
  const triage = normalizeTriage(input);
  const triageFile = path.join(dir, 'triage.json');
  const lockFile = path.join(dir, 'triage.lock.json');
  if (fs.existsSync(triageFile) || fs.existsSync(lockFile)) fail('TRIAGE_ALREADY_FROZEN');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(triageFile, json(triage), { flag: 'wx' });
  const lock = { schemaVersion: TRIAGE_SCHEMA, kind: LOCK_KIND,
    frozenAt: new Date().toISOString(),
    source: { path: specFile, sha256: createHash('sha256').update(bytes).digest('hex') },
    triage: { path: triageFile, sha256: hash(triageFile) },
    counts: countIssues(triage.issues) };
  fs.writeFileSync(lockFile, json(lock), { flag: 'wx' });
  return { directory: dir, triageFile, lockFile, triageSha256: lock.triage.sha256,
    counts: lock.counts, frozenAt: lock.frozenAt };
};

const loadTriage = directory => {
  const dir = path.resolve(directory);
  const triageFile = path.join(dir, 'triage.json');
  const lockFile = path.join(dir, 'triage.lock.json');
  if (!isFile(triageFile) || !isFile(lockFile)) fail('TRIAGE_NOT_FROZEN');
  const lock = read(lockFile);
  if (lock.schemaVersion !== TRIAGE_SCHEMA || lock.kind !== LOCK_KIND) fail('UNSUPPORTED_TRIAGE_LOCK');
  if (!lock.triage || typeof lock.triage.sha256 !== 'string' || hash(triageFile) !== lock.triage.sha256) {
    fail('TRIAGE_CHANGED');
  }
  const triage = read(triageFile);
  if (triage.schemaVersion !== TRIAGE_SCHEMA || triage.kind !== TRIAGE_KIND) fail('UNSUPPORTED_TRIAGE_SCHEMA');
  const normalized = normalizeTriage(triage);
  return { dir, triageFile, lockFile, triage: normalized, lock, triageSha256: lock.triage.sha256 };
};

const normalizeChangedFile = (value, index) => {
  if (!nonEmpty(value) || /[\0-\x1f\x7f]/.test(value)) fail(`INVALID_CHANGED_PATH:${index}`);
  let file = value.trim().replace(/\\/g, '/');
  while (file.startsWith('./')) file = file.slice(2);
  if (!file || path.isAbsolute(file) || /^[A-Za-z]:\//.test(file)
    || file.startsWith('/') || file.endsWith('/')
    || file.split('/').some(part => part === '' || part === '.' || part === '..')) {
    fail(`INVALID_CHANGED_PATH:${file || index}`);
  }
  return file;
};

const readChangedFiles = file => {
  if (!isFile(file)) fail(`CHANGED_FILES_NOT_FOUND:${file}`);
  const input = read(file);
  const files = Array.isArray(input) ? input : input?.files;
  if (!Array.isArray(files)) fail('CHANGED_FILES_REQUIRED');
  return [...new Set(files.map(normalizeChangedFile))];
};

const pathViolation = file => {
  if (allowedFiles.has(file)) return null;
  if (forbiddenFiles.has(file) || forbiddenPrefixes.some(prefix => file.startsWith(prefix))) {
    return 'FORBIDDEN_PATH';
  }
  if (!allowedPrefixes.some(prefix => file.startsWith(prefix) && file.length > prefix.length)) {
    return 'OUTSIDE_ALLOWLIST';
  }
  return null;
};

const checkLoop = (directory, changedFile) => {
  const loaded = loadTriage(directory);
  const files = readChangedFiles(changedFile);
  const violations = files.map(file => ({ file, reason: pathViolation(file) }))
    .filter(item => item.reason);
  const counts = countIssues(loaded.triage.issues);
  if (files.length > 0 && counts.fixable === 0) {
    violations.push({ file: null, reason: 'NO_FIXABLE_ISSUE' });
  }
  const errors = violations.map(item => item.file ? `${item.reason}:${item.file}` : item.reason);
  return {
    ok: errors.length === 0,
    directory: loaded.dir,
    triage: { sha256: loaded.triageSha256, counts },
    changedFiles: { path: path.resolve(changedFile), count: files.length, files,
      allowed: files.filter(file => !pathViolation(file)), violations },
    errors,
    warnings: files.length === 0 ? ['NO_CHANGED_FILES'] : [],
  };
};

if (require.main === module) {
  try {
    const [command, directory, file, ...extra] = process.argv.slice(2);
    if (!directory || !file || extra.length || !['freeze', 'check'].includes(command)) {
      throw new Error('用法：node scripts/validation/validation-loop.js <freeze|check> <loop目录> <输入JSON文件>');
    }
    const result = command === 'freeze' ? freezeTriage(directory, file) : checkLoop(directory, file);
    console.log(json(result));
    if (command === 'check' && !result.ok) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { hash, read, json, nonEmpty, normalizeTriage, freezeTriage, loadTriage,
  normalizeChangedFile, readChangedFiles, pathViolation, checkLoop, countIssues,
  TRIAGE_SCHEMA, TRIAGE_KIND, LOCK_KIND, allowedPrefixes, allowedFiles, forbiddenPrefixes, forbiddenFiles };