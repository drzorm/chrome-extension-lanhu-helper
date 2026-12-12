const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');
const { createZip } = require('./zip');
const root = path.resolve(__dirname, '..');
const packageName = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).name;
const dev = process.argv.includes('--dev');
const name = `${packageName}${dev ? '-dev' : ''}`;
const dist = path.join(root, 'dist', name);
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));

// Each context has its own real dependency graph. No concatenation, global
// shared bundle, importScripts scanning, or order inferred from the Manifest.
// CSS bundling expands @import before injecting the text into a constructable sheet.
const css = esbuild.buildSync({ absWorkingDir: root, entryPoints: ['src/extension/content/ui/styles/content.css'],
  bundle: true, write: false, outdir: dist, minify: !dev, target: 'chrome102', loader: { '.svg': 'dataurl' },
  legalComments: 'none', charset: 'utf8' });
const cssText = css.outputFiles.find((file) => file.path.endsWith('.css')).text;
const result = esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: { background: 'src/extension/background/entry.mts', content: 'src/extension/content/entry.mts' },
  bundle: true, write: false, outdir: dist, format: 'iife', platform: 'browser',
  target: 'chrome102', charset: 'utf8', legalComments: 'none',
  minify: !dev, sourcemap: dev ? 'inline' : false, metafile: true,
  define: { __LANHU_DEBUG__: dev ? 'true' : 'false', __LANHU_UI_CSS__: JSON.stringify(cssText) }
});
const outputs = new Map();
for (const file of result.outputFiles) {
  const relative = path.relative(dist, file.path);
  if (relative.endsWith('.js')) new vm.Script(file.text, { filename: relative });
  outputs.set(relative, file.contents);
}
outputs.set('manifest.json', Buffer.from(JSON.stringify(manifest)));
outputs.set('LICENSE', fs.readFileSync(path.join(root, 'LICENSE')));
for (const icon of Object.values(manifest.icons)) outputs.set(icon, fs.readFileSync(path.join(root, icon)));
for (const file of [manifest.background.service_worker,
  ...manifest.content_scripts.flatMap((entry) => [...entry.js, ...(entry.css || [])])]) {
  if (!outputs.has(file)) throw new Error(`missing runtime output: ${file}`);
}
// Only replace known package files. Never delete the entire dist tree or
// unrelated user files. Fail before writing when bundling or validation fails.
fs.mkdirSync(dist, { recursive: true });
for (const [file, bytes] of outputs) {
  fs.mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
  fs.writeFileSync(path.join(dist, file), bytes);
  console.log(`  ${file} ${bytes.length} bytes`);
}
// Remove only the obsolete, previously generated shared runtime bundle.
for (const file of ['shared.js', 'content.css']) {
  const obsolete = path.join(dist, file);
  if (fs.existsSync(obsolete)) fs.unlinkSync(obsolete);
}
fs.writeFileSync(path.join(root, 'dist', `${name}.metafile.json`), JSON.stringify(result.metafile, null, 2) + '\n');
if (!dev) {
  const zip = path.join(root, 'dist', `${name}.zip`);
  console.log(`package ok -> ${zip} (${createZip(dist, zip, [...outputs.keys()])} bytes)`);
}
console.log(`build ok -> ${dist}`);
