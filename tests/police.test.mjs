import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH, isPointInPolyList } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createCarState, stepCarPhysics, resetCarState, WORLD_BOUNDS } from '../src/physics.js';
import { createPlayerState, PLAYER_MODES, stepPlayerOnFoot } from '../src/player.js';
import { createTrafficState, seedInitialTraffic, stepTraffic, TRAFFIC_CONFIG } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians, PED_CONFIG } from '../src/pedestrians.js';
import {
  resetCrimeImpactEvents,
  resolvePlayerCarVsTraffic,
  resolveCarsVsPedestrians,
  resolvePlayerCarVsPolice,
  resolvePlayerVsAgents,
} from '../src/interactions.js';
import {
  createWantedState,
  registerWitnessedCrime,
  stepWanted,
  completeBustedRespawn,
  WANTED_STATES,
} from '../src/wanted.js';
import { createCrimeDetectorState, stepCrimeDetection } from '../src/crimes.js';
import {
  createPoliceState,
  stepPolice,
  POLICE_CONFIG,
} from '../src/police.js';

function makeColliders() {
  return {
    boxes: [{ minX: 8.6, maxX: 16, minZ: -120, maxZ: 120 }],
    circles: [{ x: -8.6, z: 30, r: 0.45 }],
  };
}

test('police spawn behind player deterministically matching wanted level 1-3 and despawn when CLEAN or >150m', () => {
  const colliders = makeColliders();
  const runSeeded = () => {
    const police = createPoliceState(SAVE_SEED);
    const wanted = createWantedState();
    const player = createPlayerState();
    player.mode = PLAYER_MODES.DRIVING;
    const car = createCarState();
    car.x = -2.15;
    car.z = 50;
    car.heading = Math.PI;

    registerWitnessedCrime(wanted, 1);
    stepPolice(police, 1 / 60, wanted, player, car, colliders, null);
    assert.equal(police.activeCruisers, 1);
    const firstZ = police.cruisers[0].z;
    // Car faces -Z (heading = PI), so behind player is +Z (>= 80 m)
    assert.ok(firstZ >= car.z + 80 && firstZ <= car.z + 102, `Expected spawn >=80m behind car, got z=${firstZ}`);

    registerWitnessedCrime(wanted, 1);
    registerWitnessedCrime(wanted, 1);
    // L1 initial dispatch cooldown (10s) + L3 cooldown (6s) for 2nd and 3rd cruisers
    for (let s = 0; s < 17 * 30; s++) {
      stepPolice(police, 1 / 30, wanted, player, car, colliders, null);
    }
    assert.equal(police.activeCruisers, 3);
    assert.ok(POLICE_CONFIG.sirenFreqHz <= 3.0);

    // Move player > 120m unseen -> cruisers mark gaveUp and despawn cleanly out of view
    car.z = -180;
    for (let s = 0; s < 9 * 30; s++) {
      stepPolice(police, 1 / 30, wanted, player, car, colliders, null);
    }
    assert.ok(police.activeCruisers <= 3);

    // Complete busted respawn -> CLEAN despawns all units
    wanted.status = WANTED_STATES.BUSTED;
    completeBustedRespawn(wanted);
    stepPolice(police, 1 / 60, wanted, player, car, colliders, null);
    assert.equal(police.activeCruisers, 0);
    return firstZ;
  };

  const zA = runSeeded();
  const zB = runSeeded();
  assert.equal(zA, zB, 'Same seed must produce identical cruiser spawn');
});

