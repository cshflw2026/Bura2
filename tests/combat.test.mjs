import test from 'node:test';
import assert from 'node:assert/strict';

import { createSeededRng, SAVE_SEED } from '../src/rng.js';
import {
  WANTED_STATES,
  createWantedState,
  stepWanted,
  forceWantedCleanAfterWasted,
} from '../src/wanted.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createCarState } from '../src/physics.js';
import { createPlayerState, resetPlayerState, stepPlayerOnFoot } from '../src/player.js';
import { createOnFootCameraState } from '../src/camera.js';
import { updateOnFootCombatCamera, buildPlayerShotRay } from '../src/aim-camera.js';
import {
  PED_CONFIG,
  PED_STATES,
  createPedestrianState,
  seedInitialPedestrians,
  stepPedestrians,
} from '../src/pedestrians.js';
import {
  POLICE_CONFIG,
  createPoliceState,
  resetPoliceState,
  stepPolice,
} from '../src/police.js';
import { createCrimeDetectorState, reportPlayerShotCrime } from '../src/crimes.js';
import {
  applyPedestrianShotDamage,
  applyOfficerShotDamage,
  stepPoliceShootback,
} from '../src/police-combat.js';
import {
  WEAPON_CATALOG,
  PLAYER_COMBAT_CONFIG,
  createCombatState,
  applyPlayerDamage,
  stepPlayerCombat,
  tryFireWeapon,
  startReload,
  switchWeapon,
  refillAmmoAtGarage,
  completeWastedRespawn,
} from '../src/combat.js';
import {
  CHARACTER_HITBOX,
  traceCombatShot,
  findAimAssistTarget,
} from '../src/hit-detection.js';

test('damage applies to armor first at 50 percent absorption and health regenerates 1/s after 8s', () => {
  const c = createCombatState();
  c.armor = 50;

  // 18 damage -> 9 absorbed by armor, 9 applied to health
  const r1 = applyPlayerDamage(c, 18);
  assert.equal(r1.absorbed, 9);
  assert.equal(r1.hpDamage, 9);
  assert.equal(c.armor, 41);
  assert.equal(c.health, 91);

  // Police shot (6 damage) -> 3 armor, 3 health
  const r2 = applyPlayerDamage(c, 6);
  assert.equal(r2.absorbed, 3);
  assert.equal(r2.hpDamage, 3);
  assert.equal(c.armor, 38);
  assert.equal(c.health, 88);

  // Armor cap clamping when armor < half damage
  c.armor = 2;
  const r3 = applyPlayerDamage(c, 10);
  assert.equal(r3.absorbed, 2);
  assert.equal(r3.hpDamage, 8);
  assert.equal(c.armor, 0);
  assert.equal(c.health, 80);

  // Before 8s without damage, no regen
  for (let i = 0; i < 150; i++) stepPlayerCombat(c, 0.05); // 7.5s
  assert.equal(c.health, 80);

  // Cross 8s threshold + 3 more seconds -> +3 HP
  for (let i = 0; i < 70; i++) stepPlayerCombat(c, 0.05); // +3.5s => 11.0s total (3s regen)
  assert.equal(c.health, 83);

  // Regen caps at 100
  for (let i = 0; i < 600; i++) stepPlayerCombat(c, 0.05);
  assert.equal(c.health, 100);

  // Lethal damage triggers wasted and leaves health at 0
  const lethal = applyPlayerDamage(c, 150);
  assert.equal(lethal.died, true);
  assert.equal(c.health, 0);
  assert.equal(c.wasted, true);

  // Wasted fine deducts 10000c or full wallet, never below 0
  const w1 = createWantedState(15000);
  assert.equal(completeWastedRespawn(c, w1), 10000);
  assert.equal(w1.walletCents, 5000);
  assert.equal(c.health, 100);
  assert.equal(c.wasted, false);

  applyPlayerDamage(c, 200);
  const w2 = createWantedState(4200);
  assert.equal(completeWastedRespawn(c, w2), 4200);
  assert.equal(w2.walletCents, 0);
});

