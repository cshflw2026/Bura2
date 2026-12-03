import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededRng, SAVE_SEED } from '../src/rng.js';
import { createCarState } from '../src/physics.js';
import { DEFAULT_ROAD_GRAPH, getGraphGroundHeightAt } from '../src/road-graph.js';
import {
  PARTICLE_COUNT,
  PARTICLE_RADII,
  RAGDOLL_PARTICLES,
  ANGLE_LIMITS,
  createRagdollBody,
  initRagdollPoseFromTransform,
} from '../src/ragdoll-skeleton.js';
import {
  RAGDOLL_PHYSICS_CONFIG,
  applyImpulseSpread,
  stepRagdollBodyFixed,
  computeRagdollKineticEnergy,
  computeMaxBoneLengthErrorRatio,
  stepFixedAccumulator,
} from '../src/ragdoll.js';
import {
  resolveRagdollCollisions,
  isParticleInsideBox,
  isParticleInsideVehicle,
} from '../src/ragdoll-collision.js';
import {
  RAGDOLL_POOL_SIZE,
  createRagdollPool,
  resetRagdollPool,
  spawnRagdollFromTransform,
  stepRagdollPool,
  releasePlayerRagdolls,
} from '../src/ragdoll-pool.js';
import {
  RAGDOLL_BONE_NAMES,
  createDefaultBindQuats,
  createRagdollPoseScratch,
  computeRagdollBoneQuats,
  quatRotateVec,
} from '../src/ragdoll-pose.js';
import {
  spawnShotRagdoll,
  spawnCarHitRagdoll,
  triggerPlayerWastedRagdoll,
} from '../src/ragdoll-triggers.js';
import { createPlayerState, resetPlayerState } from '../src/player.js';
import { createCombatState, applyPlayerDamage } from '../src/combat.js';
import { createPedestrianState, PED_STATES } from '../src/pedestrians.js';
import { createPoliceState } from '../src/police.js';
import { applyPedestrianShotDamage, applyOfficerShotDamage } from '../src/police-combat.js';
import { resolveCarsVsPedestrians, resetCrimeImpactEvents } from '../src/interactions.js';
import { createCrimeDetectorState } from '../src/crimes.js';

function computeJointAngle(pos, a, b, c) {
  const ia = a * 3, ib = b * 3, ic = c * 3;
  const ux = pos[ia] - pos[ib], uy = pos[ia + 1] - pos[ib + 1], uz = pos[ia + 2] - pos[ib + 2];
  const vx = pos[ic] - pos[ib], vy = pos[ic + 1] - pos[ib + 1], vz = pos[ic + 2] - pos[ib + 2];
  const lu = Math.hypot(ux, uy, uz), lv = Math.hypot(vx, vy, vz);
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (lu * lv)));
  return Math.acos(cos);
}

test('ragdoll skeleton has 14 particles, preserves bone lengths <=2%, enforces angle limits, zero NaNs, and dissipates KE', () => {
  assert.equal(PARTICLE_COUNT, 14);
  const body = createRagdollBody(0);
  body.active = true;
  initRagdollPoseFromTransform(body, 2.0, 0.12, 10.0, 0.4);
  applyImpulseSpread(body, RAGDOLL_PARTICLES.CHEST, 8.5, 2.0, -4.5);

  let maxErrOverall = 0;
  let zeroGravPrevKE = Infinity;

  // First test pure zero-gravity KE dissipation after initial impulse
  const zeroG = createRagdollBody(1);
  zeroG.active = true;
  initRagdollPoseFromTransform(zeroG, 0, 5, 0, 0);
  applyImpulseSpread(zeroG, RAGDOLL_PARTICLES.HEAD, 12, -3, 6);
  stepRagdollBodyFixed(zeroG, { gravity: 0 });
  zeroGravPrevKE = computeRagdollKineticEnergy(zeroG);

  for (let s = 0; s < 120; s++) {
    stepRagdollBodyFixed(zeroG, { gravity: 0 });
    const ke = computeRagdollKineticEnergy(zeroG);
    assert.ok(ke <= zeroGravPrevKE + 1e-4, `Zero-gravity KE grew at step ${s}: ${zeroGravPrevKE} -> ${ke}`);
    zeroGravPrevKE = ke;
  }

  for (let s = 0; s < 600; s++) {
    stepRagdollBodyFixed(body, { floorY: 0.12 });
    const err = computeMaxBoneLengthErrorRatio(body);
    if (err > maxErrOverall) maxErrOverall = err;
    for (let i = 0; i < body.pos.length; i++) {
      assert.equal(Number.isFinite(body.pos[i]), true, `NaN/Inf in pos[${i}] at step ${s}`);
      assert.equal(Number.isFinite(body.prevPos[i]), true, `NaN/Inf in prevPos[${i}] at step ${s}`);
    }
  }

  assert.ok(maxErrOverall <= 0.02, `Max bone length error ${(maxErrOverall * 100).toFixed(2)}% exceeded 2%`);

  for (let k = 0; k < ANGLE_LIMITS.length; k++) {
    const lim = ANGLE_LIMITS[k];
    const ang = computeJointAngle(body.pos, lim.a, lim.b, lim.c);
    assert.ok(ang >= lim.minAngle - 0.12 && ang <= lim.maxAngle + 0.12, `Angle ${k} out of range: ${ang}`);
  }
});

