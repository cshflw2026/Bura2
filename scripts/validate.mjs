import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

function checkExists(relPath, sourceLabel) {
  const clean = relPath.split('?')[0].split('#')[0].replace(/^\.\//, '');
  if (!clean) return;
  const full = path.join(ROOT, clean);
  if (!fs.existsSync(full)) {
    errors.push(`Missing file "${clean}" referenced by ${sourceLabel}`);
  }
}

function assertNoExternalUrls(content, fileLabel) {
  const matches = content.match(/https?:\/\/[^\s"'`)>]+/gi);
  if (matches && matches.length > 0) {
    // Allow XML namespace http://www.w3.org/2000/svg inside SVG/HTML
    const bad = matches.filter((u) => !u.startsWith('http://www.w3.org/'));
    if (bad.length > 0) {
      errors.push(`External URL(s) found in runtime file ${fileLabel}: ${bad.join(', ')}`);
    }
  }
}

// 1. Validate index.html references and external URLs
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
assertNoExternalUrls(indexHtml, 'index.html');

const attrRefs = [...indexHtml.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)].map((m) => m[1]);
for (const ref of attrRefs) {
  if (/^(https?:|data:|mailto:|#)/i.test(ref)) continue;
  checkExists(ref, 'index.html');
}

const importMapMatch = indexHtml.match(/<script\s+type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/i);
if (!importMapMatch) {
  errors.push('index.html missing <script type="importmap">');
} else {
  const importMap = JSON.parse(importMapMatch[1]);
  for (const [key, val] of Object.entries(importMap.imports || {})) {
    if (/^https?:/i.test(val)) {
      errors.push(`Importmap "${key}" points to external URL: ${val}`);
    } else if (val.endsWith('/')) {
      checkExists(val, `importmap (${key})`);
    } else {
      checkExists(val, `importmap (${key})`);
    }
  }
}

// 2. Validate manifest.webmanifest
const manifestPath = path.join(ROOT, 'manifest.webmanifest');
const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
assertNoExternalUrls(manifestRaw, 'manifest.webmanifest');
const manifest = JSON.parse(manifestRaw);
if (manifest.orientation !== 'landscape') {
  errors.push(`manifest.webmanifest orientation must be "landscape", got "${manifest.orientation}"`);
}
if (manifest.display !== 'fullscreen') {
  errors.push(`manifest.webmanifest display must be "fullscreen", got "${manifest.display}"`);
}
for (const icon of manifest.icons || []) {
  checkExists(icon.src, 'manifest.webmanifest');
}

// 3. Validate sw.js precache URLs and /screens/ exclusion
const swRaw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
assertNoExternalUrls(swRaw, 'sw.js');
if (!swRaw.includes('/screens/')) {
  errors.push('sw.js must explicitly exclude /screens/ from caching');
}
const precacheMatch = swRaw.match(/PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/);
if (!precacheMatch) {
  errors.push('sw.js missing PRECACHE_URLS array');
} else {
  const entries = [...precacheMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
  for (const entry of entries) {
    if (entry === './') continue;
    if (entry.includes('screens/')) {
      errors.push(`sw.js PRECACHE_URLS must not include screens/: ${entry}`);
    }
    checkExists(entry, 'sw.js');
  }
}

// 4. Validate runtime JS & CSS files (zero external URLs, syntax check, <400 lines)
function walkFiles(dir, extFilter, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, extFilter, out);
    else if (extFilter(entry.name)) out.push(full);
  }
  return out;
}

const jsFiles = walkFiles(path.join(ROOT, 'src'), (n) => n.endsWith('.js'));
const cssFiles = walkFiles(path.join(ROOT, 'styles'), (n) => n.endsWith('.css'));

for (const file of jsFiles) {
  const rel = path.relative(ROOT, file);
  const content = fs.readFileSync(file, 'utf8');
  assertNoExternalUrls(content, rel);
  const lineCount = content.split('\n').length;
  if (lineCount > 400) {
    errors.push(`File ${rel} is ${lineCount} lines (keep modules under 400 lines)`);
  }
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (e) {
    errors.push(`Syntax error in ${rel}: ${e.stderr?.toString() || e.message}`);
  }
}

for (const file of cssFiles) {
  const rel = path.relative(ROOT, file);
  assertNoExternalUrls(fs.readFileSync(file, 'utf8'), rel);
}

// 5. Verify vendored Three.js LICENSE and VERSION
checkExists('vendor/three/LICENSE', 'vendor policy');
checkExists('vendor/three/VERSION', 'vendor policy');
checkExists('THIRD_PARTY_ASSETS.md', 'asset policy');

if (errors.length > 0) {
  console.error('Validation FAILED:');
  for (const err of errors) console.error('  - ' + err);
  process.exit(1);
}

console.log('Validation PASSED: all referenced files exist, zero external URLs, syntax & PWA checks green.');