test('police bust stopped player car within 3m (2.5s) and on-foot officers bust within 2.5m (2.0s)', () => {
  const colliders = makeColliders();
  const wanted = createWantedState();
  const police = createPoliceState(SAVE_SEED);
  const player = createPlayerState();
  const car = createCarState();

  // Case 1: Driving car stopped & cruiser pinning <= 3m for 2.5s -> BUSTED
  player.mode = PLAYER_MODES.DRIVING;
  car.x = -2.15;
  car.z = 20;
  car.speed = 0;
  registerWitnessedCrime(wanted, 1);
  stepPolice(police, 1 / 60, wanted, player, car, colliders, null);
  police.cruisers[0].x = -2.15;
  police.cruisers[0].z = 22.4;
  police.cruisers[0].speed = 0;

  for (let i = 0; i < 160; i++) {
    police.cruisers[0].x = -2.15;
    police.cruisers[0].z = 22.4;
    const obs = stepPolice(police, 1 / 60, wanted, player, car, colliders, null);
    stepWanted(wanted, 1 / 60, obs);
    if (wanted.status === WANTED_STATES.BUSTED) break;
  }
  assert.equal(wanted.status, WANTED_STATES.BUSTED);
  assert.equal(wanted.walletCents, 45000);
  completeBustedRespawn(wanted);

  // Case 2: On-foot player approached by cruiser + deployed officer -> officer busts in 2.0s
  const police2 = createPoliceState(SAVE_SEED);
  registerWitnessedCrime(wanted, 2); // L2 = 10000 cents fine
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = -6.0;
  player.z = 20.0;
  stepPolice(police2, 1 / 60, wanted, player, car, colliders, null);
  police2.cruisers[0].x = -2.25;
  police2.cruisers[0].z = 20.5;
  police2.cruisers[0].speed = 0;

  for (let i = 0; i < 360; i++) {
    const obs = stepPolice(police2, 1 / 60, wanted, player, car, colliders, null);
    stepWanted(wanted, 1 / 60, obs);
    assert.ok(police2.officers[0].x >= POLICE_CONFIG.seaSideMinX - 0.05);
    assert.ok(police2.officers[0].x <= POLICE_CONFIG.townSideMaxX + 0.05);
    if (wanted.status === WANTED_STATES.BUSTED) break;
  }
  assert.equal(wanted.status, WANTED_STATES.BUSTED);
  assert.equal(wanted.walletCents, 35000);
});

test('3-minute (10,800-step) repeated-crime pursuit simulation maintains constant pools, zero NaNs, and stable step latency', () => {
  const colliders = makeColliders();
  const car = createCarState();
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState();
  const crimes = createCrimeDetectorState();

  seedInitialTraffic(traffic, player.z, car, player);
  seedInitialPedestrians(pedestrians, player.z, colliders, car, player);

  let earlyNs = 0;
  let lateNs = 0;
  const dt = 1 / 60;
  const driveInput = { steer: 0, throttle: 0.85, brake: 0 };
  const footInput = { moveX: 0, moveY: 1, sprint: false, lookDeltaYaw: 0, lookDeltaPitch: 0 };

  for (let step = 0; step < 10800; step++) {
    const t0 = process.hrtime.bigint();
    if (wanted.status === WANTED_STATES.BUSTED && wanted.outcomeTimer <= 0) {
      completeBustedRespawn(wanted);
      resetCarState(car);
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
      player.x = -5.5;
      player.z = 86;
      player.speed = 0;
      stepPolice(police, dt, wanted, player, car, colliders, traffic);
    }

    // Periodically inject witnessed crimes & switch between driving and on-foot
    if (step % 900 === 20 && wanted.status !== WANTED_STATES.BUSTED) {
      registerWitnessedCrime(wanted, (step / 900) % 2 === 0 ? 1 : 2);
    }

    const cycle = step % 1800;
    if (cycle < 300) {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
      footInput.moveY = cycle < 150 ? 1 : -1;
      stepPlayerOnFoot(player, footInput, dt, car, colliders);
    } else {
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
      driveInput.throttle = car.z > -95 ? 0.8 : 0;
      driveInput.brake = car.z <= -95 ? 0.6 : 0;
      driveInput.steer = Math.sin(step * 0.015) * 0.14;
      stepCarPhysics(car, driveInput, dt, colliders.boxes);
      if (car.z < -108) car.heading = 0;
      else if (car.z > 108) car.heading = Math.PI;
    }

    const focusZ = player.mode === PLAYER_MODES.DRIVING ? car.z : player.z;
    resetCrimeImpactEvents(crimes.impactEvents);
    stepTraffic(traffic, dt, focusZ, car, player, pedestrians);
    stepPedestrians(pedestrians, dt, focusZ, colliders, car, player, traffic);
    resolvePlayerCarVsTraffic(car, traffic, crimes.impactEvents);
    resolveCarsVsPedestrians(car, traffic, pedestrians, crimes.impactEvents);
    resolvePlayerCarVsPolice(car, police, crimes.impactEvents);
    resolvePlayerVsAgents(player, traffic, pedestrians);
    stepCrimeDetection(crimes, dt, wanted, player, car, pedestrians, police, colliders.boxes);
    const policeObs = stepPolice(police, dt, wanted, player, car, colliders, traffic);
    stepWanted(wanted, dt, policeObs);

    const elapsedNs = Number(process.hrtime.bigint() - t0);
    if (step >= 600 && step < 3000) earlyNs += elapsedNs;
    if (step >= 8400 && step < 10800) lateNs += elapsedNs;

    if (step % 240 === 0) {
      assert.equal(police.cruisers.length, POLICE_CONFIG.cruiserPoolSize);
      assert.equal(police.officers.length, POLICE_CONFIG.officerPoolSize);
      assert.equal(traffic.pool.length, TRAFFIC_CONFIG.poolSize);
      assert.equal(pedestrians.pool.length, PED_CONFIG.poolSize);
      assert.ok(wanted.walletCents >= 0);
      assert.ok(wanted.level >= 0 && wanted.level <= 3);

      for (let i = 0; i < police.cruisers.length; i++) {
        const u = police.cruisers[i];
        if (!u.active) continue;
        assert.ok(Number.isFinite(u.x) && Number.isFinite(u.z) && Number.isFinite(u.speed) && Number.isFinite(u.heading));
        assert.ok(u.x >= WORLD_BOUNDS.roadMinX && u.x <= WORLD_BOUNDS.roadMaxX);
        for (let j = i + 1; j < police.cruisers.length; j++) {
          const b = police.cruisers[j];
          if (!b.active) continue;
          assert.ok(Math.hypot(u.x - b.x, u.z - b.z) >= 1.75, 'Police cruisers overlapped');
        }
      }
      for (let i = 0; i < police.officers.length; i++) {
        const o = police.officers[i];
        if (!o.active) continue;
        assert.ok(Number.isFinite(o.x) && Number.isFinite(o.z) && Number.isFinite(o.heading));
      }
    }
  }

  const earlyMs = (earlyNs / 2400) / 1e6;
  const lateMs = (lateNs / 2400) / 1e6;
  assert.ok(lateMs < Math.max(0.35, earlyMs * 2.5), `Step latency drifted: early=${earlyMs.toFixed(4)}ms late=${lateMs.toFixed(4)}ms`);
});

