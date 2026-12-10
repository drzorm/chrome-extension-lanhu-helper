const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Dependency-free syntax checks, not a substitute for semantic/static linting.
const root = path.resolve(__dirname, '..');
const files = [
  ...fs.readdirSync(root).filter(file => /\.(?:[cm]?js)$/.test(file)),
  ...fs.readdirSync(__dirname, { recursive: true }).filter(file => /\.(?:c?js)$/.test(file)).map(file => path.join('scripts', file)),
  ...(fs.existsSync(path.join(root, 'tests'))
    ? fs.readdirSync(path.join(root, 'tests'), { recursive: true })
      .filter(file => /\.(?:c?js)$/.test(file)).map(file => path.join('tests', file)) : []),
  'manifest.json',
  'package.json'
];

for (const file of files) {
  const fullPath = path.join(root, file);
  const source = fs.readFileSync(fullPath, 'utf8');
  if (!source.trim()) throw new Error(`empty file: ${file}`);
  if (file.endsWith('.json')) JSON.parse(source);
  else new vm.Script(require('esbuild').transformSync(source, { format: 'cjs' }).code, { filename: fullPath });
}

console.log(`syntax check ok (${files.length} files)`);
