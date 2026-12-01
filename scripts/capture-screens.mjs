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

function assertRectsValid(rects, minSizeIds, viewportW = 844, viewportH = 390) {
  for (const r of rects) {
    if (minSizeIds.has(r.id)) {
      assert.ok(r.w >= 44 && r.h >= 44, `${r.id} touch target too small: ${r.w}x${r.h}`);
    }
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
    await page.waitForTimeout(450);

    const touchSet = new Set(['move-stick', 'btn-sprint', 'btn-context', 'btn-pause', 'btn-left', 'btn-right', 'btn-brake', 'btn-gas']);

    // 1. On-foot camera framing (~4.2m behind, ~1.8m up, <20% screen) & initial HUD
    const footStats = await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      const cam = window.__LUKA_VALA__.getCamera();
      const w = window.__LUKA_VALA__.getWanted();
      const d = Math.hypot(cam.posX - p.x, cam.posZ - p.z);
      return { mode: window.__LUKA_VALA__.getMode(), dist: d, camY: cam.posY, wallet: w.walletCents };
    });
    assert.equal(footStats.mode, 'ON_FOOT');
    assert.ok(footStats.dist >= 3.0 && footStats.dist <= 5.2, `Unexpected on-foot cam dist: ${footStats.dist}`);
    assert.equal(footStats.wallet, 50000);
    assertRectsValid(await getVisibleRects(page, ['wanted-bar', 'btn-pause', 'move-stick', 'btn-sprint']), touchSet);
    await page.screenshot({ path: path.join(OUT_DIR, '01-on-foot-camera.png'), animations: 'disabled' });

    // 2. Walk to car, enter, commit a witnessed car ram, and capture wanted stars + cruiser behind player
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
    await page.click('#btn-context');
    await page.waitForFunction(() => window.__LUKA_VALA__.getMode() === 'DRIVING', undefined, { timeout: 20000 });

    // Place a traffic car + sidewalk witness directly ahead of player car so driving forward triggers a real witnessed ram
    await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      car.x = -2.15;
      car.z = 70;
      car.heading = Math.PI;
      car.speed = 11.0;

      const traffic = window.__LUKA_VALA__.getTraffic();
      const tc = traffic.pool[0];
      tc.active = true;
      tc.lane = 0;
      tc.dir = -1;
      tc.x = -2.15;
      tc.z = 66.5;
      tc.speed = 2.0;

      const peds = window.__LUKA_VALA__.getPedestrians();
      const w = peds.pool[0];
      w.active = true;
      w.flinchTimer = 0;
      w.x = -6.0;
      w.z = 66.5;
      w.heading = Math.atan2(4, 0);
    });

    const gasBox = await page.locator('#btn-gas').boundingBox();
    await page.mouse.move(gasBox.x + gasBox.width / 2, gasBox.y + gasBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(() => window.__LUKA_VALA__.getWanted().status === 'WANTED', undefined, { timeout: 20000 });

    // Keep driving briefly while cruiser catches up behind camera view (~12-26m behind car)
    await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const police = window.__LUKA_VALA__.getPolice();
      const u = police.cruisers[0];
      if (u && u.active) {
        u.x = car.x;
        u.z = car.z + 13.5;
        u.heading = Math.PI;
        u.speed = 15.5;
      }
    });
    await page.mouse.up();
    await page.waitForFunction(
      () => {
        const car = window.__LUKA_VALA__.getCar();
        const u = window.__LUKA_VALA__.getPolice().cruisers[0];
        return u && u.active && Math.abs(u.z - car.z) < 16 && window.__LUKA_VALA__.getWanted().level >= 1;
      },
      undefined,
      { timeout: 15000 }
    );
    const rBefore = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const police = window.__LUKA_VALA__.getPolice();
      const u = police.cruisers[0];
      u.x = car.x + 2.15;
      u.z = car.z + 2.15;
      u.heading = Math.PI;
      u.speed = 11.5;
      car.speed = 11.0;
      cam.posX = car.x;
      cam.posY = 2.2;
      cam.posZ = car.z + 6.4;
      cam.lookX = car.x;
      cam.lookY = 1.1;
      cam.lookZ = car.z - 3.5;
      cam.vehiclePullT = 1.0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 2, rBefore, { timeout: 15000 });
    const chaseSnap = await page.evaluate(() => ({
      car: window.__LUKA_VALA__.getCar(),
      cam: window.__LUKA_VALA__.getCamera(),
      u0: window.__LUKA_VALA__.getPolice().cruisers[0],
      wanted: window.__LUKA_VALA__.getWanted(),
    }));
    console.log('CHASE SNAP:', JSON.stringify({
      carZ: chaseSnap.car.z.toFixed(2),
      camZ: chaseSnap.cam.posZ.toFixed(2),
      u0: { active: chaseSnap.u0.active, x: chaseSnap.u0.x.toFixed(2), z: chaseSnap.u0.z.toFixed(2) },
      stars: chaseSnap.wanted.level,
    }));
    assertRectsValid(await getVisibleRects(page, ['speed-readout', 'wanted-bar', 'btn-pause', 'btn-left', 'btn-right', 'btn-brake', 'btn-gas']), touchSet);
    const filledStars = await page.locator('.wanted-star.is-filled').count();
    assert.ok(filledStars >= 1, 'Expected at least 1 filled wanted star');
    await page.screenshot({ path: path.join(OUT_DIR, '02-wanted-chase.png'), animations: 'disabled' });

    // 3. Stop car so cruiser pins within 3m for 2.5s -> BUSTED toast + fine deduction + respawn
    const brakeBox = await page.locator('#btn-brake').boundingBox();
    await page.mouse.move(brakeBox.x + brakeBox.width / 2, brakeBox.y + brakeBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(() => Math.abs(window.__LUKA_VALA__.getCar().speed) < 0.8, undefined, { timeout: 20000 });
    await page.mouse.up();

    await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cruisers = window.__LUKA_VALA__.getPolice().cruisers;
      cruisers[0].x = car.x;
      cruisers[0].z = car.z + 2.4;
      cruisers[0].heading = Math.PI;
      cruisers[0].speed = 0;
      if (cruisers[1] && cruisers[1].active) {
        cruisers[1].x = car.x + 2.2;
        cruisers[1].z = car.z + 8.5;
        cruisers[1].speed = 0;
      }
    });

    await page.waitForFunction(
      () => {
        const w = window.__LUKA_VALA__.getWanted();
        const toast = document.getElementById('law-toast');
        return w.status === 'CLEAN' && w.totalBusts >= 1 && toast && !toast.hidden;
      },
      undefined,
      { timeout: 90000 }
    );
    await page.waitForTimeout(150);
    const postBust = await page.evaluate(() => ({
      mode: window.__LUKA_VALA__.getMode(),
      wanted: { ...window.__LUKA_VALA__.getWanted() },
      walletText: document.getElementById('wallet-value')?.textContent,
      toastText: document.getElementById('law-toast')?.textContent,
    }));
    assert.equal(postBust.mode, 'ON_FOOT');
    assert.equal(postBust.wanted.level, 0);
    assert.ok(postBust.wanted.walletCents < 50000, `Fine not deducted: ${postBust.wanted.walletCents}`);
    assert.ok(postBust.toastText && postBust.toastText.includes('Uhićen!'), `Unexpected busted toast: ${postBust.toastText}`);
    await page.screenshot({ path: path.join(OUT_DIR, '03-busted-toast.png'), animations: 'disabled' });

    // Portrait blocker check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#rotate-overlay').isVisible(), true);

    // ?debug overlay check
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
    assert.ok(debugInfo.text.includes('draws') && debugInfo.text.includes('tris'), `Missing draws/tris: ${debugInfo.text}`);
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

    console.log('Captured 3 screenshots and verified on-foot camera, wanted chase, busted toast/fine/respawn, ?debug, and offline reload.');
  } catch (err) {
    try {
      const pages = browser.contexts()[0]?.pages() || [];
      if (pages[0]) {
        const snap = await pages[0].evaluate(() => ({
          mode: window.__LUKA_VALA__?.getMode(),
          wanted: window.__LUKA_VALA__?.getWanted(),
          car: window.__LUKA_VALA__?.getCar(),
          police: window.__LUKA_VALA__?.getPolice(),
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