test('weapons enforce fire rate, reload timing under negative/huge dt, and ammo never goes negative', () => {
  const rng = createSeededRng(SAVE_SEED);
  const c = createCombatState();

  assert.equal(WEAPON_CATALOG.pistol.damage, 18);
  assert.equal(WEAPON_CATALOG.pistol.magSize, 12);
  assert.equal(WEAPON_CATALOG.pistol.range, 60);
  assert.equal(WEAPON_CATALOG.smg.damage, 9);
  assert.equal(WEAPON_CATALOG.smg.magSize, 30);
  assert.equal(WEAPON_CATALOG.smg.range, 45);
  assert.equal(c.weapons.pistol.reserve, 60);
  assert.equal(c.weapons.smg.reserve, 120);

  // Fire 1 pistol shot, then negative dt & huge dt must clamp safely to [0, 0.05]
  const s1 = tryFireWeapon(c, rng, true);
  assert.equal(s1.fired, true);
  assert.equal(c.weapons.pistol.mag, 11);
  stepPlayerCombat(c, -10.0);
  assert.equal(tryFireWeapon(c, rng, true).fired, false);

  // Huge dt=60s clamps to 0.05s, so cooldown (0.303s) is NOT finished in one huge frame
  stepPlayerCombat(c, 60.0);
  assert.equal(tryFireWeapon(c, rng, true).fired, false);

  // Advance 6 more clamped steps (0.30s -> total 0.35s > 0.303s) -> ready to fire
  for (let i = 0; i < 6; i++) stepPlayerCombat(c, 0.05);
  assert.equal(tryFireWeapon(c, rng, true).fired, true);
  assert.equal(c.weapons.pistol.mag, 10);

  // Empty pistol mag and verify ammo never goes negative + reload timing (1.4s)
  for (let i = 0; i < 10; i++) {
    for (let s = 0; s < 7; s++) stepPlayerCombat(c, 0.05);
    assert.equal(tryFireWeapon(c, rng, true).fired, true);
  }
  assert.equal(c.weapons.pistol.mag, 0);
  for (let s = 0; s < 7; s++) stepPlayerCombat(c, 0.05);
  const emptyTry = tryFireWeapon(c, rng, true);
  assert.equal(emptyTry.fired, false);
  assert.equal(emptyTry.autoReloadStarted, true);
  assert.equal(c.weapons.pistol.mag, 0);
  assert.equal(c.reloading, true);

  // Huge dt=100s still clamps to 0.05s per step, so reload does not finish prematurely
  stepPlayerCombat(c, 100);
  assert.equal(c.reloading, true);
  for (let i = 0; i < 28; i++) stepPlayerCombat(c, 0.05); // 1.40s
  assert.equal(c.reloading, false);
  assert.equal(c.weapons.pistol.mag, 12);
  assert.equal(c.weapons.pistol.reserve, 48);

  // Switching to SMG cancels active reload without losing ammo
  tryFireWeapon(c, rng, true);
  assert.equal(startReload(c), true);
  switchWeapon(c, 'smg');
  assert.equal(c.reloading, false);
  assert.equal(c.equippedId, 'smg');
  stepPlayerCombat(c, 0.05);
  stepPlayerCombat(c, 0.05);

  // Fire SMG burst & verify ammo never negative even when reserve exhausted
  c.weapons.smg.mag = 2;
  c.weapons.smg.reserve = 1;
  assert.equal(tryFireWeapon(c, rng, true).fired, true);
  stepPlayerCombat(c, 0.05);
  stepPlayerCombat(c, 0.05);
  assert.equal(tryFireWeapon(c, rng, true).fired, true);
  assert.equal(c.weapons.smg.mag, 0);
  assert.equal(startReload(c), true);
  for (let i = 0; i < 40; i++) stepPlayerCombat(c, 0.05);
  assert.equal(c.weapons.smg.mag, 1);
  assert.equal(c.weapons.smg.reserve, 0);
});

test('garage ammo refill respects magazine costs, reserve caps, and never makes wallet negative', () => {
  const c = createCombatState();
  c.weapons.pistol.reserve = 0;
  c.weapons.smg.reserve = 180; // needs 2 mags (60 rounds -> 240 cap)

  // Wallet with 1400c: equipped SMG buys 1 mag (900c -> +30), remaining 500c buys 1 pistol mag (500c -> +12)
  switchWeapon(c, 'smg');
  const wanted = createWantedState(1400);
  const res = refillAmmoAtGarage(c, wanted);
  assert.equal(res.ok, true);
  assert.equal(res.spentCents, 1400);
  assert.equal(wanted.walletCents, 0);
  assert.equal(c.weapons.smg.reserve, 210);
  assert.equal(c.weapons.pistol.reserve, 12);

  // Empty wallet cannot spend negative
  const emptyRes = refillAmmoAtGarage(c, wanted);
  assert.equal(emptyRes.ok, false);
  assert.equal(wanted.walletCents, 0);

  // Wealthy wallet fills to exact caps (120 pistol, 240 smg) and stops
  const rich = createWantedState(50000);
  const fullRes = refillAmmoAtGarage(c, rich);
  assert.equal(fullRes.ok, true);
  assert.equal(c.weapons.pistol.reserve, 120);
  assert.equal(c.weapons.smg.reserve, 240);
  assert.ok(rich.walletCents >= 0);
  assert.equal(refillAmmoAtGarage(c, rich).ok, false);
});

