import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetPath = process.argv[2]
  ? path.resolve(ROOT, process.argv[2])
  : path.join(ROOT, 'sw.js');

const stamp =
  process.env.GITHUB_SHA?.slice(0, 8) ||
  new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
const version = `lukavala-${stamp}`;

const original = fs.readFileSync(targetPath, 'utf8');
const updated = original.replace(
  /const CACHE_VERSION = ['"][^'"]+['"];/,
  `const CACHE_VERSION = '${version}';`
);

if (original === updated && !updated.includes(version)) {
  throw new Error(`Could not find CACHE_VERSION in ${targetPath}`);
}

fs.writeFileSync(targetPath, updated, 'utf8');
console.log(`Stamped ${path.relative(ROOT, targetPath)} with CACHE_VERSION=${version}`);