test('fixed timestep accumulator clamps negative/NaN dt and caps substeps at 6 per frame (0.1s)', () => {
  const sim = { accumulator: 0 };
  let calls = 0;
  assert.equal(stepFixedAccumulator(sim, -0.5, () => { calls += 1; }), 0);
  assert.equal(stepFixedAccumulator(sim, NaN, () => { calls += 1; }), 0);
  assert.equal(calls, 0);

  const subHuge = stepFixedAccumulator(sim, 10.0, () => { calls += 1; });
  assert.equal(subHuge, RAGDOLL_PHYSICS_CONFIG.maxSubstepsPerFrame);
  assert.equal(subHuge, 6);
  assert.ok(sim.accumulator >= 0 && sim.accumulator < RAGDOLL_PHYSICS_CONFIG.fixedDt);
});

test('1000 high-speed ragdoll impact trials up to 25 m/s keep 0 particles inside buildings, 0 inside vehicles, 0 below ground', () => {
  const rng = createSeededRng(SAVE_SEED + 99);
  const worldColliders = {
    boxes: [
      { minX: 10.0, maxX: 16.0, minZ: 10.0, maxZ: 18.0, maxY: 10.0 },
      { minX: 8.5, maxX: 9.0, minZ: -8.0, maxZ: 8.0, maxY: 4.0 }, // thin 0.5m wall for tunneling check
    ],
    circles: [{ x: -5.8, z: 0.0, r: 0.45 }],
  };
  const car = createCarState();
  car.x = 0.0;
  car.z = 0.0;
  car.heading = 0.3;
  car.speed = 12.0;

  const body = createRagdollBody(0);
  body.active = true;
  const colOpt = {
    worldColliders,
    playerCar: car,
    graph: DEFAULT_ROAD_GRAPH,
    applyVelTransfer: true,
  };

  for (let trial = 0; trial < 1000; trial++) {
    const mode = trial % 3;
    const speed = rng.range(8.0, 25.0);
    if (mode === 0) {
      // Throw straight at thin wall from 0.35m away at up to 25 m/s
      initRagdollPoseFromTransform(body, 7.6, 0.12, rng.range(-5, 5), 0, speed, rng.range(-1, 2), rng.range(-2, 2));
    } else if (mode === 1) {
      // Throw directly toward building corner
      initRagdollPoseFromTransform(body, 9.2, 0.12, 9.2, 0.8, speed * 0.7, 1.5, speed * 0.7);
    } else {
      // Throw right into moving car OBB
      initRagdollPoseFromTransform(body, -1.8, 0.0, 0.0, 0.0, speed, 1.0, rng.range(-4, 4));
    }

    for (let step = 0; step < 12; step++) {
      stepRagdollBodyFixed(body, {
        resolveWorldCollisions: (b, finalPass) => {
          colOpt.applyVelTransfer = finalPass;
          resolveRagdollCollisions(b, colOpt);
        },
      });
    }

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const o = i * 3;
      const px = body.pos[o];
      const py = body.pos[o + 1];
      const pz = body.pos[o + 2];
      const r = PARTICLE_RADII[i];
      const groundH = getGraphGroundHeightAt(DEFAULT_ROAD_GRAPH, px, pz) ?? 0.0;

      assert.ok(py >= groundH + r - 1e-3, `Trial ${trial} particle ${i} sank below ground: py=${py} < ${groundH + r}`);
      for (let b = 0; b < worldColliders.boxes.length; b++) {
        assert.equal(isParticleInsideBox(px, py, pz, r, worldColliders.boxes[b]), false, `Trial ${trial} particle ${i} inside box ${b}`);
      }
      assert.equal(isParticleInsideVehicle(px, py, pz, r, car, false), false, `Trial ${trial} particle ${i} inside car OBB`);
    }
  }
});

