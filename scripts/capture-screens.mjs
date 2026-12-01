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

function assertRectsValid(rects, viewportW = 844, viewportH = 390) {
  for (const r of rects) {
    assert.ok(r.w >= 44 && r.h >= 44, `${r.id} too small: ${r.w}x${r.h}`);
    assert.ok(r.left >= 0 && r.right <= viewportW && r.top >= 0 && r.bottom <= viewportH, `${r.id} clipped: ${JSON.stringify(r)}`);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      assert.equal(overlap, false, `HUD overlap between ${a.id} and ${b.id}`);
    }
  }
}

async function getVisibleRects(page, ids) {
  return page.evaluate((list) => {
    return list
      .map((id) => {
        const el = document.getElementById(id);
        if (!el || el.hidden) return null;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return null;
        return { id, w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      })
      .filter(Boolean);
  }, ids);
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
  const consoleErrors = [];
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
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('requestfailed', (req) => failedRequests.push(`${req.url()} (${req.failure()?.errorText})`));

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 30000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(400);

    // 1. Standing next to parked car on promenade
    const startMode = await page.evaluate(() => window.__LUKA_VALA__.getMode());
    assert.equal(startMode, 'ON_FOOT', 'Player must start ON_FOOT');
    assertRectsValid(await getVisibleRects(page, ['move-stick', 'btn-sprint', 'btn-pause']));
    await page.screenshot({ path: path.join(OUT_DIR, '01-on-foot-start.png'), animations: 'disabled' });

    // 2. Running along the street (virtual stick forward + Sprint hold)
    const stickBox = await page.locator('#move-stick').boundingBox();
    const sx = stickBox.x + stickBox.width / 2;
    const sy = stickBox.y + stickBox.height / 2;
    await page.keyboard.down('ShiftLeft');
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx, sy - 34, { steps: 6 });
    await page.waitForFunction(
      () => window.__LUKA_VALA__.getPlayer().speed > 5.0 && window.__LUKA_VALA__.getPlayer().z < 82.5,
      undefined,
      { timeout: 15000 }
    );
    await page.screenshot({ path: path.join(OUT_DIR, '02-running.png'), animations: 'disabled' });
    await page.mouse.up();
    await page.keyboard.up('ShiftLeft');

    // Verify right-half camera drag rotates camYaw
    const yaw0 = await page.evaluate(() => window.__LUKA_VALA__.getPlayer().camYaw);
    await page.mouse.move(620, 180);
    await page.mouse.down();
    await page.mouse.move(520, 180, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(
      (y0) => Math.abs(window.__LUKA_VALA__.getPlayer().camYaw - y0) > 0.02,
      yaw0,
      { timeout: 8000 }
    );

    // 3. Walk up to parked car until "Uđi" prompt appears
    await page.click('#btn-pause');
    await page.click('#btn-restart');
    await page.waitForSelector('#pause-modal', { state: 'hidden' });

    await page.keyboard.down('KeyD');
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => {
        const btn = document.getElementById('btn-context');
        return btn && !btn.hidden && btn.textContent.includes('Uđi');
      },
      undefined,
      { timeout: 15000 }
    );
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(250);
    assertRectsValid(await getVisibleRects(page, ['move-stick', 'btn-sprint', 'btn-context', 'btn-pause']));
    await page.screenshot({ path: path.join(OUT_DIR, '03-enter-prompt.png'), animations: 'disabled' });

    // 4. Enter car, transition ~0.6s, then drive forward
    await page.click('#btn-context');
    await page.waitForFunction(
      () => window.__LUKA_VALA__.getMode() === 'DRIVING',
      undefined,
      { timeout: 15000 }
    );
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getPlayer().visible), false);
    assertRectsValid(await getVisibleRects(page, ['speed-readout', 'btn-left', 'btn-right', 'btn-brake', 'btn-gas', 'btn-context', 'btn-pause']));

    const carZ0 = await page.evaluate(() => window.__LUKA_VALA__.getCar().z);
    const gasBox = await page.locator('#btn-gas').boundingBox();
    await page.mouse.move(gasBox.x + gasBox.width / 2, gasBox.y + gasBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(
      (z0) => window.__LUKA_VALA__.getCar().z < z0 - 6.0,
      carZ0,
      { timeout: 18000 }
    );
    await page.screenshot({ path: path.join(OUT_DIR, '04-driving-after-enter.png'), animations: 'disabled' });
    await page.mouse.up();

    // Stop car & exit back on foot
    const brakeBox = await page.locator('#btn-brake').boundingBox();
    await page.mouse.move(brakeBox.x + brakeBox.width / 2, brakeBox.y + brakeBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(
      () => Math.abs(window.__LUKA_VALA__.getCar().speed) < 0.8,
      undefined,
      { timeout: 15000 }
    );
    await page.mouse.up();
    await page.waitForFunction(
      () => {
        const btn = document.getElementById('btn-context');
        return btn && !btn.hidden && btn.textContent.includes('Izađi');
      },
      undefined,
      { timeout: 10000 }
    );
    await page.click('#btn-context');
    await page.waitForFunction(
      () => window.__LUKA_VALA__.getMode() === 'ON_FOOT',
      undefined,
      { timeout: 15000 }
    );
    const afterExit = await page.evaluate(() => ({
      player: { ...window.__LUKA_VALA__.getPlayer() },
      cam: { ...window.__LUKA_VALA__.getCamera() },
      boxes: window.__LUKA_VALA__.getBuildingBoxes(),
    }));
    assert.equal(afterExit.player.visible, true);
    assert.ok(afterExit.player.x >= -9.8, 'Exited player must not be in sea');
    const camInside = afterExit.boxes.some(
      (b) =>
        afterExit.cam.posX > b.minX && afterExit.cam.posX < b.maxX &&
        afterExit.cam.posY > b.minY && afterExit.cam.posY < b.maxY &&
        afterExit.cam.posZ > b.minZ && afterExit.cam.posZ < b.maxZ
    );
    assert.equal(camInside, false, 'Camera clipped inside building!');

    // Portrait blocker check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#rotate-overlay').isVisible(), true);

    // Offline reload check
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 20000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 10000 });

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
    assert.equal(failedRequests.length, 0, `Failed requests: ${failedRequests.join('; ')}`);

    console.log('Captured 4 screenshots and verified full walk -> enter -> drive -> stop -> exit -> walk + offline cycle.');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
