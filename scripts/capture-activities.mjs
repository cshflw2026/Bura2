import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVE_ROOT = process.argv[2] ? path.resolve(ROOT, process.argv[2]) : path.join(ROOT, 'dist');
const OUT_DIR = process.argv[3] ? path.resolve(ROOT, process.argv[3]) : path.join(ROOT, 'screens');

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
    // next
  }
}
if (!chromium) throw new Error('Playwright module not found');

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

async function assertBudget(page, label) {
  const stats = await page.evaluate(() => window.__LUKA_VALA__.getRenderStats());
  console.log(`RENDER [${label}]:`, JSON.stringify(stats));
  assert.ok(stats.calls <= 250, `${label}: draw calls ${stats.calls} > 250`);
  assert.ok(stats.triangles <= 250000, `${label}: triangles ${stats.triangles} > 250000`);
  return stats;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, url } = await startStaticServer(SERVE_ROOT);
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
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
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('requestfailed', (r) => failedRequests.push(`${r.url()} (${r.failure()?.errorText})`));

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 30000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(450);

    // Shot 1: Street Race active HUD + checkpoint rings/arrow + rival cars near start grid
    const rRace = await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const sr = window.__LUKA_VALA__.getStreetRace();
      p.mode = 'DRIVING'; p.visible = false; p.activeCarKind = 'player';
      car.x = -2.15; car.z = -86.0; car.heading = Math.PI; car.speed = 0;
      window.__LUKA_VALA__.enterOrExit();
      sr.countdownTimer = 0.02;
      cam.manualFreeze = true;
      cam.posX = -3.8; cam.posY = 3.2; cam.posZ = -75.0;
      cam.lookX = -1.5; cam.lookY = 1.2; cam.lookZ = -125.0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction(() => window.__LUKA_VALA__.getStreetRace().status === 'RACING', undefined, { timeout: 15000 });
    await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const sr = window.__LUKA_VALA__.getStreetRace();
      const cp = sr.route.checkpoints[0];
      // Frame car + 2 rivals + active checkpoint ring/pillar cleanly
      car.speed = 14.5;
      if (cp) {
        const dx = cp.x - car.x; const dz = cp.z - car.z;
        const len = Math.hypot(dx, dz) || 1;
        const fx = dx / len; const fz = dz / len;
        car.x = cp.x - fx * 26; car.z = cp.z - fz * 26;
        car.heading = Math.atan2(fx, fz);
        if (sr.rivals[0]) { sr.rivals[0].x = cp.x - fx * 19 - fz * 1.4; sr.rivals[0].z = cp.z - fz * 19 + fx * 1.4; sr.rivals[0].heading = car.heading; sr.rivals[0].speed = 15.0; }
        if (sr.rivals[1]) { sr.rivals[1].x = cp.x - fx * 22 + fz * 1.6; sr.rivals[1].z = cp.z - fz * 22 - fx * 1.6; sr.rivals[1].heading = car.heading; sr.rivals[1].speed = 14.2; }
        cam.posX = car.x - fx * 8.2; cam.posY = 3.4; cam.posZ = car.z - fz * 8.2;
        cam.lookX = cp.x; cam.lookY = 1.6; cam.lookZ = cp.z;
      }
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 6, rRace, { timeout: 15000 });
    await page.waitForSelector('#activity-hud:not([hidden])', { timeout: 10000 });
    await assertBudget(page, 'act-01-race-start');
    await page.screenshot({ path: path.join(OUT_DIR, 'act-01-race-start.png'), animations: 'disabled' });

    // Cleanly reset race to IDLE before checking Contracts Board
    await page.evaluate(() => {
      const sr = window.__LUKA_VALA__.getStreetRace();
      sr.status = 'IDLE'; sr.countdownTimer = 0; sr.goBannerTimer = 0;
      sr.rivals.forEach((r) => { r.active = false; });
    });

    // Shot 2: Fish Market Contracts Board 3-card modal at 844x390 (check zero overflow & >=44px accept buttons)
    await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      p.mode = 'ON_FOOT'; p.visible = true;
      p.x = -7.6; p.z = 46.2; p.heading = Math.PI * 0.5;
      window.__LUKA_VALA__.openContracts();
    });
    await page.waitForSelector('#contracts-modal:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(200);
    const modalCheck = await page.evaluate(() => {
      const card = document.querySelector('.contracts-card');
      const btns = Array.from(document.querySelectorAll('.contract-accept-btn')).map((b) => {
        const r = b.getBoundingClientRect();
        return { w: r.width, h: r.height, disabled: b.disabled };
      });
      return {
        scrollH: card.scrollHeight, clientH: card.clientHeight,
        scrollW: card.scrollWidth, clientW: card.clientWidth,
        cardCount: document.querySelectorAll('.contract-card').length,
        btns,
      };
    });
    console.log('CONTRACTS MODAL CHECK:', JSON.stringify(modalCheck));
    assert.equal(modalCheck.cardCount, 3);
    assert.ok(modalCheck.scrollH <= modalCheck.clientH + 1, `Contracts modal vertical overflow: ${modalCheck.scrollH} > ${modalCheck.clientH}`);
    assert.ok(modalCheck.scrollW <= modalCheck.clientW + 1, `Contracts modal horizontal overflow: ${modalCheck.scrollW} > ${modalCheck.clientW}`);
    for (const b of modalCheck.btns) assert.ok(b.w >= 44 && b.h >= 44, `Accept button too small: ${b.w}x${b.h}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'act-02-contracts-board.png'), animations: 'disabled' });
    await page.click('#btn-contracts-close');
    await page.waitForSelector('#contracts-modal', { state: 'hidden' });

    // Shot 3: Store Robbery active on-foot outside Harbor kiosk with clerk hands up + progress bar
    const rRob = await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      const cam = window.__LUKA_VALA__.getCamera();
      const rb = window.__LUKA_VALA__.getStoreRobbery();
      const st = rb.stores[0];
      p.mode = 'ON_FOOT'; p.visible = true;
      p.x = 4.55; p.y = 0.12; p.z = -18.0; p.heading = Math.PI * 0.5; p.camYaw = Math.PI * 0.5;
      st.status = 'ROBBING';
      st.robTimer = 5.4;
      st.alarmTriggered = true;
      st.clerkHandsUp = true;
      rb.activeStoreId = st.id;
      const w = window.__LUKA_VALA__.getWanted();
      w.status = 'WANTED'; w.level = 2;
      cam.manualFreeze = true;
      cam.posX = 2.05; cam.posY = 1.85; cam.posZ = -19.25;
      cam.lookX = 6.75; cam.lookY = 1.45; cam.lookZ = -18.0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 8, rRob, { timeout: 15000 });
    await page.waitForSelector('#activity-hud:not([hidden])', { timeout: 10000 });
    await assertBudget(page, 'act-03-store-robbery');
    await page.screenshot({ path: path.join(OUT_DIR, 'act-03-store-robbery.png'), animations: 'disabled' });

    // Clear robbery + wanted state for clean visual shots 4 & 5
    await page.evaluate(() => {
      const rb = window.__LUKA_VALA__.getStoreRobbery();
      rb.activeStoreId = null;
      rb.stores.forEach((s) => { s.status = 'IDLE'; s.robTimer = 0; s.threatTimer = 0; s.clerkHandsUp = false; s.alarmTriggered = false; });
      const w = window.__LUKA_VALA__.getWanted();
      w.status = 'CLEAN'; w.level = 0;
    });

    // Shot 4: Beneath a flowering pergola (< 1.5m blossoms & < 1.2m beams -> Bayer dither, ZERO pink screen veil)
    const rPerg = await page.evaluate(() => {
      const boxes = window.__LUKA_VALA__.getBuildingBoxes().camPropBoxes || [];
      const pb = boxes.find((b) => b.kind === 'pergola');
      const p = window.__LUKA_VALA__.getPlayer();
      const cam = window.__LUKA_VALA__.getCamera();
      const cx = (pb.minX + pb.maxX) * 0.5;
      const cz = (pb.minZ + pb.maxZ) * 0.5;
      p.mode = 'ON_FOOT'; p.visible = true;
      p.x = cx; p.y = 0.12; p.z = cz + 0.8; p.heading = 0;
      cam.manualFreeze = true;
      cam.posX = cx - 0.15; cam.posY = 2.48; cam.posZ = cz - 0.95;
      cam.lookX = cx + 0.25; cam.lookY = 2.55; cam.lookZ = cz + 1.8;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 6, rPerg, { timeout: 15000 });
    await assertBudget(page, 'act-04-pergola-close');
    await page.screenshot({ path: path.join(OUT_DIR, 'act-04-pergola-close.png'), animations: 'disabled' });

    // Shot 5: Left & right townhouses flanking Fish Market (verify zero duplicate/double windows on kit openings)
    const rTown = await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      const cam = window.__LUKA_VALA__.getCamera();
      p.mode = 'ON_FOOT'; p.visible = false;
      p.x = -2.0; p.z = 56.0;
      cam.manualFreeze = true;
      cam.posX = -3.6; cam.posY = 4.2; cam.posZ = 66.0;
      cam.lookX = 18.0; cam.lookY = 4.2; cam.lookZ = 34.0;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 6, rTown, { timeout: 15000 });
    await assertBudget(page, 'act-05-market-townhouses');
    await page.screenshot({ path: path.join(OUT_DIR, 'act-05-market-townhouses.png'), animations: 'disabled' });

    // v7 Save snapshot verification & offline SW reload
    const snap = await page.evaluate(() => window.__LUKA_VALA__.getSaveSnapshot());
    assert.equal(snap.version, 7);
    assert.ok(snap.activities && snap.activities.dayCycle && snap.activities.streetRace && snap.activities.contracts && snap.activities.storeRobbery);
    await page.evaluate(() => window.__LUKA_VALA__.flushSaveNow());
    await page.evaluate(async () => { if ('serviceWorker' in navigator) await navigator.serviceWorker.ready; });
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 20000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 10000 });

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
    assert.equal(failedRequests.length, 0, `Failed requests: ${failedRequests.join('; ')}`);
    console.log('ALL 5 ACTIVITY & VISUAL SHOTS + V7 SAVE + OFFLINE RELOAD VERIFIED.');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
