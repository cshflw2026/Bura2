import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS_DIR = path.join(ROOT, 'assets', 'kenney');
const TMP_DIR = '/tmp/kenney-fetch';

const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

/**
 * Curated CC0 glTF packs from Kenney (official pages verified).
 * Each pack keeps only the GLB models used by the Adriatic harbor slice
 * plus the pack's License.txt so the offline PWA stays lightweight.
 */
const PACKS = [
  {
    slug: 'car-kit',
    title: 'Car Kit',
    author: 'Kenney (Kenney.nl)',
    pageUrl: 'https://kenney.nl/assets/car-kit',
    keepGlbs: [
      'sedan-sports.glb',
      'hatchback-sports.glb',
      'sedan.glb',
      'van.glb',
      'race.glb',
    ],
  },
  {
    slug: 'city-kit-commercial',
    title: 'City Kit (Commercial)',
    author: 'Kenney (Kenney.nl)',
    pageUrl: 'https://kenney.nl/assets/city-kit-commercial',
    keepGlbs: [
      'building-a.glb',
      'building-b.glb',
      'building-c.glb',
      'building-d.glb',
      'building-e.glb',
      'building-f.glb',
    ],
  },
  {
    slug: 'city-kit-suburban',
    title: 'City Kit (Suburban)',
    author: 'Kenney (Kenney.nl)',
    pageUrl: 'https://kenney.nl/assets/city-kit-suburban',
    keepGlbs: [
      'building-type-a.glb',
      'building-type-b.glb',
      'building-type-c.glb',
      'building-type-d.glb',
      'planter.glb',
    ],
  },
  {
    slug: 'city-kit-roads',
    title: 'City Kit (Roads)',
    author: 'Kenney (Kenney.nl)',
    pageUrl: 'https://kenney.nl/assets/city-kit-roads',
    keepGlbs: [
      'light-curved.glb',
      'light-square.glb',
    ],
  },
  {
    slug: 'nature-kit',
    title: 'Nature Kit',
    author: 'Kenney (Kenney.nl)',
    pageUrl: 'https://kenney.nl/assets/nature-kit',
    keepGlbs: [
      'tree_palm.glb',
      'tree_palmTall.glb',
      'tree_palmDetailedShort.glb',
      'tree_palmDetailedTall.glb',
      'tree_pineTallA.glb',
      'tree_pineTallB.glb',
      'rock_largeA.glb',
      'rock_largeB.glb',
    ],
  },
  {
    slug: 'animated-characters-protagonists',
    title: 'Animated Characters Protagonists',
    author: 'Kenney (Kenney.nl)',
    pageUrl: 'https://kenney.nl/assets/animated-characters-protagonists',
    keepGlbs: [
      'character-medium.glb',
      'idle.glb',
      'walk.glb',
      'run.glb',
    ],
    keepSkins: ['skater-masculine.png'],
  },
];

function curlText(url, extraArgs = []) {
  return execFileSync(
    'curl',
    ['-fsSL', '-A', USER_AGENT, '--max-time', '30', ...extraArgs, url],
    { encoding: 'utf8' }
  );
}

function curlDownload(url, destPath, extraArgs = []) {
  execFileSync(
    'curl',
    ['-fsSL', '-A', USER_AGENT, '--max-time', '120', ...extraArgs, '-o', destPath, url],
    { stdio: 'inherit' }
  );
}

function findFiles(dir, predicate, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findFiles(full, predicate, out);
    } else if (predicate(entry.name, full)) {
      out.push(full);
    }
  }
  return out;
}

