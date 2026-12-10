#!/usr/bin/env node
// Stage the plain-script renderer into dist-web/, which is the Tauri asset root.
// Run before `tauri build`/`tauri dev` (wired through tauri.conf.json and npm).
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-web');

const ENTRIES = ['index.html', 'css', 'js', 'vendor', 'icon.svg'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let copied = 0;
for (const name of ENTRIES) {
  const src = join(root, name);
  if (!existsSync(src)) continue;
  cpSync(src, join(out, name), { recursive: true });
  copied++;
}

if (!existsSync(join(out, 'index.html'))) {
  console.error('stage-web: index.html missing at ' + root);
  process.exit(1);
}

console.log(`stage-web: ${copied} entries -> ${out}`);
