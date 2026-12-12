/**
 * Prepares a production frontend build before electron-builder packs the app.
 * Packaged Electron still runs the Express+tsx server from the app directory.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: true });
  if (r.status !== 0) process.exit(r.status || 1);
}

console.log('[prepare-desktop] vite build…');
run('npx', ['vite', 'build']);

const marker = path.join(root, 'dist', '.desktop-ready');
fs.mkdirSync(path.dirname(marker), { recursive: true });
fs.writeFileSync(marker, new Date().toISOString());
console.log('[prepare-desktop] listo');
