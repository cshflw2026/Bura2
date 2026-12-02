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

    // 1. Walk to car, get in, commit crime, then trigger delivery HUD + glowing beacon screenshot FIRST,
    //    or let's test delivery run -> vehicle chase -> on-foot police cleanly!
    // Step A: Walk up to car, enter, drive into yellow pickup pillar (< 15 km/h) -> GOTO_DROPOFF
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

    // Drive slowly through pickup point at (-2.15, 78.0) -> starts delivery & collects cargo
    await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      car.x = -2.15;
      car.z = 78.2;
      car.heading = Math.PI;
      car.speed = 2.2;
    });
    await page.waitForFunction(
      () => window.__LUKA_VALA__.getDelivery().status === 'GOTO_DROPOFF',
      undefined,
      { timeout: 15000 }
    );

    // Position car facing the active green drop-off/turnaround beacon down the street for clear screenshot
    const rDel = await page.evaluate(() => {
      const d = window.__LUKA_VALA__.getDelivery();
      const stop = d.stops[d.stopIndex];
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const dir = stop.z < car.z ? -1 : 1;
      car.x = -2.15;
      car.z = stop.z - dir * 24;
      car.heading = dir < 0 ? Math.PI : 0;
      car.speed = 11.5;
      cam.posX = car.x;
      cam.posY = 2.25;
      cam.posZ = car.z - dir * 6.0;
      cam.lookX = car.x;
      cam.lookY = 1.25;
      cam.lookZ = car.z + dir * 18;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 2, rDel, { timeout: 15000 });

    assertRectsValid(
      await getVisibleRects(page, ['speed-readout', 'delivery-hud', 'wanted-bar', 'btn-pause', 'btn-left', 'btn-right', 'btn-brake', 'btn-gas']),
      touchSet
    );
    const delText = await page.evaluate(() => ({
      obj: document.getElementById('delivery-objective')?.textContent,
      meta: document.getElementById('delivery-meta')?.textContent,
      status: window.__LUKA_VALA__.getDelivery().status,
      dist: window.__LUKA_VALA__.getDelivery().routeDistanceMeters,
    }));
    assert.equal(delText.status, 'GOTO_DROPOFF');
    assert.ok(delText.dist >= 300 && delText.dist <= 600);
    await page.screenshot({ path: path.join(OUT_DIR, '03-delivery-hud-marker.png'), animations: 'disabled' });

    // Complete delivery via all remaining stops -> verify payout added to walletCents & toast
    const totalStops = await page.evaluate(() => window.__LUKA_VALA__.getDelivery().stops.length);
    for (let sIdx = 0; sIdx < totalStops; sIdx++) {
      await page.evaluate(() => {
        const d = window.__LUKA_VALA__.getDelivery();
        const car = window.__LUKA_VALA__.getCar();
        const stop = d.stops[d.stopIndex];
        if (stop) {
          car.x = stop.x;
          car.z = stop.z;
          car.speed = 1.2;
        }
      });
      await page.waitForFunction(
        (idx) => {
          const d = window.__LUKA_VALA__.getDelivery();
          return d.stopIndex > idx || d.runsCompleted >= 1;
        },
        sIdx,
        { timeout: 15000 }
      );
    }
    await page.waitForFunction(
      () => {
        const d = window.__LUKA_VALA__.getDelivery();
        return d.runsCompleted >= 1 && window.__LUKA_VALA__.getWanted().walletCents > 50000;
      },
      undefined,
      { timeout: 15000 }
    );
    const afterDeliveryWallet = await page.evaluate(() => window.__LUKA_VALA__.getWanted().walletCents);
    console.log('DELIVERY COMPLETED WALLET:', afterDeliveryWallet, 'RUN INFO:', JSON.stringify(delText));

    // Step B: Trigger wanted chase -> 02-vehicle-cruiser.png (cruiser alongside, camera >= 4m away, never in car box)
    await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      car.x = -2.15;
      car.z = 68;
      car.heading = Math.PI;
      car.speed = 11.5;
      const tc = window.__LUKA_VALA__.getTraffic().pool[0];
      tc.active = true;
      tc.lane = 0;
      tc.dir = -1;
      tc.x = -2.15;
      tc.z = 64.5;
      tc.speed = 2.0;
      const w = window.__LUKA_VALA__.getPedestrians().pool[0];
      w.active = true;
      w.flinchTimer = 0;
      w.x = -6.0;
      w.z = 64.5;
      w.heading = Math.atan2(4, 0);
    });
    const gasBox = await page.locator('#btn-gas').boundingBox();
    await page.mouse.move(gasBox.x + gasBox.width / 2, gasBox.y + gasBox.height / 2);
    await page.mouse.down();
    await page.waitForFunction(() => window.__LUKA_VALA__.getWanted().status === 'WANTED', undefined, { timeout: 20000 });
    await page.mouse.up();

    // Place cruiser alongside car (even partially between camera and car) & verify camera >= 4m and not inside car
    const rChase = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const u = window.__LUKA_VALA__.getPolice().cruisers[0];
      if (u) {
        u.active = true;
        u.x = car.x + 2.35;
        u.z = car.z + 2.6;
        u.heading = Math.PI;
        u.speed = 11.5;
      }
      car.speed = 11.2;
      cam.posX = car.x;
      cam.posY = 2.2;
      cam.posZ = car.z + 6.2;
      cam.lookX = car.x;
      cam.lookY = 1.1;
      cam.lookZ = car.z - 3.5;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 3, rChase, { timeout: 15000 });

    const chaseCheck = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      return {
        dist: Math.hypot(cam.posX - car.x, cam.posZ - car.z),
        insideX: Math.abs(cam.posX - car.x) < 1.1 && Math.abs(cam.posZ - car.z) < 2.25 && cam.posY < 1.9,
      };
    });
    assert.ok(chaseCheck.dist >= 4.0, `Vehicle camera distance < 4m: ${chaseCheck.dist}`);
    assert.equal(chaseCheck.insideX, false, 'Vehicle camera entered player car box');
    await page.screenshot({ path: path.join(OUT_DIR, '02-vehicle-cruiser.png'), animations: 'disabled' });

    // Step C: Exit car cleanly onto promenade and let 2 officers deploy near on-foot player -> 01-on-foot-police.png
    await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const player = window.__LUKA_VALA__.getPlayer();
      const police = window.__LUKA_VALA__.getPolice();
      const wanted = window.__LUKA_VALA__.getWanted();
      wanted.level = 2;
      car.speed = 0;
      player.mode = 'ON_FOOT';
      player.visible = true;
      player.x = -6.0;
      player.y = 0.16;
      player.z = 52.0;
      player.camYaw = 0; // looking toward +Z where officers deploy
      player.camPitch = 0.12;
      for (let i = 0; i < 2; i++) {
        police.cruisers[i].active = true;
        police.cruisers[i].x = i === 0 ? -2.15 : 2.15;
        police.cruisers[i].z = 57.5 + i * 2.5;
        police.cruisers[i].speed = 0;
        police.officers[i].active = true;
        police.officers[i].variant = i;
        police.officers[i].x = i === 0 ? -5.6 : -6.6;
        police.officers[i].y = 0.16;
        police.officers[i].z = 55.2;
        police.officers[i].speed = 0;
      }
    });
    const rFoot = await page.evaluate(() => window.__LUKA_VALA__.getRenderCount());
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 6, rFoot, { timeout: 15000 });

    const footPoliceCheck = await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      const cam = window.__LUKA_VALA__.getCamera();
      const o0 = window.__LUKA_VALA__.getPolice().officers[0];
      const o1 = window.__LUKA_VALA__.getPolice().officers[1];
      return {
        camDist: Math.hypot(cam.posX - p.x, cam.posZ - p.z),
        d0: Math.hypot(o0.x - p.x, o0.z - p.z),
        d1: Math.hypot(o1.x - p.x, o1.z - p.z),
        dPair: Math.hypot(o0.x - o1.x, o0.z - o1.z),
      };
    });
    assert.ok(footPoliceCheck.camDist >= 3.0, `On-foot cam dist < 3m: ${footPoliceCheck.camDist}`);
    assert.ok(footPoliceCheck.d0 >= 1.45 && footPoliceCheck.d1 >= 1.45, `Officer too close to player: ${JSON.stringify(footPoliceCheck)}`);
    assert.ok(footPoliceCheck.dPair >= 0.68, `Officers overlapped: ${footPoliceCheck.dPair}`);
    await page.screenshot({ path: path.join(OUT_DIR, '01-on-foot-police.png'), animations: 'disabled' });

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

    console.log('Captured 3 screenshots and verified on-foot police, vehicle cruiser, delivery HUD/marker, ?debug, and offline reload.');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