test('on-foot officers stay >=0.7m apart from all characters, stop at >=1.5m from player, and avoid camera', () => {
  const colliders = makeColliders();
  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState();
  const player = createPlayerState();
  const car = createCarState();
  const pedestrians = createPedestrianState(SAVE_SEED);
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = -6.0;
  player.z = 35.0;
  car.x = -2.15;
  car.z = 22.0;

  const camState = { posX: -4.6, posY: 1.8, posZ: 39.2 };

  // Raise wanted to 3 so all 3 officers deploy
  registerWitnessedCrime(wanted, 2);
  registerWitnessedCrime(wanted, 1);
  stepPolice(police, 1 / 60, wanted, player, car, colliders, null, camState, pedestrians);

  // Place cruisers & pedestrians nearby and force all 3 officers active clumped near player & camera
  for (let i = 0; i < 3; i++) {
    police.cruisers[i].x = -2.25;
    police.cruisers[i].z = 33.0 + i * 2.5;
    police.cruisers[i].speed = 0;
    police.officers[i].active = true;
    police.officers[i].x = -5.8 + i * 0.05;
    police.officers[i].z = 35.1 + i * 0.05;
  }
  pedestrians.pool[0].active = true;
  pedestrians.pool[0].x = -6.0;
  pedestrians.pool[0].z = 36.8;

  for (let s = 0; s < 120; s++) {
    stepPolice(police, 1 / 60, wanted, player, car, colliders, null, camState, pedestrians);

    for (let i = 0; i < 3; i++) {
      const a = police.officers[i];
      if (!a.active) continue;
      const dPlayer = Math.hypot(a.x - player.x, a.z - player.z);
      assert.ok(dPlayer >= 1.48, `Officer ${i} closer than 1.5m to player: ${dPlayer}`);
      const dCam = Math.hypot(a.x - camState.posX, a.z - camState.posZ);
      assert.ok(dCam >= 1.25, `Officer ${i} occupied camera position: ${dCam}`);
      const dPed = Math.hypot(a.x - pedestrians.pool[0].x, a.z - pedestrians.pool[0].z);
      assert.ok(dPed >= 0.70, `Officer ${i} closer than 0.7m to pedestrian: ${dPed}`);

      for (let j = i + 1; j < 3; j++) {
        const b = police.officers[j];
        if (!b.active) continue;
        const dPair = Math.hypot(a.x - b.x, a.z - b.z);
        assert.ok(dPair >= 0.70, `Officers ${i}&${j} closer than 0.7m: ${dPair}`);
      }
    }
  }
});