test('ragdoll sleeps on flat ground within 8s, exhibits zero post-sleep drift over 120 steps, and wakes on car impact', () => {
  const pool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const body = spawnRagdollFromTransform(pool, {
    kind: 'ped',
    x: 0,
    y: 0,
    z: 0,
    heading: 0.2,
    impX: 4.5,
    impY: 1.5,
    impZ: 2.0,
    hitParticle: RAGDOLL_PARTICLES.CHEST,
  });

  let wentToSleepAtStep = -1;
  for (let s = 0; s < 480; s++) {
    stepRagdollPool(pool, 1 / 60, null, null, null, null);
    if (body.sleeping && wentToSleepAtStep < 0) {
      wentToSleepAtStep = s;
      break;
    }
  }
  assert.ok(wentToSleepAtStep > 0 && wentToSleepAtStep < 480, `Ragdoll did not sleep within 8s (step=${wentToSleepAtStep})`);

  const snapshot = new Float32Array(body.pos);
  for (let s = 0; s < 120; s++) {
    stepRagdollPool(pool, 1 / 60, null, null, null, null);
    for (let i = 0; i < snapshot.length; i++) {
      assert.equal(body.pos[i], snapshot[i], `Sleeping ragdoll drifted at particle scalar ${i}, step ${s}`);
    }
  }

  // Drive a car right through the sleeping ragdoll and verify it wakes up and gets pushed
  const car = createCarState();
  car.x = body.pos[0];
  car.z = body.pos[2] - 0.5;
  car.heading = 0;
  car.speed = 8.0;
  stepRagdollPool(pool, 1 / 60, null, car, null, null);
  assert.equal(body.sleeping, false);
});

test('ragdoll pool caps at 12, recycles oldest sleeping first then oldest active, and fades out at end of lifetime', () => {
  const pool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const spawned = [];
  for (let i = 0; i < RAGDOLL_POOL_SIZE; i++) {
    const b = spawnRagdollFromTransform(pool, {
      kind: 'ped',
      variant: i,
      x: 0,
      y: 0,
      z: i * 4,
      heading: 0,
    });
    b.ageSec = i * 0.5; // slot 0..11 progressively older
    spawned.push(b);
  }
  assert.equal(pool.activeCount, 12);

  // Mark slot 2 and slot 5 sleeping; slot 5 is older (ageSec=2.5 vs 1.0), so 13th spawn must recycle slot 5
  spawned[2].sleeping = true;
  spawned[5].sleeping = true;
  spawned[11].sleeping = false; // oldest active (ageSec=5.5), must NOT be picked over sleeping slot 5
  const recycled1 = spawnRagdollFromTransform(pool, { kind: 'ped', variant: 99, x: 5, y: 0, z: 5 });
  assert.equal(recycled1.id, spawned[5].id);
  assert.equal(recycled1.variant, 99);
  assert.equal(pool.activeCount, 12);

  // If NO bodies are sleeping, recycle oldest active (slot 11, ageSec=5.5)
  spawned[2].sleeping = false;
  const recycled2 = spawnRagdollFromTransform(pool, { kind: 'police', variant: 88, x: 6, y: 0, z: 6 });
  assert.equal(recycled2.id, spawned[11].id);
  assert.equal(pool.activeCount, 12);

  // Check lifetime fadeout over last 1s (stepRagdollPool clamps dt <= 0.1s per frame)
  recycled2.ageSec = 11.4;
  stepRagdollPool(pool, 0.1, null, null, null, null);
  assert.ok(recycled2.opacity > 0 && recycled2.opacity < 0.65, `Expected fade opacity, got ${recycled2.opacity}`);
  for (let f = 0; f < 6; f++) stepRagdollPool(pool, 0.1, null, null, null, null);
  assert.equal(recycled2.active, false);
});