async function main() {
  const listOnly = process.argv.includes('--list');
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const docLines = [
    '# Third-Party Assets',
    '',
    'All 3D models in `assets/` are released under the **CC0 1.0 Universal (Public Domain)** license.',
    'All game engine code uses a locally vendored copy of **Three.js** (`vendor/three/`, MIT License).',
    '',
    '## Three.js Library',
    '',
    '- **Package**: `three` (pinned version `0.172.0`)',
    '- **Author**: Three.js Authors',
    '- **Source**: https://registry.npmjs.org/three/-/three-0.172.0.tgz',
    '- **License**: MIT (`vendor/three/LICENSE`)',
    '',
    '## 3D glTF Asset Packs',
    '',
  ];

  for (const pack of PACKS) {
    console.log(`Fetching creator page: ${pack.pageUrl}`);
    const cookieJar = path.join(TMP_DIR, `${pack.slug}.cookies`);
    const html = curlText(pack.pageUrl, ['-c', cookieJar]);

    const hasCC0 =
      html.includes('CC0 License') ||
      html.includes('creativecommons.org/publicdomain/zero/1.0/');
    if (!hasCC0) {
      throw new Error(`License check failed on page ${pack.pageUrl}: CC0 marker not found.`);
    }

    const idMatch = html.match(/data-download-id=['"]([0-9a-f]+)['"]/i);
    if (!idMatch) {
      throw new Error(`Could not find data-download-id on ${pack.pageUrl}`);
    }
    const downloadId = idMatch[1];

    const apiJsonRaw = curlText(`https://kenney.nl/download-link/${downloadId}`, [
      '-b',
      cookieJar,
      '-H',
      `Referer: ${pack.pageUrl}`,
    ]);
    const apiJson = JSON.parse(apiJsonRaw);
    if (!apiJson.url) {
      throw new Error(`Download link API did not return a URL for ${pack.slug}: ${apiJsonRaw}`);
    }

    const zipPath = path.join(TMP_DIR, `${pack.slug}.zip`);
    const extractDir = path.join(TMP_DIR, pack.slug);
    fs.mkdirSync(extractDir, { recursive: true });

    console.log(`Downloading ${pack.title} from signed Kenney URL...`);
    curlDownload(apiJson.url, zipPath, ['-b', cookieJar, '-H', `Referer: ${pack.pageUrl}`]);

    execFileSync('unzip', ['-q', '-o', zipPath, '-d', extractDir]);

    const licenseFiles = findFiles(extractDir, (name) => /^license\.txt$/i.test(name));
    if (licenseFiles.length === 0) {
      throw new Error(`No License.txt found inside ${pack.slug}.zip`);
    }
    const licenseText = fs.readFileSync(licenseFiles[0], 'utf8');
    if (!/CC0|Creative Commons Zero|publicdomain\/zero\/1\.0/i.test(licenseText)) {
      throw new Error(`Pack ${pack.slug} License.txt does not confirm CC0:\n${licenseText}`);
    }

    const glbFiles = findFiles(extractDir, (name) => /\.glb$/i.test(name));
    if (listOnly) {
      console.log(`Available GLBs in ${pack.slug} (${glbFiles.length}):`);
      for (const f of glbFiles.sort()) {
        console.log(`  - ${path.relative(extractDir, f)}`);
      }
      continue;
    }

    const destPackDir = path.join(ASSETS_DIR, pack.slug);
    fs.rmSync(destPackDir, { recursive: true, force: true });
    fs.mkdirSync(destPackDir, { recursive: true });
    fs.copyFileSync(licenseFiles[0], path.join(destPackDir, 'License.txt'));

    const textureFiles = findFiles(
      extractDir,
      (name, full) => /\.png$/i.test(name) && /GLB format|GLTF format/i.test(full) && /Textures/i.test(full)
    );
    const copiedTextures = [];
    if (textureFiles.length > 0) {
      const destTexDir = path.join(destPackDir, 'Textures');
      fs.mkdirSync(destTexDir, { recursive: true });
      for (const tex of textureFiles) {
        const texName = path.basename(tex);
        fs.copyFileSync(tex, path.join(destTexDir, texName));
        copiedTextures.push(`Textures/${texName}`);
      }
    }

    const byName = new Map(glbFiles.map((f) => [path.basename(f), f]));
    const copied = [];
    for (const wanted of pack.keepGlbs) {
      const srcFile = byName.get(wanted);
      if (!srcFile) {
        const available = [...byName.keys()].sort().join(', ');
        throw new Error(
          `Expected GLB "${wanted}" not found in ${pack.slug}. Available: ${available}`
        );
      }
      fs.copyFileSync(srcFile, path.join(destPackDir, wanted));
      copied.push(wanted);
    }

    if (pack.keepSkins && pack.keepSkins.length > 0) {
      const skinFiles = findFiles(extractDir, (name, full) => /\.png$/i.test(name) && /Skins/i.test(full));
      const skinMap = new Map(skinFiles.map((f) => [path.basename(f), f]));
      const destSkinsDir = path.join(destPackDir, 'Skins');
      fs.mkdirSync(destSkinsDir, { recursive: true });
      for (const wantedSkin of pack.keepSkins) {
        const srcSkin = skinMap.get(wantedSkin);
        if (!srcSkin) {
          throw new Error(`Expected skin "${wantedSkin}" not found in ${pack.slug}`);
        }
        fs.copyFileSync(srcSkin, path.join(destSkinsDir, wantedSkin));
        copiedTextures.push(`Skins/${wantedSkin}`);
      }
    }

    docLines.push(`### ${pack.title}`);
    docLines.push(`- **Author**: ${pack.author}`);
    docLines.push(`- **Source URL**: ${pack.pageUrl}`);
    docLines.push(
      `- **License**: CC0 1.0 Universal (\`assets/kenney/${pack.slug}/License.txt\`)`
    );
    const allCopied = [...copied, ...copiedTextures];
    docLines.push(`- **Files**: ${allCopied.map((f) => `\`assets/kenney/${pack.slug}/${f}\``).join(', ')}`);
    docLines.push('');
  }

  if (!listOnly) {
    fs.writeFileSync(path.join(ROOT, 'THIRD_PARTY_ASSETS.md'), docLines.join('\n'), 'utf8');
    console.log('Successfully fetched all CC0 glTF assets and updated THIRD_PARTY_ASSETS.md.');
  }

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

main().catch((err) => {
  console.error('Asset fetch failed:', err.message || err);
  process.exit(1);
});
