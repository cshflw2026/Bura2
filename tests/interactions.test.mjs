import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { createCarState, stepCarPhysics, WORLD_BOUNDS } from '../src/physics.js';
import { createPlayerState, PLAYER_MODES, stepPlayerOnFoot, findValidExitSpot } from '../src/player.js';
import { createTrafficState, seedInitialTraffic, stepTraffic, TRAFFIC_CONFIG } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians, PED_STATES, PED_CONFIG } from '../src/pedestrians.js';
import {
  resolvePlayerCarVsTraffic,
  resolveCarsVsPedestrians,
  resolvePlayerVsAgents,
} from '../src/interactions.js';

function makeColliders() {
  return {
    boxes: [{ minX: 8.6, maxX: 16, minZ: -120, maxZ: 120 }],
    circles: [{ x: -8.6, z: 30, r: 0.45 }],
  };
}

test('player car bumping ambient traffic separates positions, slows player, and brakes traffic car', () => {
  const car = createCarState();
  car.x = -2.15;
  car.z = 20;
  car.speed = 12.0;

  const traffic = createTrafficState(SAVE_SEED);
  const c = traffic.pool[0];
  c.active = true;
  c.lane = 0;
  c.dir = -1;
  c.x = -2.15;
  c.z = 17.5;
  c.speed = 9.0;

  const bumped = resolvePlayerCarVsTraffic(car, traffic);
  assert.equal(bumped, true);
  assert.ok(car.speed < 11.2 && c.speed > 9.5, `Expected momentum transfer (car=${car.speed}, c=${c.speed})`);
  assert.ok(Math.abs(car.z - c.z) > 2.4, 'Cars must separate along Z');
  assert.ok(car.x >= WORLD_BOUNDS.roadMinX && car.x <= WORLD_BOUNDS.roadMaxX);

  // Rear-ending a stopped ambient car transfers momentum cleanly without freezing c.speed=0 or >60% loss
  car.x = -2.15;
  car.z = 20;
  car.speed = 12.0;
  c.x = -2.15;
  c.z = 17.5;
  c.speed = 0;
  c.bumpTimer = 0;
  c.braking = false;
  const hitStopped = resolvePlayerCarVsTraffic(car, traffic);
  assert.equal(hitStopped, true);
  assert.ok(car.speed >= 4.8 && car.speed <= 8.0, `Expected <=60% speed loss, got ${car.speed}`);
  assert.ok(c.speed > 2.0, `Expected stopped car pushed forward instead of frozen, got ${c.speed}`);
  assert.equal(c.braking, true);
  assert.ok(Math.abs(car.z - c.z) > 2.4, 'Stopped car must separate along Z after bump');
});

test('car touching pedestrian slows car sharply and triggers recoverable flinch', () => {
  const colliders = makeColliders();
  const car = createCarState();
  car.x = 2.15;
  car.z = 30.0;
  car.heading = 0;
  car.speed = 10.0;

  const traffic = createTrafficState(SAVE_SEED);
  const peds = createPedestrianState(SAVE_SEED);
  const p = peds.pool[0];
  p.active = true;
  p.state = PED_STATES.CROSSING;
  p.side = 0;
  p.crossZ = 30;
  p.crossTargetX = 5.65;
  p.x = 2.15;
  p.z = 30.5;
  p.hitCooldown = 0;

  const flinches = resolveCarsVsPedestrians(car, traffic, peds);
  assert.equal(flinches, 1);
  assert.equal(p.state, PED_STATES.FLINCH);
  assert.ok(car.speed <= 2.6, `Expected car speed sharply slowed, got ${car.speed}`);

  for (let i = 0; i < 180; i++) {
    stepPedestrians(peds, 1 / 60, car.z, colliders, car, null, traffic);
  }
  assert.notEqual(p.state, PED_STATES.FLINCH, 'Pedestrian must recover from flinch');
  assert.ok(p.x >= PED_CONFIG.seaSideMinX && p.x <= PED_CONFIG.townSideMaxX);
});

