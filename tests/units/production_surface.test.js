const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');
const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
};
const files = [...walk('src'), ...walk('tests')].filter((file) => /\.(?:[cm]?[jt]s)$/.test(file));
const texts = new Map(files.map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')]));

// Exported runtime values only: a leftover entry point is dead surface that invites a second implementation. Type exports are erased and
// are intentionally not gated here.
const runtimeExports = (file, text = texts.get(file)) => {
  const source = ts.createSourceFile(path.join(root, file), text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  const names = new Set();
  const exported = (node) => node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  for (const node of source.statements) {
    // Export declarations have no ExportKeyword modifier. Check them before
    // declarations with modifiers, and leave erased type-only bindings out.
    if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const element of node.exportClause.elements) {
        if (!element.isTypeOnly) names.add(element.name.text);
      }
    }
    if (!exported(node)) continue;
    if (ts.isFunctionDeclaration(node) && node.name) names.add(node.name.text);
    if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (declaration.name && ts.isIdentifier(declaration.name)) {
          names.add(declaration.name.text);
        }
        if (declaration.name && ts.isObjectBindingPattern(declaration.name)) {
          for (const element of declaration.name.elements) {
            if (element.name && ts.isIdentifier(element.name)) names.add(element.name.text);
          }
        }
      }
    }
  }
  return names;
};

const sourceFiles = files.filter((file) => file.startsWith('src/'));

test('runtime surface scan includes aliases, re-exports and constants but excludes type-only exports', () => {
  const names = runtimeExports('fixture.mts', `
    export const constant = 1;
    export const callable = () => {};
    export const { bound } = factory();
    export function declared() {}
    const local = () => {};
    export { local as alias };
    export { forwarded, type Ignored } from './other.mts';
    export type { AlsoIgnored } from './types.mts';
    export interface Shape {}
    export type Value = string;
  `);
  assert.deepEqual([...names], ['constant', 'callable', 'bound', 'declared', 'alias', 'forwarded']);
});

test('design conversion exposes composition entry points without forwarding unrelated Core helpers', () => {
  const conversion = require('../../src/extension/design-conversion.mts');
  assert.deepEqual(Object.keys(conversion), ['buildTreeData', 'getImageRewriteStats', 'normalizeImageData', 'parseNode']);
});

test('every exported runtime value is used outside its own module', () => {
  const orphans = [];
  for (const file of sourceFiles) {
    for (const name of runtimeExports(file)) {
      const pattern = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      const used = files.some((other) => other !== file && pattern.test(texts.get(other)));
      if (!used) orphans.push(`${file}#${name}`);
    }
  }
  assert.deepEqual(orphans, [], 'exported but unreferenced elsewhere; drop the export or wire it up');
});