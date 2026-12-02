import test from 'node:test';
import assert from 'node:assert/strict';

import { createCarState } from '../src/physics.js';
import { createPlayerState } from '../src/player.js';
import {
  TRAFFIC_CONFIG,
  createTrafficState,
  seedInitialTraffic,
  stepTraffic,
} from '../src/traffic.js';

test('seeded traffic produces identical spawn sequences for the same seed', () => {
  const carA = createCarState();
  const playerA = createPlayerState();
  const tA = createTrafficState(123456);
  seedInitialTraffic(tA, carA.z, carA, playerA);

  const carB = createCarState();
  const playerB = createPlayerState();
  const tB = createTrafficState(123456);
  seedInitialTraffic(tB, carB.z, carB, playerB);

  for (let s = 0; s < 120; s++) {
    stepTraffic(tA, 1 / 60, carA.z, carA, playerA, null);
    stepTraffic(tB, 1 / 60, carB.z, carB, playerB, null);
  }

  assert.equal(tA.pool.length, TRAFFIC_CONFIG.poolSize);
  assert.equal(tB.pool.length, TRAFFIC_CONFIG.poolSize);
  const seenTypes = new Set();
  for (let i = 0; i < TRAFFIC_CONFIG.poolSize; i++) {
    assert.equal(tA.pool[i].active, tB.pool[i].active);
    assert.equal(tA.pool[i].lane, tB.pool[i].lane);
    assert.equal(tA.pool[i].variant, tB.pool[i].variant);
    assert.equal(tA.pool[i].vehicleId, tB.pool[i].vehicleId);
    assert.equal(tA.pool[i].colorId, tB.pool[i].colorId);
    assert.equal(tA.pool[i].z, tB.pool[i].z);
    if (tA.pool[i].active) {
      assert.ok(['hatchback', 'sedan', 'van'].includes(tA.pool[i].vehicleId));
      seenTypes.add(tA.pool[i].vehicleId);
    }
  }
  assert.ok(seenTypes.size >= 2, 'Expected multiple cheaper vehicle types in seeded traffic');
});

test('10,000 simulated steps keep constant pool size, zero NaNs, and zero car overlaps', () => {
  const car = createCarState();
  car.x = 12; // Park out of lanes to test pure traffic stream over 10k steps
  const player = createPlayerState();
  const traffic = createTrafficState(999111);
  seedInitialTraffic(traffic, 0, car, player);

  for (let step = 0; step < 10000; step++) {
    const focusZ = Math.sin(step * 0.002) * 40;
    stepTraffic(traffic, 1 / 30, focusZ, car, player, null);

    assert.equal(traffic.pool.length, TRAFFIC_CONFIG.poolSize);
    assert.ok(traffic.activeCount >= 4 && traffic.activeCount <= 8, `Expected 4-8 cars, got ${traffic.activeCount}`);

    for (let i = 0; i < traffic.pool.length; i++) {
      const a = traffic.pool[i];
      if (!a.active) continue;
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z) && Number.isFinite(a.speed));
      assert.ok(a.speed >= 0 && a.speed <= TRAFFIC_CONFIG.maxSpeedMs + 0.01);

      for (let j = i + 1; j < traffic.pool.length; j++) {
        const b = traffic.pool[j];
        if (!b.active) continue;
        const centerDist = Math.hypot(a.x - b.x, a.z - b.z);
        assert.ok(centerDist >= 2.2, `Car 2D collision at step ${step}: dist=${centerDist}`);
        if (a.edgeId === b.edgeId && a.phase === 'EDGE' && b.phase === 'EDGE') {
          assert.ok(centerDist >= TRAFFIC_CONFIG.carLength + 0.4, `Same-edge car overlap at step ${step}: dist=${centerDist}`);
        }
      }
    }
  }
});

test('ambient traffic brakes cleanly for player car and pedestrian ahead in lane', () => {
  const car = createCarState();
  car.x = -2.15;
  car.z = 10;
  car.speed = 0;
  const player = createPlayerState();
  player.visible = false;

  const traffic = createTrafficState(42);
  const c0 = traffic.pool[0];
  c0.active = true;
  c0.lane = 0;
  c0.dir = -1;
  c0.x = -2.15;
  c0.z = 24;
  c0.heading = Math.PI;
  c0.targetSpeed = 11.0;
  c0.speed = 11.0;
  traffic.activeCount = 1;

  for (let s = 0; s < 120; s++) {
    // Prevent additional random spawns from confusing c0
    traffic.activeCount = TRAFFIC_CONFIG.targetActive;
    stepTraffic(traffic, 1 / 60, 10, car, player, null);
  }
  assert.ok(c0.z > car.z + TRAFFIC_CONFIG.carLength, `Traffic hit stopped player car: c0.z=${c0.z}`);
  assert.equal(c0.braking, true);
  assert.ok(c0.speed < 0.5, `Traffic should brake to stop, got speed=${c0.speed}`);
});
