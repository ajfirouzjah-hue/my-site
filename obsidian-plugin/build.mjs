import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = path.join(root, 'obsidian-plugin');
const outDir = path.join(pluginDir, 'dist', 'nasab-3d-family-tree');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const result = await esbuild.build({
  entryPoints: [path.join(pluginDir, 'src', 'main.ts')],
  bundle: true,
  outdir: outDir,
  entryNames: 'main',
  format: 'cjs',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*'],
  loader: { '.woff2': 'dataurl', '.woff': 'dataurl' },
  define: {
    'process.env.NODE_ENV': '"production"',
    global: 'globalThis',
  },
  metafile: true,
});

// esbuild emits the bundled CSS next to main.js as main.css; Obsidian expects styles.css.
const cssOut = path.join(outDir, 'main.css');
const pluginCss = fs.readFileSync(path.join(pluginDir, 'plugin.css'), 'utf8');
const appCss = fs.existsSync(cssOut) ? fs.readFileSync(cssOut, 'utf8') : '';
fs.writeFileSync(path.join(outDir, 'styles.css'), `${appCss}\n\n${pluginCss}`);
if (fs.existsSync(cssOut)) fs.rmSync(cssOut);

for (const file of ['manifest.json', 'versions.json']) {
  fs.copyFileSync(path.join(pluginDir, file), path.join(outDir, file));
}

const jsSize = fs.statSync(path.join(outDir, 'main.js')).size;
const cssSize = fs.statSync(path.join(outDir, 'styles.css')).size;
console.log(`\nObsidian plugin built → ${outDir}`);
console.log(`  main.js     ${(jsSize / 1024).toFixed(0)} KB`);
console.log(`  styles.css  ${(cssSize / 1024).toFixed(0)} KB`);
void result;