test('12 active ragdolls solve within 1.5 ms frame budget with 120 district boxes', () => {
  const pool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const boxes = [];
  for (let i = 0; i < 120; i++) {
    const gx = (i % 12) * 18 - 90;
    const gz = Math.floor(i / 12) * 18 - 90;
    boxes.push({ minX: gx + 4, maxX: gx + 12, minZ: gz + 4, maxZ: gz + 12, maxY: 8 });
  }
  const worldColliders = { boxes, circles: [] };
  const car = createCarState();

  const spawnActiveTwelve = () => {
    resetRagdollPool(pool);
    for (let i = 0; i < RAGDOLL_POOL_SIZE; i++) {
      spawnRagdollFromTransform(pool, {
        kind: 'ped',
        x: (i % 4) * 3,
        y: 0.12,
        z: Math.floor(i / 4) * 3,
        heading: i * 0.4,
        impX: 3.0,
        impY: 2.0,
        impZ: -2.0,
      });
    }
  };

  // Warmup JIT thoroughly (TurboFan tiers up ~35-40 frames)
  spawnActiveTwelve();
  for (let w = 0; w < 45; w++) {
    stepRagdollPool(pool, 1 / 60, worldColliders, car, null, null);
  }

  // Re-spawn 12 fresh active ragdolls so none are sleeping during measurement
  spawnActiveTwelve();
  const frames = 60;
  const times = [];
  for (let f = 0; f < frames; f++) {
    stepRagdollPool(pool, 1 / 60, worldColliders, car, null, null);
    times.push(pool.lastSolverMs);
  }
  times.sort((a, b) => a - b);
  const medianMs = (times[29] + times[30]) * 0.5;
  const trimCount = frames - 4;
  let trimmedSum = 0;
  for (let i = 0; i < trimCount; i++) trimmedSum += times[i];
  const trimmedAvgMs = trimmedSum / trimCount;
  assert.ok(medianMs <= 1.5, `Median 12-ragdoll solver time ${medianMs.toFixed(3)} ms exceeded 1.5 ms budget`);
  assert.ok(trimmedAvgMs <= 1.5, `Trimmed average 12-ragdoll solver time ${trimmedAvgMs.toFixed(3)} ms exceeded 1.5 ms budget`);
});

test('bone pose mapper produces unit quaternions, blends smoothly over 0.1s, and lies flat on settle', () => {
  const pool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const body = spawnRagdollFromTransform(pool, {
    kind: 'ped', x: 0, y: 0, z: 0, heading: 0.4, impX: 5.5, impY: 0.5, impZ: 2.0,
  });
  const bindData = createDefaultBindQuats();
  const scratch = createRagdollPoseScratch();

  // Set a standing start pose (identity hips) and check blend progression 0.0 -> 0.05 -> 0.10 s
  body.startBoneWorldQuats.fill(0);
  for (let b = 0; b < RAGDOLL_BONE_NAMES.length; b++) {
    body.startBoneWorldQuats[b * 4 + 3] = 1;
  }
  body.hasStartPose = true;

  for (let s = 0; s < 200; s++) stepRagdollPool(pool, 1 / 60, null, null, null, null);
  assert.ok(body.pos[1] < 0.35, `Settled pelvis height should lie near ground, got ${body.pos[1]}`);

  body.blendTimerSec = 0.0;
  const q0 = new Float32Array(computeRagdollBoneQuats(body, bindData, scratch));
  assert.ok(Math.abs(q0[3] - 1.0) < 1e-4, 'At t=0 blend must match start Hips identity');

  body.blendTimerSec = 0.05;
  const qMid = new Float32Array(computeRagdollBoneQuats(body, bindData, scratch));

  body.blendTimerSec = 0.10;
  const qEnd = new Float32Array(computeRagdollBoneQuats(body, bindData, scratch));

  for (let b = 0; b < RAGDOLL_BONE_NAMES.length; b++) {
    const o = b * 4;
    const norm = Math.hypot(qEnd[o], qEnd[o + 1], qEnd[o + 2], qEnd[o + 3]);
    assert.ok(Math.abs(norm - 1.0) < 1e-4, `Bone ${RAGDOLL_BONE_NAMES[b]} quat not unit length: ${norm}`);
    assert.ok(Number.isFinite(qMid[o]) && Number.isFinite(qEnd[o]));
  }

  // Spine +Y rotated by solved Hips quaternion must point horizontally, not straight up
  const spineDir = quatRotateVec(new Float32Array(3), qEnd[0], qEnd[1], qEnd[2], qEnd[3], 0, 1, 0);
  assert.ok(Math.abs(spineDir[1]) < 0.55, `Settled torso should lie flat, spineY=${spineDir[1]}`);
  const dotMidStart = Math.abs(qMid[0] * q0[0] + qMid[1] * q0[1] + qMid[2] * q0[2] + qMid[3] * q0[3]);
  const dotEndStart = Math.abs(qEnd[0] * q0[0] + qEnd[1] * q0[1] + qEnd[2] * q0[2] + qEnd[3] * q0[3]);
  assert.ok(dotMidStart >= dotEndStart - 1e-4 && dotEndStart < 0.9, 'Mid-blend quaternion should lie strictly between start and target');
});

