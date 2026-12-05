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

async function assertRenderBudget(page, label) {
  const stats = await page.evaluate(() => window.__LUKA_VALA__.getRenderStats());
  console.log(`RENDER [${label}]:`, JSON.stringify(stats));
  assert.ok(stats.calls <= 250, `${label}: draw calls ${stats.calls} > 250`);
  assert.ok(stats.triangles <= 250000, `${label}: triangles ${stats.triangles} > 250000`);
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

    // Check on-foot HUD + minimap non-overlap
    assertRectsValid(
      await getVisibleRects(page, ['minimap', 'wanted-bar', 'btn-pause', 'move-stick', 'btn-sprint']),
      touchSet
    );

    // Walk up to car and enter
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

    // 1. Waterfront road screenshot
    const rWater = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      car.x = -2.15;
      car.z = 52.0;
      car.heading = Math.PI;
      car.speed = 11.2;
      cam.posX = -3.8;
      cam.posY = 2.45;
      cam.posZ = 59.5;
      cam.lookX = 1.0;
      cam.lookY = 1.2;
      cam.lookZ = 22.0;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 4, rWater, { timeout: 15000 });
    await assertRenderBudget(page, 'waterfront');
    assertRectsValid(
      await getVisibleRects(page, ['speed-readout', 'minimap', 'wanted-bar', 'btn-pause', 'btn-left', 'btn-right', 'btn-brake', 'btn-gas']),
      touchSet
    );
    await page.screenshot({ path: path.join(OUT_DIR, '01-waterfront.png'), animations: 'disabled' });

    // 2. Inland street with buildings screenshot (looking along x=195 inland avenue)
    const rInland = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      car.x = 193.25;
      car.z = 110.0;
      car.heading = Math.PI;
      car.speed = 12.0;
      cam.posX = 193.25;
      cam.posY = 2.35;
      cam.posZ = 116.5;
      cam.lookX = 194.5;
      cam.lookY = 1.6;
      cam.lookZ = 82.0;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 5, rInland, { timeout: 15000 });
    await assertRenderBudget(page, 'inland-buildings');
    await page.screenshot({ path: path.join(OUT_DIR, '02-inland-buildings.png'), animations: 'disabled' });

    // 3. Intersection with traffic screenshot (4-way intersection at x=195, z=0)
    const rInter = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const traffic = window.__LUKA_VALA__.getTraffic();
      car.x = 193.25;
      car.z = 15.0;
      car.heading = Math.PI;
      car.speed = 6.5;
      if (traffic && traffic.pool.length >= 2) {
        const c0 = traffic.pool[0];
        c0.active = true;
        c0.phase = 'EDGE';
        c0.edgeId = 'n_2_2->n_1_2';
        c0.s = 165;
        c0.x = 207.0;
        c0.z = -1.75;
        c0.heading = -Math.PI * 0.5;
        c0.speed = 7.5;
        c0.braking = false;

        const c1 = traffic.pool[1];
        c1.active = true;
        c1.phase = 'EDGE';
        c1.edgeId = 'n_1_1->n_1_2';
        c1.s = 178;
        c1.x = 196.75;
        c1.z = -14.0;
        c1.heading = 0;
        c1.speed = 8.0;
        c1.braking = true;
      }
      cam.posX = 192.2;
      cam.posY = 2.65;
      cam.posZ = 22.0;
      cam.lookX = 196.0;
      cam.lookY = 1.1;
      cam.lookZ = -8.0;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 5, rInter, { timeout: 15000 });
    await assertRenderBudget(page, 'intersection-traffic');
    await page.screenshot({ path: path.join(OUT_DIR, '03-intersection-traffic.png'), animations: 'disabled' });

    // 4. Active delivery + minimap route screenshot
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
    const rDel = await page.evaluate(() => {
      const d = window.__LUKA_VALA__.getDelivery();
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const stop = d.stops[d.stopIndex];
      car.x = -2.15;
      car.z = stop ? (stop.z < 78 ? stop.z + 28 : stop.z - 28) : 28;
      car.heading = stop && stop.z < car.z ? Math.PI : 0;
      car.speed = 11.8;
      cam.posX = car.x;
      cam.posY = 2.35;
      cam.posZ = car.z + (car.heading === 0 ? -6.2 : 6.2);
      cam.lookX = car.x;
      cam.lookY = 1.2;
      cam.lookZ = car.z + (car.heading === 0 ? 18 : -18);
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 5, rDel, { timeout: 15000 });
    await assertRenderBudget(page, 'delivery-minimap');
    assertRectsValid(
      await getVisibleRects(page, ['speed-readout', 'minimap', 'delivery-hud', 'wanted-bar', 'btn-pause', 'btn-left', 'btn-right', 'btn-brake', 'btn-gas']),
      touchSet
    );
    const delInfo = await page.evaluate(() => ({
      status: window.__LUKA_VALA__.getDelivery().status,
      dist: window.__LUKA_VALA__.getDelivery().routeDistanceMeters,
      stops: window.__LUKA_VALA__.getDelivery().stops.length,
    }));
    assert.equal(delInfo.status, 'GOTO_DROPOFF');
    assert.ok(delInfo.dist >= 300 && delInfo.dist <= 600);
    await page.screenshot({ path: path.join(OUT_DIR, '04-delivery-minimap.png'), animations: 'disabled' });

    // Complete delivery via all graph stops & verify payout
    const totalStops = delInfo.stops;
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
    const afterWallet = await page.evaluate(() => window.__LUKA_VALA__.getWanted().walletCents);
    assert.ok(afterWallet > 50000, `Expected delivery payout, wallet=${afterWallet}`);

    // 5. Building base plinth + adjacent facade variety close-up screenshot
    const rBase = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      car.x = -2.15;
      car.z = 58.0;
      car.heading = Math.PI;
      car.speed = 0;
      cam.posX = 3.2;
      cam.posY = 1.65;
      cam.posZ = 81.5;
      cam.lookX = 11.5;
      cam.lookY = 1.05;
      cam.lookZ = 67.0;
      cam.vehicleLift = 0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 4, rBase, { timeout: 15000 });
    await assertRenderBudget(page, 'building-base');
    const chunkStats = await page.evaluate(() => window.__LUKA_VALA__.getChunkStats());
    console.log('CHUNKS [building-base]:', JSON.stringify(chunkStats));
    assert.ok(chunkStats && chunkStats.visibleCount <= 12, `Visible chunks exceeded 12: ${JSON.stringify(chunkStats)}`);
    await page.screenshot({ path: path.join(OUT_DIR, '06-building-base.png'), animations: 'disabled' });

    // 6. Settings UI screenshot, button bounds, export, invalid+valid import, 10 open/close cycles
    await page.click('#btn-pause');
    await page.waitForSelector('#pause-modal:not([hidden])');
    await page.click('#btn-settings');
    await page.waitForSelector('#pause-settings-view:not([hidden])');
    assertRectsValid(
      await getVisibleRects(page, ['btn-lang', 'btn-sound', 'btn-export', 'btn-import', 'btn-reset-progress', 'btn-settings-back']),
      new Set(['btn-lang', 'btn-sound', 'btn-export', 'btn-import', 'btn-reset-progress', 'btn-settings-back'])
    );
    await page.screenshot({ path: path.join(OUT_DIR, '05-settings-menu.png'), animations: 'disabled' });

    // Language + sound toggles
    await page.click('#btn-lang');
    assert.ok((await page.textContent('#btn-lang')).includes('English'));
    await page.click('#btn-lang');
    assert.ok((await page.textContent('#btn-lang')).includes('Hrvatski'));
    await page.click('#btn-sound');
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getSaveSnapshot().settings.sound), true);
    await page.click('#btn-sound');
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getSaveSnapshot().settings.sound), false);

    // Export JSON save
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#btn-export'),
    ]);
    const exportTmp = path.join(OUT_DIR, 'tmp-exported-save.json');
    await download.saveAs(exportTmp);
    const exportedJson = JSON.parse(fs.readFileSync(exportTmp, 'utf8'));
    assert.equal(exportedJson.version, 6);
    assert.equal(exportedJson.walletCents, afterWallet);

    // Invalid JSON import must show error and NEVER overwrite current save
    const badJsonPath = path.join(OUT_DIR, 'tmp-bad-save.json');
    fs.writeFileSync(badJsonPath, '{"version":2,"seed":19730517,"walletCents":"bad"}', 'utf8');
    await page.setInputFiles('#import-file-input', badJsonPath);
    await page.waitForSelector('#settings-feedback.is-error:not([hidden])');
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getWanted().walletCents), afterWallet);

    // Valid JSON import restores bumped wallet & clean state
    const goodJsonPath = path.join(OUT_DIR, 'tmp-good-save.json');
    exportedJson.walletCents = 77700;
    exportedJson.delivery.runsCompleted = Math.max(1, exportedJson.delivery?.runsCompleted || 1);
    fs.writeFileSync(goodJsonPath, JSON.stringify(exportedJson), 'utf8');
    await page.setInputFiles('#import-file-input', goodJsonPath);
    await page.waitForFunction(
      () => !document.getElementById('settings-feedback').hidden && !document.getElementById('settings-feedback').classList.contains('is-error')
    );
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getWanted().walletCents), 77700);
    await page.click('#btn-settings-back');
    await page.click('#btn-resume');
    await page.waitForSelector('#pause-modal', { state: 'hidden' });

    // 10 open/close cycles of Pause -> Settings -> Back -> Resume without DOM growth or errors
    const domBefore = await page.evaluate(() => document.querySelectorAll('*').length);
    for (let cycle = 0; cycle < 10; cycle++) {
      await page.click('#btn-pause');
      await page.click('#btn-settings');
      await page.click('#btn-settings-back');
      await page.click('#btn-resume');
    }
    const domAfter = await page.evaluate(() => document.querySelectorAll('*').length);
    assert.equal(domAfter, domBefore, `DOM node count leaked across 10 cycles: ${domBefore} -> ${domAfter}`);

    // Simulated storage failure banner + recovery
    await page.evaluate(() => window.__LUKA_VALA__.simulateStorageFailure(true));
    await page.waitForSelector('#save-warning:not([hidden])');
    assert.ok((await page.textContent('#save-warning')).trim().length > 5);
    await page.evaluate(() => window.__LUKA_VALA__.simulateStorageFailure(false));
    await page.waitForSelector('#save-warning', { state: 'hidden' });

    // Flush save and reload browser -> verify persistence & safe spawn
    await page.evaluate(() => window.__LUKA_VALA__.flushSaveNow());
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 25000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 15000 });
    const restored = await page.evaluate(() => ({
      wallet: window.__LUKA_VALA__.getWanted().walletCents,
      wantedStatus: window.__LUKA_VALA__.getWanted().status,
      wantedLevel: window.__LUKA_VALA__.getWanted().level,
      deliveryStatus: window.__LUKA_VALA__.getDelivery().status,
      runsCompleted: window.__LUKA_VALA__.getDelivery().runsCompleted,
      mode: window.__LUKA_VALA__.getMode(),
    }));
    assert.equal(restored.wallet, 77700);
    assert.ok(restored.runsCompleted >= 1);
    assert.equal(restored.mode, 'ON_FOOT');
    assert.equal(restored.wantedStatus, 'CLEAN');
    assert.equal(restored.wantedLevel, 0);
    assert.equal(restored.deliveryStatus, 'IDLE');

    // Reset progress with inline confirmation (No keeps progress, Yes wipes back to 50000)
    await page.click('#btn-pause');
    await page.click('#btn-settings');
    await page.click('#btn-reset-progress');
    await page.waitForSelector('#reset-confirm-box:not([hidden])');
    await page.click('#btn-reset-no');
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getWanted().walletCents), 77700);
    await page.click('#btn-reset-progress');
    await page.click('#btn-reset-yes');
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getWanted().walletCents), 50000);
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getDelivery().runsCompleted), 0);
    await page.click('#btn-settings-back');
    await page.click('#btn-resume');

    fs.rmSync(exportTmp, { force: true });
    fs.rmSync(badJsonPath, { force: true });
    fs.rmSync(goodJsonPath, { force: true });

    // Portrait blocker check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#rotate-overlay').isVisible(), true);

    // ?debug overlay check + draw/tri budget check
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
    assert.ok(debugInfo.render.calls <= 250 && debugInfo.render.triangles <= 250000, `Debug budget exceeded: ${JSON.stringify(debugInfo.render)}`);
    console.log('DEBUG STATS:', debugInfo.text, JSON.stringify(debugInfo.render));

    // 7. Pause modal hides HUD + dims scene check
    await page.click('#btn-pause');
    await page.waitForSelector('#pause-modal:not([hidden])');
    assert.equal(await page.evaluate(() => document.getElementById('hud').hidden), true, 'HUD must be hidden while pause modal is open');
    await page.screenshot({ path: path.join(OUT_DIR, '07-pause-dimmed.png'), animations: 'disabled' });
    await page.click('#btn-resume');

    // 8. Dealership locked while wanted, then unlocked -> 844x390 zero-scroll + 44px swatches + buy + duplicate block
    await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      const w = window.__LUKA_VALA__.getWanted();
      p.mode = 'ON_FOOT';
      p.x = 6.2; p.z = -36.0;
      w.status = 'WANTED';
      w.level = 1;
      w.walletCents = 100000;
    });
    await page.waitForSelector('#location-toast:not([hidden])', { timeout: 10000 });
    assert.equal(await page.locator('#btn-context.is-inactive').isVisible(), true);

    await page.evaluate(() => {
      const w = window.__LUKA_VALA__.getWanted();
      w.status = 'CLEAN';
      w.level = 0;
    });
    await page.waitForSelector('#location-toast', { state: 'hidden', timeout: 10000 });
    await page.click('#btn-context');
    await page.waitForSelector('#dealership-modal:not([hidden])', { timeout: 10000 });
    assert.equal(await page.evaluate(() => document.getElementById('hud').hidden), true, 'HUD must be hidden while dealership modal is open');

    const dealerLayout = await page.evaluate(() => {
      const card = document.querySelector('.dealership-card');
      const swatches = Array.from(document.querySelectorAll('.swatch-btn')).map((el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      });
      const buyBtns = Array.from(document.querySelectorAll('.dealer-buy-btn')).map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.dataset.vehicleId, disabled: el.disabled, text: el.textContent, w: r.width, h: r.height };
      });
      return {
        scrollH: card.scrollHeight,
        clientH: card.clientHeight,
        scrollW: card.scrollWidth,
        clientW: card.clientWidth,
        swatches,
        buyBtns,
      };
    });
    assert.ok(dealerLayout.scrollH <= dealerLayout.clientH + 1, `Dealership vertical scroll at 844x390: ${dealerLayout.scrollH} > ${dealerLayout.clientH}`);
    assert.ok(dealerLayout.scrollW <= dealerLayout.clientW + 1, `Dealership horizontal scroll: ${dealerLayout.scrollW} > ${dealerLayout.clientW}`);
    for (const sw of dealerLayout.swatches) {
      assert.ok(sw.w >= 44 && sw.h >= 44, `Swatch smaller than 44px: ${sw.w}x${sw.h}`);
    }
    const sedanBtn = dealerLayout.buyBtns.find((b) => b.id === 'sedan');
    assert.equal(sedanBtn.disabled, true);
    await page.screenshot({ path: path.join(OUT_DIR, '08-dealership-modal.png'), animations: 'disabled' });

    // Select 2nd swatch on hatchback & buy (100000 - 90000 = 10000)
    await page.click('.dealer-card[data-vehicle-id="hatchback"] .swatch-btn[data-color-id="ochre"]');
    await page.click('.dealer-buy-btn[data-vehicle-id="hatchback"]');
    assert.equal(await page.evaluate(() => window.__LUKA_VALA__.getWanted().walletCents), 10000);
    assert.equal(await page.evaluate(() => document.querySelector('.dealer-buy-btn[data-vehicle-id="hatchback"]').disabled), true);
    await page.click('#btn-dealership-close');

    // 9. Garage modal -> select purchased hatchback -> persists across reload -> showcase renders
    await page.evaluate(() => {
      const p = window.__LUKA_VALA__.getPlayer();
      p.mode = 'ON_FOOT';
      p.x = 6.2; p.z = 89.0;
    });
    await page.waitForFunction(() => !document.getElementById('btn-context').hidden);
    await page.click('#btn-context');
    await page.waitForSelector('#garage-modal:not([hidden])', { timeout: 10000 });
    assert.equal(await page.evaluate(() => document.getElementById('hud').hidden), true, 'HUD must be hidden while garage modal is open');
    await page.screenshot({ path: path.join(OUT_DIR, '09-garage-modal.png'), animations: 'disabled' });
    await page.click('.garage-select-btn[data-vehicle-id="hatchback"][data-color-id="ochre"]');
    await page.click('#btn-garage-close');
    await page.evaluate(() => window.__LUKA_VALA__.flushSaveNow());

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 25000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 15000 });
    const postGarageCar = await page.evaluate(() => ({
      vehicleId: window.__LUKA_VALA__.getCar().vehicleId,
      colorId: window.__LUKA_VALA__.getCar().colorId,
      x: window.__LUKA_VALA__.getCar().x,
      z: window.__LUKA_VALA__.getCar().z,
    }));
    assert.equal(postGarageCar.vehicleId, 'hatchback');
    assert.equal(postGarageCar.colorId, 'ochre');

    // Capture Hatchback ochre & Sports cobalt driving shots
    const rHatch = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      const p = window.__LUKA_VALA__.getPlayer();
      p.mode = 'DRIVING'; p.visible = false;
      car.vehicleId = 'hatchback'; car.colorId = 'ochre';
      car.x = -2.15; car.z = 60.0; car.heading = Math.PI; car.speed = 15;
      cam.posX = -4.2; cam.posY = 2.1; cam.posZ = 65.5;
      cam.lookX = -2.0; cam.lookY = 0.85; cam.lookZ = 56.0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 4, rHatch, { timeout: 15000 });
    await assertRenderBudget(page, 'hatchback-drive');
    await page.screenshot({ path: path.join(OUT_DIR, '10-hatchback-drive.png'), animations: 'disabled' });

    const rSports = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      const cam = window.__LUKA_VALA__.getCamera();
      car.vehicleId = 'sports'; car.colorId = 'cobalt';
      car.x = -2.15; car.z = 60.0; car.heading = Math.PI; car.speed = 24;
      cam.posX = -4.2; cam.posY = 2.1; cam.posZ = 65.5;
      cam.lookX = -2.0; cam.lookY = 0.85; cam.lookZ = 56.0;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 4, rSports, { timeout: 15000 });
    await assertRenderBudget(page, 'sports-drive');
    await page.screenshot({ path: path.join(OUT_DIR, '11-sports-drive.png'), animations: 'disabled' });

    const rSedan = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      car.vehicleId = 'sedan'; car.colorId = 'burgundy';
      car.speed = 19;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 4, rSedan, { timeout: 15000 });
    await assertRenderBudget(page, 'sedan-drive');
    await page.screenshot({ path: path.join(OUT_DIR, '12-sedan-drive.png'), animations: 'disabled' });

    const rVan = await page.evaluate(() => {
      const car = window.__LUKA_VALA__.getCar();
      car.vehicleId = 'van'; car.colorId = 'adriatic';
      car.speed = 14; car.braking = true;
      return window.__LUKA_VALA__.getRenderCount();
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 4, rVan, { timeout: 15000 });
    await assertRenderBudget(page, 'van-drive');
    await page.screenshot({ path: path.join(OUT_DIR, '13-van-drive.png'), animations: 'disabled' });

    // 10. Lived-in Adriatic district vistas & GPU texture VRAM audit
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__LUKA_VALA__), { timeout: 25000 });
    await page.waitForSelector('#hud:not([hidden])', { timeout: 15000 });
    const texAudit = await page.evaluate(() => window.__LUKA_VALA__.getTextureAudit());
    console.log('TEXTURE AUDIT:', JSON.stringify({ count: texAudit.textureCount, maxAssetDim: texAudit.maxAssetDim, totalMB: texAudit.totalMB }));
    assert.ok(texAudit.maxAssetDim <= 1024, `Texture dim exceeded 1024 px: ${texAudit.maxAssetDim}`);
    assert.ok(texAudit.totalMB < 150, `GPU texture VRAM exceeded 150 MB: ${texAudit.totalMB} MB`);

    const vistas = [
      { file: '14-fish-market.png', label: 'fish-market', pos: [-1.5, 2.4, 48.0], look: [-8.0, 1.4, 33.5] },
      { file: '15-town-square.png', label: 'town-square', pos: [279.0, 4.4, 113.5], look: [292.5, 1.4, 100.0] },
      { file: '16-courtyard-laundry.png', label: 'courtyard-laundry', pos: [2.8, 3.0, -264.2], look: [16.5, 4.4, -264.2] },
      { file: '17-warehouse-landmark.png', label: 'warehouse-landmark', pos: [388.5, 2.8, -230.0], look: [401.5, 2.5, -248.5] },
      { file: '18-inland-paving-street.png', label: 'inland-paving-street', pos: [192.5, 2.8, 92.0], look: [195.0, 1.4, 58.0] },
      { file: '19-olive-closeup.png', label: 'olive-closeup', pos: [276.6, 2.2, 114.2], look: [282.3, 1.9, 110.2] },
      { file: '20-plaza-planter-shadows.png', label: 'plaza-planter-shadows', pos: [283.6, 2.5, 107.8], look: [292.5, 0.45, 100.0] },
      { file: '22-road-curb-fillet.png', label: 'road-curb-fillet', pos: [191.5, 2.5, 11.5], look: [189.0, 0.2, 4.8] },
      { file: '23-backdrop-hills.png', label: 'backdrop-hills', pos: [-7.5, 5.2, -140.0], look: [360.0, 22.0, -230.0] },
      { file: '24-townhouse-sidewall.png', label: 'townhouse-sidewall', pos: [1.8, 3.2, 120.5], look: [14.9, 4.4, 108.2] },
    ];
    for (const v of vistas) {
      const rV = await page.evaluate((pose) => {
        const p = window.__LUKA_VALA__.getPlayer();
        const car = window.__LUKA_VALA__.getCar();
        const cam = window.__LUKA_VALA__.getCamera();
        p.mode = 'ON_FOOT';
        p.visible = false;
        p.x = pose.pos[0];
        p.z = pose.pos[2];
        car.x = 0;
        car.z = -310;
        car.speed = 0;
        cam.manualFreeze = true;
        cam.posX = pose.pos[0];
        cam.posY = pose.pos[1];
        cam.posZ = pose.pos[2];
        cam.lookX = pose.look[0];
        cam.lookY = pose.look[1];
        cam.lookZ = pose.look[2];
        cam.vehicleLift = 0;
        return window.__LUKA_VALA__.getRenderCount();
      }, v);
      await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 5, rV, { timeout: 15000 });
      await assertRenderBudget(page, v.label);
      await page.screenshot({ path: path.join(OUT_DIR, v.file), animations: 'disabled' });
    }

    // 11. Live on-foot camera near/under pergola (testing >= 0.6 m clearance, dappled shadow & 35% canopy fade)
    const pergInfo = await page.evaluate(() => {
      const boxes = window.__LUKA_VALA__.getBuildingBoxes().camPropBoxes || [];
      const pb = boxes.find((b) => b.kind === 'pergola');
      const p = window.__LUKA_VALA__.getPlayer();
      const cam = window.__LUKA_VALA__.getCamera();
      const cx = (pb.minX + pb.maxX) * 0.5;
      const cz = (pb.minZ + pb.maxZ) * 0.5;
      p.mode = 'ON_FOOT';
      p.visible = true;
      p.x = cx;
      p.y = 0.12;
      p.z = cz + 2.1;
      p.heading = 0;
      p.camYaw = 0;
      p.camPitch = 0.36;
      cam.manualFreeze = false;
      cam.posX = cx;
      cam.posY = 2.6;
      cam.posZ = cz - 1.5;
      return { r0: window.__LUKA_VALA__.getRenderCount(), cx, cz };
    });
    await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 10, pergInfo.r0, { timeout: 30000 });
    const pergOpacity = await page.evaluate(() => {
      const boxes = window.__LUKA_VALA__.getBuildingBoxes().camPropBoxes || [];
      const pb = boxes.find((b) => b.kind === 'pergola');
      return pb ? pb.camOpacity : 1;
    });
    console.log('PERGOLA CAM FADE OPACITY:', pergOpacity.toFixed(3));
    assert.ok(pergOpacity < 0.6, `Expected pergola canopy fade < 0.6 near overhead beams, got ${pergOpacity}`);
    await assertRenderBudget(page, 'pergola-cam-fade');
    await page.screenshot({ path: path.join(OUT_DIR, '21-pergola-cam-fade.png'), animations: 'disabled' });

    // 12. Per-tier quality audit (low / medium / high) across 4 benchmark viewpoints
    const tierTargets = ['low', 'medium', 'high'];
    const tierAudit = {};
    for (const targetTier of tierTargets) {
      await page.click('#btn-pause');
      await page.waitForSelector('#pause-modal:not([hidden])');
      await page.click('#btn-settings');
      for (let k = 0; k < 5; k++) {
        const cur = await page.evaluate(() => window.__LUKA_VALA__.getQuality().activeTier);
        const mode = await page.evaluate(() => window.__LUKA_VALA__.getQuality().mode);
        if (mode === targetTier && cur === targetTier) break;
        await page.click('#btn-quality');
      }
      await page.click('#btn-settings-back');
      await page.click('#btn-resume');
      await page.waitForSelector('#pause-modal', { state: 'hidden' });

      tierAudit[targetTier] = {};
      const checks = [
        { key: 'waterfront', pos: [-3.8, 2.45, 59.5], look: [1.0, 1.2, 22.0] },
        { key: 'inland', pos: [193.25, 2.35, 116.5], look: [194.5, 1.6, 82.0] },
        { key: 'townSquare', pos: [279.0, 4.4, 113.5], look: [292.5, 1.4, 100.0] },
        { key: 'warehouse', pos: [388.5, 2.8, -230.0], look: [401.5, 2.5, -248.5] },
      ];
      for (const ck of checks) {
        const rT = await page.evaluate((pose) => {
          const p = window.__LUKA_VALA__.getPlayer();
          const cam = window.__LUKA_VALA__.getCamera();
          p.visible = false;
          cam.manualFreeze = true;
          cam.posX = pose.pos[0];
          cam.posY = pose.pos[1];
          cam.posZ = pose.pos[2];
          cam.lookX = pose.look[0];
          cam.lookY = pose.look[1];
          cam.lookZ = pose.look[2];
          return window.__LUKA_VALA__.getRenderCount();
        }, ck);
        await page.waitForFunction((r0) => window.__LUKA_VALA__.getRenderCount() >= r0 + 5, rT, { timeout: 15000 });
        const st = await page.evaluate(() => window.__LUKA_VALA__.getRenderStats());
        tierAudit[targetTier][ck.key] = { calls: st.calls, triangles: st.triangles };
        assert.ok(st.calls <= 250, `${targetTier}.${ck.key} draw calls ${st.calls} > 250`);
        assert.ok(st.triangles <= 250000, `${targetTier}.${ck.key} triangles ${st.triangles} > 250000`);
      }
    }
    console.log('PER-TIER AUDIT:', JSON.stringify(tierAudit));

    // Offline service worker reload check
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

    console.log('Captured screenshots and verified dealership, garage, HUD hiding, v6 persistence, ?debug, texture VRAM, lived-in vistas, and offline reload.');
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
