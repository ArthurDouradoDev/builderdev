// Compila o projeto e abre o aplicativo desktop Electron limpando ELECTRON_RUN_AS_NODE.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const electronBin = require('electron');

console.log('BuilderDev: compilando...');
await import('./build.mjs');
console.log('BuilderDev: abrindo aplicativo desktop...');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBin, [join(root, 'dist', 'desktop', 'main.cjs')], {
  cwd: root,
  env,
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 0));
