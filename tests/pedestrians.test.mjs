import test from 'node:test';
import assert from 'node:assert/strict';

import { createCarState } from '../src/physics.js';
import { createPlayerState } from '../src/player.js';
import { getGroundHeightAt } from '../src/player-collision.js';
import { DEFAULT_ROAD_GRAPH, isPointInPolyList } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { isPointInCrosswalkList } from '../src/pedestrian-graph.js';
import {
  PED_CONFIG,
  PED_STATES,
  createPedestrianState,
  seedInitialPedestrians,
  stepPedestrians,
  triggerPedestrianFlinch,
} from '../src/pedestrians.js';

const TEST_WORLD = {
  boxes: [
    { minX: 9.0, maxX: 19.0, minY: 0, maxY: 12, minZ: 40, maxZ: 60 },
  ],
  circles: [
    { x: -8.8, z: 78, r: 0.55 },
    { x: -5.05, z: 92, r: 0.35 },
  ],
};

function isInDistrictCrosswalk(x, z) {
  return isPointInCrosswalkList(x, z, DEFAULT_ROAD_GRAPH.crosswalks, 0.55);
}

test('seeded pedestrians produce identical spawns and maintain 8-12 active pool slots', () => {
  const carA = createCarState();
  const playerA = createPlayerState();
  const pA = createPedestrianState(777888);
  seedInitialPedestrians(pA, playerA.z, TEST_WORLD, carA, playerA);

  const carB = createCarState();
  const playerB = createPlayerState();
  const pB = createPedestrianState(777888);
  seedInitialPedestrians(pB, playerB.z, TEST_WORLD, carB, playerB);

  for (let s = 0; s < 120; s++) {
    stepPedestrians(pA, 1 / 60, playerA.z, TEST_WORLD, carA, playerA, null);
    stepPedestrians(pB, 1 / 60, playerB.z, TEST_WORLD, carB, playerB, null);
  }

  assert.equal(pA.pool.length, PED_CONFIG.poolSize);
  assert.ok(pA.activeCount >= 8 && pA.activeCount <= 12, `Expected 8-12 pedestrians, got ${pA.activeCount}`);
  for (let i = 0; i < PED_CONFIG.poolSize; i++) {
    assert.equal(pA.pool[i].active, pB.pool[i].active);
    assert.equal(pA.pool[i].x, pB.pool[i].x);
    assert.equal(pA.pool[i].z, pB.pool[i].z);
    assert.equal(pA.pool[i].variant, pB.pool[i].variant);
  }
});

test('pedestrians never enter sea, colliders, or road outside crossing points over 5,000 steps', () => {
  const car = createCarState();
  const player = createPlayerState();
  const peds = createPedestrianState(314159);
  seedInitialPedestrians(peds, player.z, TEST_WORLD, car, player);

  for (let s = 0; s < 5000; s++) {
    const focusZ = Math.sin(s * 0.004) * 50;
    stepPedestrians(peds, 1 / 30, focusZ, TEST_WORLD, car, player, null);

    assert.equal(peds.pool.length, PED_CONFIG.poolSize);
    for (let i = 0; i < peds.pool.length; i++) {
      const p = peds.pool[i];
      if (!p.active) continue;
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
      assert.notEqual(getGroundHeightAt(p.x, p.z), null, `Pedestrian fell into sea/void: (${p.x}, ${p.z})`);
      assert.ok(p.x >= PED_CONFIG.seaSideMinX - 0.01, `Pedestrian too close to sea: x=${p.x}`);

      // Road forbidden except within intersection crosswalk bands
      if (isPointInPolyList(p.x, p.z, DEFAULT_ROAD_GRAPH.drivablePolys, 0.05) && p.state !== PED_STATES.FLINCH) {
        assert.ok(isInDistrictCrosswalk(p.x, p.z), `Pedestrian on road outside crosswalk at (${p.x}, ${p.z})`);
      }

      // Building and prop collider clearance
      const b = TEST_WORLD.boxes[0];
      const cx = Math.max(b.minX, Math.min(b.maxX, p.x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, p.z));
      assert.ok(Math.hypot(p.x - cx, p.z - cz) >= PED_CONFIG.radius - 0.05);

      for (const c of TEST_WORLD.circles) {
        assert.ok(Math.hypot(p.x - c.x, p.z - c.z) >= PED_CONFIG.radius + c.r - 0.05);
      }
    }
  }
});