test('hit detection distinguishes head (x2) vs body (x1) and walls block shots', () => {
  const peds = {
    pool: [
      { active: true, state: 'WALK', x: 0, y: 0.12, z: -15 },
    ],
  };
  const boxes = [
    { minX: -2, maxX: 2, minY: 0, maxY: 5, minZ: -10, maxZ: -8 },
  ];

  // Headshot without wall
  const headHit = traceCombatShot(0, 0.12 + CHARACTER_HITBOX.headCenterY, 0, 0, 0, -1, 60, [], peds, null);
  assert.equal(headHit.hitType, 'ped');
  assert.equal(headHit.zone, 'head');
  assert.equal(headHit.damageMult, 2);

  // Body shot without wall
  const bodyHit = traceCombatShot(0, 0.12 + 0.90, 0, 0, 0, -1, 60, [], peds, null);
  assert.equal(bodyHit.hitType, 'ped');
  assert.equal(bodyHit.zone, 'body');
  assert.equal(bodyHit.damageMult, 1);

  // Wall between shooter and target blocks shot
  const blockedHit = traceCombatShot(0, 0.12 + CHARACTER_HITBOX.headCenterY, 0, 0, 0, -1, 60, boxes, peds, null);
  assert.equal(blockedHit.hitType, 'wall');
  assert.equal(blockedHit.damageMult, 0);
  assert.ok(blockedHit.dist <= 8.05);

  // Out of weapon range misses
  const outOfRange = traceCombatShot(0, 0.12 + 1.0, 0, 0, 0, -1, 10, [], peds, null);
  assert.equal(outOfRange.hitType, 'none');
});

test('aim assist snaps within 8 deg cone & range, never outside range or through walls', () => {
  const peds = {
    pool: [
      { active: true, state: 'WALK', x: 1.5, y: 0.12, z: -20 }, // ~4.3 deg off -Z
      { active: true, state: 'WALK', x: 6.0, y: 0.12, z: -20 }, // ~16.7 deg off -Z (outside 8 deg)
      { active: true, state: 'DOWNED', x: 0.2, y: 0.12, z: -12 }, // downed skipped
    ],
  };
  const police = {
    officers: [
      { active: true, x: 0.0, y: 0.12, z: -50 }, // 50m -> inside 60m pistol, outside 45m SMG
    ],
  };

  // Within 45m SMG range: hits ped at 20m inside 8 deg, ignores ped at 16.7 deg & officer at 50m
  const smgAssist = findAimAssistTarget(0, 1.4, 0, 0, 0, -1, 45, peds, police, [], 8.0);
  assert.equal(smgAssist.found, true);
  assert.equal(smgAssist.targetType, 'ped');
  assert.equal(smgAssist.target, peds.pool[0]);

  // Move ped out of cone, keep officer at 50m: pistol (60m) locks officer, SMG (45m) does not
  peds.pool[0].x = 10;
  const pistolAssist = findAimAssistTarget(0, 1.4, 0, 0, 0, -1, 60, peds, police, [], 8.0);
  assert.equal(pistolAssist.found, true);
  assert.equal(pistolAssist.targetType, 'police');

  const smgTooFar = findAimAssistTarget(0, 1.4, 0, 0, 0, -1, 45, peds, police, [], 8.0);
  assert.equal(smgTooFar.found, false);

  // Wall between shooter and officer prevents aim assist lock
  const wall = [{ minX: -2, maxX: 2, minY: 0, maxY: 6, minZ: -30, maxZ: -25 }];
  const blockedAssist = findAimAssistTarget(0, 1.4, 0, 0, 0, -1, 60, peds, police, wall, 8.0);
  assert.equal(blockedAssist.found, false);
});