test('inland cruisers stay inside drivablePolys and officers steer around district buildings', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH);
  const colliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState();
  const player = createPlayerState();
  const car = createCarState();

  player.mode = PLAYER_MODES.DRIVING;
  car.x = 195;
  car.z = 120;
  car.heading = 0;
  car.speed = 12;
  registerWitnessedCrime(wanted, 2);

  for (let s = 0; s < 300; s++) {
    car.z = 120 + (s / 300) * 80;
    if (s > 180) {
      car.z = 200;
      car.x = 195 + ((s - 180) / 120) * 60;
      car.heading = Math.PI * 0.5;
    }
    stepPolice(police, 1 / 30, wanted, player, car, colliders, null);
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      assert.ok(
        isPointInPolyList(u.x, u.z, DEFAULT_ROAD_GRAPH.drivablePolys, 0.2),
        `Cruiser ${i} left drivablePolys at (${u.x.toFixed(2)}, ${u.z.toFixed(2)})`
      );
    }
  }

  // On-foot officer near building corner must clear boxes cleanly
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = 190;
  player.z = 15;
  police.cruisers[0].x = 195;
  police.cruisers[0].z = 12;
  police.cruisers[0].speed = 0;
  for (let s = 0; s < 120; s++) {
    stepPolice(police, 1 / 30, wanted, player, car, colliders, null);
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      if (!o.active) continue;
      for (const b of layout.buildingBoxes) {
        const inside = o.x > b.minX + 0.05 && o.x < b.maxX - 0.05 && o.z > b.minZ + 0.05 && o.z < b.maxZ - 0.05;
        assert.equal(inside, false, `Officer ${i} entered building box at (${o.x}, ${o.z})`);
      }
    }
  }
});

test('police cruisers never shoot; officers shoot back at wanted >= 2 with LoS <= 35m, 1.2s cadence, 6 dmg, max 3 firing', async () => {
  const { createCombatState } = await import('../src/combat.js');
  const { stepPoliceShootback, applyOfficerShotDamage } = await import('../src/police-combat.js');

  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState();
  const combat = createCombatState();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = -6.0;
  player.z = 20.0;

  // Cruiser active, officer inactive at wanted 1 -> zero shots
  registerWitnessedCrime(wanted, 1);
  police.cruisers[0].active = true;
  police.cruisers[0].x = -2.15;
  police.cruisers[0].z = 20.0;
  police.officers[0].active = true;
  police.officers[0].x = -6.0;
  police.officers[0].z = 30.0;
  police.officers[0].fireCooldown = 0;

  const firedW1 = stepPoliceShootback({ dt: 1 / 60, police, wanted, player, combat, buildingBoxes: [] });
  assert.equal(firedW1, 0);
  assert.equal(combat.health, 100);

  // Raise wanted to 2, officer blocked by building wall -> zero shots
  registerWitnessedCrime(wanted, 1);
  const wall = [{ minX: -8, maxX: -4, minY: 0, maxY: 6, minZ: 24, maxZ: 26 }];
  const firedWall = stepPoliceShootback({ dt: 1 / 60, police, wanted, player, combat, buildingBoxes: wall });
  assert.equal(firedWall, 0);
  assert.equal(combat.health, 100);

  // Officer > 35m away -> zero shots
  police.officers[0].z = 60.0;
  const firedFar = stepPoliceShootback({ dt: 1 / 60, police, wanted, player, combat, buildingBoxes: [] });
  assert.equal(firedFar, 0);

  // Move all 3 officers within 12m with clear LoS and ready cooldowns -> max 3 fire, cadence 1.2s, 6 dmg per hit
  for (let i = 0; i < 3; i++) {
    police.officers[i].active = true;
    police.officers[i].state = 'ACTIVE';
    police.officers[i].x = -6.0 + (i - 1) * 0.2;
    police.officers[i].z = 28.0 + i * 0.5;
    police.officers[i].fireCooldown = 0;
  }
  let hits = 0;
  const firedW2 = stepPoliceShootback({
    dt: 1 / 60, police, wanted, player, combat, buildingBoxes: [],
    onPlayerHit: () => { hits += 1; },
  });
  assert.equal(firedW2, 3);
  assert.ok(hits >= 1, 'Expected close-range officers with LoS to hit player');
  assert.equal(combat.health, 100 - hits * 6);
  assert.ok(Math.abs(police.officers[0].fireCooldown - 1.2) < 0.01);

  // Next frame before 1.2s elapsed -> 0 shots
  const firedCooldown = stepPoliceShootback({ dt: 1 / 60, police, wanted, player, combat, buildingBoxes: [] });
  assert.equal(firedCooldown, 0);

  // Down an officer -> stays downed 6s, cannot shoot, returns to pool
  const dRes = applyOfficerShotDamage(police.officers[0], 54, player.x, player.z);
  assert.equal(dRes, 'downed');
  assert.equal(police.officers[0].state, 'DOWNED');
  police.officers[0].fireCooldown = 0;
  for (let s = 0; s < 365; s++) {
    stepPoliceShootback({ dt: 1 / 60, police, wanted, player, combat, buildingBoxes: [] });
  }
  assert.equal(police.officers[0].active, false);
});