test('pedestrians flee fast car (>20 km/h) or sprinting player, and flinch + recover cleanly', () => {
  const car = createCarState();
  car.x = -3.8;
  car.z = 50;
  car.speed = 9.5; // ~34 km/h (> 20 km/h)
  const player = createPlayerState();
  player.visible = false;

  const peds = createPedestrianState(123);
  const p = peds.pool[0];
  p.active = true;
  p.side = 0;
  p.x = -5.8;
  p.z = 52;
  p.state = PED_STATES.WALK;
  peds.activeCount = PED_CONFIG.targetActive;

  stepPedestrians(peds, 1 / 60, 50, TEST_WORLD, car, player, null);
  assert.equal(p.state, PED_STATES.FLEE, 'Fast approaching car should make pedestrian flee');

  // Test flinch and recovery back to active movement
  const flinched = triggerPedestrianFlinch(p, car.x, car.z);
  assert.equal(flinched, true);
  assert.equal(p.state, PED_STATES.FLINCH);
  for (let f = 0; f < 60; f++) {
    car.speed = 0;
    stepPedestrians(peds, 1 / 60, 50, TEST_WORLD, car, player, null);
  }
  assert.notEqual(p.state, PED_STATES.FLINCH, 'Pedestrian should recover cleanly after stumble/flinch');
});

test('inland district pedestrians populate block sidewalks and respect buildings & crosswalks', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH);
  const colliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const car = createCarState();
  car.x = 195;
  car.z = 0;
  const player = createPlayerState();
  player.visible = false;

  const peds = createPedestrianState(2026);
  seedInitialPedestrians(peds, { x: 195, z: 0 }, colliders, car, player);
  assert.ok(peds.activeCount >= 8, `Expected >=8 inland pedestrians, got ${peds.activeCount}`);

  let sawInland = false;
  for (let s = 0; s < 1200; s++) {
    stepPedestrians(peds, 1 / 30, { x: 195, z: Math.sin(s * 0.01) * 40 }, colliders, car, player, null);
    for (let i = 0; i < peds.pool.length; i++) {
      const p = peds.pool[i];
      if (!p.active) continue;
      if (p.x > 10) sawInland = true;
      if (isPointInPolyList(p.x, p.z, DEFAULT_ROAD_GRAPH.drivablePolys, 0.05) && p.state !== PED_STATES.FLINCH) {
        assert.ok(isInDistrictCrosswalk(p.x, p.z), `Inland pedestrian crossed outside crosswalk at (${p.x}, ${p.z})`);
      }
    }
  }
  assert.equal(sawInland, true, 'Expected pedestrians walking on inland block sidewalks');
});

test('pedestrians shot non-fatally flinch then flee, and fatal shots down for 6s with fade-out before pool return', async () => {
  const { applyPedestrianShotDamage } = await import('../src/police-combat.js');
  const car = createCarState();
  const player = createPlayerState();
  player.visible = false;
  const peds = createPedestrianState(999);
  peds.activeCount = PED_CONFIG.targetActive;
  const p = peds.pool[0];
  p.active = true;
  p.hp = 36;
  p.x = -6.0;
  p.z = 30.0;
  p.state = PED_STATES.WALK;

  // Non-fatal shot (18 dmg): flinch then flee away from shooter
  const res1 = applyPedestrianShotDamage(p, 18, -6.0, 20.0);
  assert.equal(res1, 'flinch');
  assert.equal(p.hp, 18);
  assert.equal(p.state, PED_STATES.FLINCH);
  for (let i = 0; i < 48; i++) {
    stepPedestrians(peds, 1 / 60, { x: -6, z: 30 }, TEST_WORLD, car, player, null);
  }
  assert.equal(p.state, PED_STATES.FLEE);

  // Fatal shot (18+ dmg): downed, stays 6s, fades out in last 1s, returns to pool
  const res2 = applyPedestrianShotDamage(p, 18, -6.0, 20.0);
  assert.equal(res2, 'downed');
  assert.equal(p.state, PED_STATES.DOWNED);
  assert.equal(p.hp, 0);
  assert.equal(p.opacity, 1);

  for (let i = 0; i < 290; i++) {
    stepPedestrians(peds, 1 / 60, { x: -6, z: 30 }, TEST_WORLD, car, player, null);
  }
  assert.equal(p.active, true);
  assert.equal(p.state, PED_STATES.DOWNED);
  assert.equal(p.opacity, 1);

  for (let i = 0; i < 45; i++) {
    stepPedestrians(peds, 1 / 60, { x: -6, z: 30 }, TEST_WORLD, car, player, null);
  }
  assert.equal(p.active, true);
  assert.ok(p.opacity > 0 && p.opacity < 1, `Expected fade opacity (0..1), got ${p.opacity}`);

  let returnedToPool = false;
  for (let i = 0; i < 40; i++) {
    stepPedestrians(peds, 1 / 60, { x: -6, z: 30 }, TEST_WORLD, car, player, null);
    if (!p.active) {
      returnedToPool = true;
      break;
    }
  }
  assert.equal(returnedToPool, true, 'Downed pedestrian should return to pool after 6s');
});