test('3-minute (10,800-step) combat stress simulation maintains pools, invariants, and latency', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const worldColliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const player = createPlayerState();
  const car = createCarState();
  const camState = createOnFootCameraState(player);
  const combat = createCombatState();
  const wanted = createWantedState(40000);
  const crimes = createCrimeDetectorState();
  const peds = createPedestrianState(SAVE_SEED);
  const police = createPoliceState(SAVE_SEED);
  const shotRng = createSeededRng((SAVE_SEED ^ 0x4b1d9) >>> 0);
  seedInitialPedestrians(peds, worldColliders, car, player);

  const dt = 1 / 60;
  const frameInput = {
    moveX: 0,
    moveY: 0,
    sprint: false,
    aim: true,
    lookDeltaYaw: 0,
    lookDeltaPitch: 0,
  };

  let shotsFired = 0;
  let pedHits = 0;
  let officerHits = 0;
  let wallHits = 0;
  let policeShots = 0;
  let playerHitsTaken = 0;
  let wastedCount = 0;
  let refillsDone = 0;
  let earlyNs = 0n;
  let lateNs = 0n;

  for (let step = 0; step < 10800; step++) {
    const t0 = process.hrtime.bigint();

    if (combat.wasted) {
      stepPlayerCombat(combat, dt, false);
      stepPedestrians(peds, dt, player, worldColliders, car, player, null);
      stepPolice(police, dt, wanted, player, car, null, worldColliders, peds, camState);
      if (combat.wastedTimer <= 0) {
        const prePistolMag = combat.weapons.pistol.mag;
        const prePistolRes = combat.weapons.pistol.reserve;
        const preSmgMag = combat.weapons.smg.mag;
        const preSmgRes = combat.weapons.smg.reserve;
        const fine = completeWastedRespawn(combat, wanted);
        forceWantedCleanAfterWasted(wanted);
        resetPoliceState(police);
        resetPlayerState(player);
        wastedCount += 1;
        assert.ok(fine >= 0 && fine <= PLAYER_COMBAT_CONFIG.wastedFineCents);
        assert.equal(combat.health, 100);
        assert.equal(wanted.status, WANTED_STATES.CLEAN);
        assert.equal(wanted.level, 0);
        assert.equal(police.activeCruisers, 0);
        assert.equal(combat.weapons.pistol.mag, prePistolMag);
        assert.equal(combat.weapons.pistol.reserve, prePistolRes);
        assert.equal(combat.weapons.smg.mag, preSmgMag);
        assert.equal(combat.weapons.smg.reserve, preSmgRes);
      }
    } else {
      // Switch weapons periodically and refill when reserve runs low
      if (step === 600 || step === 3600 || step === 7200) {
        switchWeapon(combat, 'smg');
      } else if (step === 2200 || step === 5400 || step === 9000) {
        switchWeapon(combat, 'pistol');
      }

      if (step % 450 === 0 && (combat.weapons.pistol.reserve < 40 || combat.weapons.smg.reserve < 80)) {
        if (wanted.walletCents >= 500 && refillAmmoAtGarage(combat, wanted).ok) {
          refillsDone += 1;
        }
      }

      // Periodically pause firing when wanted >= 2 so police officers catch up, deploy, and shoot back
      const standDownWindow = wanted.level >= 2 && (step % 1500) >= 650 && (step % 1500) < 1250;
      const moveForward = standDownWindow ? 0 : ((step % 480) < 240 ? 0.5 : -0.5);
      frameInput.moveY = moveForward;
      frameInput.moveX = Math.sin(step * 0.02) * 0.2;
      frameInput.aim = !standDownWindow;

      // Steer player camera toward closest active officer or pedestrian in range, or occasionally a wall
      let aimTarget = null;
      if ((step % 300) >= 270) {
        // Sweep yaw across inland buildings so wall occlusion triggers regularly
        player.camYaw = Math.PI * 0.5;
        player.camPitch = 0.08;
      } else {
        let bestDist = 45;
        for (let i = 0; i < police.officers.length; i++) {
          const o = police.officers[i];
          if (!o.active || o.state === 'DOWNED') continue;
          const d = Math.hypot(o.x - player.x, o.z - player.z);
          if (d < bestDist) {
            bestDist = d;
            aimTarget = o;
          }
        }
        if (!aimTarget) {
          for (let i = 0; i < peds.pool.length; i++) {
            const p = peds.pool[i];
            if (!p.active || p.state === PED_STATES.DOWNED) continue;
            const d = Math.hypot(p.x - player.x, p.z - player.z);
            if (d < bestDist) {
              bestDist = d;
              aimTarget = p;
            }
          }
        }
        if (aimTarget) {
          player.camYaw = Math.atan2(aimTarget.x - player.x, aimTarget.z - player.z);
          player.camPitch = 0.04;
        } else {
          player.camYaw += 0.02;
        }
      }

      combat.aiming = frameInput.aim;
      stepPlayerCombat(combat, dt, true);
      stepPlayerOnFoot(player, frameInput, dt, car, worldColliders);
      updateOnFootCombatCamera(camState, player, combat, dt, layout.buildingBoxes, 420, car, null, police, peds, true);

      if (!standDownWindow && step % 3 === 0) {
        const fired = tryFireWeapon(combat, shotRng, true);
        if (fired.fired) {
          shotsFired += 1;
          const ray = buildPlayerShotRay(player, camState, fired.range, fired.spreadDeg, shotRng, layout.buildingBoxes, peds, police);
          const hit = traceCombatShot(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, fired.range, layout.buildingBoxes, peds, police, null);
          if (hit.hitType === 'ped') {
            pedHits += 1;
            applyPedestrianShotDamage(hit.target, fired.damage * hit.damageMult, player.x, player.z);
          } else if (hit.hitType === 'police') {
            officerHits += 1;
            applyOfficerShotDamage(hit.target, fired.damage * hit.damageMult, player.x, player.z);
          } else if (hit.hitType === 'wall') {
            wallHits += 1;
          }
          reportPlayerShotCrime(
            crimes, wanted, hit,
            ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz,
            fired.range, peds, police, layout.buildingBoxes
          );
        }
      }

      stepPedestrians(peds, dt, player, worldColliders, car, player, null);
      const obs = stepPolice(police, dt, wanted, player, car, null, worldColliders, peds, camState);
      obs.bustTriggered = false; // focus stress test on combat & wasted recovery rather than arrest
      stepWanted(wanted, dt, obs);
      policeShots += stepPoliceShootback({
        dt,
        police,
        wanted,
        player,
        combat,
        buildingBoxes: layout.buildingBoxes,
        onPlayerHit: () => { playerHitsTaken += 1; },
      });
    }

    const t1 = process.hrtime.bigint();
    if (step >= 600 && step < 3000) earlyNs += t1 - t0;
    if (step >= 8400 && step < 10800) lateNs += t1 - t0;

    // Constant pool sizes & safety invariants every single frame
    assert.equal(peds.pool.length, PED_CONFIG.poolSize);
    assert.equal(police.cruisers.length, POLICE_CONFIG.cruiserPoolSize);
    assert.equal(police.officers.length, POLICE_CONFIG.officerPoolSize);
    assert.ok(Number.isFinite(player.x) && Number.isFinite(player.y) && Number.isFinite(player.z));
    assert.ok(Number.isFinite(camState.posX) && Number.isFinite(camState.posY) && Number.isFinite(camState.posZ));
    assert.ok(Number.isFinite(camState.fov) && Number.isFinite(combat.spreadDeg));
    assert.ok(combat.health >= 0 && combat.health <= 100);
    assert.ok(combat.armor >= 0 && combat.armor <= 50);
    assert.ok(combat.weapons.pistol.mag >= 0 && combat.weapons.pistol.reserve >= 0);
    assert.ok(combat.weapons.smg.mag >= 0 && combat.weapons.smg.reserve >= 0);
    assert.ok(wanted.walletCents >= 0);
  }

  const earlyMs = Number(earlyNs) / 2400 / 1e6;
  const lateMs = Number(lateNs) / 2400 / 1e6;
  assert.ok(shotsFired >= 80, `Expected sustained firing, got ${shotsFired}`);
  assert.ok(pedHits >= 5 || officerHits >= 2, `Expected real NPC hits, got ped=${pedHits}, officer=${officerHits}`);
  assert.ok(wallHits >= 1, `Expected wall occlusion hits, got ${wallHits}`);
  assert.ok(policeShots >= 5, `Expected police shootback shots, got ${policeShots}`);
  assert.ok(playerHitsTaken >= 1, `Expected player damage from police, got ${playerHitsTaken}`);
  assert.ok(wastedCount >= 1, `Expected >= 1 wasted+respawn cycle, got ${wastedCount}`);
  assert.ok(refillsDone >= 1, `Expected garage ammo refill, got ${refillsDone}`);
  assert.ok(lateMs < Math.max(0.45, earlyMs * 2.5), `Latency drifted: early=${earlyMs.toFixed(4)}ms, late=${lateMs.toFixed(4)}ms`);
});
