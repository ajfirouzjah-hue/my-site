// Builds a browser IIFE of src/embed.tsx + a small HTML shell that mimics an
// Obsidian leaf, so the embedded plugin experience can be tested without Obsidian.
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
await esbuild.build({
  entryPoints: [path.resolve(here, '../../src/embed.tsx')],
  bundle: true,
  format: 'iife',
  globalName: 'NasabEmbed',
  outfile: path.join(here, 'embed-bundle.js'),
  loader: { '.woff2': 'dataurl', '.woff': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  logLevel: 'warning',
});
const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="stylesheet" href="../../obsidian-plugin/dist/nasab-3d-family-tree/styles.css" />
<style>
  html,body { margin:0; height:100%; background:#1e1e1e; font-family: sans-serif; }
  .obsidian-shell { display:flex; height:100vh; }
  .sidebar { width:260px; background:#262626; color:#aaa; padding:16px; box-sizing:border-box; }
  .leaf { flex:1; padding: 10px; box-sizing:border-box; background:#1e1e1e; }
  .leaf-content { width:100%; height:100%; background:#111; border:1px solid #333; border-radius:8px; overflow:hidden; }
</style>
</head>
<body>
<div class="obsidian-shell">
  <div class="sidebar">Obsidian sidebar (simulated)<br><br>Vault: Family History</div>
  <div class="leaf"><div class="leaf-content" id="nasab-root"></div></div>
</div>
<script src="./embed-bundle.js"></script>
<script>
  window.__exported = 0;
  NasabEmbed.mountNasab(document.getElementById('nasab-root'), {
    embedded: true,
    onExportNotes: (people) => { window.__exported = people.length; return people.length; },
  });
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(here, 'embed.html'), html);
console.log('Embed harness built → scripts/embed-harness/embed.html');