test('shot ragdoll triggers scale impulse by weapon and hit zone; car hits ragdoll at >=15 km/h but flinch below 15 km/h', () => {
  const pool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const peds = createPedestrianState(SAVE_SEED);
  const police = createPoliceState(SAVE_SEED);
  const crimes = createCrimeDetectorState();

  // 1. Lethal SMG vs Pistol head shot comparison
  const pSmg = peds.pool[0];
  pSmg.active = true; pSmg.x = -5.5; pSmg.y = 0.12; pSmg.z = 20; pSmg.hp = 9;
  assert.equal(applyPedestrianShotDamage(pSmg, 9, -5.5, 10), 'downed');
  const bSmg = spawnShotRagdoll({ ragdollPool: pool, kind: 'ped', target: pSmg, hitZone: 'body', weaponId: 'smg', rayDx: 0, rayDy: 0, rayDz: 1 });

  const oPistol = police.officers[0];
  oPistol.active = true; oPistol.x = -5.5; oPistol.y = 0.12; oPistol.z = 30; oPistol.hp = 18;
  assert.equal(applyOfficerShotDamage(oPistol, 36, -5.5, 20), 'downed');
  const bPistolHead = spawnShotRagdoll({ ragdollPool: pool, kind: 'police', target: oPistol, hitZone: 'head', weaponId: 'pistol', rayDx: 0, rayDy: 0, rayDz: 1 });

  const vSmg = (bSmg.pos[1 * 3 + 2] - bSmg.prevPos[1 * 3 + 2]) * 60;
  const vPistolHead = (bPistolHead.pos[3 * 3 + 2] - bPistolHead.prevPos[3 * 3 + 2]) * 60;
  assert.ok(vPistolHead > vSmg, `Expected pistol headshot impulse (${vPistolHead}) > SMG body (${vSmg})`);
  assert.equal(pSmg.ragdollActive, true);
  assert.equal(oPistol.ragdollActive, true);

  // 2. Car hit < 15 km/h (3.5 m/s = 12.6 km/h) keeps flinch, 0 new ragdolls
  const countBefore = pool.activeCount;
  const car = createCarState();
  car.x = -2.0; car.z = 40.0; car.heading = 0; car.speed = 3.5;
  const pSlow = peds.pool[1];
  pSlow.active = true; pSlow.state = PED_STATES.CROSSING; pSlow.x = -2.0; pSlow.z = 40.8; pSlow.hitCooldown = 0;
  const onHit = (kind, target, veh) => spawnCarHitRagdoll({ ragdollPool: pool, kind, target, veh });
  resolveCarsVsPedestrians(car, null, peds, crimes.impactEvents, police, onHit);
  assert.equal(pSlow.state, PED_STATES.FLINCH);
  assert.equal(pool.activeCount, countBefore);

  // 3. Car hit >= 15 km/h (8.0 m/s = 28.8 km/h) triggers ragdoll + crime impact + zero car damage
  resetCrimeImpactEvents(crimes.impactEvents);
  car.speed = 8.0;
  const pFast = peds.pool[2];
  pFast.active = true; pFast.state = PED_STATES.CROSSING; pFast.x = -2.0; pFast.z = 40.8; pFast.hitCooldown = 0;
  resolveCarsVsPedestrians(car, null, peds, crimes.impactEvents, police, onHit);
  assert.equal(pFast.state, PED_STATES.DOWNED);
  assert.equal(pFast.ragdollActive, true);
  assert.equal(crimes.impactEvents.hitPedestrian, true);
  assert.equal(pool.activeCount, countBefore + 1);
});

test('player wasted spawns temporary ragdoll for fade and cleanly restores live rig on respawn', () => {
  const pool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const player = createPlayerState();
  const combat = createCombatState();
  player.mode = 'ON_FOOT';
  player.visible = true;

  applyPlayerDamage(combat, 200);
  assert.equal(combat.wasted, true);
  const body = triggerPlayerWastedRagdoll({ ragdollPool: pool, player, combat, hitFromX: player.x + 3, hitFromZ: player.z });
  assert.ok(body && body.active && body.kind === 'player');
  assert.equal(player.ragdollActive, true);

  for (let i = 0; i < 60; i++) stepRagdollPool(pool, 1 / 60, null, null, null, null);
  assert.equal(body.active, true);

  releasePlayerRagdolls(pool);
  resetPlayerState(player);
  assert.equal(body.active, false);
  assert.equal(player.ragdollActive, false);
  assert.equal(player.visible, true);
});



