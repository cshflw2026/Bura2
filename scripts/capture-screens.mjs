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

    // 1. Walking among pedestrians on promenade
    const startMode = await page.evaluate(() => window.__LUKA_VALA__.getMode());
    assert.equal(startMode, 'ON_FOOT', 'Player must start ON_FOOT');
    assertRectsValid(await getVisibleRects(page, ['move-stick', 'btn-sprint', 'btn-pause']));

    const stickBox = await page.locator('#move-stick').boundingBox();
    const sx = stickBox.x + stickBox.width / 2;
    const sy = stickBox.y + stickBox.height / 2;
    await page.keyboard.down('ShiftLeft');
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx, sy - 34, { steps: 6 });
    await page.waitForFunction(
      () => {
        const p = window.__LUKA_VALA__.getPlayer();
        const peds = window.__LUKA_VALA__.getPedestrians();
        const nearVisible = peds.pool.filter(
          (a) => a.active && a.z < p.z - 2 && a.z > p.z - 36 && Math.abs(a.x - p.x) < 15
        );
        return p.z < 83.0 && nearVisible.length >= 1;
      },
      undefined,
      { timeout: 45000 }
    );
    await page.mouse.up();
    await page.keyboard.up('ShiftLeft');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT_DIR, '01-walk-pedestrians.png'), animations: 'disabled' });

    // Verify right-half camera drag rotates camYaw
    const yaw0 = await page.evaluate(() => window.__LUKA_VALA__.getPlayer().camYaw);
    await page.mouse.move(620, 180);
    await page.mouse.down();
    await page.mouse.move(520, 180, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(
      (y0) => Math.abs(window.__LUKA_VALA__.getPlayer().camYaw - y0) > 0.02,
      yaw0,
      { timeout: 12000 }
    );

    // 2. Restart, walk to car, enter, and drive among ambient traffic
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
      { timeout: 25000 }
    );
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(200);
    assertRectsValid(await getVisibleRects(page, ['move-stick', 'btn-sprint', 'btn-context', 'btn-pause']));

    await page.click('#btn-context');
    await page.waitForFunction(() => window.__LUKA_VALA__.getMode() === 'DRIVING', undefined, { timeout: 20000 });
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getPlayer().visible), false);
    assertRectsValid(await getVisibleRects(page, ['speed-readout', 'btn-left', 'btn-right', 'btn-brake', 'btn-gas', 'btn-context', 'btn-pause']));

    const gasBox = await page.locator('#btn-gas').boundingBox();
    await page.mouse.move(gasBox.x + gasBox.width / 2, gasBox.y + gasBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(
      () => {
        const car = window.__LUKA_VALA__.getCar();
        const tr = window.__LUKA_VALA__.getTraffic();
        const visibleAhead = tr.pool.filter(
          (c) => c.active && c.z < car.z - 4 && c.z > car.z - 48
        );
        return car.z < 79 && visibleAhead.length >= 1;
      },
      undefined,
      { timeout: 50000 }
    );
    await page.screenshot({ path: path.join(OUT_DIR, '02-drive-traffic.png'), animations: 'disabled' });
    await page.mouse.up();

    // 3. Stop car, exit back on foot, and position near parked car with camera occluded by vehicle
    const brakeBox = await page.locator('#btn-brake').boundingBox();
    await page.mouse.move(brakeBox.x + brakeBox.width / 2, brakeBox.y + brakeBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(() => Math.abs(window.__LUKA_VALA__.getCar().speed) < 0.8, undefined, { timeout: 15000 });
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
    await page.waitForFunction(() => window.__LUKA_VALA__.getMode() === 'ON_FOOT', undefined, { timeout: 15000 });

    // Walk toward front bumper of parked car and rotate camera so car is directly behind player
    await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      const car = window.__LUKA_VALA__.getCar();
      p.x = car.x - 1.55;
      p.z = car.z - 3.0;
      p.camYaw = Math.PI;
      p.camPitch = 0.0;
    });
    await page.waitForFunction(
      () => {
        const cam = window.__LUKA_VALA__.getCamera();
        const car = window.__LUKA_VALA__.getCar();
        return cam.vehiclePullT < 0.85 && cam.posZ < car.z - 1.6;
      },
      undefined,
      { timeout: 25000 }
    );
    await page.waitForTimeout(250);
    const camStats = await page.evaluate(() => ({
      cam: { ...window.__LUKA_VALA__.getCamera() },
      car: { ...window.__LUKA_VALA__.getCar() },
      trafficCount: window.__LUKA_VALA__.getTraffic().activeCount,
      pedCount: window.__LUKA_VALA__.getPedestrians().activeCount,
    }));
    assert.ok(camStats.trafficCount >= 4 && camStats.trafficCount <= 8, `Expected 4-8 traffic, got ${camStats.trafficCount}`);
    assert.ok(camStats.pedCount >= 8 && camStats.pedCount <= 12, `Expected 8-12 peds, got ${camStats.pedCount}`);
    assert.ok(camStats.cam.posZ < camStats.car.z - 1.6, 'Camera clipped into parked car!');
    await page.screenshot({ path: path.join(OUT_DIR, '03-camera-near-vehicle.png'), animations: 'disabled' });

    // Portrait blocker check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#rotate-overlay').isVisible(), true);

    // ?debug overlay check (draws & triangles)
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(`${url}?debug`, { waitUntil: 'networkidle' });
    await page.waitForFunction(
      () => (document.getElementById('debug-overlay')?.textContent || '').includes('tris'),
      undefined,
      { timeout: 25000 }
    );
    const debugInfo = await page.evaluate(() => ({
      text: document.getElementById('debug-overlay')?.textContent || '',
      render: window.__LUKA_VALA__.getRenderStats(),
    }));
    assert.ok(debugInfo.text.includes('draws') && debugInfo.text.includes('tris'), `Debug text missing draws/tris: ${debugInfo.text}`);
    console.log('DEBUG STATS:', debugInfo.text, JSON.stringify(debugInfo.render));

    // Offline reload check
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

    console.log('Captured 3 screenshots and verified pedestrians, traffic, camera pullback, ?debug stats, and offline SW cycle.');
  } catch (err) {
    try {
      const pages = browser.contexts()[0]?.pages() || [];
      if (pages[0]) {
        const snap = await pages[0].evaluate(() => ({
          mode: window.__LUKA_VALA__?.getMode(),
          renderCount: window.__LUKA_VALA__?.getRenderCount(),
          player: window.__LUKA_VALA__?.getPlayer(),
          car: window.__LUKA_VALA__?.getCar(),
          peds: window.__LUKA_VALA__?.getPedestrians()?.pool?.filter((p) => p.active).map((p) => ({ x: p.x.toFixed(1), z: p.z.toFixed(1), s: p.state })),
          traffic: window.__LUKA_VALA__?.getTraffic()?.pool?.filter((c) => c.active).map((c) => ({ x: c.x.toFixed(1), z: c.z.toFixed(1), v: c.speed.toFixed(1) })),
        }));
        console.error('FAILURE SNAPSHOT:', JSON.stringify(snap));
      }
    } catch {}
    throw err;
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
