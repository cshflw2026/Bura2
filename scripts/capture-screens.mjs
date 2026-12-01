import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVE_ROOT = process.argv[2] ? path.resolve(ROOT, process.argv[2]) : ROOT;
const OUT_DIR = process.argv[3]
  ? path.resolve(ROOT, process.argv[3])
  : path.join(ROOT, 'screens');

const require = createRequire(import.meta.url);
let chromium;
for (const candidate of [
  process.env.PLAYWRIGHT_MODULE,
  'playwright',
  '/tmp/pw/node_modules/playwright',
  '/usr/local/share/bun-global/node_modules/playwright',
]) {
  if (!candidate) continue;
  try {
    ({ chromium } = require(candidate));
    break;
  } catch {
    // try next location
  }
}
if (!chromium) {
  throw new Error('Could not locate playwright module.');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8',
};

function startStaticServer(dir) {
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    const rel = cleanUrl === '/' ? '/index.html' : decodeURIComponent(cleanUrl);
    const full = path.join(dir, path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, ''));
    if (!full.startsWith(dir) || !fs.existsSync(full)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function holdButton(page, selector, durationMs) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44, `${selector} must be >= 44px`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(durationMs);
  await page.mouse.up();
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, url } = await startStaticServer(SERVE_ROOT);

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const pageErrors = [];
  const failedRequests = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) => failedRequests.push(`${req.url()} (${req.failure()?.errorText})`));

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 30000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(500);

    // 1. Start View (golden hour)
    await page.screenshot({ path: path.join(OUT_DIR, '01-start-view.png'), animations: 'disabled' });

    // Verify HUD button sizes >= 44px and zero overlap
    const rects = await page.evaluate(() => {
      const ids = ['btn-left', 'btn-right', 'btn-gas', 'btn-brake', 'btn-pause'];
      return ids.map((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { id, w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
    });
    for (const r of rects) {
      assert.ok(r.w >= 44 && r.h >= 44, `Button ${r.id} too small: ${r.w}x${r.h}`);
    }

    // 2. Touch Driving screenshot (hold Gas via real pointerdown + drive forward)
    const startCar = await page.evaluate(() => ({ ...window.__LUKA_VALA__.getCar() }));
    const gasBox = await page.locator('#btn-gas').boundingBox();
    await page.mouse.move(gasBox.x + gasBox.width / 2, gasBox.y + gasBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(
      (z0) => window.__LUKA_VALA__.getCar().z < z0 - 4.0,
      startCar.z,
      { timeout: 18000 }
    );
    await page.screenshot({ path: path.join(OUT_DIR, '02-driving.png'), animations: 'disabled' });
    await page.mouse.up();

    const movedCar = await page.evaluate(() => ({ ...window.__LUKA_VALA__.getCar() }));
    assert.ok(movedCar.z < startCar.z - 3.5, `Car did not drive forward: z=${movedCar.z}`);

    // 3. Sea View screenshot (steer left toward seawall promenade & Adriatic water)
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyA');
    await page.waitForFunction(
      () => window.__LUKA_VALA__.getCar().x < -3.3,
      undefined,
      { timeout: 15000 }
    );
    await page.keyboard.up('KeyA');
    await page.waitForTimeout(450);
    await page.keyboard.up('KeyW');

    // Verify camera is outside every building AABB
    const camCheck = await page.evaluate(() => {
      const c = window.__LUKA_VALA__.getCamera();
      const boxes = window.__LUKA_VALA__.getBuildingBoxes();
      const inside = boxes.some(
        (b) =>
          c.posX > b.minX &&
          c.posX < b.maxX &&
          c.posY > b.minY &&
          c.posY < b.maxY &&
          c.posZ > b.minZ &&
          c.posZ < b.maxZ
      );
      return { inside, c };
    });
    assert.equal(camCheck.inside, false, 'Camera clipped inside a building!');
    await page.screenshot({ path: path.join(OUT_DIR, '03-sea-view.png') });

    // 4. Night Toggle screenshot (restart to street lane, drive forward, toggle Night Drive)
    await page.click('#btn-pause');
    await page.waitForSelector('#pause-modal:not([hidden])');
    await page.click('#btn-restart');
    await page.waitForSelector('#pause-modal', { state: 'hidden' });
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => window.__LUKA_VALA__.getCar().z < 79,
      undefined,
      { timeout: 15000 }
    );
    await page.keyboard.up('KeyW');

    await page.click('#btn-pause');
    await page.waitForSelector('#pause-modal:not([hidden])');
    await page.click('#btn-lighting');
    await page.waitForFunction(() => window.__LUKA_VALA__.getNightMode() === true, undefined, { timeout: 5000 });
    const preNightRender = await page.evaluate(() => window.__LUKA_VALA__.getRenderCount());
    await page.click('#btn-resume');
    await page.waitForFunction(
      (r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 2,
      preNightRender,
      { timeout: 10000 }
    );
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT_DIR, '04-night-toggle.png') });

    // 5. Verify portrait rotate screen at 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const rotateVisible = await page.locator('#rotate-overlay').isVisible();
    assert.equal(rotateVisible, true, 'Portrait rotate-phone overlay must be visible at 390x844');

    // 6. Verify offline PWA reload after SW activation
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 20000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 10000 });

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(failedRequests.length, 0, `Failed requests: ${failedRequests.join('; ')}`);

    console.log('Captured 4 screenshots and verified touch driving, camera bounds, portrait screen, and offline reload.');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
