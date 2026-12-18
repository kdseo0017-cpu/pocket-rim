// Builds dist/night-machine.html (single self-contained file) and dist/selfplay.mjs (node).
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, 'dist'), { recursive: true });

const only = process.argv[2];

if (!only || only === 'selfplay') {
  await build({
    entryPoints: [join(root, 'tools/selfplay.ts')],
    bundle: true, platform: 'node', format: 'esm', target: 'node20',
    outfile: join(root, 'dist/selfplay.mjs'), logLevel: 'warning',
  });
}

if (!only || only === 'game') {
  const res = await build({
    entryPoints: [join(root, 'src/ui/main.ts')],
    bundle: true, platform: 'browser', format: 'iife', target: 'es2020',
    write: false, minify: false, logLevel: 'warning',
  });
  const js = res.outputFiles[0].text;
  const css = readFileSync(join(root, 'src/ui/style.css'), 'utf8');
  const shell = readFileSync(join(root, 'src/ui/index.html'), 'utf8');
  const html = shell
    .replace('/*__CSS__*/', () => css)
    .replace('/*__JS__*/', () => js.replace(/<\/script/gi, '<\\/script'));
  writeFileSync(join(root, 'dist/night-machine.html'), html);
  console.log('built dist/night-machine.html', (html.length / 1024).toFixed(0) + ' KB');
}