test('on-foot player is pushed out of traffic cars and exit spot avoids occupied lane', () => {
  const colliders = makeColliders();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = -2.15;
  player.z = 50.0;

  const traffic = createTrafficState(SAVE_SEED);
  const c = traffic.pool[0];
  c.active = true;
  c.lane = 0;
  c.dir = -1;
  c.x = -2.15;
  c.z = 50.2;
  c.speed = 8.0;

  resolvePlayerVsAgents(player, traffic, null);
  assert.ok(Math.abs(player.x - c.x) >= 1.2 || Math.abs(player.z - c.z) >= 1.2, 'Player pushed clear of traffic car');
  assert.equal(c.braking, true);

  const playerCar = createCarState();
  playerCar.x = -0.6;
  playerCar.z = 50.0;
  playerCar.heading = Math.PI;
  const spot = findValidExitSpot(playerCar, colliders, undefined, traffic);
  const insideTraffic = Math.abs(spot.x - c.x) < 1.3 && Math.abs(spot.z - c.z) < 2.4;
  assert.equal(insideTraffic, false, 'Exit spot must avoid active ambient car');
});

test('scripted 5-minute (18,000-step) simulation keeps pools constant, invariants valid, and zero perf/memory drift', () => {
  const colliders = makeColliders();
  const car = createCarState();
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);

  seedInitialTraffic(traffic, player.z, car, player);
  seedInitialPedestrians(pedestrians, player.z, colliders, car, player);

  let earlyNs = 0;
  let lateNs = 0;
  const dt = 1 / 60;
  const driveInput = { steer: 0, throttle: 0.7, brake: 0 };
  const footInput = { moveX: 0, moveY: 1, sprint: false, lookDeltaYaw: 0, lookDeltaPitch: 0 };

  for (let step = 0; step < 18000; step++) {
    const t0 = process.hrtime.bigint();
    const cycle = step % 3600;
    if (cycle < 1200) {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
      footInput.moveY = cycle < 600 ? 1 : -1;
      footInput.sprint = cycle % 300 < 120;
      stepPlayerOnFoot(player, footInput, dt, car, colliders.boxes ? colliders : colliders);
    } else {
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
      driveInput.throttle = car.z > -90 ? 0.65 : 0;
      driveInput.brake = car.z <= -90 ? 0.8 : 0;
      driveInput.steer = Math.sin(step * 0.01) * 0.12;
      stepCarPhysics(car, driveInput, dt, colliders.boxes);
      if (car.z < -105) {
        car.heading = 0;
      } else if (car.z > 105) {
        car.heading = Math.PI;
      }
    }

    const focusZ = player.mode === PLAYER_MODES.DRIVING ? car.z : player.z;
    stepTraffic(traffic, dt, focusZ, car, player, pedestrians);
    stepPedestrians(pedestrians, dt, focusZ, colliders, car, player, traffic);
    resolvePlayerCarVsTraffic(car, traffic);
    resolveCarsVsPedestrians(car, traffic, pedestrians);
    resolvePlayerVsAgents(player, traffic, pedestrians);

    const elapsedNs = Number(process.hrtime.bigint() - t0);
    if (step >= 1000 && step < 4000) earlyNs += elapsedNs;
    if (step >= 15000 && step < 18000) lateNs += elapsedNs;

    if (step % 300 === 0) {
      assert.equal(traffic.pool.length, TRAFFIC_CONFIG.poolSize);
      assert.equal(pedestrians.pool.length, PED_CONFIG.poolSize);
      assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.speed));
      assert.ok(Number.isFinite(player.x) && Number.isFinite(player.z));

      for (let i = 0; i < traffic.pool.length; i++) {
        const a = traffic.pool[i];
        if (!a.active) continue;
        assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z) && Number.isFinite(a.speed));
        for (let j = i + 1; j < traffic.pool.length; j++) {
          const b = traffic.pool[j];
          if (!b.active) continue;
          const dist2d = Math.hypot(a.x - b.x, a.z - b.z);
          assert.ok(dist2d >= 2.1, `Ambient cars overlapped in 2D: dist=${dist2d}`);
          if (a.edgeId === b.edgeId && a.phase === 'EDGE' && b.phase === 'EDGE') {
            assert.ok(dist2d >= TRAFFIC_CONFIG.carLength - 0.1, 'Same-edge ambient cars overlapped');
          }
        }
      }
      for (let i = 0; i < pedestrians.pool.length; i++) {
        const p = pedestrians.pool[i];
        if (!p.active) continue;
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
        assert.ok(p.x >= PED_CONFIG.seaSideMinX - 0.05 && p.x <= PED_CONFIG.townSideMaxX + 0.05);
      }
    }
  }

  const earlyMs = (earlyNs / 3000) / 1e6;
  const lateMs = (lateNs / 3000) / 1e6;
  assert.ok(lateMs < Math.max(0.25, earlyMs * 2.5), `Step time grew unexpectedly: early=${earlyMs.toFixed(4)}ms late=${lateMs.toFixed(4)}ms`);
});
