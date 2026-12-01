import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const INCLUDE_FILES = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'THIRD_PARTY_ASSETS.md',
];

const INCLUDE_DIRS = [
  'src',
  'styles',
  'vendor',
  'assets',
  'icons',
];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

for (const file of INCLUDE_FILES) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(DIST, file));
  }
}

for (const dir of INCLUDE_DIRS) {
  const src = path.join(ROOT, dir);
  if (fs.existsSync(src)) {
    fs.cpSync(src, path.join(DIST, dir), { recursive: true, force: true });
  }
}

console.log('Static distribution assembled in dist/ (no bundling).');
