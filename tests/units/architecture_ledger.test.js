const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const doc = fs.readFileSync(path.join(root, 'docs/architecture.md'), 'utf8');

// The module table is the human-owned responsibility ledger for production code.
// It is only trustworthy if it cannot silently drift from the source tree: a new
// production module without a row, or a row for a deleted/renamed file, must fail.
const parseTable = () => {
  const referenced = new Set();
  for (const line of doc.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cell = (line.split('|')[1] || '').replaceAll('`', '').trim();
    if (!/\.(?:mts|ts)\b/.test(cell)) continue;
    let dir = '';
    for (const raw of cell.split(/\s+\/\s+/)) {
      const part = raw.trim();
      if (!/^[\w./-]+\.(?:mts|ts)$/.test(part)) continue;
      // Rows list a full `core/…`/`extension/…` path first and may continue with
      // siblings relative to it; anything else would be an ambiguous table entry.
      const absolute = part.startsWith('core/') || part.startsWith('extension/');
      const resolved = absolute ? part : `${dir}${part}`;
      assert.ok(absolute || dir, `relative table path without a preceding directory: ${part}`);
      dir = resolved.slice(0, resolved.lastIndexOf('/') + 1);
      referenced.add(resolved);
    }
  }
  return referenced;
};

const sourceFiles = () => {
  const files = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else if (/\.(?:[cm]?)ts$/.test(entry.name)) files.push(path.relative(path.join(root, 'src'), absolute).replaceAll('\\', '/'));
    }
  };
  visit(path.join(root, 'src'));
  return files.sort();
};

test('architecture module table covers every production source file exactly once', () => {
  const referenced = parseTable();
  const files = sourceFiles();
  assert.ok(files.length > 100, `unexpected production file count: ${files.length}`);
  assert.deepEqual(files.filter((file) => !referenced.has(file)), [], 'production module missing from docs/architecture.md');
  // Combined rows may mention a module twice only if the text repeats it; a
  // duplicate would hide which row owns the file.
  const occurrences = new Map();
  for (const line of doc.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cell = (line.split('|')[1] || '').replaceAll('`', '').trim();
    let dir = '';
    for (const raw of cell.split(/\s+\/\s+/)) {
      const part = raw.trim();
      if (!/^[\w./-]+\.(?:mts|ts)$/.test(part)) continue;
      const resolved = part.startsWith('core/') || part.startsWith('extension/') ? part : `${dir}${part}`;
      dir = resolved.slice(0, resolved.lastIndexOf('/') + 1);
      occurrences.set(resolved, (occurrences.get(resolved) || 0) + 1);
    }
  }
  assert.deepEqual(
    [...occurrences].filter(([, count]) => count > 1).map(([file]) => file),
    [],
    'module listed in more than one row'
  );
});

test('architecture rows never reference missing source files', () => {
  const ghosts = [...parseTable()].filter((file) => !fs.existsSync(path.join(root, 'src', file))).sort();
  assert.deepEqual(ghosts, [], 'docs/architecture.md references a file that no longer exists');
});