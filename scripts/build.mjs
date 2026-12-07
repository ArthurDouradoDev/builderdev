// Gera dist/cli.js (o CLI, para o node), dist/ui/ (a UI do painel) e dist/desktop/ (processo principal e preload do Electron).
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const ui = join(root, 'src/dashboard/ui');
const out = join(root, 'dist/ui');
const desktopOut = join(root, 'dist/desktop');

mkdirSync(out, { recursive: true });
mkdirSync(desktopOut, { recursive: true });

await Promise.all([
  build({
    entryPoints: [join(root, 'src/cli.ts')],
    outfile: join(root, 'dist/cli.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  }),
  build({
    entryPoints: [join(ui, 'main.ts')],
    outfile: join(out, 'app.js'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
  }),
  build({
    entryPoints: [join(root, 'src/desktop/main.ts')],
    outfile: join(desktopOut, 'main.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    banner: { js: "const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;" },
    define: { 'import.meta.url': '__importMetaUrl' },
  }),
  // Servidor do painel em processo utilitário: a varredura bloqueante não congela a janela.
  build({
    entryPoints: [join(root, 'src/desktop/server-host.ts')],
    outfile: join(desktopOut, 'server-host.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    banner: { js: "const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;" },
    define: { 'import.meta.url': '__importMetaUrl' },
  }),
  build({
    entryPoints: [join(root, 'src/desktop/preload.ts')],
    outfile: join(desktopOut, 'preload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
  }),
]);

for (const file of ['index.html', 'styles.css']) copyFileSync(join(ui, file), join(out, file));
